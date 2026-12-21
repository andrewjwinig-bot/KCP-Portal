// LIK's insurance bill as it stands — the stored policies (else the seed) with
// workers comp taken from the payroll budget's premium, split by that year's
// payroll budget on the rent roll's locked SF. ONE read for the bill-back
// route and the budget draft's Allocated LIK Policies row.
import "server-only";
import { getPayrollBudget } from "./payrollBudgetStore";
import { withRollSqft } from "./payrollBudget";
import { sqftForYear } from "./payrollFlowLoad";
import { billBackSplit, INSURANCE_BILL_SEED, type InsuranceBill } from "./insuranceBillBack";
import { getJSON } from "@/lib/storage";

export const INSURANCE_BILLBACK_PREFIX = "insurance-billbacks";

export type InsuranceBillRecord = { bill: InsuranceBill; sentAt?: string; sentBy?: string | null; invoiceCount?: number; billed?: number; allDelivered?: boolean };

export async function loadInsuranceBill(year: number) {
  const rec = (await getJSON(INSURANCE_BILLBACK_PREFIX, `${year}`, { retryOnMiss: true })) as InsuranceBillRecord | null;
  const base = rec?.bill ?? (INSURANCE_BILL_SEED.payrollYear === year ? INSURANCE_BILL_SEED : null);
  if (!base) return null;
  const [{ doc }, { sqft }] = await Promise.all([getPayrollBudget(year), sqftForYear(year)]);
  const pdoc = withRollSqft(doc, sqft);
  // Workers comp is the payroll budget's own premium — one figure, typed there.
  const bill: InsuranceBill = {
    ...base,
    policies: base.policies.map((p) => (p.kind === "workComp" && (pdoc.workCompPremium || 0) > 0 ? { ...p, amount: pdoc.workCompPremium! } : p)),
  };
  const split = billBackSplit(pdoc, bill);
  return { rec, bill, split };
}
