// The scheduled jobs the portal runs (vercel.json `crons`), and when each was
// due last. Pure — the watchdog (`watch.ts`) judges each job's last recorded
// run against `previousFire`. `jobs.test.ts` keeps this list equal to
// vercel.json, so a job added there cannot go unwatched.

export type Job = {
  /** The route Vercel calls. */
  path: string;
  /** Short name the run record is kept under (`job-runs/<id>`). */
  id: string;
  /** What it does, in a few words. */
  label: string;
  /** The cron expression, UTC, exactly as vercel.json has it. */
  schedule: string;
  /** The route's maxDuration — a run started longer ago than this and never
   *  finished was cut off. */
  maxSeconds: number;
};

export const JOBS: Job[] = [
  { path: "/api/commissions/avidbill-quarter", id: "commissions-quarter", label: "Commissions to AvidXchange", schedule: "0 13 * * *", maxSeconds: 300 },
  { path: "/api/cron/weekly-tasks", id: "weekly-tasks", label: "Monday task email", schedule: "0 13 * * 1", maxSeconds: 300 },
  { path: "/api/cron/moveout-closeouts", id: "moveout-closeouts", label: "Move-out close-outs", schedule: "0 12 * * *", maxSeconds: 300 },
  { path: "/api/cron/allocated-send", id: "allocated-send", label: "Allocated Expenses to AvidXchange", schedule: "30 12 * * *", maxSeconds: 300 },
  { path: "/api/cron/cash-position", id: "cash-position", label: "Monday cash position", schedule: "0 20 * * 1", maxSeconds: 60 },
  { path: "/api/cron/quarterly-cam", id: "quarterly-cam", label: "Wawa quarterly CAM", schedule: "45 12 * * *", maxSeconds: 300 },
  { path: "/api/cron/payroll-funding", id: "payroll-funding", label: "Payroll funding check", schedule: "10 13 * * 1-5", maxSeconds: 60 },
  { path: "/api/cron/advances", id: "advances", label: "Advance reminders", schedule: "20 13 * * 1-5", maxSeconds: 60 },
  { path: "/api/cron/not-posted", id: "not-posted", label: "Not-posted digest", schedule: "15 13 * * *", maxSeconds: 60 },
  { path: "/api/cron/credit-summary", id: "credit-summary", label: "Credit summary", schedule: "30 13 * * *", maxSeconds: 60 },
  { path: "/api/cron/tenant-notices", id: "tenant-notices", label: "Tenant notices", schedule: "45 12-23 * * *", maxSeconds: 300 },
  { path: "/api/cron/uo", id: "uo", label: "Philadelphia U&O", schedule: "0 14 * * *", maxSeconds: 300 },
  { path: "/api/cron/backup", id: "backup", label: "Nightly backup", schedule: "7 5-10 * * *", maxSeconds: 300 },
];

export const jobByPath = (path: string) => JOBS.find((j) => j.path === path) ?? null;
export const jobById = (id: string) => JOBS.find((j) => j.id === id) ?? null;

/** One cron field → the set of values it allows (*, n, a-b, lists, steps). */
function field(spec: string, min: number, max: number): Set<number> {
  const out = new Set<number>();
  for (const part of spec.split(",")) {
    const [range, stepStr] = part.split("/");
    const step = stepStr ? Math.max(1, Number(stepStr)) : 1;
    let lo = min, hi = max;
    if (range !== "*") {
      const [a, b] = range.split("-").map(Number);
      lo = a; hi = b ?? (stepStr ? max : a);
    }
    for (let v = lo; v <= hi; v += step) out.add(v);
  }
  return out;
}

type Parsed = { min: Set<number>; hour: Set<number>; dom: Set<number>; mon: Set<number>; dow: Set<number>; domAny: boolean; dowAny: boolean };
function parse(schedule: string): Parsed {
  const [mi, h, dom, mon, dow] = schedule.trim().split(/\s+/);
  const dows = field(dow, 0, 7);
  if (dows.has(7)) dows.add(0);
  return { min: field(mi, 0, 59), hour: field(h, 0, 23), dom: field(dom, 1, 31), mon: field(mon, 1, 12), dow: dows, domAny: dom === "*", dowAny: dow === "*" };
}

/** Does the schedule fire at this minute (UTC)? Standard cron: when both
 *  day-of-month and day-of-week are restricted, either one matches. */
export function cronMatches(schedule: string, at: Date): boolean {
  const p = parse(schedule);
  if (!p.min.has(at.getUTCMinutes()) || !p.hour.has(at.getUTCHours()) || !p.mon.has(at.getUTCMonth() + 1)) return false;
  const d = p.dom.has(at.getUTCDate()), w = p.dow.has(at.getUTCDay());
  if (p.domAny && p.dowAny) return true;
  if (p.domAny) return w;
  if (p.dowAny) return d;
  return d || w;
}

/** The last time the schedule fired at or before `before` (UTC), looking back
 *  up to 8 days; null when it never fires in that window. */
export function previousFire(schedule: string, before: Date): Date | null {
  const t = new Date(before);
  t.setUTCSeconds(0, 0);
  for (let i = 0; i < 8 * 24 * 60; i++) {
    if (cronMatches(schedule, t)) return new Date(t);
    t.setUTCMinutes(t.getUTCMinutes() - 1);
  }
  return null;
}
