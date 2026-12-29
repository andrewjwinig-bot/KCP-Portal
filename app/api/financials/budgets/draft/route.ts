import { NextResponse } from "next/server";
import { buildBudgetDraft } from "@/lib/financials/budgets/draft";
import { consolidateDrafts } from "@/lib/financials/budgets/consolidate";
import { bookById, budgetBooks } from "@/lib/financials/budgets/books";
import { availableStatements } from "@/lib/financials/operating-statements/mappingStore";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { canEditLines, lineEditScope, canSeePayroll } from "@/lib/financials/budgets/contributors";
import type { BudgetDraft as Draft } from "@/lib/financials/budgets/draft";
import { bankCashFor } from "@/lib/financials/bank-balances/lineCashStore";
import { fundLineOf } from "@/lib/financials/bank-balances/lineCash";

/** Strip the payroll book's totals and shares off every line for a viewer who
 *  may not see payroll (`canSeePayroll`) — the line keeps only its own figure. */
function withoutPayroll(d: Draft): Draft {
  return { ...d, sections: d.sections.map((s) => ({ ...s, lines: s.lines.map((l) => (l.pool ? { ...l, pool: undefined } : l)) })) };
}
import { getLineNotes } from "@/lib/financials/budgets/lineNoteStore";
import { buildBookDrafts } from "@/lib/financials/budgets/bookDrafts";
import { getLocks, keepEstimates } from "@/lib/financials/budgets/keptEstimates";
import { lockTotals } from "@/lib/financials/budgets/estimateLock";
import { estimateRows } from "@/lib/financials/budgets/estimatesByTenant";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
// 2010's draft builds every building's draft to total their management fees.
export const maxDuration = 300;

// GET /api/financials/budgets/draft
//   (no key)                 → the list of buildings/funds a draft can be built for
//   ?key=<key>&year=&growth= → the auto-seeded draft for that property/fund
export async function GET(req: Request) {
  const url = new URL(req.url);
  const key = url.searchParams.get("key");
  const bookId = url.searchParams.get("book");
  const now = new Date();

  // A BOOK's roll-up — "All Shopping Centers" — is the sum of its properties'
  // drafts (consolidate.ts), four built at a time. Read-only.
  if (bookId) {
    const book = bookById(bookId);
    if (!book || !book.rollsUp) return NextResponse.json({ error: "No roll-up for that book." }, { status: 404 });
    const year = Number(url.searchParams.get("year")) || now.getFullYear() + 1;
    const growth = Number(url.searchParams.get("growth") || 3); // absent = 3%, not 0
    const drafts = await buildBookDrafts(book, year, Number.isFinite(growth) ? growth : 3);
    // A fund that banks through one account opens on that account's imported balance.
    const fundKey = book.sharedBankAccount ? fundLineOf(book.properties[0] ?? "") : null;
    const fundBank = fundKey ? await bankCashFor(fundKey).catch(() => null) : null;
    const all = consolidateDrafts(`All ${book.name}`, drafts, { sharedBank: !!book.sharedBankAccount, fundBank });
    if (!all) return NextResponse.json({ missingBasis: true, key: `book:${bookId}`, year, basisYear: year - 1 }, { status: 200 });
    // Properties signed off show their locked estimates on the roll-up too.
    const locks = await getLocks(year).catch(() => ({}));
    const rowsOf = new Map(drafts.map((d) => [d.propertyCode.toUpperCase(), d]));
    const estimateLocks = Object.fromEntries(Object.entries(locks).map(([code, l]) => {
      const d = rowsOf.get(code);
      return [code, lockTotals(l, d ? estimateRows(d.tenantRevenue ?? [], d.reimbursementEstimate) : [])];
    }));
    return NextResponse.json({ ...all, estimateLocks, notes: {}, canEditLines: false, lineEditScope: null });
  }

  if (!key) {
    const list = await availableStatements();
    return NextResponse.json({ properties: list });
  }

  const year = Number(url.searchParams.get("year")) || now.getFullYear() + 1;
  const growth = Number(url.searchParams.get("growth") || 3); // absent = 3%, not 0
  const growthPct = Number.isFinite(growth) ? growth : 3;

  const draft = await buildBudgetDraft(key, year, growthPct);
  if (!draft) {
    return NextResponse.json({ missingBasis: true, key, year, basisYear: year - 1, growthPct }, { status: 200 });
  }
  // Whether this viewer may type months into the grid — the save route checks
  // it again; this only decides whether the cells open for typing.
  // The notes left on its lines ride with it, keyed `section::label`.
  const notes = await getLineNotes(draft.budgetYear, draft.propertyCode).catch(() => ({}));
  // Kept for the CAM / RET Estimates page and its master Skyline import.
  await keepEstimates(draft, notes).catch(() => null);
  const user = await budgetUser();
  const shown = canSeePayroll(user) ? draft : withoutPayroll(draft);
  // A building in a fund that banks through ONE account (JV III, NI LLC) has
  // no balance of its own — the fund's roll-up carries it (owner).
  const fund = budgetBooks().find((b) => b.sharedBankAccount && b.properties.includes(draft.propertyCode));
  return NextResponse.json({ ...shown, bankAtFund: fund?.name, notes, canEditLines: canEditLines(user), lineEditScope: lineEditScope(user) });
}
