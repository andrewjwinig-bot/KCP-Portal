// WHAT A RENT ROLL IMPORT CHANGED (owner, 12/2026: "do the same for the rent
// roll import" — as the Rent Schedule re-import now pops up its changes).
//
// Each property in the file against the roll that was CURRENT for it just
// before the import (`composeCurrentRoll` over the snapshots as they stood) —
// so a re-run of the same month and next month's roll both compare with what
// the portal was showing. Only the properties in the file are compared: a
// partial import (office only) says nothing about the rest.
//
// Suite by suite: a tenant in, out or swapped (judged by `sameTenant`, so name
// drift is not a change), base rent, CAM, RE tax and other, SF, and the lease
// dates — a later Lease To is a renewal. Under $1 a month is rounding.
//
// Pure — no storage, no I/O.

import { sameTenant } from "@/lib/leasing/confirmedMoveouts";
import { isCommonAreaUnit } from "./commonArea";

type Unit = {
  unitRef: string; occupantName: string; isVacant: boolean; amenity?: unknown; sqft: number;
  leaseFrom: string | null; leaseTo: string | null;
  baseRent: number; opexMonth: number; reTaxMonth: number; otherMonth: number;
};
type Prop = { propertyCode: string; units?: Unit[] };
type Roll = { properties?: Prop[] } | null | undefined;

export type RollChangeKind = "new-tenant" | "vacated" | "replaced" | "renewed" | "changed" | "added" | "removed";

export type RollSuiteChange = {
  propertyCode: string;
  unitRef: string;
  tenant: string;
  /** The occupant the previous roll named, where it differs. */
  priorTenant?: string;
  kind: RollChangeKind;
  /** Each change in words: "Base rent $2,000 → $2,100/mo". */
  changes: string[];
  /** Monthly gross (rent + CAM + tax + other) before and now. */
  grossBefore: number;
  grossAfter: number;
  sqft: number;
};

export type RollPropertyChange = {
  propertyCode: string;
  /** No earlier roll carried it. */
  isNew: boolean;
  grossBefore: number; grossAfter: number;
  occupiedBefore: number; occupiedAfter: number;
  totalBefore: number; totalAfter: number;
  suites: number;
};

export type RollChanges = {
  at: string;
  by: string | null;
  month: string;
  grossBefore: number;
  grossAfter: number;
  suites: RollSuiteChange[];
  properties: RollPropertyChange[];
};

