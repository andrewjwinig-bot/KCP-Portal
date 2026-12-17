// Loads the methodology review for a coming reconciliation year: every office
// and shopping-centre reconciliation, its tenants off that year's rent rolls,
// their terms read live from the unit pages and last year's recon. Kept small:
// no GL, no expenses (those move until the year closes).

import "server-only";
import { listJSON } from "@/lib/storage";
import { createMapStore } from "@/lib/collectionStore";
import { snapshotMonthKey } from "@/lib/rentroll/snapshot";
import { BASE_YEAR_SEED } from "@/lib/rentroll/baseYears";
import { tenantsForYear, carryForward } from "./draftYear";
import { officeTenant, retailTenant, sortForReview, reviewFingerprint, type ReviewBuilding } from "./reviewYear";
import { OFFICE_RECON_FIXTURES } from "./office/registry";
import { OFFICE_LEASE_TERMS } from "./office/leaseTermsSeed";
import { RETAIL_RECON_FIXTURES } from "./retail/registry";
import { getUnitConfigs } from "./office/unitConfig";
import { loadBaseYearResets, loadSnowExclusions } from "./office/loadResult";
import { getCamConfig } from "./configStorage";
import { seedCamConfig } from "./retailConfigSeed";
import { isBilledQuarterly } from "./retail/quarterly";
import { getReviewMarks, type ReviewMarks } from "./reviewStore";

const tenantMetaStore = createMapStore<{ baseYear?: number | string | null }>({
  prefix: "tenant-meta-v2",
  legacy: { prefix: "tenant-meta", id: "all", extract: (b) => (b as Record<string, { baseYear?: number | string | null }>) ?? {} },
});

/** Last year's exclusion carries only when it is about the LEASE (gross, an
 *  amenity, not a CAM tenant) — "commences 2026 (no 2025 occupancy)", "zero-day
 *  occupancy" or a former tenant's note was about that year alone. */
export function carriedExclusion(reason: string | undefined): string | undefined {
  if (!reason) return undefined;
  if (/no \d{4} occupancy|zero-day|commences|former/i.test(reason)) return undefined;
  return /gross|amenity|not a cam tenant/i.test(reason) ? reason : undefined;
}

/** Parkwood's office suites are 7010-2xx; the rest of 7010 is retail. */
const isParkwoodOffice = (unitRef: string) => /^7010-2\d\d$/i.test(unitRef);

export type ReviewBuildingWithMarks = ReviewBuilding & { fingerprint: string; marks: ReviewMarks };

/** Each recon building's review for `year`, office first, then the centres. */
export async function loadReviewYear(year: number): Promise<ReviewBuildingWithMarks[]> {
  const snapshots = (await listJSON("rentroll-history", { fresh: true })) as { reportTo?: string; uploadedAt?: string; properties?: never[] }[];
  const months = snapshots.map((s) => snapshotMonthKey(s)).filter((k) => k.startsWith(`${year}-`)).sort();
  const through = months.length ? Number(months[months.length - 1].slice(5)) : 0;
  const rollThrough = months.length ? months[months.length - 1] : null;
  const prior = year - 1;

  const [unitConfigs, resets, snow, meta] = await Promise.all([
    getUnitConfigs(), loadBaseYearResets(), loadSnowExclusions(), tenantMetaStore.all().catch(() => ({})),
  ]);
  const baseYearOf = (u: string) => {
    const v = (meta as Record<string, { baseYear?: number | string | null }>)[u]?.baseYear ?? BASE_YEAR_SEED[u];
    const n = Number(v);
    return Number.isFinite(n) && n > 1900 ? n : null;
  };

  const out: ReviewBuilding[] = [];
  if (through) {
    for (const f of Object.values(OFFICE_RECON_FIXTURES)) {
      const last = f.byYear[prior];
      const yt = tenantsForYear(snapshots, [f.propertyCode], year, { throughMonth: through });
      const { tenants, gone } = carryForward(yt, (last?.roster ?? []).filter((u) => !u.isVacant).map((u) => ({ unitRef: u.unitRef, name: u.occupantName, sqft: u.sqft })));
      const allResets = { ...(last?.resets ?? {}), ...resets };
      out.push({
        code: f.propertyCode, name: f.name, kind: "office", year, rollThrough,
        tenants: sortForReview(tenants.map((t) => officeTenant(t, year, {
          prior: last?.leaseConfig[t.unitRef],
          unit: unitConfigs[t.unitRef],
          metaBaseYear: baseYearOf(t.unitRef),
          reset: allResets[t.unitRef],
          lease: OFFICE_LEASE_TERMS[t.unitRef],
          snow: snow[t.unitRef],
          excluded: carriedExclusion(t.status === "continuing" ? last?.excludedUnits?.[t.unitRef] : undefined),
        }))),
        gone,
      });
    }
    for (const f of Object.values(RETAIL_RECON_FIXTURES)) {
      const last = f.byYear[prior];
      const rollCode = f.propertyCode === "7010O" ? "7010" : f.propertyCode;
      const suiteFilter = f.propertyCode === "7010O" ? isParkwoodOffice : f.propertyCode === "7010" ? (u: string) => !isParkwoodOffice(u) : undefined;
      const yt = tenantsForYear(snapshots, [rollCode], year, { throughMonth: through, suiteFilter });
      const priorRoster = (last?.roster ?? []).filter((u) => !u.vacant);
      const { tenants, gone } = carryForward(yt, priorRoster.map((u) => ({ unitRef: u.unitRef, name: u.name, sqft: u.sqft })));
      const configs = new Map(await Promise.all(tenants.map(async (t) => [t.unitRef, (await getCamConfig(t.unitRef).catch(() => null)) ?? seedCamConfig(t.unitRef)] as const)));
      out.push({
        code: f.propertyCode, name: f.propertyCode === "7010O" ? "Parkwood — Office Suites" : f.name, kind: "retail", year, rollThrough,
        tenants: sortForReview(tenants.map((t) => retailTenant(t, year, {
          code: f.propertyCode, gla: f.gla, config: configs.get(t.unitRef) ?? null,
          prior: priorRoster.find((u) => u.unitRef === t.unitRef),
          quarterly: isBilledQuarterly(t.unitRef),
        }))),
        gone,
      });
    }
  }
  const marks = await Promise.all(out.map((b) => getReviewMarks(year, b.code)));
  return out.map((b, i) => ({ ...b, fingerprint: reviewFingerprint(b), marks: marks[i] }));
}
