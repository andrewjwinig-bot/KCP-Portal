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

export function billsFor(key: string, propertyCode: string | null | undefined, year: number): CalendarBill[] {
  for (const c of [key, propertyCode].filter(Boolean) as string[]) {
    const bills = billCalendar(c, year, taxBillsFor, premium);
    if (bills.length) return bills;
  }
  return [];
}
