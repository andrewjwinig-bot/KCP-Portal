// THE ESTIMATES, KEPT PER PROPERTY — so the CAM / RET Estimates page can show
// every office building and shopping centre at once, and build ONE master
// Skyline charge import, without rebuilding twenty budget drafts per open
// (owner, 12/2026: "all properties can be on one master tenant charge import
// file … budgets though need to be on a per property basis"). A property's
// row is written each time its budget draft is built — opening it on the
// draft page, or "Refresh" on the Estimates page — from the SAME
// `estimateRows` the draft's CAM Estimates card reads, so the two never
// differ. ONE DOCUMENT PER PROPERTY (`budget-estimate-props/<year>-<code>`) —
// the page rebuilds three properties at once, and one shared document written
// read-modify-write would keep only the last; the old shared
// `budget-estimates/<year>` doc is still read beneath them.
//
// SIGNED OFF IS LOCKED (`estimateLock.ts`; owner, 12/23/26: "i signed off on
// all properties estimates so they should be locked since thats whats getting
// imported to skyline"). The lock is a document of ITS OWN
// (`budget-estimate-locks/<year>-<code>`): a rebuild only ever writes the kept
// row — always the budget's figures now — so no rebuild, and no failed read,
// can move or drop what was signed. The pages read the two together
// (`withLock`).

import "server-only";
import { deleteJSON, getJSON, listJSON, storeJSON } from "@/lib/storage";
import type { BudgetDraft } from "./draft";
import { estimateRows, skylineEstimateRows } from "./estimatesByTenant";
import type { ThisYearCost } from "./estimateBreakdown";
import { budgetNoteIndex, currentCost, lowEstimate, plainWhy, speculative } from "./estimateWhy";
import type { LineNotes } from "./lineNoteStore";
import type { SkylineChargeRow } from "@/lib/cam/office/exports";
import { rollShowsImport } from "./estimateImportCheck";
import { estimateSupportOf, type EstimateSupport } from "./estimateSupportPdf";
import { estimateReview, gateOf, gateText, PROPERTY_KEY, type EstimateReview, type SectionLite, type Signoffs } from "./estimateReview";
import { figuresOf, type MovedTenant } from "./signedFigures";
import { estimateSplitOf, splitMatches, type EstimateSplit } from "./estimateSplit";
import { billedAtLock, newLock, type EstimateLock } from "./estimateLock";

type Money = { cam: number; ins: number; ret: number; total: number };
export type KeptTenant = {
  unitRef: string; tenant: string; sqft: number;
  now: Money | null; next: Money;
  /** The last reconciliation's actual, a month (amount due ÷ 12). */
  recon?: Money | null; change: number; changePct: number | null;
  why: string[]; overridden: boolean;
  /** This year's bill is below what this year is costing (`lowEstimate`). */
  low?: ThisYearCost | null;
  /** What this year is costing beside what is billed — on the hover (`currentCost`). */
  actual?: ThisYearCost | null;
  /** Why it is NOT in the Skyline import (a vacant suite on a lease-up). */
  skip?: string;
  charges: SkylineChargeRow[];
  /** The tenant's backup PDF, as data — the 3-year history, the why, the
   *  expenses with their budget notes and the snow note — so the Estimates
   *  page draws the SAME PDF the budget's CAM Estimates card does. Absent on a
   *  property kept before it existed (Refresh fills it). */
  support?: EstimateSupport;
  /** The estimate expense by expense, in the tenant's own dollars
   *  (`estimateSplit.ts`). On a locked property, laid over on READ. */
  split?: EstimateSplit | null;
};
export type KeptProperty = {
  code: string; name: string; year: number; reconYear?: number | null; at: string; tenants: KeptTenant[];
  /** Signed off, so locked: `tenants` are the locked figures (`withLock`, set
   *  on READ). `exported` is the Skyline import that carried them, `seen` the
   *  rent roll that shows Skyline billing them. */
  locked?: { at: string; by: string; seen?: string; exported?: { at: string; by: string } };
  /** On a locked property: what the budget gives each tenant NOW. */
  live?: { at: string; tenants: { unitRef: string; tenant: string; total: number }[] };
  /** A Skyline import downloaded before locks had their own document
   *  (12/23/26) — what a sign-off made before it locks (`lockTenants`). */
  exported?: { at: string; by: string; tenants: KeptTenant[] };
  /** The review before the import (`estimateReview.ts`), from the same build:
   *  the tenants flagged and the tie-out. Joined with the sign-offs on read. */
  review?: EstimateReview;
  /** Set on READ (never stored): is the import held, and why. */
  gate?: KeptGate;
};

