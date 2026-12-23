// BENSALEM BUSINESS PRIVILEGE TAX — CALCULATED, NOT GROWN (owner, 12/2026:
// "Calculate Business Taxes", as the 2026 JV III / NI LLC workbooks do on
// their Allocated Expenses tab). 2.25 mills on gross receipts (the budget's
// TOTAL REVENUES — rents plus reimbursements), paid ONCE, in April:
//
//   April = last year's tax (rate × last year's revenue, the reprojection)
//         − the estimate already paid on it last April
//         + this year's estimate (rate × this budget's revenue)
//
// Last April's estimate was rate × last year's BUDGETED revenue (the 2026
// workbooks' own figure). Pure; pinned by `businessTax.test.ts`.

import type { PropertyBudget } from "./types";

export const BPT_RATE = 0.00225;
/** Bensalem properties outside the business parks that pay it too: Brookwood
 *  Shopping Center (owner, 12/2026: "fix the calculation it should be more
 *  accurate"). The parks are every NI LLC / JV III building. */
export const BPT_EXTRA_PROPERTIES = new Set(["2300"]);
export const BPT_GL = "8210-8501";
/** April. */
export const BPT_MONTH = 3;

/** A revenue account: rents and other income (4xxx) or interest (9190). */
export const isRevenueGl = (gl: string | null | undefined) => !!gl && /^(4\d{3}|9190)-/.test(gl);

/** A budget of record's TOTAL REVENUES — its revenue and reimbursement lines. */
export function budgetRevenue(b: PropertyBudget | null | undefined): number | null {
  if (!b) return null;
  let tot = 0, hit = false;
  for (const sec of b.sections) for (const l of sec.lines) {
    if (l.isSubtotal || !isRevenueGl(l.glAccount)) continue;
    hit = true;
    tot += Number(l.total) || 0;
  }
  return hit ? tot : null;
}

export type BusinessTax = {
  rate: number;
  /** Last year's revenue (the reprojection) and the tax on it. */
  priorRevenue: number; priorTax: number;
  /** The estimate paid last April (rate × last year's budgeted revenue). */
  estimatePaid: number;
  /** This budget's revenue and this year's estimate. */
  revenue: number; estimate: number;
  /** The April payment. */
  payment: number;
};

export function businessTax(priorRevenue: number, priorBudgetRevenue: number, revenue: number, rate = BPT_RATE): BusinessTax {
  const priorTax = priorRevenue * rate, estimatePaid = priorBudgetRevenue * rate, estimate = revenue * rate;
  return { rate, priorRevenue, priorTax, estimatePaid, revenue, estimate, payment: Math.round(priorTax - estimatePaid + estimate) };
}
