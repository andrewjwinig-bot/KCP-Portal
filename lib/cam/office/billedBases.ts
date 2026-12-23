// THE BASE YEARS AS BILLED. A few base-year columns in the expense history
// (`baseYearExpenses.ts`) were budgets, not the books. The owner had them
// corrected from the year-end trial balances on 12/22/26, "for 2026 on": the
// 2026 reconciliation, the budget's estimates and every later year read the
// books, while the reconciliations already SENT keep the figures they were
// billed on. (Building 8's 2022 is not here — it over-billed two tenants, so
// its correction reaches 2025 as well.)
//
// Lay these over the pool for a recon year up to BILLED_THROUGH; never read
// them for a later one. Pinned by `billedBases.test.ts`.

import type { OfficeExpensePool } from "./types";

/** The last reconciliation billed on the old base columns. */
export const BILLED_THROUGH = 2025;

/** property → base year → account → the figure the sent statements used. */
export const BILLED_BASES: Record<string, Record<string, Record<string, number>>> = {
  "4060": {
    "2022": { "6130-8502": 13122, "6220-8502": 158840, "6030-8502": 22467, "6270-8502": 18000, "6360-8502": 58800, "6350-8502": 22214, "6370-8502": 39052, "6380-8502": 30838, "6510-8502": 50400, "6610-8502": 96593, "6250-8502": 151037, "6610-8502-95": 103189, "6250-8502-95": 161350 },
    "2023": { "6030-8502": 22467, "6370-8502": 13830 },
  },
  "4080": {
    "2023": { "6130-8502": 17131, "6220-8502": 176450, "6030-8502": 26628, "6270-8502": 16200, "6360-8502": 96000, "6350-8502": 26024, "6370-8502": 43756, "6380-8502": 44729, "6510-8502": 58620, "6610-8502": 64797, "6250-8502": 128485, "6610-8502-95": 104440, "6250-8502-95": 207092 },
  },
  "40A0": {
    "2023": { "6130-8502": 1847, "6220-8502": 18755, "6030-8502": 2393, "6270-8502": 15660, "6360-8502": 8600, "6350-8502": 2362, "6370-8502": 10000, "6380-8502": 4276, "6510-8502": 8280, "6610-8502": 18463, "6250-8502": 24960, "6610-8502-95": 17637, "6250-8502-95": 23843 },
  },
};

/** The pool a reconciliation year is run on: the books, except a year already
 *  billed, which keeps the base columns it went out with. */
export function poolForYear(pool: OfficeExpensePool, year: number): OfficeExpensePool {
  const billed = year <= BILLED_THROUGH ? BILLED_BASES[pool.propertyCode] : undefined;
  if (!billed) return pool;
  const values = { ...pool.values };
  for (const [baseYear, accounts] of Object.entries(billed)) {
    for (const [account, v] of Object.entries(accounts)) values[account] = { ...values[account], [baseYear]: v };
  }
  return { ...pool, values };
}
