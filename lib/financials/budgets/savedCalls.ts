// A leasing call shows the moment it is SAVED (owner, 12/22/26: "i hit done and
// it didnt save my edits … it should populate live"). It had saved; the table
// only showed it once the property's whole budget had rebuilt, many seconds
// later. So the saved decision — the server's own record — is laid over the
// table's calls, and the suite's rent months are filled from it, until a rebuilt
// draft carries it. Recoveries and the totals under the budget follow with that
// rebuild. Pure; the projection's own rules are `leaseRevenue.ts`.

import type { LeaseAssumption } from "./leasingAssumptions";

/** The decisions saved since the draft was built: null = cleared. */
export type SavedCalls = Record<string, LeaseAssumption | null>;
export const callKey = (ref: string) => String(ref ?? "").trim().toUpperCase().replace(/-CU$/, "");

/** Does the draft on screen not carry this saved decision yet? */
export function isPending(saved: SavedCalls, unitRef: string, onDraft?: LeaseAssumption): boolean {
  const k = callKey(unitRef);
  if (!(k in saved)) return false;
  const s = saved[k];
  if (s === null) return !!onDraft;
  return !onDraft?.updatedAt || onDraft.updatedAt < (s.updatedAt ?? "");
}

type Call = { unitRef: string; mode: "inplace" | "vacant" | "contracted"; currentRent: number; leaseTo: string | null; assumption?: LeaseAssumption };

export function withSavedCall<C extends Call>(call: C, saved: SavedCalls): C {
  return isPending(saved, call.unitRef, call.assumption) ? { ...call, assumption: saved[callKey(call.unitRef)] ?? undefined } : call;
}

/** The first budget-year month (0–11, 12 = none) after a lease's last day. */
function monthAfter(leaseTo: string | null, year: number): number {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(leaseTo ?? "");
  if (!m) return 0;
  const y = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
  const next = new Date(y, Number(m[1]) - 1, Number(m[2]) + 1);
  return next.getFullYear() < year ? 0 : next.getFullYear() > year ? 12 : next.getMonth();
}

type Row = { unitRef: string; rent: number[]; cam: number[]; ins: number[]; ret: number[]; assumed: boolean[] };

/** The suite's row with its rent as the saved call sets it. */
export function withSavedRent<R extends Row>(row: R, call: Call | undefined, saved: SavedCalls, year: number): R {
  if (!call || !isPending(saved, call.unitRef, call.assumption)) return row;
  const a = saved[callKey(call.unitRef)];
  if (!a) return row; // undone — the lease's own months come with the rebuild
  const rent = row.rent.slice(), assumed = row.assumed.slice();
  const from = (i0: number, v: number) => { for (let i = i0; i < 12; i++) { rent[i] = Math.round(v); assumed[i] = true; } };
  const start = Math.min(12, Math.max(1, a.startMonth ?? 1)) - 1;
  if (a.kind === "stop") {
    const parts = { cam: row.cam.slice(), ins: row.ins.slice(), ret: row.ret.slice() };
    for (let i = start; i < (a.endMonth ?? 12); i++) { rent[i] = 0; parts.cam[i] = 0; parts.ins[i] = 0; parts.ret[i] = 0; assumed[i] = true; }
    return { ...row, ...parts, rent, assumed };
  }
  if (a.kind === "rent") { if (a.monthlyRent != null) from(start, a.monthlyRent); return { ...row, rent, assumed }; }
  if (call.mode === "vacant") from(a.kind === "leaseup" ? start : 0, a.kind === "leaseup" ? a.monthlyRent ?? 0 : 0);
  else if (a.kind === "renew" || a.kind === "hold") from(monthAfter(call.leaseTo, year), a.monthlyRent ?? call.currentRent);
  else if (a.kind === "vacate") from(monthAfter(call.leaseTo, year), 0);
  if (a.kind === "leaseup" && call.mode === "vacant") for (let i = 0; i < start; i++) { rent[i] = 0; }
  return { ...row, rent, assumed };
}
