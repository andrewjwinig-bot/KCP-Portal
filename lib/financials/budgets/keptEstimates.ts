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
// LOCKED ONCE IMPORTED (owner: "they should all automatically be built and
// live track the budgets but once i import them they should lock"): a property
// marked imported to Skyline keeps the figures it was imported at. A later
// build leaves its tenants alone and records only what the budget says now
// (`live`), so the page can show any drift without moving what Skyline bills.

import "server-only";
import { getJSON, listJSON, storeJSON } from "@/lib/storage";
import type { BudgetDraft } from "./draft";
import { estimateRows, skylineEstimateRows } from "./estimatesByTenant";
import { budgetNoteIndex, plainWhy, speculative } from "./estimateWhy";
import type { LineNotes } from "./lineNoteStore";
import type { SkylineChargeRow } from "@/lib/cam/office/exports";
import { tenantKey } from "./keptDrift";
import { estimateSupportOf, type EstimateSupport } from "./estimateSupportPdf";

type Money = { cam: number; ins: number; ret: number; total: number };
export type KeptTenant = {
  unitRef: string; tenant: string; sqft: number;
  now: Money | null; next: Money;
  /** The last reconciliation's actual, a month (amount due ÷ 12). */
  recon?: Money | null; change: number; changePct: number | null;
  why: string[]; overridden: boolean;
  /** Why it is NOT in the Skyline import (a vacant suite on a lease-up). */
  skip?: string;
  charges: SkylineChargeRow[];
  /** The tenant's backup PDF, as data — the 3-year history, the why, the
   *  expenses with their budget notes and the snow note — so the Estimates
   *  page draws the SAME PDF the budget's CAM Estimates card does. Absent on a
   *  property kept before it existed (Refresh fills it). */
  support?: EstimateSupport;
};
export type KeptProperty = {
  code: string; name: string; year: number; reconYear?: number | null; at: string; tenants: KeptTenant[];
  /** Imported to Skyline — the figures are frozen at these. */
  locked?: { at: string; by: string };
  /** On a locked property: what the budget says NOW, each tenant's monthly
   *  total by unit, and when it was read. */
  live?: { at: string; next: Record<string, number> };
};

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
  // Vacant suites and assumed lease-ups carry no estimate today — they are
  // speculative, so they are neither shown nor imported (owner).
  return rows.filter((e) => !speculative(e)).map((e) => {
    const skip = undefined as string | undefined;
    return {
      unitRef: e.unitRef, tenant: e.tenant, sqft: e.sqft,
      now: e.now, recon: e.recon, next: e.next, change: e.change, changePct: e.changePct,
      why: plainWhy(e, ry, idx), overridden: e.overridden,
      ...(skip ? { skip } : {}),
      charges: skip ? [] : skylineEstimateRows([e], draft.budgetYear).filter((c) => c.amount !== 0),
      support: estimateSupportOf(e, {
        year: draft.budgetYear, reconYear: ry, propertyName: draft.propertyName ?? "", propertyCode: draft.propertyCode ?? "",
        notes: idx, snowAverage,
      }),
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

/** What a later build does to a property already kept: an unlocked one takes
 *  the fresh figures; a locked one keeps its own and records the budget's
 *  current monthly totals beside them. Pure. */
export function mergeKept(prior: KeptProperty | null, fresh: KeptProperty): KeptProperty {
  if (!prior?.locked) return fresh;
  return {
    ...prior,
    live: { at: fresh.at, next: Object.fromEntries(fresh.tenants.map((t) => [tenantKey(t), t.next.total])) },
  };
}

export async function keepEstimates(draft: BudgetDraft, notes?: LineNotes): Promise<KeptProperty | null> {
  if (!draft.tenantRevenue?.length || !draft.reimbursementEstimate) return null;
  const fresh: KeptProperty = {
    code: draft.propertyCode, name: draft.propertyName, year: draft.budgetYear, reconYear: draft.reimbursementEstimate?.reconYear ?? null,
    at: new Date().toISOString(), tenants: keepRowsOf(draft, notes),
  };
  const row = mergeKept(await keptOne(draft.budgetYear, draft.propertyCode), fresh);
  await storeJSON(PROP_PREFIX, propId(draft.budgetYear, draft.propertyCode), row);
  return row;
}

/** Lock (imported to Skyline) or unlock a property's kept estimates. */
export async function setLocked(year: number, code: string, lock: { at: string; by: string } | null): Promise<KeptProperty | null> {
  const row = await keptOne(year, code);
  if (!row) return null;
  const next: KeptProperty = { ...row };
  if (lock) next.locked = lock;
  else { delete next.locked; delete next.live; }
  await storeJSON(PROP_PREFIX, propId(year, code), next);
  return next;
}
