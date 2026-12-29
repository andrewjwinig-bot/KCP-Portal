import { NextResponse } from "next/server";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { isBudgetAuthor } from "@/lib/financials/budgets/contributors";
import { getCleaningRateInputs, saveCleaningRateInputs } from "@/lib/financials/budgets/cleaningRateStore";
import { CLEANING_RATE_KEYS, cleaningRatesFor, type CleaningRateInputs } from "@/lib/financials/budgets/cleaningRates";
import { USERS } from "@/lib/users";
import { auditIp, logAudit } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

// GET ?year= — the office cleaning rates in use for that budget year.
export async function GET(req: Request) {
  const user = await budgetUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const year = Number(new URL(req.url).searchParams.get("year"));
  if (!year) return NextResponse.json({ error: "year is required" }, { status: 400 });
  return NextResponse.json({ rates: cleaningRatesFor(year, await getCleaningRateInputs(year)) });
}

// POST { year, cleaning?, supply?, vacant?, porter? } — the input rates for
// every office building that year ($/SF/mo, the porter $/mo across both
// parks). A field sent as null goes back to its default (2026 +3% a year).
// Drew / Alison / admin.
export async function POST(req: Request) {
  const user = await budgetUser();
  if (!user || !isBudgetAuthor(user)) return NextResponse.json({ error: "Only the budget's authors can set the cleaning rates." }, { status: 403 });
  const b = await req.json().catch(() => null);
  const year = Number(b?.year);
  if (!year) return NextResponse.json({ error: "year is required" }, { status: 400 });
  const cur = await getCleaningRateInputs(year);
  const next: CleaningRateInputs = {};
  for (const k of CLEANING_RATE_KEYS) {
    const v = b?.[k] === undefined ? cur[k] : b[k];
    if (v == null) continue;
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return NextResponse.json({ error: `${k} must be $0 or more.` }, { status: 400 });
    next[k] = n;
  }
  next.by = USERS[user]?.label ?? user;
  await saveCleaningRateInputs(year, next);
  await logAudit({ event: "budget.cleaning-rates", user, ip: auditIp(req), detail: `${year}: ${CLEANING_RATE_KEYS.map((k) => `${k} ${next[k] ?? "default"}`).join(", ")}` });
  return NextResponse.json({ ok: true, rates: cleaningRatesFor(year, next) });
}