/** Is the import held, why — and whose estimates moved since which sign-off. */
export type KeptGate = { blocked: boolean; text: string; issues?: string[]; signed?: { by: string; at: string }; moved?: MovedTenant[] };

const PREFIX = "budget-estimates";
const PROP_PREFIX = "budget-estimate-props";
type Doc = { rows: Record<string, KeptProperty> };
const propId = (year: number, code: string) => `${year}-${code.toUpperCase()}`;


export function keepRowsOf(draft: Pick<BudgetDraft, "tenantRevenue" | "reimbursementEstimate" | "sections" | "budgetYear"> & Partial<Pick<BudgetDraft, "propertyCode" | "propertyName">>, notes?: LineNotes): KeptTenant[] {
  const rows = estimateRows(draft.tenantRevenue ?? [], draft.reimbursementEstimate);
  const idx = budgetNoteIndex(draft.sections, notes);
  const ry = draft.reimbursementEstimate?.reconYear ?? null;
  // The property's snow line's 3-year average, for the PDF's standing note.
  const snowAverage = (draft.sections ?? []).flatMap((sec) => (sec.lines ?? []) as { snowAverage?: Parameters<typeof estimateSupportOf>[1]["snowAverage"] }[])
    .find((l) => l.snowAverage)?.snowAverage ?? null;
  // Vacant suites, assumed lease-ups and tenants not in yet are billed nothing
  // on January 1, so they are neither shown nor imported (owner).
  return rows.filter((e) => !speculative(e)).map((e) => {
    const skip = undefined as string | undefined;
    return {
      unitRef: e.unitRef, tenant: e.tenant, sqft: e.sqft,
      now: e.now, recon: e.recon, next: e.next, change: e.change, changePct: e.changePct,
      why: plainWhy(e, ry, idx), overridden: e.overridden,
      low: lowEstimate(e), actual: currentCost(e),
      ...(skip ? { skip } : {}),
      charges: skip ? [] : skylineEstimateRows([e], draft.budgetYear).filter((c) => c.amount !== 0),
      support: estimateSupportOf(e, {
        year: draft.budgetYear, reconYear: ry, propertyName: draft.propertyName ?? "", propertyCode: draft.propertyCode ?? "",
        notes: idx, snowAverage,
      }),
      split: estimateSplitOf(e),
    };
  });
}

export async function getKeptEstimates(year: number): Promise<Record<string, KeptProperty>> {
  const doc = (await getJSON(PREFIX, String(year))) as Doc | null;
  const out: Record<string, KeptProperty> = { ...(doc?.rows ?? {}) };
  const own = ((await listJSON(PROP_PREFIX, { fresh: true }).catch(() => [])) as KeptProperty[])
    .filter((r) => r && r.year === year && r.code);
  for (const r of own) out[r.code.toUpperCase()] = r;
  return out;
}

async function keptOne(year: number, code: string): Promise<KeptProperty | null> {
  const own = (await getJSON(PROP_PREFIX, propId(year, code), { retryOnMiss: true }).catch(() => null)) as KeptProperty | null;
  if (own) return own;
  const doc = (await getJSON(PREFIX, String(year)).catch(() => null)) as Doc | null;
  return doc?.rows?.[code.toUpperCase()] ?? null;
}

