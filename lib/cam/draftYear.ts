// Who a reconciliation year covers, read off THAT YEAR'S rent rolls.
//
// A recon must reconcile every tenant who occupied space during the year, not
// just the ones on the December roll — a tenant who left in June still owes
// (or is owed) for January–June. So each month of the year is read as its own
// roll (`rollAsOf`, each property as of that month) and every tenant seen in
// any of them is kept, with the months they were there.
//
// Then each is compared with the roster of the year BEFORE: a tenant in the
// same suite under the same name CARRIES its methodology forward; anyone else
// is NEW and their methodology has to come from their lease (share, admin
// fee, exclusions, caps, base year) before the year can be reconciled.
//
// Pure — the loader (draftYearLoad.ts) feeds it the snapshots.

import { rollAsOf } from "@/lib/rentroll/current";
import { isPendingCloseOut } from "@/lib/rentroll/pendingCloseOuts";
import { sameTenant } from "@/lib/leasing/confirmedMoveouts";

type Unit = {
  unitRef: string;
  occupantName?: string | null;
  isVacant?: boolean;
  amenity?: unknown;
  commonArea?: boolean;
  sqft?: number;
  leaseFrom?: string | null;
  leaseTo?: string | null;
  baseRent?: number;
  grossRentTotal?: number;
};
type Snap = { reportTo?: string | null; uploadedAt?: string | null; properties?: { propertyCode: string; units?: Unit[] }[] };

export type YearTenant = {
  unitRef: string;
  name: string;
  sqft: number;
  leaseFrom: string | null;
  leaseTo: string | null;
  /** Months (1–12) the roll showed them occupying the suite. */
  months: number[];
  /** On the year's last roll — there at year end. */
  atYearEnd: boolean;
  /** "M/D/YYYY" move-in when it fell inside the year (else null — all year). */
  movedInUS: string | null;
  /** ISO move-out when they left inside the year (else null). */
  movedOutISO: string | null;
  /** Fraction of the year occupied, by days (move-in / move-out above). */
  occPct: number;
};

const isOccupant = (u: Unit) =>
  !u.isVacant && !u.amenity && !u.commonArea && !!u.occupantName && !/^vacant\b/i.test(String(u.occupantName).trim());

