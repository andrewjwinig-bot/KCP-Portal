import { NextResponse } from "next/server";
import { setFixMark } from "@/lib/financials/operating-statements/flagStore";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { USERS } from "@/lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const title = (s: string) => s.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

// POST { year, id, fixed } — tick a To Fix item as corrected (or untick it).
// Open to anyone with the statement pages, READ-ONLY Randy included
// (`READ_ONLY_WRITES_ALLOWED`): marking his own work is the one write he needs.
// A tick never hides the item — it stays listed until the next GL import
// clears the error itself.
export async function POST(req: Request) {
  try {
    const user = await budgetUser();
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    const b = await req.json();
    const year = Number(b?.year);
    const id = String(b?.id ?? "").trim();
    if (!year || !id || id.length > 400) return NextResponse.json({ error: "year and id are required" }, { status: 400 });
    const marks = await setFixMark(year, id, b?.fixed ? title(USERS[user]?.label ?? user) : null);
    return NextResponse.json({ marks });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't save." }, { status: 500 });
  }
}
