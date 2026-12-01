import { NextResponse } from "next/server";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { isBudgetAuthor } from "@/lib/financials/budgets/contributors";
import { saveCondoSettings } from "@/lib/financials/budgets/condoFeeStore";
import { USERS } from "@/lib/users";
import { condoInvoiceFor } from "@/lib/financials/budgets/condoInvoiceSend";
import { quarterToInvoice } from "@/lib/financials/budgets/condoInvoice";

// GET ?invoice=1[&year=&quarter=] — Building 3's quarterly condo invoice PDF
// (the quarter due now by default), the same one emailed to Drew.
export async function GET(req: Request) {
  const user = await budgetUser();
  if (!user || !(isBudgetAuthor(user) || user === "greg")) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const u = new URL(req.url);
  const now = quarterToInvoice(new Date());
  const year = Number(u.searchParams.get("year")) || now.year;
  const quarter = (Number(u.searchParams.get("quarter")) || now.quarter) as 1 | 2 | 3 | 4;
  if (![1, 2, 3, 4].includes(quarter)) return NextResponse.json({ error: "quarter is 1–4" }, { status: 400 });
  const inv = await condoInvoiceFor({ year, quarter });
  if (!inv) return NextResponse.json({ error: `No ${year} condo fee yet.` }, { status: 404 });
  return new NextResponse(Buffer.from(inv.pdf), { headers: {
    "Content-Type": "application/pdf",
    "Content-Disposition": `inline; filename="${inv.invoiceId} - Building 3 Condo Fee Q${quarter} ${year}.pdf"`,
  } });
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

// POST { year, reserve } — the JV III condo's capital-reserve contribution
// for the year, added to the expenses the assessments cover (condoFees.ts).
// Drew / Alison / admin, and Greg, who budgets the condo's expenses.
export async function POST(req: Request) {
  const user = await budgetUser();
  if (!user || !(isBudgetAuthor(user) || user === "greg")) return NextResponse.json({ error: "Only the budget's authors can set the reserve." }, { status: 403 });
  const b = await req.json().catch(() => null);
  const year = Number(b?.year);
  const reserve = Number(b?.reserve);
  if (!year || !Number.isFinite(reserve) || reserve < 0) return NextResponse.json({ error: "year and a reserve of $0 or more are required" }, { status: 400 });
  await saveCondoSettings(year, { reserve, by: USERS[user]?.label ?? user });
  return NextResponse.json({ ok: true });
}
