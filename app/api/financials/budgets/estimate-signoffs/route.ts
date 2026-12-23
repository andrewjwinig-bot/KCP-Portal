import { NextResponse } from "next/server";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { isBudgetAuthor } from "@/lib/financials/budgets/contributors";
import { getSignoffs, setSignoff } from "@/lib/financials/budgets/estimateSignoffStore";
import { PROPERTY_KEY } from "@/lib/financials/budgets/estimateReview";
import { lockFor, unlock } from "@/lib/financials/budgets/keptEstimates";
import type { SignedFigure } from "@/lib/financials/budgets/signedFigures";
import { USERS } from "@/lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

// The estimate review's sign-offs (`estimateReview.ts`), per budget year and
// property.
// Signing a property off LOCKS its estimates (`estimateLock.ts`); reopening
// it unlocks them. Every answer carries the lock.
//   GET  ?year=&code=                         → { signoffs, lock }
//   POST { year, code, key, fp, figures, note? } → sign off the property (key
//        "__property__") on these figures — one gut-check sign-off. `figures`
//        are kept, so it stands until a tenant's own estimate moves.
//   POST { year, code, key, clear: true }     → reopen it
// Drew / Alison / admin only.
async function answer(year: number, code: string) {
  const signoffs = await getSignoffs(year, code);
  return NextResponse.json({ signoffs, lock: await lockFor(year, code, signoffs) });
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  const year = Number(u.searchParams.get("year"));
  const code = String(u.searchParams.get("code") ?? "").trim().toUpperCase();
  if (!Number.isInteger(year) || !code) return NextResponse.json({ error: "year and code are required" }, { status: 400 });
  return answer(year, code);
}

export async function POST(req: Request) {
  const user = await budgetUser();
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  if (!isBudgetAuthor(user)) return NextResponse.json({ error: "Only Drew, Alison or admin can sign off the estimates." }, { status: 403 });
  const b = await req.json().catch(() => null);
  const year = Number(b?.year);
  const code = String(b?.code ?? "").trim().toUpperCase();
  const key = String(b?.key ?? "").trim();
  if (!Number.isInteger(year) || !code || !key) return NextResponse.json({ error: "year, code and key are required" }, { status: 400 });
  if (b?.clear === true) {
    await setSignoff(year, code, key, null);
    if (key === PROPERTY_KEY) await unlock(year, code);
    return answer(year, code);
  }
  const fp = String(b?.fp ?? "").trim();
  if (!fp) return NextResponse.json({ error: "Nothing to sign off — reload and try again." }, { status: 400 });
  const note = String(b?.note ?? "").trim().slice(0, 400);
  const n = (v: unknown) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
  const figures: SignedFigure[] = (Array.isArray(b?.figures) ? b.figures.slice(0, 300) : [])
    .filter((f: SignedFigure) => typeof f?.unitRef === "string" && f.unitRef)
    .map((f: SignedFigure) => ({ unitRef: f.unitRef.slice(0, 40), tenant: String(f.tenant ?? "").slice(0, 120), cam: n(f.cam), ins: n(f.ins), ret: n(f.ret) }));
  await setSignoff(year, code, key, { fp, by: USERS[user]?.label ?? user, at: new Date().toISOString(), ...(note ? { note } : {}), ...(figures.length ? { figures } : {}) });
  return answer(year, code);
}