export async function keepEstimates(draft: BudgetDraft, notes?: LineNotes): Promise<KeptProperty | null> {
  if (!draft.tenantRevenue?.length || !draft.reimbursementEstimate) return null;
  const est = draft.reimbursementEstimate;
  const fresh: KeptProperty = {
    code: draft.propertyCode, name: draft.propertyName, year: draft.budgetYear, reconYear: est?.reconYear ?? null,
    at: new Date().toISOString(), tenants: keepRowsOf(draft, notes),
    review: estimateReview(estimateRows(draft.tenantRevenue ?? [], est), draft.tenantRevenue ?? [], draft.sections as unknown as SectionLite[], est?.reconYear ?? null, est?.kind),
  };
  const prior = await keptOne(draft.budgetYear, draft.propertyCode);
  const row: KeptProperty = { ...fresh, ...(prior?.exported ? { exported: prior.exported } : {}) };
  await storeJSON(PROP_PREFIX, propId(draft.budgetYear, draft.propertyCode), row);
  return row;
}

const LOCK_PREFIX = "budget-estimate-locks";
// A lock read for a WRITE retries a miss and THROWS on a failed read: a lock
// that reads as missing would be made again on figures that have since moved.
const readLock = (year: number, code: string) => getJSON(LOCK_PREFIX, propId(year, code), { retryOnMiss: true }) as Promise<EstimateLock | null>;

// THE BREAKDOWN BEHIND A LOCKED ESTIMATE (`estimateSplit.ts`). A property
// locked before breakdowns existed has none in its lock, and a budget rebuild
// never writes a lock — so it is kept beside it, once, the first time the
// budget still gives exactly the locked figures. A tenant billed $65 all year
// can then be shown what that $65 was made of, whatever the budget does after.
const SPLIT_PREFIX = "budget-estimate-lock-splits";
type LockSplits = { code: string; year: number; tenants: { unitRef: string; tenant: string; split: EstimateSplit }[] };
const sameRow = (a: { unitRef: string; tenant: string }, b: { unitRef: string; tenant: string }) => a.unitRef === b.unitRef && a.tenant === b.tenant;

/** A lock with the breakdowns kept beside it, each only where it is of exactly
 *  the locked figures (a property unlocked and signed again has new ones). */
export function layKeptSplits<L extends Pick<EstimateLock, "tenants">>(lock: L, kept: LockSplits | null | undefined): L {
  if (!kept?.tenants?.length) return lock;
  return { ...lock, tenants: lock.tenants.map((t) => {
    if (t.split) return t;
    const k = kept.tenants.find((x) => sameRow(x, t))?.split;
    return k && splitMatches(k, t.next) ? { ...t, split: k } : t;
  }) };
}
/** The breakdowns a rebuilt property can add for its lock — those of exactly
 *  the locked figures, beside what was already kept. Null = nothing new. */
export function newLockSplits(lock: Pick<EstimateLock, "code" | "year" | "tenants">, row: Pick<KeptProperty, "tenants">, prior?: LockSplits | null): LockSplits | null {
  const have = layKeptSplits(lock, prior).tenants;
  const add = have.filter((t) => !t.split).flatMap((t) => {
    const s = row.tenants.find((x) => sameRow(x, t))?.split;
    return s && splitMatches(s, t.next) ? [{ unitRef: t.unitRef, tenant: t.tenant, split: s }] : [];
  });
  if (!add.length) return null;
  return { code: lock.code, year: lock.year, tenants: [...(prior?.tenants ?? []).filter((x) => !add.some((a) => sameRow(a, x))), ...add] };
}
const readSplits = (year: number, code: string) => getJSON(SPLIT_PREFIX, propId(year, code)).catch(() => null) as Promise<LockSplits | null>;
async function keepLockSplits(lock: EstimateLock, row: KeptProperty): Promise<EstimateLock> {
  const prior = await readSplits(row.year, row.code);
  const next = newLockSplits(lock, row, prior);
  if (next) await storeJSON(SPLIT_PREFIX, propId(row.year, row.code), next);
  return layKeptSplits(lock, next ?? prior);
}

export async function getLocks(year: number): Promise<Record<string, EstimateLock>> {
  const [docs, splits] = await Promise.all([
    listJSON(LOCK_PREFIX, { fresh: true }) as Promise<EstimateLock[]>,
    listJSON(SPLIT_PREFIX, { fresh: true }).catch(() => []) as Promise<LockSplits[]>,
  ]);
  return Object.fromEntries(docs.filter((l) => l?.year === year && l.code && l.tenants?.length)
    .map((l) => [l.code.toUpperCase(), layKeptSplits(l, splits.find((x) => x?.year === year && x.code?.toUpperCase() === l.code.toUpperCase()))]));
}

