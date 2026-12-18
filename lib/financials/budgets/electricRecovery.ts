// OFFICE ELECTRIC REIMBURSEMENT IS THE ELECTRIC BILL × OCCUPANCY (the 2026 JV
// III / NI LLC workbooks: 4710-8502 = the month's Electric expense × that
// month's occupancy % — "Set to occupancy"). The building pays the whole
// electric bill; its tenants pay it back for the space they occupy. So the
// line is a formula on the draft's own figures, month by month, and moves with
// both the bill and the leasing calls — never last year's recovery +3%.
// Pure; pinned by `electricRecovery.test.ts`.

import type { RentRow } from "./leaseRevenue";

/** Occupancy % by month: occupied SF ÷ all SF, a suite occupied in a month it
 *  pays rent (the draft's own rule). */
export function occupancyByMonth(rows: RentRow[]): number[] {
  const suites = new Map<string, { sqft: number; months: number[] }>();
  for (const r of rows) {
    if (!(r.sqft > 0) || r.rentOnly) continue;
    const k = String(r.unitRef).trim().toUpperCase();
    const hit = suites.get(k);
    if (!hit) suites.set(k, { sqft: r.sqft, months: r.months.slice() });
    else hit.months = hit.months.map((v, i) => v + (r.months[i] || 0));
  }
  const all = [...suites.values()];
  const total = all.reduce((a, s) => a + s.sqft, 0);
  return Array.from({ length: 12 }, (_, i) => (total > 0 ? all.reduce((a, s) => a + ((s.months[i] || 0) > 0.5 ? s.sqft : 0), 0) / total : 0));
}

/** The reimbursement, by month: the electric expense × occupancy. */
export function electricRecoveryMonths(expense: number[], occupancy: number[]): number[] {
  return Array.from({ length: 12 }, (_, i) => Math.round((expense[i] || 0) * (occupancy[i] || 0)));
}

/** The expense line it reads (6120-8502) and the reimbursement it sets (4710-8502). */
export const isElectricLine = (label: string) => /^\s*electric\s*$/i.test(label);
