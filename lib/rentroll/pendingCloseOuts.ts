// Pending close-outs on the status report (owner, 12/2026: GLT Transportation,
// 4070-115, lease ended 11/30/26 and moved out, still on the rent roll because
// its open charges are not yet closed in Skyline — "move them below the totals
// as a pending close out and then count the space as vacant").
//
// A unit is a pending close-out when its Lease To has passed, it still names a
// tenant, and it bills NO rent. The no-rent test keeps a month-to-month holdover
// who is still paying occupied, and an amenity (conference / training room) is
// never a tenant. The Office Works (4900) is month-to-month by design — its
// Lease To dates roll and are not move-outs — so it is left alone.
//
// `markPendingCloseOuts` turns each such unit VACANT for the report (occupancy
// tables, the building's rent roll, the floor plans) and keeps who it was on
// `closeOutTenant` / `closeOutLeaseTo`, listed under the building's rent-roll
// Totals as a pending close-out with the space available.

import { amenityFor } from "./amenities";

const EXCLUDED_PROPERTIES = new Set(["4900"]);

function parseUs(s: string | null | undefined): Date | null {
  const m = String(s ?? "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2])) : null;
}

export function isPendingCloseOut(propertyCode: string, unit: any, today: Date): boolean {
  if (!unit || unit.isVacant || !unit.occupantName) return false;
  if (EXCLUDED_PROPERTIES.has(String(propertyCode).toUpperCase())) return false;
  if (unit.amenity || amenityFor(unit.unitRef ?? "")) return false;
  const end = parseUs(unit.leaseTo);
  if (!end) return false;
  const t = new Date(today); t.setHours(0, 0, 0, 0);
  if (end.getTime() >= t.getTime()) return false;
  const rent = Number(unit.baseRent ?? 0) || 0;
  const gross = Number(unit.grossRentTotal ?? 0) || 0;
  return rent === 0 && gross === 0;
}

/** A copy of the properties with every pending close-out counted as vacant. */
export function markPendingCloseOuts<P extends { propertyCode: string; units?: any[] }>(properties: P[], today: Date): P[] {
  return properties.map((p: any) => {
    let moved = 0;
    const units = (p.units ?? []).map((u: any) => {
      if (!isPendingCloseOut(p.propertyCode, u, today)) return u;
      moved += Number(u.sqft) || 0;
      return {
        ...u,
        isVacant: true,
        occupantName: null,
        leaseFrom: null,
        leaseTo: null,
        pendingCloseOut: true,
        closeOutTenant: u.occupantName,
        closeOutLeaseTo: u.leaseTo ?? null,
      };
    });
    if (!units.some((u: any) => u.pendingCloseOut)) return p;
    return {
      ...p,
      units,
      occupiedSqft: (Number(p.occupiedSqft) || 0) - moved,
      vacantSqft: (Number(p.vacantSqft) || 0) + moved,
    };
  });
}
