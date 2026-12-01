import { NextResponse } from "next/server";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { isBudgetAuthor } from "@/lib/financials/budgets/contributors";
import { saveCondoSettings } from "@/lib/financials/budgets/condoFeeStore";
import { USERS } from "@/lib/users";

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
