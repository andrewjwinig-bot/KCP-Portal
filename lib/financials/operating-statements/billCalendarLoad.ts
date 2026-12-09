// The calendar's sources, for a statement key — server and client safe (pure
// data). Tax bills from the assessed taxes, the premium from the bound
// insurance allocation for the policy year renewing that November.
import { taxBillsFor } from "@/lib/financials/budgets/assessedTaxes";
import { INSURANCE_PREMIUMS } from "@/lib/financials/budgets/insuranceRenewal";
import { billCalendar, type CalendarBill } from "./prepaidCheck";

const premium = (code: string, year: number): number | null => {
  const p = INSURANCE_PREMIUMS[year]?.[code];
  return p ? p.gl + p.excess + p.property + p.terrorism : null;
};

/**
 * TAXES PAID BY THE LENDER OUT OF ESCROW (owner, 12/9/26: "we sent them to
 * liberty bank who is our lender … to pay them"). The 2026 Bensalem county /
 * township and school bills for these properties are filed under "Sent to
 * Liberty" (Data\Shared\Real Estate Tax\2026\2026 RE Taxes LIK\2026
 * Bensalem County Taxes): Liberty pays them from the escrow the loan
 * collects, so no payment ever posts to the property's own prepaid or AP.
 * The calendar has nothing to look for there. Insurance is still checked.
 */
export const TAXES_PAID_FROM_ESCROW = new Set([
  "0900", "PIIICO", "CONDO", "3610A", "2300", "3610", "3620", "3640",
  "4050", "4060", "4070", "4080", "40A0", "40B0", "40C0", "PJV3", "PNIPLX",
]);

export function billsFor(key: string, propertyCode: string | null | undefined, year: number): CalendarBill[] {
  for (const c of [key, propertyCode].filter(Boolean) as string[]) {
    const bills = billCalendar(c, year, taxBillsFor, premium);
    if (bills.length) {
      const escrowed = [key, propertyCode].some((x) => x && TAXES_PAID_FROM_ESCROW.has(x));
      return escrowed ? bills.filter((b) => b.kind !== "ret") : bills;
    }
  }
  return [];
}
