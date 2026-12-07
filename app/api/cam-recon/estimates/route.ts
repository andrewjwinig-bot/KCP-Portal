import { NextResponse } from "next/server";
import { buildBudgetDraft } from "@/lib/financials/budgets/draft";
import { budgetBooks } from "@/lib/financials/budgets/books";
import { getLineNotes } from "@/lib/financials/budgets/lineNoteStore";
import { getKeptEstimates, keepEstimates, setLocked } from "@/lib/financials/budgets/keptEstimates";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { USERS } from "@/lib/users";
import { PROPERTY_DEFS } from "@/lib/properties/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 300;

// The CAM / RET Estimates page (gated with /cam-recon): every office building
// and shopping centre's tenant estimates — billed today and the budget
// year's — kept per property by keptEstimates.ts.
//   GET  ?year=          → the properties, each with its kept estimates (or none yet)
//   POST { year, code }  → build that property's budget draft and keep its estimates
//   POST { year, action: "lock" | "unlock", codes } → mark properties imported to
//        Skyline (their figures freeze) or reopen them to follow the budget

const BOOKS = ["shopping-centers", "jv3", "ni-llc"] as const;

function properties() {
  const name = new Map(PROPERTY_DEFS.map((p) => [p.id, p.name]));
  return budgetBooks().filter((b) => (BOOKS as readonly string[]).includes(b.id))
    .flatMap((b) => b.properties.map((code) => ({ code, name: name.get(code) ?? code, book: b.name })));
}

export async function GET(req: Request) {
  const year = Number(new URL(req.url).searchParams.get("year")) || new Date().getFullYear() + 1;
  const kept = await getKeptEstimates(year).catch(() => ({}));
  return NextResponse.json({
    year,
    properties: properties().map((p) => ({ ...p, kept: (kept as Record<string, unknown>)[p.code.toUpperCase()] ?? null })),
  });
}

export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  const year = Number(b?.year), code = String(b?.code ?? "");
  if (year && (b?.action === "lock" || b?.action === "unlock")) {
    const user = await budgetUser();
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    const known = new Set(properties().map((p) => p.code));
    const codes: string[] = Array.isArray(b?.codes) ? b.codes.map(String).filter((c: string) => known.has(c)) : [];
    if (!codes.length) return NextResponse.json({ error: "No properties to " + b.action + "." }, { status: 400 });
    const stamp = b.action === "lock" ? { at: new Date().toISOString(), by: USERS[user]?.label ?? user } : null;
    const kept: Record<string, unknown> = {};
    for (const c of codes) kept[c] = await setLocked(year, c, stamp);
    return NextResponse.json({ kept });
  }
  if (!year || !properties().some((p) => p.code === code)) return NextResponse.json({ error: "year and a property code are required" }, { status: 400 });
  const draft = await buildBudgetDraft(code, year, 3);
  if (!draft) return NextResponse.json({ error: `No ${year - 1} figures to build ${code}'s ${year} budget from.` }, { status: 404 });
  const notes = await getLineNotes(year, draft.propertyCode).catch(() => ({}));
  const kept = await keepEstimates(draft, notes);
  return NextResponse.json({ kept });
}
