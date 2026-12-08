import { NextResponse } from "next/server";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { isBudgetAuthor } from "@/lib/financials/budgets/contributors";
import { getSignoffs, setSignoff } from "@/lib/financials/budgets/estimateSignoffStore";
import { TIE_KEY } from "@/lib/financials/budgets/estimateReview";
import { USERS } from "@/lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

// The estimate review's sign-offs (`estimateReview.ts`), per budget year and
// property.
//   GET  ?year=&code=                         → { signoffs }
//   POST { year, code, key, fp, note?, errors? } → sign off one tenant (key =
//        its unit ref) or the tie-out (key "__tie__") on these figures (fp).
//        A NOTE is required to sign off a failed check or a tie-out gap — say
//        why it is right.
//   POST { year, code, key, clear: true }     → reopen it
// Drew / Alison / admin only.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const year = Number(u.searchParams.get("year"));
  const code = String(u.searchParams.get("code") ?? "").trim().toUpperCase();
  if (!Number.isInteger(year) || !code) return NextResponse.json({ error: "year and code are required" }, { status: 400 });
  return NextResponse.json({ signoffs: await getSignoffs(year, code) });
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
    return NextResponse.json({ signoffs: await getSignoffs(year, code) });
  }
  const fp = String(b?.fp ?? "").trim();
  if (!fp) return NextResponse.json({ error: "Nothing to sign off — reload and try again." }, { status: 400 });
  const note = String(b?.note ?? "").trim().slice(0, 400);
  if ((key === TIE_KEY || b?.errors === true) && !note) {
    return NextResponse.json({ error: key === TIE_KEY ? "Say why the gap is right before accepting it." : "A check failed — say why the figure is right before signing off." }, { status: 400 });
  }
  await setSignoff(year, code, key, { fp, by: USERS[user]?.label ?? user, at: new Date().toISOString(), ...(note ? { note } : {}) });
  return NextResponse.json({ signoffs: await getSignoffs(year, code) });
}