const MIN = 1;
const r2 = (n: number) => Math.round(n * 100) / 100;
const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const date = (iso: string | null) => {
  if (!iso) return "none";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${String(d.getUTCFullYear()).slice(2)}`;
};
const occupied = (u: Unit) => !u.isVacant && !u.amenity && !!u.occupantName && !/^vacant\b/i.test(u.occupantName.trim());
const gross = (u: Unit | undefined) => (u && occupied(u) ? r2((u.baseRent || 0) + (u.opexMonth || 0) + (u.reTaxMonth || 0) + (u.otherMonth || 0)) : 0);
const sumBy = (units: Unit[], f: (u: Unit) => number) => r2(units.reduce((a, u) => a + f(u), 0));

const FIELDS: [keyof Unit, string][] = [["baseRent", "Base rent"], ["opexMonth", "CAM"], ["reTaxMonth", "RE tax"], ["otherMonth", "Other"]];

/** The money / size / date changes on one suite whose occupant stayed. */
function fieldChanges(a: Unit, b: Unit): string[] {
  const out: string[] = [];
  for (const [k, label] of FIELDS) {
    const x = Number(a[k]) || 0, y = Number(b[k]) || 0;
    if (Math.abs(y - x) >= MIN) out.push(`${label} ${usd(x)} → ${usd(y)}/mo`);
  }
  if (Math.abs((b.sqft || 0) - (a.sqft || 0)) >= 1) out.push(`SF ${Math.round(a.sqft || 0).toLocaleString("en-US")} → ${Math.round(b.sqft || 0).toLocaleString("en-US")}`);
  if ((a.leaseTo ?? "") !== (b.leaseTo ?? "")) {
    const later = a.leaseTo && b.leaseTo && b.leaseTo > a.leaseTo;
    out.push(`${later ? "Renewed — lease to" : "Lease to"} ${date(a.leaseTo)} → ${date(b.leaseTo)}`);
  }
  if ((a.leaseFrom ?? "") !== (b.leaseFrom ?? "")) out.push(`Lease from ${date(a.leaseFrom)} → ${date(b.leaseFrom)}`);
  return out;
}

/** Compare the properties in `imported` with how `previous` (the roll current
 *  before the import) carried them. */
export function diffRentRoll(previous: Roll, imported: Roll, meta: { at: string; by: string | null; month: string }): RollChanges {
  const prevBy = new Map((previous?.properties ?? []).map((p) => [String(p.propertyCode).toUpperCase(), p]));
  const suites: RollSuiteChange[] = [];
  const properties: RollPropertyChange[] = [];

  for (const p of imported?.properties ?? []) {
    const code = String(p.propertyCode).toUpperCase();
    // The Office Works' shared rooms (conference rooms, the courtesy office,
    // the break / lounge areas) are common area, not tenants — even when
    // Skyline gives them lease dates (owner, 12/2026).
    const common = (u: Unit) => !!u.amenity || isCommonAreaUnit(u as any, code);
    const now = (p.units ?? []).filter((u) => !common(u));
    const prior = prevBy.get(code);
    const was = (prior?.units ?? []).filter((u) => !common(u));
    const pcStart = suites.length;

    if (prior) {
      const wasBy = new Map(was.map((u) => [u.unitRef.toUpperCase(), u]));
      const nowBy = new Map(now.map((u) => [u.unitRef.toUpperCase(), u]));
      // A tenant who only moved suites is not a new tenant or a move-out.
      const wasNames = was.filter(occupied).map((u) => u.occupantName);
      const nowNames = now.filter(occupied).map((u) => u.occupantName);
      for (const ref of new Set([...wasBy.keys(), ...nowBy.keys()])) {
        const a = wasBy.get(ref), b = nowBy.get(ref);
        const row = (kind: RollChangeKind, changes: string[], tenant: string, priorTenant?: string): RollSuiteChange => ({
          propertyCode: code, unitRef: (b ?? a)!.unitRef, tenant, priorTenant, kind, changes,
          grossBefore: gross(a), grossAfter: gross(b), sqft: (b ?? a)!.sqft || 0,
        });
        if (!a) {
          suites.push(row("added", [occupied(b!) ? `New on the roll — ${b!.occupantName}` : "New suite on the roll (vacant)"], occupied(b!) ? b!.occupantName : ""));
          continue;
        }
        if (!b) {
          suites.push(row("removed", ["No longer on the roll"], occupied(a) ? a.occupantName : ""));
          continue;
        }
        const ao = occupied(a), bo = occupied(b);
        if (!ao && !bo) {
          const f = fieldChanges(a, b).filter((s) => s.startsWith("SF"));
          if (f.length) suites.push(row("changed", f, ""));
          continue;
        }
        if (ao && !bo) {
          const moved = nowNames.some((n) => sameTenant(n, a.occupantName));
          suites.push(row("vacated", [moved ? `Now vacant — ${a.occupantName} moved to another suite` : `Now vacant — ${a.occupantName} is off the roll`], "", a.occupantName));
          continue;
        }
        if (!ao && bo) {
          const moved = wasNames.some((n) => sameTenant(n, b.occupantName));
          suites.push(row("new-tenant", [`${moved ? "Moved in from another suite" : "New tenant"}${b.leaseFrom ? ` — lease from ${date(b.leaseFrom)}` : ""}${b.baseRent ? `, ${usd(b.baseRent)}/mo base rent` : ""}`], b.occupantName));
          continue;
        }
        if (!sameTenant(a.occupantName, b.occupantName)) {
          suites.push(row("replaced", [`New tenant (was ${a.occupantName})${b.baseRent ? ` — ${usd(b.baseRent)}/mo base rent` : ""}`], b.occupantName, a.occupantName));
          continue;
        }
        const f = fieldChanges(a, b);
        if (f.length) suites.push(row(f.some((s) => s.startsWith("Renewed")) ? "renewed" : "changed", f, b.occupantName));
      }
    }

    const occSf = (us: Unit[]) => sumBy(us.filter(occupied), (u) => u.sqft || 0);
    const totSf = (us: Unit[]) => sumBy(us, (u) => u.sqft || 0);
    const pc = suites.length - pcStart;
    const grossBefore = sumBy(was, gross), grossAfter = sumBy(now, gross);
    if (!prior || pc > 0 || Math.abs(grossAfter - grossBefore) >= MIN) {
      properties.push({
        propertyCode: code, isNew: !prior,
        grossBefore: prior ? grossBefore : 0, grossAfter,
        occupiedBefore: prior ? occSf(was) : 0, occupiedAfter: occSf(now),
        totalBefore: prior ? totSf(was) : 0, totalAfter: totSf(now),
        suites: pc,
      });
    }
  }

  const ORDER: Record<RollChangeKind, number> = { "new-tenant": 0, replaced: 1, vacated: 2, renewed: 3, changed: 4, added: 5, removed: 6 };
  suites.sort((x, y) => x.propertyCode.localeCompare(y.propertyCode) || ORDER[x.kind] - ORDER[y.kind] || x.unitRef.localeCompare(y.unitRef, undefined, { numeric: true }));
  properties.sort((a, b) => a.propertyCode.localeCompare(b.propertyCode));
  return {
    ...meta,
    grossBefore: r2(properties.reduce((a, p) => a + p.grossBefore, 0)),
    grossAfter: r2(properties.reduce((a, p) => a + p.grossAfter, 0)),
    suites, properties,
  };
}
