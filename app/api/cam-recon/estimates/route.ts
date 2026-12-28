import { NextResponse } from "next/server";
import { buildBudgetDraft } from "@/lib/financials/budgets/draft";
import { budgetBooks } from "@/lib/financials/budgets/books";
import { getLineNotes } from "@/lib/financials/budgets/lineNoteStore";
import { ensureLock, getKeptEstimates, getLocks, keepEstimates, keptGate, lockFor, markExported, markSeen, unlock, type KeptProperty } from "@/lib/financials/budgets/keptEstimates";
import { estimatesYear, withLock, type EstimateLock } from "@/lib/financials/budgets/estimateLock";
import { PROPERTY_KEY } from "@/lib/financials/budgets/estimateReview";
import { getSignoffs, setSignoff } from "@/lib/financials/budgets/estimateSignoffStore";
import { isBudgetAuthor } from "@/lib/financials/budgets/contributors";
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
// A property signed off is LOCKED at what was signed (`estimateLock.ts`): its
// figures here are the lock's, whatever the budget does since.
//   POST { year, action: "exported", codes } → the master import was downloaded;
//        noted on each lock. A rent roll for the budget year that bills it is
//        noted too ("in Skyline" — checked on every GET, `markSeen`).
//   POST { year, action: "unlock", codes } → reopen the sign-off and follow the
//        budget again (Drew / Alison / admin)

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

/** A property as the page shows it: locked figures over the budget's, and the
 *  gate. */
function view(k: KeptProperty, lock: EstimateLock | null, signoffs: Awaited<ReturnType<typeof getSignoffs>>): KeptProperty {
  const { exported: _exported, ...row } = withLock(k, lock);
  return { ...row, gate: keptGate(row, signoffs) };
}

export async function GET(req: Request) {
  const year = Number(new URL(req.url).searchParams.get("year")) || estimatesYear();
  const kept = await getKeptEstimates(year).catch(() => ({} as Awaited<ReturnType<typeof getKeptEstimates>>));
  // Locks that can't be read are an error, never "nothing is locked".
  const locks = await getLocks(year);
  // Skyline bills it? The budget-year rent roll says so.
  if (Object.values(locks).some((l) => !l.seen)) Object.assign(locks, await markSeen(year, locks, await budgetYearRolls(year), kept).catch(() => ({})));
  const shown = async (k: KeptProperty | null) => {
    if (!k) return null;
    const signoffs = await getSignoffs(year, k.code).catch(() => ({}));
    const lock: EstimateLock | null = locks[k.code.toUpperCase()] ?? await ensureLock(k, signoffs);
    return view(k, lock, signoffs);
  };
  return NextResponse.json({
    year,
    properties: await Promise.all(properties().map(async (p) => ({ ...p, kept: await shown((kept as Record<string, KeptProperty>)[p.code.toUpperCase()] ?? null) }))),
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
    if (b.action === "unlock") {
      if (!isBudgetAuthor(user)) return NextResponse.json({ error: "Only Drew, Alison or admin can unlock the estimates." }, { status: 403 });
      // The sign-off first: a lock with none is only stale, a sign-off with no
      // lock would be locked again.
      for (const c of codes) { await setSignoff(year, c, PROPERTY_KEY, null); await unlock(year, c); }
    } else await Promise.all(codes.map((c) => markExported(year, c, by)));
    const rows = await getKeptEstimates(year);
    const locks = await getLocks(year);
    return NextResponse.json({ kept: Object.fromEntries(await Promise.all(codes.map(async (c) => {
      const row = rows[c.toUpperCase()];
      return [c, row ? view(row, locks[c.toUpperCase()] ?? null, await getSignoffs(year, c)) : null];
    }))) });
  }
  if (!year || !properties().some((p) => p.code === code)) return NextResponse.json({ error: "year and a property code are required" }, { status: 400 });
  const draft = await buildBudgetDraft(code, year, 3);
  if (!draft) return NextResponse.json({ error: `No ${year - 1} figures to build ${code}'s ${year} budget from.` }, { status: 404 });
  const notes = await getLineNotes(year, draft.propertyCode).catch(() => ({}));
  const kept = await keepEstimates(draft, notes);
  if (!kept) return NextResponse.json({ kept: null });
  const signoffs = await getSignoffs(year, kept.code).catch(() => ({}));
  return NextResponse.json({ kept: view(kept, await lockFor(year, kept.code, signoffs, kept), signoffs) });
}
