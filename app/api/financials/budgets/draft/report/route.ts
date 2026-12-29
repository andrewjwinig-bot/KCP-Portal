import { NextResponse } from "next/server";
import { PDFDocument } from "pdf-lib";
import { buildBudgetDraft, priorBudgetMap, type BudgetDraft } from "@/lib/financials/budgets/draft";
import { buildBookDrafts } from "@/lib/financials/budgets/bookDrafts";
import { consolidateDrafts } from "@/lib/financials/budgets/consolidate";
import { bookById, bookForProperty } from "@/lib/financials/budgets/books";
import { bookCategory, draftToPropertyBudget } from "@/lib/financials/budgets/publish";
import { generateBudgetDownloadPdf } from "@/lib/financials/budgets/budgetPdf";
import { getLineNotes } from "@/lib/financials/budgets/lineNoteStore";
import { getLocks } from "@/lib/financials/budgets/keptEstimates";
import { bookReport } from "@/lib/financials/budgets/budgetReport";
import { budgetReportPdf } from "@/lib/financials/budgets/budgetReportPdf";
import type { BudgetWorkbook, PropertyBudget } from "@/lib/financials/budgets/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
// A book builds every property's draft.
export const maxDuration = 300;

// GET /api/financials/budgets/draft/report?book=<book id>&year=
//     /api/financials/budgets/draft/report?key=<property key>&year=
// THE BUDGET REPORT (`budgetReport.ts`, owner, 12/2026): the summary pages —
// the book at a glance, then a page per property saying why it moved and how
// its tenants' estimates look — followed by the full draft budget PDF, the
// same pages "Download draft" gives. Internal, for review and approval.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const now = new Date();
  const year = Number(url.searchParams.get("year")) || now.getFullYear() + 1;
  const key = url.searchParams.get("key");
  const bookId = url.searchParams.get("book");
  try {
    let drafts: BudgetDraft[] = [];
    let name = "";
    let category: BudgetWorkbook["category"] = "Shopping Centers" as BudgetWorkbook["category"];
    let rollsUp = false;
    if (bookId) {
      const book = bookById(bookId);
      if (!book || book.id === "lik-payroll") return NextResponse.json({ error: "No such budget book." }, { status: 404 });
      drafts = await buildBookDrafts(book, year, 3);
      name = book.name; category = bookCategory(book.id); rollsUp = !!book.rollsUp;
    } else if (key) {
      const d = await buildBudgetDraft(key, year, 3);
      if (d) drafts = [d];
      name = d ? `${d.propertyCode} ${d.propertyName}` : key;
      const book = d ? bookForProperty(d.propertyCode) : null;
      if (book) category = bookCategory(book.id);
    } else {
      return NextResponse.json({ error: "?book=<book> or ?key=<property> required" }, { status: 400 });
    }
    if (!drafts.length) return NextResponse.json({ error: "No drafts to report on." }, { status: 404 });
    // People's notes on the lines are the first "why".
    await Promise.all(drafts.map(async (d) => { d.notes = await getLineNotes(year, d.propertyCode).catch(() => ({})); }));

    const built = now.toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" });
    const summary = await PDFDocument.load(await budgetReportPdf(bookReport(name, drafts, await getLocks(year).catch(() => ({}))), { built }));

    // The detail behind it: the draft budget PDF, the roll-up first.
    const wb = { id: `draft-${year}`, label: `${name} ${year} Draft Operating Budget`, kind: "published", category, year, uploadedAt: now.toISOString(), properties: [] } as unknown as BudgetWorkbook;
    const parts: PropertyBudget[] = [];
    if (rollsUp && drafts.length > 1) parts.push(draftToPropertyBudget(consolidateDrafts(`All ${name}`, drafts), null, "CONSOLIDATED").property);
    const prior = await priorBudgetMap(drafts.map((d) => d.propertyCode), year - 1);
    for (const d of drafts) parts.push(draftToPropertyBudget(d, prior(d.propertyCode)).property);

    const out = await PDFDocument.create();
    out.setTitle(`${year} Budget Report — ${name}`);
    out.setProducer("KCP Portal");
    for (const pg of await out.copyPages(summary, summary.getPageIndices())) out.addPage(pg);
    for (const p of parts) {
      const src = await PDFDocument.load(await generateBudgetDownloadPdf(wb, p, { draft: true }));
      for (const pg of await out.copyPages(src, src.getPageIndices())) out.addPage(pg);
    }
    const bytes = await out.save();
    return new NextResponse(new Uint8Array(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${year} Budget Report - ${name.replace(/[^\w .&-]/g, "")}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to build the budget report" }, { status: 500 });
  }
}
