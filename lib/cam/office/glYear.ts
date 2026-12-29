// AN OFFICE RECON YEAR'S EXPENSES OFF THE GL (owner, 12/17/26: "go ahead with
// the office GL expenses for 2026"). Up to 2025 every office building's
// operating-expense pool was keyed from its workbook (baseYearExpenses.ts); a
// year with no keyed figures reads them from the imported GL instead — each
// schedule line's account summed for the year, and the real estate taxes —
// and the 95% gross-up versions ("-95": Management Fee and Cleaning, the
// variable lines) as the actual × 95% ÷ the year's AVERAGE OCCUPANCY, the
// workbooks' own rule (one factor per building-year for both lines; 40C0,
// single-tenant, is never grossed). The Final Expense Summary's FINALs still
// win over the GL; the year's figures stay draft until December is posted.
//
// Pure: the loader (glYearLoad.ts) supplies the GL and the occupancy.

import type { OfficeExpensePool } from "./types";

/** Buildings whose workbook never grossed up (the factor was 1 every year). */
export const NO_GROSS_UP = new Set(["40C0"]);

/** 95% ÷ the year's average occupancy (0–1), to three places — the factor the
 *  workbooks' "-95" lines carry. Null with no occupancy to read. */
export function grossUpFactor(code: string, monthlyOccupancy: number[]): number | null {
  if (NO_GROSS_UP.has(code)) return 1;
  const xs = monthlyOccupancy.filter((x) => Number.isFinite(x) && x > 0);
  if (!xs.length) return null;
  const avg = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.round((0.95 / avg) * 1000) / 1000;
}

/** The GL accounts behind one schedule line. The workbooks kept sweeping
 *  (6330) and lot repairs (6360) on ONE "Parking Lot Maint." line, under
 *  whichever account the building used. The accountant is moving sweeping to
 *  6330 (12/2026), and a schedule naming only 6360 would stop recovering it. */
export function scheduleAccounts(account: string, schedule: string[]): string[] {
  const m = /^(6330|6360)-(\d{4})$/.exec(account);
  if (!m) return [account];
  const twin = `${m[1] === "6330" ? "6360" : "6330"}-${m[2]}`;
  return schedule.includes(twin) ? [account] : [account, twin];
}

export type GlYearSource = {
  year: number;
  /** account → the year's GL total, for every schedule line and RET. */
  byAccount: Record<string, number>;
  /** Through which month the GL reaches (12 = a full year). */
  through: number;
  factor: number | null;
  avgOccupancy: number | null;
  /** The snow account by month — for a lease that starts billing it direct
   *  part-way through the year (snowDirect.ts). */
  snowMonths?: number[];
};

/** The pool with `year` filled from the GL — only accounts the pool keyed no
 *  figure for that year, so a keyed year is never overwritten. */
export function poolWithGlYear(pool: OfficeExpensePool, src: GlYearSource, opts: { replace?: boolean } = {}): OfficeExpensePool {
  const y = String(src.year);
  const values: OfficeExpensePool["values"] = { ...pool.values };
  const set = (acct: string, v: number) => {
    // `replace` (the back-test): the GL over a keyed year, to compare them.
    if (!opts.replace && values[acct]?.[y] != null) return;
    values[acct] = { ...(values[acct] ?? {}), [y]: v };
  };
  for (const l of pool.opexLines) {
    const v = src.byAccount[l.glAccount];
    if (v == null) continue;
    set(l.glAccount, v);
    if (l.grossUpAccount) set(l.grossUpAccount, src.factor != null ? Math.round(v * src.factor) : v);
  }
  const ret = src.byAccount[pool.retAccount];
  if (ret != null) set(pool.retAccount, ret);
  return { ...pool, values, ...(src.snowMonths ? { snowMonths: { year: src.year, nets: src.snowMonths } } : {}) };
}

/** True when the pool keyed nothing for `year` (a year the GL should fill). */
export function needsGlYear(pool: OfficeExpensePool, year: number): boolean {
  const y = String(year);
  return !pool.opexLines.some((l) => pool.values[l.glAccount]?.[y] != null);
}
