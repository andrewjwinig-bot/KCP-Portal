// THE OFFICE LINES YOUR 2026 WORKBOOKS SET AT "2025 BUSINESS PLAN GROWN 3%"
// ARE BUDGETED THE SAME WAY IN 2027: last year's BUDGETED months +3%, never
// the reprojection (owner, 12/2026: "i spent a lot of time building accurate
// budget calculations last year so dont break them"). The budget of record
// carries each line's months — Water & Sewer meter by meter, Trash with its
// recycling bumps, Security at the patrol contract — so +3% month by month
// keeps that build-up. Pure; pinned by `priorBudgetBasis.test.ts`.

import type { PropertyBudget } from "./types";

/** The GL accounts budgeted this way at the office buildings. */
export const PRIOR_BUDGET_ACCOUNTS: Record<string, string> = {
  "6130-8502": "Water & Sewer",
  "6270-8502": "Trash Removal",
  "6350-8502": "Security",
  "8190-8501": "Bank Fees",
  "8310-8501": "Legal & Accounting",
  "8990-8501": "Other G&A Expense",
  "8990-9800": "Other G&A — allocated from LIK",
};

export const PRIOR_BUDGET_GROWTH = 1.03;

/** Last year's budgeted months for a GL account (every line on it, summed),
 *  or null when the budget of record does not carry it. */
export function priorMonthsForGl(prior: PropertyBudget | null | undefined, gl: string): number[] | null {
  if (!prior) return null;
  const out = new Array(12).fill(0);
  let hit = false;
  for (const sec of prior.sections) for (const l of sec.lines) {
    if (l.isSubtotal || l.glAccount !== gl) continue;
    hit = true;
    l.months.forEach((v, i) => { out[i] += Number(v) || 0; });
  }
  return hit ? out : null;
}

/** This year's months: last year's budget +3%, to the dollar. */
export function grownPrior(months: number[]): number[] {
  return months.map((v) => Math.round((v || 0) * PRIOR_BUDGET_GROWTH));
}
