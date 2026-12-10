// The watchdog's verdict on one scheduled job, from its last recorded run
// (`runStore.ts`). Pure — Data Health reads it.
import { previousFire, type Job } from "./schedule";
import type { JobRun } from "./runStore";

/** Runs began being recorded here; a job due before it is not judged. */
export const RECORDED_FROM = "2026-12-11T00:00:00Z";
/** Vercel starts a cron within a minute or so — give it this long. */
const GRACE_MS = 20 * 60 * 1000;
/** A run using more than this share of its time limit is about to be cut off. */
export const SLOW_SHARE = 0.8;

export type JobVerdict = {
  job: Job;
  state: "ok" | "pending" | "missed" | "cut-off" | "failed" | "slow";
  /** When it was last due. */
  due: Date | null;
  text: string;
};

const fmt = (d: Date) => d.toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function judgeJob(job: Job, run: JobRun | null | undefined, now: Date, recordedFrom = RECORDED_FROM): JobVerdict {
  const due = previousFire(job.schedule, new Date(now.getTime() - GRACE_MS));
  const from = Date.parse(recordedFrom);
  if (!due) return { job, state: "ok", due, text: "Not due in the last week" };
  const started = run ? Date.parse(run.startedAt) : NaN;
  // Cut off: started, never finished, and well past its time limit.
  if (run && !run.finishedAt && now.getTime() - started > (job.maxSeconds + 120) * 1000) {
    return { job, state: "cut-off", due, text: `Started ${fmt(new Date(started))} and never finished — cut off at its ${job.maxSeconds}s limit, or crashed` };
  }
  if (!run || started < due.getTime() - 60_000) {
    if (due.getTime() < from) return { job, state: "pending", due, text: "First run not recorded yet" };
    return { job, state: "missed", due, text: `Didn't run at ${fmt(due)}${run ? ` — last ran ${fmt(new Date(started))}` : ""}` };
  }
  if (run.ok === false) return { job, state: "failed", due, text: `Failed ${fmt(new Date(started))}: ${run.error ?? `HTTP ${run.status}`}` };
  // Close to its limit: the next busy day cuts it off — fix it before then.
  if (run.durationMs != null && run.durationMs > job.maxSeconds * 1000 * SLOW_SHARE) {
    return { job, state: "slow", due, text: `Took ${Math.round(run.durationMs / 1000)}s of its ${job.maxSeconds}s limit` };
  }
  return { job, state: "ok", due, text: run.durationMs != null ? `Ran ${fmt(new Date(started))} in ${Math.round(run.durationMs / 1000)}s` : `Running since ${fmt(new Date(started))}` };
}
