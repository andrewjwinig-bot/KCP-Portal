// A YEAR'S SNOW WHEN ITS GL IS NOT IN THE PORTAL (owner, 12/2026: "shouldnt it
// be 3 year average and 50% for all properties though?"). The 3-year average
// needs two complete prior years; 1100's GLs before 2026 are not imported, so
// its snow fell back to +3%. Each of those years was RECONCILED, though, and
// the reconciliation's snow line is that year's actual cost: the retail
// recon's pool (the recon year, live — GL + FINAL overrides) or its frozen
// expense history, and the office buildings' expense history. Annual figures
// only; `spreadAnnualSnow` lays them on the season. Never used where a
// complete GL year exists — the GL is the evidence.

import "server-only";
import { RETAIL_RECON_FIXTURES } from "@/lib/cam/retail/registry";
import { RETAIL_EXPENSE_HISTORY } from "@/lib/cam/retail/expenseHistory";
import { loadRetailRecon } from "@/lib/cam/retail/loadResult";
import { SEED_EXPENSES } from "@/lib/rentroll/baseYearExpenses";

const isSnow = (label: string) => /snow/i.test(label);

/** The reconciled snow cost of `code` in `year`, or null when no
 *  reconciliation or expense history carries it. */
export async function reconSnowAnnual(code: string, year: number): Promise<number | null> {
  const fx = RETAIL_RECON_FIXTURES[code];
  if (fx) {
    // The recon year itself: the reconciliation as finalized. A mixed centre
    // (7010) splits its building between two recons — the snow is both.
    if (fx.byYear?.[year]) {
      const parts = [code, ...(fx.mixedOfficeCode ? [fx.mixedOfficeCode] : [])];
      let total = 0, found = false;
      for (const c of parts) {
        const r = await loadRetailRecon(c, year).catch(() => null);
        for (const l of r?.pool.camLines ?? []) if (isSnow(l.label)) { total += l.amount || 0; found = true; }
      }
      if (found) return total;
    }
    const h = RETAIL_EXPENSE_HISTORY[code]?.lines;
    if (h) {
      let total = 0, found = false;
      for (const [label, byYear] of Object.entries(h)) {
        const v = byYear[String(year)];
        if (isSnow(label) && v != null) { total += v; found = true; }
      }
      if (found) return total;
    }
  }
  const office = SEED_EXPENSES[code];
  if (office) {
    let total = 0, found = false;
    for (const l of office.lines ?? []) {
      if (!isSnow(l.label) || l.grossedUp) continue;
      const v = l.values?.[String(year)];
      if (v != null) { total += v; found = true; }
    }
    if (found) return total;
  }
  return null;
}
