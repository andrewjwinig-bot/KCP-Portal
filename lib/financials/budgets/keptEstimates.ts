// THE ESTIMATES, KEPT PER PROPERTY — so the CAM / RET Estimates page can show
// every office building and shopping centre at once, and build ONE master
// Skyline charge import, without rebuilding twenty budget drafts per open
// (owner, 12/2026: "all properties can be on one master tenant charge import
// file … budgets though need to be on a per property basis"). A property's
// row is written each time its budget draft is built — opening it on the
// draft page, or "Refresh" on the Estimates page — from the SAME
// `estimateRows` the draft's CAM Estimates card reads, so the two never
// differ. `budget-estimates/<year>`, one row per property.

import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import type { BudgetDraft } from "./draft";
import { estimateRows, skylineEstimateRows } from "./estimatesByTenant";
import { budgetNoteIndex, plainWhy, speculative } from "./estimateWhy";
import type { LineNotes } from "./lineNoteStore";
import type { SkylineChargeRow } from "@/lib/cam/office/exports";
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
export type KeptProperty = { code: string; name: string; year: number; reconYear?: number | null; at: string; tenants: KeptTenant[] };

const PREFIX = "budget-estimates";
type Doc = { rows: Record<string, KeptProperty> };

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
  return doc?.rows ?? {};
}

export async function keepEstimates(draft: BudgetDraft, notes?: LineNotes): Promise<KeptProperty | null> {
  if (!draft.tenantRevenue?.length || !draft.reimbursementEstimate) return null;
  const row: KeptProperty = {
    code: draft.propertyCode, name: draft.propertyName, year: draft.budgetYear, reconYear: draft.reimbursementEstimate?.reconYear ?? null,
    at: new Date().toISOString(), tenants: keepRowsOf(draft, notes),
  };
  const doc = ((await getJSON(PREFIX, String(draft.budgetYear))) as Doc | null) ?? { rows: {} };
  doc.rows = { ...(doc.rows ?? {}), [draft.propertyCode.toUpperCase()]: row };
  await storeJSON(PREFIX, String(draft.budgetYear), doc);
  return row;
}
