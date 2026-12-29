// A RECONCILIATION YEAR NOT YET KEYED, built from that year's rent rolls
// (owner, 12/17/26: "begin the framework of 2026 cam recs"). The roster is
// every tenant on any of the year's rolls (draftYear.ts — movers prorated);
// each continuing tenant carries last year's terms (a reset already in force
// moves its base year); a new one takes the terms read from its lease
// (leaseTermsSeed.ts), else what the unit page holds (share + base year), else
// nothing — and the recon page says it is missing. Escrow is the GL's
// (escrowGl.ts); expenses are the GL's (glYear.ts). Pure.

import type { DraftTenant } from "../draftYear";
import type { OfficeLeaseConfig, ResetInfo, RosterUnit } from "./assemble";
import type { OfficeReconYear } from "./registry";
import { OFFICE_LEASE_TERMS } from "./leaseTermsSeed";

const isoToUS = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return `${m}/${d}/${y}`; };

/** Last year's exclusion carries only when it is about the LEASE. */
export function carriedExclusion(reason: string | undefined): string | undefined {
  if (!reason) return undefined;
  if (/no \d{4} occupancy|zero-day|commences|former/i.test(reason)) return undefined;
  return /gross|amenity|not a cam tenant/i.test(reason) ? reason : undefined;
}

export function draftOfficeYear(
  year: number,
  tenants: DraftTenant[],
  prior: OfficeReconYear | undefined,
  live: { resets: Record<string, ResetInfo>; unitShare: Record<string, number | undefined>; metaBaseYear: Record<string, number | null> },
): OfficeReconYear {
  const roster: RosterUnit[] = tenants.map((t) => ({
    unitRef: t.unitRef,
    occupantName: t.name,
    sqft: t.sqft,
    isVacant: false,
    leaseFrom: t.movedInUS ?? t.leaseFrom,
    leaseTo: t.leaseTo,
    movedOut: t.movedOutISO ? isoToUS(t.movedOutISO) : null,
    opexMonth: 0,
    reTaxMonth: 0,
  }));
  const leaseConfig: Record<string, OfficeLeaseConfig> = {};
  const excludedUnits: Record<string, string> = {};
  const resets: Record<string, ResetInfo> = {};
  const start = `${year}-01-01`;
  for (const t of tenants) {
    const p = t.status === "continuing" ? prior?.leaseConfig[t.unitRef] : undefined;
    const ex = t.status === "continuing" ? carriedExclusion(prior?.excludedUnits?.[t.unitRef]) : undefined;
    if (ex) { excludedUnits[t.unitRef] = ex; continue; }
    const r = live.resets[t.unitRef] ?? prior?.resets?.[t.unitRef];
    if (r && r.resetDate.startsWith(String(year))) resets[t.unitRef] = r;
    if (p) {
      const { opexEscrow: _o, retEscrow: _r, ...terms } = p;
      leaseConfig[t.unitRef] = { ...terms, baseYear: r && r.resetDate <= start ? r.newBaseYear : p.baseYear };
      continue;
    }
    const lease = OFFICE_LEASE_TERMS[t.unitRef];
    if (lease) {
      leaseConfig[t.unitRef] = { baseYear: lease.baseYear, grossUp: lease.grossUp, proRataPct: lease.proRataPct, aggregateBaseYear: lease.aggregateBaseYear };
      continue;
    }
    const share = live.unitShare[t.unitRef], base = live.metaBaseYear[t.unitRef];
    if (share != null && base != null) leaseConfig[t.unitRef] = { baseYear: base, grossUp: true, proRataPct: share };
  }
  return { roster, leaseConfig, resets, excludedUnits };
}
