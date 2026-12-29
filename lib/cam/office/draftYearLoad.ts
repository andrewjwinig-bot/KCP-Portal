// Loads a draft office recon year (draftYear.ts): the year's rolls, last
// year's recon, the live unit pages. Only the year after the last closed one.

import "server-only";
import { listJSON } from "@/lib/storage";
import { createMapStore } from "@/lib/collectionStore";
import { snapshotMonthKey } from "@/lib/rentroll/snapshot";
import { BASE_YEAR_SEED } from "@/lib/rentroll/baseYears";
import { tenantsForYear, carryForward } from "../draftYear";
import { CLOSED_RECON_THROUGH } from "../methodologyLock";
import { draftOfficeYear } from "./draftYear";
import { OFFICE_RECON_FIXTURES, type OfficeReconYear } from "./registry";
import { getUnitConfigs } from "./unitConfig";

const tenantMeta = createMapStore<{ baseYear?: number | string | null }>({
  prefix: "tenant-meta-v2",
  legacy: { prefix: "tenant-meta", id: "all", extract: (b) => (b as Record<string, { baseYear?: number | string | null }>) ?? {} },
});

/** The draft year: the one after the last closed recon, once it has a roll. */
export const isDraftReconYear = (year: number) => year === CLOSED_RECON_THROUGH + 1;

export async function loadDraftOfficeYear(code: string, year: number, resets: Record<string, import("./assemble").ResetInfo>): Promise<OfficeReconYear | null> {
  const f = OFFICE_RECON_FIXTURES[code];
  if (!f || !isDraftReconYear(year)) return null;
  const snaps = (await listJSON("rentroll-history", { fresh: true })) as { reportTo?: string; uploadedAt?: string; properties?: never[] }[];
  const months = snaps.map((s) => snapshotMonthKey(s)).filter((k) => k.startsWith(`${year}-`)).sort();
  if (!months.length) return null;
  const prior = f.byYear[year - 1];
  const yt = tenantsForYear(snaps, [code], year, { throughMonth: Number(months[months.length - 1].slice(5)) });
  const { tenants } = carryForward(yt, (prior?.roster ?? []).filter((u) => !u.isVacant).map((u) => ({ unitRef: u.unitRef, name: u.occupantName, sqft: u.sqft })));
  const [units, meta] = await Promise.all([getUnitConfigs(), tenantMeta.all().catch(() => ({}))]);
  const metaBaseYear: Record<string, number | null> = {};
  const unitShare: Record<string, number | undefined> = {};
  for (const t of tenants) {
    const v = Number((meta as Record<string, { baseYear?: unknown }>)[t.unitRef]?.baseYear ?? BASE_YEAR_SEED[t.unitRef]);
    metaBaseYear[t.unitRef] = Number.isFinite(v) && v > 1900 ? v : null;
    unitShare[t.unitRef] = units[t.unitRef]?.proRataPct;
  }
  return draftOfficeYear(year, tenants, prior, { resets, unitShare, metaBaseYear });
}
