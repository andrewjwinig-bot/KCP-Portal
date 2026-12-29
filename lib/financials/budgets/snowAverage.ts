// SNOW IS BUDGETED AT ITS TRAILING THREE-YEAR AVERAGE (owner, 11/2026: "lets
// do snow on a trailing 3 year average and make it very clear thats how its
// calculated"). One winter is a poor guide to the next — Brookwood ran $1,655,
// $44,290 and $47,294 in three straight years — so growing last year by 3%
// either over- or under-bills tenants all year and lands the difference at
// reconciliation. The draft takes the three years before the budget year:
// the two complete years' ACTUALS and this year's REPROJECTION (actual to
// date + its budget for the months still to come), averages them MONTH BY
// MONTH so the season keeps its shape, and adds no growth. A year with no
// complete GL is left out and the average is taken over the years there are;
// with fewer than two, the line keeps the ordinary +3% rule. A typed figure
// still wins. Pure — the GL reads are in `draft.ts`.

import type { SectionRole } from "@/lib/financials/operating-statements/types";

export const SNOW_YEARS = 3;

// SNOW IS EASED INTO THE TENANTS' ESTIMATES (owner, 12/2026: "lets just say
// 50% of the 3-year avg to go into the estimates to not burden the tenants so
// much this year … well revisit for 2028 estimates if 2027 methodology worked
// or not"). The 2026 estimates carried no snow at all, so the full average was
// a big monthly jump for many tenants. The BUDGET'S snow expense stays the full
// average; only what tenants are billed monthly carries this share — the rest
// is reconciled at year-end as always. A year with no entry takes the latest
// earlier one (so 2028 stays at half until someone decides), and before any
// entry the estimate carries the full average.
export const SNOW_ESTIMATE_SHARE: Record<number, number> = { 2027: 0.5 };

/** The share of the snow line's 3-year average a tenant's monthly estimate
 *  carries in `year` (1 = all of it). */
export function snowEstimateShare(year: number): number {
  const ys = Object.keys(SNOW_ESTIMATE_SHARE).map(Number).filter((y) => y <= year).sort((a, b) => b - a);
  return ys.length ? SNOW_ESTIMATE_SHARE[ys[0]] : 1;
}

/** "the 3-year average" / "half the 3-year average" / "75% of the 3-year average". */
export function snowShareText(share: number): string {
  if (share >= 0.99) return "the 3-year average";
  if (Math.abs(share - 0.5) < 0.01) return "half the 3-year average";
  return `${Math.round(share * 100)}% of the 3-year average`;
}

export type SnowYear = {
  year: number;
  /** "actual" = a complete year's GL; "reprojection" = actual to date +
   *  budget; "reconciliation" = no GL in the portal, the year's reconciled
   *  snow cost laid on the season (`spreadAnnualSnow`). */
  from: "actual" | "reprojection" | "reconciliation";
  months: number[];
  total: number;
  /** Per GL account, where the line has several. */
  accounts?: Record<string, number[]>;
};

export type SnowAverage = {
  years: { year: number; from: SnowYear["from"]; total: number }[];
  average: number;
  months: number[];
  accounts: Record<string, number[]>;
};

/** A snow line on the expense side (never a reimbursement or revenue line). */
export function isSnowLine(role: SectionRole, label: string): boolean {
  return role !== "revenue" && role !== "reimbursement" && /snow/i.test(label);
}

const r0 = (n: number) => Math.round(n || 0);

/** The month-by-month average of the years given (at least two), or null. */
export function averageSnow(years: SnowYear[]): SnowAverage | null {
  const use = years.filter((y) => y.months.length === 12).sort((a, b) => a.year - b.year).slice(-SNOW_YEARS);
  if (use.length < 2) return null;
  const n = use.length;
  const months = Array.from({ length: 12 }, (_, i) => r0(use.reduce((a, y) => a + (y.months[i] || 0), 0) / n));
  const accts = new Set(use.flatMap((y) => Object.keys(y.accounts ?? {})));
  const accounts: Record<string, number[]> = {};
  for (const a of accts) {
    accounts[a] = Array.from({ length: 12 }, (_, i) => r0(use.reduce((s, y) => s + (y.accounts?.[a]?.[i] || 0), 0) / n));
  }
  return {
    years: use.map((y) => ({ year: y.year, from: y.from, total: r0(y.total) })),
    average: months.reduce((a, v) => a + v, 0),
    months,
    accounts,
  };
}

/** "2024 $44,290 · 2025 $47,294 · 2026 $38,000 (reproj.)" */
export function snowYearsText(s: Pick<SnowAverage, "years">): string {
  const m = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
  return s.years.map((y) => `${y.year} ${m(y.total)}${y.from === "reprojection" ? " (reproj.)" : y.from === "reconciliation" ? " (recon)" : ""}`).join(" · ");
}

/** The share a CAM line carries, read off it (`budget` ÷ `fullBudget`). */
export function lineSnowShare(l: { budget: number; fullBudget?: number }): number {
  return l.fullBudget && l.fullBudget > 0 ? l.budget / l.fullBudget : 1;
}

/** A winter with nothing to copy: Dec, Jan, Feb, Mar alike. */
const WINTER = [1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1];

/** An annual snow figure laid month by month in the shape of the months
 *  given (the other years' snow, summed); with no shape, evenly over
 *  Dec – Mar. Whole dollars that add back to the annual. Pure. */
export function spreadAnnualSnow(annual: number, shape: number[]): number[] {
  const w = shape.map((v) => Math.max(0, v || 0));
  const base = w.reduce((a, v) => a + v, 0) > 0 ? w : WINTER;
  const tot = base.reduce((a, v) => a + v, 0);
  const out = base.map((v) => Math.round((annual * v) / tot));
  const diff = Math.round(annual) - out.reduce((a, v) => a + v, 0);
  if (diff) { const i = out.indexOf(Math.max(...out)); out[i] += diff; }
  return out;
}