/** The lock on a property, made if its sign-off stands and it has none yet —
 *  a sign-off, or one given before signing off locked. */
export async function ensureLock(row: KeptProperty | null, signoffs: Signoffs | null | undefined): Promise<EstimateLock | null> {
  if (!row || !signoffs?.[PROPERTY_KEY]) return null;
  const prior = await readLock(row.year, row.code);
  if (prior) return prior;
  const fresh = newLock(row, signoffs);
  if (!fresh) return null;
  await storeJSON(LOCK_PREFIX, propId(row.year, row.code), fresh);
  return fresh;
}
/** One property's lock, for the budget's card and its sign-off. `row` is a
 *  budget just rebuilt: the breakdowns it has for the locked figures are kept. */
export async function lockFor(year: number, code: string, signoffs: Signoffs | null | undefined, row?: KeptProperty): Promise<EstimateLock | null> {
  const lock = (await readLock(year, code)) ?? await ensureLock(row ?? await keptOne(year, code), signoffs);
  if (!lock) return null;
  // Never lose the lock's figures to a breakdown that cannot be saved.
  return row ? keepLockSplits(lock, row).catch(() => lock) : layKeptSplits(lock, await readSplits(year, code));
}
/** Drop the lock, keeping a copy — it is what a Skyline import carried. */
export async function unlock(year: number, code: string): Promise<void> {
  const lock = await readLock(year, code);
  if (!lock) return;
  await storeJSON(`${LOCK_PREFIX}-released`, `${propId(year, code)}-${lock.at.replace(/\D/g, "").slice(0, 14)}`, { ...lock, released: new Date().toISOString() });
  await deleteJSON(LOCK_PREFIX, propId(year, code));
}

/** The master import was downloaded: note it on each lock it carried. */
export async function markExported(year: number, code: string, by: string): Promise<EstimateLock | null> {
  const lock = await readLock(year, code);
  if (!lock) return null;
  const next = { ...lock, exported: { at: new Date().toISOString(), by } };
  await storeJSON(LOCK_PREFIX, propId(year, code), next);
  return next;
}

/** Note on each lock the rent roll that shows Skyline billing it. `kept` says
 *  who is not in yet — not in the import, so not looked for on the roll. */
export async function markSeen(year: number, locks: Record<string, EstimateLock>,
  rollFor: (code: string) => { month: string; units: { unitRef: string; opexMonth?: number; reTaxMonth?: number }[] } | null,
  kept: Record<string, KeptProperty> = {},
): Promise<Record<string, EstimateLock>> {
  const out: Record<string, EstimateLock> = {};
  for (const [code, lock] of Object.entries(locks)) {
    const roll = lock.seen ? null : rollFor(code);
    if (!roll) continue;
    const billed = billedAtLock(lock.tenants, kept[code]?.review).map((t) => ({ unitRef: t.unitRef, charges: t.charges, now: t.now ? { cam: t.now.cam, ret: t.now.ret } : null }));
    if (!rollShowsImport(billed, roll.units)) continue;
    const [y, m] = roll.month.split("-").map(Number);
    const next = { ...lock, seen: `${new Date(y, m - 1, 1).toLocaleString("en-US", { month: "short" })} ${y} rent roll` };
    await storeJSON(LOCK_PREFIX, propId(year, code), next);
    out[code] = next;
  }
  return out;
}

/** Is a kept property's import held? A locked one (signed off) is not;
 *  one kept before the review existed is held until it is rebuilt. */
export function keptGate(p: KeptProperty, signoffs: Signoffs | null | undefined): KeptGate {
  if (p.locked) return { blocked: false, text: "" };
  if (!p.review?.fp) return { blocked: true, text: "rebuilding from the budget" };
  const g = gateOf(p.review, signoffs, figuresOf(p.tenants));
  return { blocked: g.blocked, text: gateText(g), ...(g.issues.length ? { issues: g.issues } : {}), ...(g.stale ? { signed: { by: g.stale.by, at: g.stale.at }, moved: g.moved } : {}) };
}
