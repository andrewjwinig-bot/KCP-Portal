// THE OFFICE WORKS' SHARED ROOMS ARE COMMON AREA, NOT TENANTS (owner, 12/2026:
// "these are not tenants … even if there are dates in skyline just remove it";
// "they are common areas within office works … shouldnt count towards office
// works occupancy"). The courtesy office, the conference rooms, the break and
// lounge areas sit on 4900's roll as suites — sometimes with lease dates — so
// they read as new tenants and filled the occupancy. One rule, laid on every
// read of the roll (`composeCurrentRoll`) and at import: such a unit is marked
// `commonArea` and taken out of the property's SF — total, occupied and vacant
// alike. A room billing rent is never common area. Client-safe.

import { isSharedSpace, OFFICE_WORKS_CODE } from "@/lib/officeWorks/offices";

type U = { unitRef: string; occupantName?: string | null; isVacant?: boolean; amenity?: unknown; sqft?: number; baseRent?: number; commonArea?: boolean };
type P = { propertyCode?: string; totalSqft?: number; occupiedSqft?: number; vacantSqft?: number; units?: U[] };

export function isCommonAreaUnit(u: U, propertyCode?: string): boolean {
  if (u.commonArea) return true;
  const code = String(propertyCode ?? u.unitRef.split("-")[0]).toUpperCase();
  if (code !== OFFICE_WORKS_CODE) return false;
  if ((u.baseRent ?? 0) > 0) return false;
  return isSharedSpace(u.unitRef.split("-").slice(1).join("-"), u.occupantName ?? "");
}

/** Mark the property's common-area units and take their SF out of its totals.
 *  Idempotent: a unit already marked was already taken out. */
export function withCommonAreas<T extends P>(p: T): T {
  if (String(p.propertyCode ?? "").toUpperCase() !== OFFICE_WORKS_CODE || !Array.isArray(p.units)) return p;
  let total = p.totalSqft ?? 0, occupied = p.occupiedSqft ?? 0, vacant = p.vacantSqft ?? 0;
  let changed = false;
  const units = p.units.map((u) => {
    if (u.commonArea || !isCommonAreaUnit(u, p.propertyCode)) return u;
    changed = true;
    const sf = u.sqft ?? 0;
    total -= sf;
    if (u.isVacant && !u.amenity) vacant -= sf; else occupied -= sf;
    return { ...u, commonArea: true };
  });
  if (!changed) return p;
  return { ...p, units, totalSqft: Math.max(0, total), occupiedSqft: Math.max(0, occupied), vacantSqft: Math.max(0, vacant) };
}
