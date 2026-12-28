// THE LOCK — signed off is locked (owner, 12/23/26: "i signed off on all
// properties estimates so they should be locked since thats whats getting
// imported to skyline"). Signing a property off keeps its tenants' estimates,
// charges and backup as they stood, in a document of their own that no budget
// rebuild writes (`keptEstimates.ts`). The import, the CAM / RET Estimates page
// and the budget's CAM Estimates card all read the locked figures; the budget
// goes on moving, and what it gives now is shown beside them. Unlock reopens
// the sign-off.
//
// Pure and client-safe. Pinned by `estimateLock.test.ts`.

import { sameTenant } from "@/lib/leasing/confirmedMoveouts";
import { gateOf, isNotIn, notInOf, PROPERTY_KEY, type NotIn, type Signoff, type Signoffs } from "./estimateReview";
import { figuresOf } from "./signedFigures";
import { ESTIMATE_JUMP_MIN_DOLLARS, ESTIMATE_JUMP_PCT } from "./estimateJump";
import { speculative } from "./estimateWhy";
import type { EstimateRow } from "./estimatesByTenant";
import type { EstimateSupport } from "./estimateSupportPdf";
import { estimateSplitOf, fitSplit, type EstimateSplit } from "./estimateSplit";
import type { KeptProperty, KeptTenant } from "./keptEstimates";

export type EstimateLock = {
  code: string; year: number;
  /** The sign-off: who and when. */
  by: string; at: string;
  tenants: KeptTenant[];
  /** The Skyline import that carried these figures, as last downloaded. */
  exported?: { at: string; by: string };
  /** The rent roll that shows Skyline billing them ("Jan 2027 rent roll"). */
  seen?: string;
};

/** The figures a sign-off locks. A Skyline import downloaded AFTER it carried
 *  exactly what was signed, so those are the ones; otherwise the estimates as
 *  they stand, while the sign-off still covers them. Null = nothing to lock. */
export function lockTenants(row: KeptProperty, s: Signoff | null | undefined): KeptTenant[] | null {
  if (!s) return null;
  if (row.exported?.tenants?.length && row.exported.at >= s.at) return row.exported.tenants;
  if (!row.review?.fp || !row.tenants.length) return null;
  return gateOf(row.review, { [PROPERTY_KEY]: s }, figuresOf(row.tenants)).blocked ? null : row.tenants;
}

export function newLock(row: KeptProperty, signoffs: Signoffs | null | undefined): EstimateLock | null {
  const s = signoffs?.[PROPERTY_KEY];
  const tenants = lockTenants(row, s);
  if (!s || !tenants) return null;
  const file = row.exported && row.exported.at >= s.at ? { at: row.exported.at, by: row.exported.by } : null;
  return { code: row.code, year: row.year, by: s.by, at: s.at, tenants, ...(file ? { exported: file } : {}) };
}

/** The locked tenants to bill on January 1: one NOT IN YET (`starts`) is left
 *  out wherever a lock is read, even when it was locked before that rule
 *  (Tropical Smoothie, 2300-1879). The lock and its sign-off are not touched. */
export const billedAtLock = <T extends { unitRef: string; tenant: string }>(tenants: T[], notIn: NotIn | null | undefined): T[] =>
  notIn?.notIn?.length ? tenants.filter((t) => !isNotIn(notIn, t)) : tenants;

/** A kept property as the pages show it: the locked figures, with the budget's
 *  own beside them (`live`). */
export function withLock(row: KeptProperty, lock: EstimateLock | null | undefined): KeptProperty {
  if (!lock) return row;
  // The breakdown of the locked figure: its own, else the budget's laid over it.
  const split = (t: KeptTenant): KeptTenant => {
    const s = t.split ?? fitSplit(row.tenants.find((x) => same(x, t))?.split, t.next);
    return s ? { ...t, split: s } : t;
  };
  return {
    ...row, tenants: billedAtLock(lock.tenants, row.review).map(split),
    locked: { at: lock.at, by: lock.by, ...(lock.seen ? { seen: lock.seen } : {}), ...(lock.exported ? { exported: lock.exported } : {}) },
    live: { at: row.at, tenants: row.tenants.map((t) => ({ unitRef: t.unitRef, tenant: t.tenant, total: t.next.total })) },
  };
}

type Live = { unitRef: string; tenant: string; total: number };
const same = (a: { unitRef: string; tenant: string }, b: { unitRef: string; tenant: string }) =>
  a.unitRef.toUpperCase() === b.unitRef.toUpperCase() && (a.tenant === b.tenant || sameTenant(a.tenant, b.tenant));

/** What the budget gives a locked tenant now, when it is $1 or more off the
 *  locked estimate — 0 once the tenant has left the budget. Null = the same. */
