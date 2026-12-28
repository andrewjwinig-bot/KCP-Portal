// Shared office-reconciliation loader: assembles tenant inputs (config + resets
// + snow exclusions) and reconciles one property/year to a BuildingReconResult.
// Used by the public tenant-link statement page so it computes the exact same
// numbers the gated CAM recon route does. (The gated route additionally builds
// the editable Final Expense Summary / contacts / warnings, which the public
// statement doesn't need.)

import "server-only";
import { reconcileBuilding } from "./compute";
import type { OfficeExpensePool } from "./types";
import { assembleTenantInputs, type OfficeLeaseConfig, type ResetInfo, type SnowExclusionInfo } from "./assemble";
import { OFFICE_RECON_FIXTURES, type OfficeReconYear } from "./registry";
import { getOverrides, mergeConfig } from "./configStore";
import { loadEscrowFromGl, ESCROW_FROM_GL_YEAR } from "../escrowGlLoad";
import { getUnitConfigs } from "./unitConfig";
import { getExpenseOverrides } from "./expenseStore";
import { finalsFromSummary, mergeExpenseSummary, mergeExpenseSummaryFromPool } from "./expenseSummary";
import { officeGlYear } from "./glYearLoad";
import { isDraftReconYear, loadDraftOfficeYear } from "./draftYearLoad";
import { createMapStore } from "@/lib/collectionStore";
import { lockedOrLive } from "../methodologyLock";
import { poolForYear } from "./billedBases";

const ADJUSTMENTS_FROM_YEAR = 2026;

type StoredReset = { resetDate: string; originalBaseYear: number | null; newBaseYear: number };
// The SAME store the leasing page writes (/api/base-year-resets). This read the
// old single document, which that store's migration deletes — so a reset entered
// on the page reached neither the reconciliation nor the estimates.
const resetStore = createMapStore<StoredReset>({
  prefix: "base-year-resets-v2",
  legacy: { prefix: "base-year-resets", id: "all", extract: (b) => (b as { resets?: Record<string, StoredReset> })?.resets ?? {} },
});
export async function loadBaseYearResets(): Promise<Record<string, ResetInfo>> {
  return resetStore.all();
}

const snowStore = createMapStore<{ effectiveMonth: number; effectiveYear: number }>({ prefix: "snow-base-exclusions" });
export async function loadSnowExclusions(): Promise<Record<string, SnowExclusionInfo>> {
  try {
    const all = await snowStore.all();
    const out: Record<string, SnowExclusionInfo> = {};
    for (const [u, ex] of Object.entries(all)) {
      if (ex && Number.isFinite(ex.effectiveMonth) && Number.isFinite(ex.effectiveYear)) {
        out[u] = { effectiveMonth: ex.effectiveMonth, effectiveYear: ex.effectiveYear };
      }
    }
    return out;
  } catch { return {}; }
}

export type LoadedOfficeRecon = {
  result: ReturnType<typeof reconcileBuilding>;
  /** The pool and FINALs the result was computed on. */
  pool: OfficeExpensePool;
  finals?: Record<string, number>;
};

/** Everything the recon page and the statements reconcile from, built in ONE
 *  place (the recon route used to rebuild it and had drifted: it ignored the
 *  unit page's total-stop setting and the GL escrow). A closed year reads its
 *  methodology from the frozen copy (methodologyLock.ts). */
