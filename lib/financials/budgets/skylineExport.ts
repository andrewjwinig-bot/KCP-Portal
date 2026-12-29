// The Skyline Budget Import for a property — laid out as the team's budget
// workbooks lay it out (`skylineImportSheet.ts`): the SHADED BOX (Account and
// the twelve months) is what Skyline reads; the line names, the row Total, the
// budget's own figure for each account and a Check sit outside it, so the file
// can be checked against the budget before it is imported (owner, 12/2026).
//
// The box is a MACHINE IMPORT: GL per row, revenue negative, values not
// formulas — never re-theme it. The check reads the budget's SECTIONS (the
// lines the budget pages show), independently of the import rows, and the
// Total row under the box ties to −1 × Cash Flow After Debt Service.

import type { PropertyBudget, BudgetWorkbook, BudgetLine } from "./types";
import { buildSkylineImportWorkbook, type SkylineImportRow, type SkylineImportSheet } from "./skylineImportSheet";

/** Revenue and Reimbursements are credits; "Reimbursable EXPENSES" is not —
 *  a bare /reimburs/ test read it as income and flipped its sign. */
export const isIncomeSection = (name: string) => /reven/i.test(name) || (/reimburs/i.test(name) && !/expens/i.test(name));

/** Each GL account's annual figure as the budget's own lines carry it, in
 *  Skyline's sign (revenue and reimbursements negative). */
export function budgetByGl(property: PropertyBudget): Map<string, number> {
  const out = new Map<string, number>();
  for (const sec of property.sections) {
    const sign = isIncomeSection(sec.name) ? -1 : 1;
    const visit = (l: BudgetLine) => {
      if (l.isSubtotal) return;
      if (l.glAccount) { out.set(l.glAccount, (out.get(l.glAccount) ?? 0) + sign * (l.total || 0)); return; }
      for (const s of (l as BudgetLine & { subLines?: BudgetLine[] }).subLines ?? []) visit(s);
    };
    sec.lines.forEach(visit);
  }
  return out;
}

export function skylineSheetFor(property: PropertyBudget, code = property.propertyCode): SkylineImportSheet {
  const byGl = budgetByGl(property);
  const rows: SkylineImportRow[] = property.skylineImport.map((l) => ({
    label: l.label, glAccount: l.glAccount, months: l.months,
    // An account the budget's lines don't carry is budgeted at $0.
    budget: byGl.get(l.glAccount) ?? 0,
  }));
  const cf = property.rollups.find((r) => /cash flow after debt/i.test(r.name));
  return { code, rows, ...(cf ? { netCheck: { label: "Budget: −1 × Cash Flow After Debt Service", value: -cf.total } } : {}) };
}

export async function generateSkylineImportXlsx(wb: BudgetWorkbook, property: PropertyBudget): Promise<Buffer> {
  void wb;
  return buildSkylineImportWorkbook([skylineSheetFor(property)]);
}
