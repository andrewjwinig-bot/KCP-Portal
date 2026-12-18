// DATA HEALTH (owner, 12/2026: "I feel like I'm working inefficiently
// constantly digging through the data … just fix what's broken"). One page of
// the cross-checks the portal can make on its own data — every one says, in a
// line, whether it holds, and where it doesn't, what to do and where. No email
// (owner: "I get enough emails"). Pure parts here, pinned by health.test.ts.

export type HealthStatus = "ok" | "warn" | "bad" | "unknown";

export type HealthItem = { label: string; detail?: string; href?: string };

export type HealthCheck = {
  id: string;
  title: string;
  status: HealthStatus;
  /** One line: what holds, or what is off. */
  summary: string;
  /** What to do, in words — only when something is off. */
  todo?: string;
  href: string;
  items: HealthItem[];
};

const DAY = 86_400_000;

/** Whole days since an ISO time (never negative). */
export function daysSince(iso: string | null | undefined, now: Date): number | null {
  if (!iso) return null;
  const t = Date.parse(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return Number.isFinite(t) ? Math.max(0, Math.floor((now.getTime() - t) / DAY)) : null;
}

/** A file imported on a cadence: fine inside `warnAfter` days, amber to
 *  `badAfter`, red past it or never imported. */
export function freshness(days: number | null, warnAfter: number, badAfter: number): HealthStatus {
  if (days == null) return "bad";
  return days > badAfter ? "bad" : days > warnAfter ? "warn" : "ok";
}

export const ageWords = (days: number | null): string =>
  days == null ? "never imported" : days === 0 ? "imported today" : days === 1 ? "imported yesterday" : `imported ${days} days ago`;

const RANK: Record<HealthStatus, number> = { bad: 0, warn: 1, unknown: 2, ok: 3 };

/** Worst first; ties keep their order. */
export function sortChecks(checks: HealthCheck[]): HealthCheck[] {
  return checks.map((c, i) => ({ c, i })).sort((a, b) => RANK[a.c.status] - RANK[b.c.status] || a.i - b.i).map((x) => x.c);
}

export function tally(checks: HealthCheck[]): Record<HealthStatus, number> {
  const t: Record<HealthStatus, number> = { ok: 0, warn: 0, bad: 0, unknown: 0 };
  for (const c of checks) t[c.status]++;
  return t;
}

/** A check that could not run says so — never reads as fine. */
export function failedCheck(id: string, title: string, href: string, e: unknown): HealthCheck {
  return { id, title, href, status: "unknown", summary: `Couldn't run this check — ${e instanceof Error ? e.message : String(e)}`, items: [] };
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const monthName = (m: number) => MONTHS[m - 1] ?? String(m);

/** "Feb, Mar, Jul" from month numbers. */
export const monthList = (ms: number[]) => ms.map(monthName).join(", ");
