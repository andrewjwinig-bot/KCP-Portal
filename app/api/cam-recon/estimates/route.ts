import { NextResponse } from "next/server";
import { buildBudgetDraft } from "@/lib/financials/budgets/draft";
import { budgetBooks } from "@/lib/financials/budgets/books";
import { getLineNotes } from "@/lib/financials/budgets/lineNoteStore";
import { getKeptEstimates, keepEstimates, keptGate, lockImported, markExported, setLocked, type KeptProperty } from "@/lib/financials/budgets/keptEstimates";
import { getSignoffs } from "@/lib/financials/budgets/estimateSignoffStore";
import { listJSON } from "@/lib/storage";
import { snapshotMonthKey } from "@/lib/rentroll/snapshot";
import type { RentRollData } from "@/lib/rentroll/parseRentRollExcel";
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
//   POST { year, action: "exported", codes } → the master import was downloaded;
//        keep what it carried. A later rent roll for the budget year that bills
//        it LOCKS the property (checked on every GET — `lockImported`).
//   POST { year, action: "unlock", codes } → back to following the budget

const BOOKS = ["shopping-centers", "jv3", "ni-llc"] as const;

function properties() {
  const name = new Map(PROPERTY_DEFS.map((p) => [p.id, p.name]));
  return budgetBooks().filter((b) => (BOOKS as readonly string[]).includes(b.id))
    .flatMap((b) => b.properties.map((code) => ({ code, name: name.get(code) ?? code, book: b.name })));
}

/** Each property's newest rent roll dated in the budget year, if any yet. */
async function budgetYearRolls(year: number) {
  const snaps = ((await listJSON("rentroll-history", { fresh: true }).catch(() => [])) as RentRollData[])
    .map((s) => ({ s, month: snapshotMonthKey(s) }))
    .filter((x) => x.month >= `${year}-01`)
    .sort((a, b) => b.month.localeCompare(a.month));
  return (code: string) => {
    for (const { s, month } of snaps) {
      const p = (s.properties ?? []).find((q) => q.propertyCode?.toUpperCase() === code.toUpperCase());
      if (p) return { month, units: p.units ?? [] };
    }
    return null;
  };
}

export async function GET(req: Request) {
  const year = Number(new URL(req.url).searchParams.get("year")) || new Date().getFullYear() + 1;
  const kept = await getKeptEstimates(year).catch(() => ({} as Awaited<ReturnType<typeof getKeptEstimates>>));
  // Imported into Skyline? The budget-year rent roll says so — lock it.
  const waiting = Object.values(kept).some((r) => r.exported && !r.locked);
  if (waiting) Object.assign(kept, await lockImported(year, kept, await budgetYearRolls(year)).catch(() => ({})));
  // The review gate (`estimateReview.ts`): each property's flagged tenants and
  // tie-out against its sign-offs — the master import is held while any is open.
  const withGate = async (k: KeptProperty | null) => (k ? { ...k, gate: keptGate(k, await getSignoffs(year, k.code).catch(() => ({}))) } : null);
  return NextResponse.json({
    year,
    properties: await Promise.all(properties().map(async (p) => ({ ...p, kept: await withGate((kept as Record<string, KeptProperty>)[p.code.toUpperCase()] ?? null) }))),
  });
}

export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  const year = Number(b?.year), code = String(b?.code ?? "");
  if (year && (b?.action === "exported" || b?.action === "unlock")) {
    const user = await budgetUser();
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
    const known = new Set(properties().map((p) => p.code));
    const codes: string[] = Array.isArray(b?.codes) ? b.codes.map(String).filter((c: string) => known.has(c)) : [];
    if (!codes.length) return NextResponse.json({ error: "No properties to " + b.action + "." }, { status: 400 });
    const by = USERS[user]?.label ?? user;
    const kept: Record<string, unknown> = {};
    for (const c of codes) kept[c] = b.action === "exported" ? await markExported(year, c, by) : await setLocked(year, c, null);
    return NextResponse.json({ kept });
  }
  if (!year || !properties().some((p) => p.code === code)) return NextResponse.json({ error: "year and a property code are required" }, { status: 400 });
  const draft = await buildBudgetDraft(code, year, 3);
  if (!draft) return NextResponse.json({ error: `No ${year - 1} figures to build ${code}'s ${year} budget from.` }, { status: 404 });
  const notes = await getLineNotes(year, draft.propertyCode).catch(() => ({}));
  const kept = await keepEstimates(draft, notes);
  return NextResponse.json({ kept: kept ? { ...kept, gate: keptGate(kept, await getSignoffs(year, kept.code).catch(() => ({}))) } : null });
}
