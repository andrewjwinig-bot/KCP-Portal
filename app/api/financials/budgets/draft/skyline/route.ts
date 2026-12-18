import { NextResponse } from "next/server";
import { buildBudgetDraft, priorBudgetMap } from "@/lib/financials/budgets/draft";
import { buildBookDrafts } from "@/lib/financials/budgets/bookDrafts";
import { bookById } from "@/lib/financials/budgets/books";
import { draftToPropertyBudget } from "@/lib/financials/budgets/publish";
import { skylineSheetFor } from "@/lib/financials/budgets/skylineExport";
import { buildSkylineImportWorkbook } from "@/lib/financials/budgets/skylineImportSheet";
import { condoSkylineSheets } from "@/lib/financials/budgets/condoSkyline";
import { CONDO_KEY, isCondoAssociation } from "@/lib/financials/budgets/condoFees";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
// A book builds every property's draft.
export const maxDuration = 300;

// GET /api/financials/budgets/draft/skyline?key=<property key>&year=
//     /api/financials/budgets/draft/skyline?book=<book id>&year=
// The Skyline Budget Import straight from the draft — the SAME conversion
// Publish uses (`draftToPropertyBudget`), so the import is the budget to the
// cent. A property: one sheet. A book: a sheet per property. The JV III condo:
// a sheet per building (3610A / 3620A / 3630A / 3640A) and a sheet tying the
// four back to the association's budget.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const year = Number(url.searchParams.get("year")) || new Date().getFullYear() + 1;
  const key = url.searchParams.get("key");
  const bookId = url.searchParams.get("book");
  try {
    if (bookId) {
      const book = bookById(bookId);
      if (!book || book.id === "lik-payroll") return NextResponse.json({ error: "No such budget book." }, { status: 404 });
      if (book.id === "condo") return condo(year);
      const drafts = await buildBookDrafts(book, year, 3);
      if (!drafts.length) return NextResponse.json({ error: "No drafts for that book." }, { status: 404 });
      const prior = await priorBudgetMap(drafts.map((d) => d.propertyCode), year - 1);
      const sheets = drafts.map((d) => skylineSheetFor(draftToPropertyBudget(d, prior(d.propertyCode)).property));
      return xlsx(await buildSkylineImportWorkbook(sheets), `${year} Budget Import - ${book.name}.xlsx`);
    }
    if (!key) return NextResponse.json({ error: "?key=<property> or ?book=<book> required" }, { status: 400 });
    if (isCondoAssociation(key)) return condo(year);
    const draft = await buildBudgetDraft(key, year, 3);
    if (!draft) return NextResponse.json({ error: `No ${year - 1} basis to build a ${year} draft from.` }, { status: 404 });
    const prior = await priorBudgetMap([draft.propertyCode], year - 1);
    const property = draftToPropertyBudget(draft, prior(draft.propertyCode)).property;
    return xlsx(await buildSkylineImportWorkbook([skylineSheetFor(property)]), `${year} Budget Import - ${draft.propertyCode}.xlsx`);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to build the Skyline import" }, { status: 500 });
  }
}

async function condo(year: number) {
  const draft = await buildBudgetDraft(CONDO_KEY, year, 3);
  if (!draft?.condoFees) return NextResponse.json({ error: `No ${year - 1} basis to build the ${year} condo budget from.` }, { status: 404 });
  const prior = await priorBudgetMap([draft.propertyCode], year - 1);
  const { sheets, tie } = condoSkylineSheets(draftToPropertyBudget(draft, prior(draft.propertyCode)).property, draft.condoFees);
  return xlsx(await buildSkylineImportWorkbook(sheets, tie), `${year} Budget Import - JV III Condo (3610A-3640A).xlsx`);
}

function xlsx(buf: Buffer, filename: string) {
  return new NextResponse(new Uint8Array(buf), {
    status: 200,
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${filename.replace(/["\r\n]/g, "")}"`,
    },
  });
}
