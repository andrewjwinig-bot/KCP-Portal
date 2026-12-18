// THE SHARED LEASING & MAINTENANCE OFFICE IN EACH PROPERTY'S BUDGET (owner,
// 12/2026: "doesnt this get billed back in the 2000 allocation invoices so it
// could be part of the other G&A non recoverable?"). It is: each month's
// Allocated Expense invoice bills every property its share on Other G&A
// (8990-8501). So the budget prices that share the same way, month by month —
// 2010's budgeted Office Rental (suite 4080-400's rent + its electric) × each
// shared space's SF ÷ the office's SF × the property's allocation % for the
// space's group (9301 / 9302 / 9303, `ALLOC_PCT`) — and takes the shared
// office the basis year billed OUT of the +3% growth, so November's
// January – September catch-up is never budgeted again.
// Pure; pinned by `sharedOfficeBudget.test.ts`.

import { ALLOC_PCT } from "@/lib/properties/data";
import { sharedOfficeAmounts } from "@/lib/allocated-invoicer/sharedOffice";

export const SHARED_OFFICE_GL = "8990-8501";

/** A property's share of one month's Office Rental. */
export function propertySharedOffice(code: string, officeRental: number, officeSqft: number): number {
  const pct = ALLOC_PCT[String(code).toUpperCase()];
  if (!pct) return 0;
  let s = 0;
  for (const a of sharedOfficeAmounts(officeRental, officeSqft)) s += a.amount * (pct[a.suffix] ?? 0);
  return Math.round(s * 100) / 100;
}

/** Twelve months of a property's share. */
export function sharedOfficeMonths(code: string, rental: number[], officeSqft: number): number[] {
  return rental.map((v) => propertySharedOffice(code, v || 0, officeSqft));
}

/** The 2027 months for the Other G&A row: the row's own months with the basis
 *  year's billed shared office (grown, as the row was) taken out of the months
 *  it was in, then this year's share added. Never below this year's share. */
export function withSharedOffice(row: number[], billedBasis: number[] | null, growth: number, share: number[]): number[] {
  return row.map((v, i) => {
    const out = (billedBasis?.[i] ?? 0) * growth;
    return Math.round(Math.max(0, (v || 0) - out) + (share[i] || 0));
  });
}