export async function officeReconInputs(property: string, year: number) {
  const fixture = OFFICE_RECON_FIXTURES[property];
  // A year not keyed in the fixtures is the DRAFT year built from its rent
  // rolls (draftYear.ts) — only the year after the last closed one.
  const reconYear: OfficeReconYear | null | undefined = fixture?.byYear[year]
    ?? (fixture && isDraftReconYear(year) ? await loadDraftOfficeYear(property, year, await loadBaseYearResets()).catch(() => null) : null);
  if (!fixture || !reconYear) return null;

  const unitConfigs = await lockedOrLive("office-unit-configs", year, () => getUnitConfigs());
  const seededWithUnit: Record<string, OfficeLeaseConfig> = {};
  for (const [unitRef, base] of Object.entries(reconYear.leaseConfig)) {
    const uc = unitConfigs[unitRef] ?? {};
    seededWithUnit[unitRef] = {
      ...base,
      ...(uc.proRataPct != null ? { proRataPct: uc.proRataPct } : {}),
      ...(uc.grossUp != null ? { grossUp: uc.grossUp } : {}),
      ...(uc.aggregateBaseYear != null ? { aggregateBaseYear: uc.aggregateBaseYear } : {}),
    };
  }

  const overrides = await getOverrides(property, year);
  const config = mergeConfig(seededWithUnit, overrides);
  // From 2026 the escrow billed is READ OFF THE GL (escrowGl.ts) — op ex
  // (CAM, with any insurance charge) and RET on the tenant's suite, less the
  // 4/30 true-ups. A figure typed on the recon page still wins.
  if (year >= ESCROW_FROM_GL_YEAR) {
    const gl = await loadEscrowFromGl(property, year, reconYear.roster.map((u) => ({ unitRef: u.unitRef, name: u.occupantName, from: u.leaseFrom, to: u.movedOut ?? null }))).catch(() => null);
    if (gl?.status === "ok" && gl.result) {
      for (const [unitRef, cfg] of Object.entries(config)) {
        const g = gl.result.byUnit[unitRef];
        if (!g) continue;
        const ov = overrides[unitRef] ?? {};
        if (ov.opexEscrow == null) cfg.opexEscrow = Math.round(g.cam + g.ins);
        if (ov.retEscrow == null) cfg.retEscrow = Math.round(g.ret);
      }
    }
  }
  const resets = { ...reconYear.resets, ...(await lockedOrLive("office-resets", year, () => loadBaseYearResets())) };
  const snowExclusions = await lockedOrLive("office-snow", year, () => loadSnowExclusions());
  const tenants = assembleTenantInputs(reconYear.roster, year, config, resets, snowExclusions);

  const JV_III = new Set(["3610", "3620", "3640"]);
  // The books, except a year already billed (billedBases.ts).
  const history = poolForYear(fixture.pool, year);
  const keyed = JV_III.has(property)
    ? history
    : { ...history, opexLines: history.opexLines.filter((l) => !l.glAccount.startsWith("6990")) };
  // A year the workbooks never keyed reads its expenses off the GL (glYear.ts).
  const fromGl = await officeGlYear(property, keyed, year).catch(() => null);
  const pool = fromGl?.pool ?? keyed;
  return { fixture, reconYear, config, tenants, pool, isJvIII: JV_III.has(property), glYear: fromGl?.source ?? null };
}

/** The year's Final Expense Summary: the keyed rows where a workbook supplied
 *  them, else every schedule line off the pool (the GL, for a GL year), with
 *  the FINALs typed on the recon page laid over either. */
export async function officeExpenseSummary(property: string, year: number, pool: OfficeExpensePool, isJvIII: boolean) {
  const overrides = await getExpenseOverrides(property, year);
  const keyedRows = mergeExpenseSummary(property, year, overrides);
  const rows = keyedRows.length ? keyedRows : mergeExpenseSummaryFromPool(pool, year, overrides);
  return rows.filter((r) => r.account !== "6990-8502" || isJvIII);
}

/** Reconcile one office property/year. Returns null when there's no fixture for
 *  that property/year (the caller maps that to a 404). */
export async function loadOfficeRecon(property: string, year: number): Promise<LoadedOfficeRecon | null> {
  const inputs = await officeReconInputs(property, year);
  if (!inputs) return null;
  const { tenants, pool, isJvIII } = inputs;

  // From 2026 on, the FINAL overrides drive the recon; earlier years use the
  // seeded expense-history pool directly.
  let finals: Record<string, number> | undefined;
  if (year >= ADJUSTMENTS_FROM_YEAR) {
    const summary = await officeExpenseSummary(property, year, pool, isJvIII);
    finals = summary.length ? finalsFromSummary(summary) : undefined;
  }

  const result = reconcileBuilding(pool, tenants, year, finals);
  return { result, pool, finals };
}
