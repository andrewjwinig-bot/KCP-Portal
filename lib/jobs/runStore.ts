// Every scheduled job records when it started and how it finished
// (`job-runs/<id>`), so the watchdog (`watch.ts`, read by Data Health) can
// tell a job that ran from one that silently didn't — or was cut off at its
// time limit, which leaves a start with no finish.
import "server-only";
import { getJSON, listJSON, storeJSON } from "@/lib/storage";
import { jobByPath, type Job } from "./schedule";
import { cronAuthorized } from "@/lib/cronAuth";

const PREFIX = "job-runs";

export type JobRun = {
  id: string;
  /** The latest start. */
  startedAt: string;
  /** The latest finish (null while running, or when it was cut off). */
  finishedAt: string | null;
  ok: boolean | null;
  status: number | null;
  error: string | null;
  durationMs: number | null;
  /** The last run that finished cleanly. */
  lastOkAt: string | null;
};

export async function getJobRuns(): Promise<Record<string, JobRun>> {
  const rows = ((await listJSON(PREFIX, { fresh: true })) as JobRun[]) ?? [];
  return Object.fromEntries(rows.filter((r) => r?.id).map((r) => [r.id, r]));
}

async function save(run: JobRun) {
  await storeJSON(PREFIX, run.id, run).catch((e) => console.error(`[job-runs] ${run.id}: ${e instanceof Error ? e.message : e}`));
}

/** Wrap a cron route's GET: the run is recorded around the handler. A call
 *  that is not Vercel's cron (no CRON_SECRET) is not a run and is not recorded.
 *  The START is saved first, so a run cut off at its time limit — which never
 *  reaches the finish — still shows: a start with no finish. */
export function recordedJob(path: string, handler: (req: Request) => Promise<Response>): (req: Request) => Promise<Response> {
  const job: Job | null = jobByPath(path);
  return async (req: Request) => {
    if (!job || !cronAuthorized(req)) return handler(req);
    const startedAt = new Date();
    const prior = (await getJSON(PREFIX, job.id).catch(() => null)) as JobRun | null;
    const base: JobRun = {
      id: job.id, startedAt: startedAt.toISOString(), finishedAt: null, ok: null, status: null, error: null, durationMs: null,
      lastOkAt: prior?.lastOkAt ?? null,
    };
    await save(base);
    try {
      const res = await handler(req);
      const finished = new Date();
      const ok = res.status < 500;
      let error: string | null = null;
      if (!ok) {
        try { const b = await res.clone().json(); error = String(b?.error ?? b?.message ?? `HTTP ${res.status}`).slice(0, 300); } catch { error = `HTTP ${res.status}`; }
      }
      await save({ ...base, finishedAt: finished.toISOString(), ok, status: res.status, error, durationMs: finished.getTime() - startedAt.getTime(), lastOkAt: ok ? finished.toISOString() : base.lastOkAt });
      return res;
    } catch (e) {
      const finished = new Date();
      await save({ ...base, finishedAt: finished.toISOString(), ok: false, status: 500, error: (e instanceof Error ? e.message : String(e)).slice(0, 300), durationMs: finished.getTime() - startedAt.getTime() });
      throw e;
    }
  };
}