export function driftOf(t: { unitRef: string; tenant: string; next: { total: number } }, live: Live[] | null | undefined): number | null {
  if (!live) return null;
  const now = live.find((l) => same(l, t))?.total ?? 0;
  return Math.abs(now - t.next.total) >= 1 ? now : null;
}
/** Tenants the budget estimates now who were not there at the lock — nothing
 *  bills them, so the pages say so. */
export function addedSince(tenants: { unitRef: string; tenant: string }[], live: Live[] | null | undefined): Live[] {
  return (live ?? []).filter((l) => l.total >= 1 && !tenants.some((t) => same(t, l)));
}

/** The budget card's rows with the lock laid over them: the locked figures,
 *  reasons and backup, `drift` where the budget has moved, a tenant who has
 *  left the budget kept (the import still bills them), and — last — anyone
 *  `added` since. Whoever is not in yet passes through (`speculative`). */
export type LockedRow = EstimateRow & { drift?: number | null; added?: boolean; lockedWhy?: string[]; lockedSupport?: EstimateSupport; lockedSplit?: EstimateSplit | null };
export function layLock(rows: EstimateRow[], lock: Pick<EstimateLock, "tenants"> | null | undefined): LockedRow[] {
  if (!lock) return rows;
  const real = rows.filter((e) => !speculative(e));
  const live = real.map((e) => ({ unitRef: e.unitRef, tenant: e.tenant, total: e.next.total }));
  const locked = billedAtLock(lock.tenants, notInOf(rows));
  const out: LockedRow[] = locked.map((t) => {
    const e = real.find((x) => same(x, t));
    const base: EstimateRow = e ?? { unitRef: t.unitRef, tenant: t.tenant, sqft: t.sqft, status: "contracted", now: t.now, recon: t.recon ?? null, next: t.next, change: t.change, changePct: t.changePct, why: [], reason: "", jump: null, assumed: false, overridden: t.overridden };
    const why = (["cam", "ins", "ret"] as const).flatMap((part) => {
      const w = base.why.find((x) => x.part === part);
      if (!w) return t.next[part] >= 1 || (t.now?.[part] ?? 0) >= 1
        ? [{ part, now: t.now?.[part] ?? 0, recon: t.recon?.[part] ?? null, next: t.next[part], catchUp: null, budgetChange: null, poolPct: null, overridden: false }] : [];
      if (w.next === t.next[part]) return [{ ...w, now: t.now?.[part] ?? w.now }];
      const { held: _held, computed: _computed, ...rest } = w;
      return [{ ...rest, now: t.now?.[part] ?? w.now, next: t.next[part] }];
    });
    return {
      ...base, tenant: t.tenant, now: t.now, recon: t.recon ?? base.recon, next: t.next, change: t.change, changePct: t.changePct, why, overridden: t.overridden,
      drift: driftOf(t, live), lockedWhy: t.why, ...(t.support ? { lockedSupport: t.support } : {}),
      lockedSplit: t.split ?? (e ? fitSplit(estimateSplitOf(e), t.next) : null),
    };
  });
  const added = addedSince(locked, live);
  return [...out, ...real.filter((e) => added.some((a) => same(a, e))).map((e) => ({ ...e, added: true })), ...rows.filter(speculative)];
}

/** One property's locked estimates added up, for the book's roll-up. `rows` are
 *  its estimate rows now, to leave out whoever is not in yet. */
export type LockTotals = { tenants: number; now: number; next: number; jumps: number };
export function lockTotals(lock: Pick<EstimateLock, "tenants">, rows: EstimateRow[] = []): LockTotals {
  const tenants = billedAtLock(lock.tenants, notInOf(rows));
  const jump = (t: KeptTenant) => {
    const now = t.now?.total ?? 0, d = t.next.total - now;
    return now > 0.5 && t.next.total > 0.5 && d >= ESTIMATE_JUMP_MIN_DOLLARS && (d / now) * 100 >= ESTIMATE_JUMP_PCT;
  };
  return {
    tenants: tenants.length, jumps: tenants.filter(jump).length,
    now: tenants.reduce((a, t) => a + (t.now?.total ?? 0), 0), next: tenants.reduce((a, t) => a + t.next.total, 0),
  };
}

/** The year the CAM / RET Estimates page opens on. The January estimates are
 *  imported around New Year and checked against January's rent roll, so the
 *  page stays on them until July, when the next budget season begins — "next
 *  year" alone dropped them off the page on January 1. */
export function estimatesYear(now = new Date()): number {
  return now.getMonth() < 6 ? now.getFullYear() : now.getFullYear() + 1;
}