function parseUS(s: string | null | undefined): Date | null {
  const m = String(s ?? "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  return m ? new Date(Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2]))) : null;
}
const usOf = (d: Date) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`;
const isoOf = (d: Date) => d.toISOString().slice(0, 10);
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0));

/**
 * Every tenant who occupied space in `codes` during `year`, read month by
 * month. `suiteFilter` narrows a roll to part of a property (7010's office
 * suites). `throughMonth` stops at the last month with a roll of its own, so a
 * year still in progress does not read a tenant as there in months to come.
 */
export function tenantsForYear(
  snapshots: Snap[],
  codes: string[],
  year: number,
  opts: { throughMonth?: number; suiteFilter?: (unitRef: string) => boolean } = {},
): YearTenant[] {
  const through = Math.min(12, Math.max(1, opts.throughMonth ?? 12));
  const want = new Set(codes.map((c) => c.toUpperCase()));
  type Acc = YearTenant & { lastSeenMonth: number };
  const found: Acc[] = [];
  for (let m = 1; m <= through; m++) {
    const roll = rollAsOf(snapshots, `${year}-${String(m).padStart(2, "0")}`);
    if (!roll) continue;
    const monthEnd = lastDay(year, m);
    for (const p of roll.properties ?? []) {
      if (!want.has(String(p.propertyCode).toUpperCase())) continue;
      for (const u of p.units ?? []) {
        if (!isOccupant(u)) continue;
        if (opts.suiteFilter && !opts.suiteFilter(u.unitRef)) continue;
        // Moved out at lease end but still on the roll billing nothing: gone.
        if (isPendingCloseOut(p.propertyCode, u, monthEnd)) continue;
        const name = String(u.occupantName).trim();
        let t = found.find((x) => x.unitRef === u.unitRef && sameTenant(x.name, name));
        if (!t) {
          t = { unitRef: u.unitRef, name, sqft: 0, leaseFrom: null, leaseTo: null, months: [], atYearEnd: false, movedInUS: null, movedOutISO: null, occPct: 1, lastSeenMonth: 0 };
          found.push(t);
        }
        if (!t.months.includes(m)) t.months.push(m);
        // The latest roll's figures win (a renewal, a corrected SF).
        t.name = name;
        t.sqft = Number(u.sqft) || 0;
        t.leaseFrom = u.leaseFrom ?? t.leaseFrom;
        t.leaseTo = u.leaseTo ?? t.leaseTo;
        t.lastSeenMonth = m;
      }
    }
  }

  const yearStart = Date.UTC(year, 0, 1);
  const yearEnd = Date.UTC(year, 11, 31);
  const days = (yearEnd - yearStart) / 86_400_000 + 1;
  return found.map(({ lastSeenMonth, ...t }) => {
    const atYearEnd = lastSeenMonth === through;
    // In from the lease's start when it fell in the year; else from the first
    // month the roll showed them (a roll keyed late), else all year.
    const from = parseUS(t.leaseFrom);
    const firstMonth = Math.min(...t.months);
    let inDate: Date | null = null;
    if (from && from.getTime() > yearStart && from.getTime() <= yearEnd) inDate = from;
    else if (firstMonth > 1 && !(from && from.getTime() <= yearStart)) inDate = new Date(Date.UTC(year, firstMonth - 1, 1));
    // Out at the lease's end if it fell in their last month on the roll;
    // else the end of that month. Only for a tenant gone by year end.
    let outDate: Date | null = null;
    if (!atYearEnd) {
      const end = parseUS(t.leaseTo);
      const lastEnd = lastDay(year, lastSeenMonth);
      outDate = end && end.getTime() <= lastEnd.getTime() && end.getTime() >= Date.UTC(year, lastSeenMonth - 1, 1) ? end : lastEnd;
    }
    const a = inDate ? inDate.getTime() : yearStart;
    const b = outDate ? outDate.getTime() : yearEnd;
    const occPct = Math.max(0, Math.min(1, ((b - a) / 86_400_000 + 1) / days));
    return {
      ...t,
      months: t.months.sort((x, y) => x - y),
      atYearEnd,
      movedInUS: inDate ? usOf(inDate) : null,
      movedOutISO: outDate ? isoOf(outDate) : null,
      occPct: Math.round(occPct * 10_000) / 10_000,
    };
  }).sort((x, y) => x.unitRef.localeCompare(y.unitRef, undefined, { numeric: true }));
}

export type CarryStatus =
  /** Same suite, same tenant as last year's reconciliation. */
  | "continuing"
  /** Not on last year's reconciliation — the lease decides its methodology. */
  | "new";

export type DraftTenant = YearTenant & {
  status: CarryStatus;
  /** Last year's SF for a continuing tenant whose SF moved. */
  priorSqft: number | null;
  /** Last year's tenant in the suite when the suite changed hands. */
  priorTenant: string | null;
};

/** Each year tenant against last year's reconciliation roster. */
export function carryForward(
  tenants: YearTenant[],
  prior: { unitRef: string; name: string; sqft: number }[],
): { tenants: DraftTenant[]; gone: { unitRef: string; name: string }[] } {
  const out: DraftTenant[] = tenants.map((t) => {
    const same = prior.find((p) => p.unitRef === t.unitRef && sameTenant(p.name, t.name));
    const other = same ? null : prior.find((p) => p.unitRef === t.unitRef) ?? null;
    return {
      ...t,
      status: same ? "continuing" : "new",
      priorSqft: same && Math.round(same.sqft) !== Math.round(t.sqft) ? same.sqft : null,
      priorTenant: other ? other.name : null,
    };
  });
  const gone = prior
    .filter((p) => !tenants.some((t) => t.unitRef === p.unitRef && sameTenant(p.name, t.name)))
    .map((p) => ({ unitRef: p.unitRef, name: p.name }));
  return { tenants: out, gone };
}
