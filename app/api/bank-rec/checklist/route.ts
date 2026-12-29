import { NextRequest, NextResponse } from "next/server";
import { loadChecklist, setManual, tellTanya } from "@/lib/bank-rec/checklistLoad";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { USERS } from "@/lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Bank Recs — Marie's month, account by account (lib/bank-rec/checklist.ts).
// GET ?period=YYYY-MM · POST { period, action: "tick", last4, done } | { period, action: "tanya", again? }
const okPeriod = (p: unknown): p is string => typeof p === "string" && /^\d{4}-\d{2}$/.test(p);

export async function GET(req: NextRequest) {
  const period = req.nextUrl.searchParams.get("period");
  if (!okPeriod(period)) return NextResponse.json({ error: "period is required" }, { status: 400 });
  try {
    return NextResponse.json({ ok: true, ...(await loadChecklist(period)) });
  } catch (e) {
    console.error("[GET /api/bank-rec/checklist]", e);
    return NextResponse.json({ error: "Could not load the bank recs — refresh before relying on this page." }, { status: 503 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    if (!okPeriod(body?.period)) return NextResponse.json({ error: "period is required" }, { status: 400 });
    const user = await budgetUser();
    const by = user ? USERS[user]?.label ?? user : null;
    if (body.action === "tick") {
      if (typeof body.last4 !== "string" || !/^x\d{4}$/.test(body.last4)) return NextResponse.json({ error: "last4 is required" }, { status: 400 });
      await setManual(body.period, body.last4, !!body.done);
      return NextResponse.json({ ok: true, ...(await loadChecklist(body.period)) });
    }
    if (body.action === "tanya") {
      const r = await tellTanya(body.period, by, !!body.again);
      if (!r.ok) return NextResponse.json({ error: r.error }, { status: 409 });
      return NextResponse.json({ ok: true, ...(await loadChecklist(body.period)) });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    console.error("[POST /api/bank-rec/checklist]", e);
    return NextResponse.json({ error: e instanceof Error ? e.message : "failed" }, { status: 500 });
  }
}
