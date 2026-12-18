// Every property's draft in a book, built four at a time and kept in the
// book's order — what the book's "All …" tab sums and what Publish to Budgets
// writes. One helper so the two cannot build a book differently.

import "server-only";
import { buildBudgetDraft, type BudgetDraft } from "./draft";
import { statementCodeOf, bookCodeOf, type BudgetBook } from "./books";
import { availableStatements } from "@/lib/financials/operating-statements/mappingStore";

export async function buildBookDrafts(book: BudgetBook, year: number, growthPct: number): Promise<BudgetDraft[]> {
  return (await buildBookDraftsChecked(book, year, growthPct)).drafts;
}

/** The book's drafts AND the properties that could not be built. Publish
 *  refuses a book with a failure: writing it would delete the old workbook
 *  and save one without that property (12/2026 audit). A book property is
 *  found by its STATEMENT code (the condo is 3610A in the books, PIIICO in
 *  the GL — matched by its book code alone, the Condo book had no drafts). */
export async function buildBookDraftsChecked(book: BudgetBook, year: number, growthPct: number): Promise<{ drafts: BudgetDraft[]; failed: string[] }> {
  const list = await availableStatements();
  const failed: string[] = [];
  const keys: string[] = [];
  for (const c of book.properties) {
    const sc = statementCodeOf(c).toUpperCase();
    const k = list.find((m) => m.propertyCode.toUpperCase() === sc || m.propertyCode.toUpperCase() === c.toUpperCase())?.key;
    if (k) keys.push(k); else failed.push(c);
  }
  const drafts: BudgetDraft[] = [];
  const queue = [...keys];
  const worker = async () => {
    for (let k = queue.shift(); k; k = queue.shift()) {
      const d = await buildBudgetDraft(k, year, growthPct).catch(() => null);
      if (d) drafts.push(d); else failed.push(k);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  // Keep the book's own order, whatever order the drafts finished in.
  const order = (code: string) => {
    const i = book.properties.indexOf(code);
    return i >= 0 ? i : book.properties.indexOf(bookCodeOf(code));
  };
  drafts.sort((a, b) => order(a.propertyCode) - order(b.propertyCode));
  return { drafts, failed };
}
