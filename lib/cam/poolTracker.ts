// THE CAM POOL TRACKER (owner, 12/17/26: "build the CAM checks" — checked all
// year, so January is a confirmation, not a scramble). Each reconciled
// building's recoverable pool month by month, off the statement's own
// reimbursable-expense lines (the reprojection — actual to date, budget after):
//   - the pool against the budget the tenants' estimates were built on, so an
//     estimate running short shows mid-year, not at reconciliation;
//   - the lines a JOURNAL ENTRY books, checked against their OWN schedule,
//     never an invoice: the management fee against its rate on revenue, the
//     condo fee against the condo budget, insurance and taxes against the
//     prepaid schedule (prepaids page);
//   - the flags already raised on a recoverable line (miscoded, capital on a
//     repair line, paid twice, a monthly bill missing, a payroll not posted).
// Pure: the loader (poolTrackerLoad.ts) supplies the inputs.

import type { Reprojection } from "@/lib/financials/reprojections/compute";

export type PoolLine = {
  label: string;
  ytdActual: number;
  ytdBudget: number;
  /** Full year: actual to date + budget for the rest. */
  projected: number;
  budget: number;
  /** projected − budget (positive = the pool costs more than budgeted). */
  diff: number;
};

export type PoolCheck = {
  /** What it checks, in words: "Management fee", "Condo fee", "Insurance". */
  what: string;
  ok: boolean;
  /** One line either way. */
  detail: string;
  amount?: number;
};

export type PoolIssue = { line: string; kind: string; why: string; amount: number; tier: "fix" | "look"; month: string | null };

export type PoolBuilding = {
  code: string;
  name: string;
  kind: "office" | "retail";
  through: number;
  pool: { ytdActual: number; ytdBudget: number; projected: number; budget: number; diff: number; pct: number | null };
  recoveries: { ytdBilled: number; ytdBudget: number; budget: number };
  lines: PoolLine[];
  checks: PoolCheck[];
  issues: PoolIssue[];
  /** Short status in words. */
  status: "on-track" | "watch" | "check" | "no-gl";
};

const sum = (xs: number[], n = xs.length) => xs.slice(0, n).reduce((a, b) => a + (b || 0), 0);
const r0 = (n: number) => Math.round(n);

/** The pool off a reprojection: every reimbursable-expense line. */
export function poolOf(rp: Reprojection): { lines: PoolLine[]; through: number; recoveries: PoolBuilding["recoveries"] } {
  const through = rp.actualThroughMonth;
  const lines: PoolLine[] = [];
  for (const s of rp.sections) {
    if (s.role !== "reimbursable-expense") continue;
    for (const l of s.lines) {
      const projected = r0(l.reprojTotal), budget = r0(l.budgetTotal);
      if (!projected && !budget) continue;
      lines.push({ label: l.label, ytdActual: r0(sum(l.actual, through)), ytdBudget: r0(sum(l.budget, through)), projected, budget, diff: projected - budget });
    }
  }
  let ytdBilled = 0, ytdBudget = 0, budget = 0;
  for (const s of rp.sections) {
    if (s.role !== "reimbursement") continue;
    for (const l of s.lines) { ytdBilled += sum(l.actual, through); ytdBudget += sum(l.budget, through); budget += l.budgetTotal; }
  }
  return { lines, through, recoveries: { ytdBilled: r0(ytdBilled), ytdBudget: r0(ytdBudget), budget: r0(budget) } };
}

/** THE MANAGEMENT FEE IS A RATE ON REVENUE: each posted month's fee against
 *  the year's own rate (fee ÷ revenue year to date). A month $100+ off the rate
 *  is a fee booked on the wrong base, or a month missed and caught up. */
export function feeCheck(rp: Reprojection): PoolCheck | null {
  const n = rp.actualThroughMonth;
  if (!n) return null;
  let fee: number[] | null = null;
  for (const s of rp.sections) {
    if (s.role !== "reimbursable-expense" && s.role !== "non-reimbursable-expense") continue;
    for (const l of s.lines) if (/(manage(?:ment)?\s*fees?|mgmt\s*fees?)/i.test(l.label)) {
      fee = fee ? fee.map((v, i) => v + (l.actual[i] || 0)) : [...l.actual];
    }
  }
  if (!fee) return null;
  const rev = rp.rollups.totalRevenues.actual;
  const totFee = sum(fee, n), totRev = sum(rev, n);
  if (totRev <= 0 || totFee <= 0) return { what: "Management fee", ok: totFee > 0, detail: totFee > 0 ? "No revenue to judge it on" : "Nothing booked this year" };
  const rate = totFee / totRev;
  const off: { m: number; by: number }[] = [];
  for (let i = 0; i < n; i++) {
    const want = rev[i] * rate, by = (fee[i] || 0) - want;
    if (Math.abs(by) >= 100 && Math.abs(by) > Math.abs(want) * 0.15) off.push({ m: i, by });
  }
  const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return {
    what: "Management fee",
    ok: !off.length,
    detail: off.length
      ? `${(rate * 100).toFixed(2)}% of revenue for the year, but ${off.map((o) => `${M[o.m]} ${o.by > 0 ? "+" : "-"}$${r0(Math.abs(o.by)).toLocaleString("en-US")}`).join(", ")}`
      : `${(rate * 100).toFixed(2)}% of revenue every month`,
    amount: off.reduce((a, o) => a + Math.abs(o.by), 0),
  };
}

/** THE CONDO FEE is the condo budget's quarterly fee, billed a third a month. */
export function condoCheck(rp: Reprojection, quarterly: number | null): PoolCheck | null {
  if (quarterly == null) return null;
  const n = rp.actualThroughMonth;
  let actual = 0, found = false;
  for (const s of rp.sections) for (const l of s.lines) if (/condo/i.test(l.label) && s.role !== "reimbursement") { actual += sum(l.actual, n); found = true; }
  if (!found) return null;
  const want = (quarterly / 3) * n, by = actual - want;
  return {
    what: "Condo fee",
    ok: Math.abs(by) < 50,
    detail: Math.abs(by) < 50
      ? `$${r0(want).toLocaleString("en-US")} through month ${n} — the condo budget's fee`
      : `Booked $${r0(actual).toLocaleString("en-US")}, the condo budget's fee is $${r0(want).toLocaleString("en-US")} through month ${n} (${by > 0 ? "+" : "-"}$${r0(Math.abs(by)).toLocaleString("en-US")})`,
    amount: Math.abs(by),
  };
}

/** Pool over budget by this share AND these dollars reads "watch". */
export const WATCH_PCT = 0.05, WATCH_DOLLARS = 2_500;

export function judgePool(b: Omit<PoolBuilding, "status">): PoolBuilding["status"] {
  if (!b.through) return "no-gl";
  if (b.checks.some((c) => !c.ok) || b.issues.some((i) => i.tier === "fix")) return "check";
  if (b.pool.diff > WATCH_DOLLARS && (b.pool.pct ?? 0) > WATCH_PCT) return "watch";
  return "on-track";
}

export function poolTotals(lines: PoolLine[]): PoolBuilding["pool"] {
  const t = lines.reduce((a, l) => ({ ytdActual: a.ytdActual + l.ytdActual, ytdBudget: a.ytdBudget + l.ytdBudget, projected: a.projected + l.projected, budget: a.budget + l.budget }), { ytdActual: 0, ytdBudget: 0, projected: 0, budget: 0 });
  const diff = t.projected - t.budget;
  return { ...t, diff, pct: t.budget ? diff / t.budget : null };
}
