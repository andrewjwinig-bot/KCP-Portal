// THE JV III CONDO'S 2026 OPERATING BUDGET, as its budget of record (owner,
// 12/2026: "we need to preseed the condo budget" — the 2027 draft was blank).
// From "2026 Condo Operating Budget w qtr assessment.xlsx", its Monthly Cash
// Flows sheet (the whole Neshaminy III Condominium Association), each line on
// the GL account its 3610A sheet imports to Skyline. Laid under the stored
// budgets (`listBudgets`) only while none carries the condo for 2026, so the
// statement's Budget column, the reprojection (actual to date + this budget
// for the rest) and the 2027 draft's basis all read it.

import type { BudgetLine, BudgetWorkbook } from "./types";

export const CONDO_BUDGET_PROPERTY = "PIIICO";
export const CONDO_BUDGET_2026_ID = "condo-2026";

const z = (): number[] => new Array(12).fill(0);
const flat = (n: number) => new Array(12).fill(n);
const at = (pairs: [number, number][]) => { const m = z(); for (const [i, v] of pairs) m[i - 1] = v; return m; };
const quarters = (n: number) => at([[1, n], [4, n], [7, n], [10, n]]);

const line = (glAccount: string, label: string, months: number[], notes: string | null = null): BudgetLine => ({
  glAccount, subCategory: null, label, months: months.map((v) => Math.round(v * 100) / 100),
  total: Math.round(months.reduce((a, b) => a + b, 0) * 100) / 100,
  totalPsf: null, input: null, notes, isSubtotal: false,
});

const EXPENSES: BudgetLine[] = [
  line("6130-8502", "Water & Sewer", [220, 220, 220, 2200, 2200, 2200, 2500, 2500, 2200, 2200, 220, 220], "Flat from 2025"),
  line("6220-8502", "Building Maintenance", flat(1.03 * 619), "Maintenance Labor — 2025 Business Plan grown 3%"),
  line("6270-8502", "Trash Removal", flat(2710), "Flat from 2025"),
  line("6350-8502", "Security", flat(1.03 * 2083), "2025 Business Plan grown 3%"),
  line("6360-8502", "Parking Lot Maintenance", at([[3, 20000], [9, 20000]]), "From the capital reserve"),
  line("6370-8502", "Snow Removal", [9750, 9750, 9750, 0, 0, 0, 0, 0, 0, 0, 1000, 9750], "Flat from 2025"),
  line("6380-8502", "Landscaping", [0, 0, 3814.8, 6874.8, 2374, 3814.8, 6874.8, 3814.8, 3814.8, 6874.8, 3814.8, 0], "2025 Business Plan grown 2%"),
  line("6410-8502", "Real Estate Taxes", at([[3, 1054.58], [8, 3790.44]]), "March: county taxes; August: school taxes"),
  line("6510-8502", "Insurance", at([[11, 3000]]), "Liability — flat from 2025"),
  line("6610-8502", "Management Fee", quarters(1667.79), "3% of the assessments"),
  line("8310-8501", "Legal & Accounting", at([[4, 1442]]), "2025 Business Plan grown 2%"),
];
const REVENUE: BudgetLine[] = [
  line("4970-8502", "Condo Expense Reimbursement", quarters(55593), "Quarterly assessments — 3610 $12,354; 3620 / 3630 / 3640 $14,413 each"),
];

const sumMonths = (ls: BudgetLine[]) => ls.reduce((a, l) => a.map((v, i) => v + l.months[i]), z());

export function condoBudget2026(): BudgetWorkbook {
  const rev = sumMonths(REVENUE), exp = sumMonths(EXPENSES);
  const noi = rev.map((v, i) => Math.round((v - exp[i]) * 100) / 100);
  const tot = (m: number[]) => Math.round(m.reduce((a, b) => a + b, 0) * 100) / 100;
  return {
    id: CONDO_BUDGET_2026_ID,
    label: "Neshaminy III Condo 2026 Operating Budget",
    kind: "imported",
    category: "Other",
    year: 2026,
    uploadedAt: "2026-12-17T00:00:00Z",
    uploadedBy: "2026 Condo Operating Budget workbook",
    status: "final",
    properties: [{
      propertyCode: CONDO_BUDGET_PROPERTY,
      propertyName: "Neshaminy III Condo Assoc",
      rentableSqft: 192_356,
      occupancyPct: flat(100),
      occupancySqft: flat(192_356),
      sections: [
        { name: "Reimbursements", lines: REVENUE },
        { name: "Reimbursable Expenses", lines: EXPENSES },
      ],
      rollups: [
        { name: "Total Revenues", months: rev, total: tot(rev) },
        { name: "Total Operating Expenses", months: exp, total: tot(exp) },
        { name: "Net Operating Income", months: noi, total: tot(noi) },
      ],
      skylineImport: [],
      skylineImportTotal: 0,
    }],
  };
}

/** The stored budgets with the condo's 2026 laid under them — only while no
 *  stored workbook carries the condo for 2026. */
export function withCondoBudget2026(all: BudgetWorkbook[]): BudgetWorkbook[] {
  const has = all.some((w) => w.year === 2026 && w.properties.some((p) => String(p.propertyCode).toUpperCase() === CONDO_BUDGET_PROPERTY));
  return has ? all : [...all, condoBudget2026()];
}

/** THE 2027 CONDO DRAFT'S STARTING FIGURES (owner, 12/17/26: "plug in fixed
 *  2027 figures"): each 2026 budget line grown 3%, month by month, whole
 *  dollars — seeded on the condo's draft (`SEEDED_LINE_OVERRIDES`) under the
 *  line's key AND its whole-line override, so Greg types over them and ↺ hands
 *  a line back to the GL. Real estate taxes stay the parcel's computed bill and
 *  the management fee stays 3% of the assessments. */
const DRAFT_LINE: Record<string, [section: string, label: string]> = {
  "6130-8502": ["Reimbursable Expenses", "Water & Sewer"],
  "6220-8502": ["Reimbursable Expenses", "Building Maintenance"],
  "6270-8502": ["Reimbursable Expenses", "Trash Removal"],
  "6350-8502": ["Reimbursable Expenses", "Security"],
  "6360-8502": ["Reimbursable Expenses", "Parking Lot Maintenance"],
  "6370-8502": ["Reimbursable Expenses", "Snow Removal"],
  "6380-8502": ["Reimbursable Expenses", "Landscaping"],
  "6510-8502": ["Reimbursable Expenses", "Insurance"],
  "8310-8501": ["Non-Reimbursable Expenses", "General & Administrative"],
};

export function condoDraftSeeds2027(): Record<string, { months: number[]; by: string }> {
  const out: Record<string, { months: number[]; by: string }> = {};
  for (const l of EXPENSES) {
    const at = l.glAccount ? DRAFT_LINE[l.glAccount] : undefined;
    if (!at) continue;
    // FLAT on 2026 (owner, 12/18/26: "keep the 2027 condo budget flat from 2026").
    const months = l.months.map((v) => Math.round(v));
    const entry = { months, by: `2026 condo budget, held flat (${l.label}${l.notes ? ` — 2026: ${l.notes}` : ""})` };
    const key = `${at[0]}::${at[1]}`;
    out[key] = entry;
    out[`${key}#@line`] = entry;
  }
  return out;
}
