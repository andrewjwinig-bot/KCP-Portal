// A VACANT suite's leasing picture, for its unit page (owner, 12/2026: "the
// vacant unit page is altered and more geared towards leasing it up … then
// once its leased it can pivot to the occupied unit page"). Pure parts here,
// pinned by vacancy.test.ts; the loader is vacancyLoad.ts.

import { snapshotMonthKey } from "@/lib/rentroll/snapshot";

export type LastTenant = {
  name: string;
  leaseFrom: string | null;
  leaseTo: string | null;
  /** Annual base rent per SF on their last roll — the rate the space last earned. */
  rentPsf: number | null;
  /** The last roll month that showed them ("2026-10"). */
  lastSeen: string;
};

type Snap = { reportTo?: string | null; uploadedAt?: string | null; properties?: { propertyCode?: string; units?: SnapUnit[] }[] };
type SnapUnit = { unitRef?: string; occupantName?: string; isVacant?: boolean; sqft?: number; baseRent?: number; annualRentPerSqft?: number; leaseFrom?: string; leaseTo?: string };

/** The suite's last tenant: the newest roll that showed it occupied. Null
 *  when no roll on file ever did. */
export function lastTenantOf(snapshots: Snap[], unitRef: string): LastTenant | null {
  const ref = unitRef.toUpperCase();
  const code = ref.split("-")[0];
  const months = snapshots
    .map((s) => ({ s, m: snapshotMonthKey(s) }))
    .sort((a, b) => (a.m < b.m ? 1 : a.m > b.m ? -1 : 0));
  for (const { s, m } of months) {
    const prop = (s.properties ?? []).find((p) => String(p.propertyCode ?? "").toUpperCase() === code);
    const u = prop?.units?.find((x) => String(x.unitRef ?? "").toUpperCase() === ref);
    const name = String(u?.occupantName ?? "").trim();
    if (!u || u.isVacant || !name || /^vacant$/i.test(name)) continue;
    const psf = u.annualRentPerSqft || (u.sqft ? ((u.baseRent ?? 0) * 12) / u.sqft : 0);
    return {
      name, leaseFrom: u.leaseFrom || null, leaseTo: u.leaseTo || null,
      rentPsf: psf > 0 ? Math.round(psf * 100) / 100 : null, lastSeen: m,
    };
  }
  return null;
}

/** The website listing that is this suite: a roll listing is
 *  `<site>-<unit ref>`, a designed centre's `<centre slug>-<suite>`. */
export function listingForUnit<T extends { id: string }>(listings: T[], unitRef: string, centreSlug: string | null): T | null {
  const ref = unitRef.toLowerCase();
  const suite = ref.split("-").slice(1).join("-");
  return listings.find((l) => l.id.toLowerCase().endsWith(`-${ref}`))
    ?? (centreSlug ? listings.find((l) => l.id.toLowerCase() === `${centreSlug}-${suite}`) : undefined)
    ?? null;
}
