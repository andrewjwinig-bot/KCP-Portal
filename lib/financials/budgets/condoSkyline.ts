// The JV III condo's Skyline budget imports — one per building, as the 2026
// workbook's "Budget Import - 3610A" / "3620A-3640A" sheets (owner, 12/2026).
// In Skyline the association is four properties, 3610A / 3620A / 3630A /
// 3640A, each carrying its building's share: the assessment it pays (4970-8502,
// a credit, in Jan / Apr / Jul / Oct) and its share of every expense.
//
// EXACT TO THE CENT, both ways: each expense month is split across the four by
// share, rounded to the cent, Building 4 taking the rounding — so the four
// sheets add back to the association's budget for every account AND every
// month, and the tie sheet proves it. Pure.

import { CONDO_UNITS, quarterMonths, type CondoFees } from "./condoFees";
import type { PropertyBudget } from "./types";
import type { SkylineImportSheet, TieSheet } from "./skylineImportSheet";
import { budgetByGl } from "./skylineExport";

const c2 = (v: number) => Math.round((v || 0) * 100) / 100;

export function condoSkylineSheets(condo: PropertyBudget, fees: CondoFees): { sheets: SkylineImportSheet[]; tie: TieSheet } {
  const units = CONDO_UNITS.map((u) => ({ ...u, share: fees.units.find((f) => f.code === u.code)?.share ?? fees.units.find((f) => f.code === u.code)?.pct ?? 0, quarterly: fees.units.find((f) => f.code === u.code)?.quarterly ?? 0 }));
  const byGl = budgetByGl(condo);
  const perUnit = units.map(() => [] as SkylineImportSheet["rows"]);
  const tie: TieSheet = { title: "Condo - Ties to Budget", columns: units.map((u) => `${u.code}A`), rows: [] };
  for (const line of condo.skylineImport) {
    const budget = byGl.get(line.glAccount) ?? line.total;
    let split: number[][];
    if (/^4970-/.test(line.glAccount)) {
      // Each building's own assessment (a credit); a true-up is not budgeted.
      split = units.map((u) => (/^4970-8502$/.test(line.glAccount) ? quarterMonths(-u.quarterly) : new Array(12).fill(0)));
    } else {
      split = units.map(() => new Array(12).fill(0));
      line.months.forEach((v, m) => {
        let given = 0;
        units.forEach((u, i) => {
          if (i === units.length - 1) { split[i][m] = c2(v - given); return; }
          const share = c2(v * u.share);
          split[i][m] = share; given = c2(given + share);
        });
      });
    }
    units.forEach((u, i) => {
      const months = split[i];
      perUnit[i].push({ label: line.label, glAccount: line.glAccount, months, budget: c2(months.reduce((a, v) => a + v, 0)) });
    });
    tie.rows.push({ label: line.label, glAccount: line.glAccount, values: split.map((m) => c2(m.reduce((a, v) => a + v, 0))), budget: c2(budget) });
  }
  return { sheets: units.map((u, i) => ({ code: `${u.code}A`, rows: perUnit[i] })), tie };
}
