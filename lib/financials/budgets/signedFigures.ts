// WHAT A SIGN-OFF WAS GIVEN ON, and which tenants have moved since.
//
// A property's estimates get one sign-off (`estimateReview.ts`). It used to
// hold only while a fingerprint of everything matched — the budget's recovery
// totals included — so ANY dollar of budget change undid it: on 12/22/26 all
// fourteen sign-offs the owner had just made read "not signed off yet", four of
// them with no tenant's estimate changed at all (owner: "thats not true … i
// approved like all the properties estimates already"). Now the figures are
// kept with the sign-off, and it stands until a tenant's own monthly charge
// moves more than MOVE_FLOOR, or a charge appears or disappears. What moved is
// named, tenant by tenant, so re-approving is reading those lines only.
//
// Pure and client-safe. Pinned by `signedFigures.test.ts`.

import SIGNED from "./signedFigures.json";

/** A monthly charge moving by this much or less keeps the sign-off. Measured
 *  against the SIGNED figure, so small moves cannot creep past it. */
export const MOVE_FLOOR = 25;

export type SignedFigure = { unitRef: string; tenant?: string; cam: number; ins: number; ret: number };
export type MovedTenant = { unitRef: string; tenant: string; from: number | null; to: number | null };

type Row = { unitRef: string; tenant?: string; next: { cam: number; ins: number; ret: number } };
export const figuresOf = (rows: Row[]): SignedFigure[] =>
  rows.map((e) => ({ unitRef: e.unitRef, tenant: e.tenant ?? "", cam: Math.round(e.next.cam), ins: Math.round(e.next.ins), ret: Math.round(e.next.ret) }));

const PARTS = ["cam", "ins", "ret"] as const;
const total = (f: SignedFigure) => f.cam + f.ins + f.ret;
const norm = (s?: string) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");

/** The tenants whose estimate is no longer the one signed off, largest move
 *  first. */
export function movedSince(signed: SignedFigure[], now: SignedFigure[]): MovedTenant[] {
  const was = new Map(signed.map((f) => [f.unitRef.toUpperCase(), f]));
  const out: MovedTenant[] = [];
  for (const f of now) {
    const w = was.get(f.unitRef.toUpperCase());
    was.delete(f.unitRef.toUpperCase());
    const swapped = !!w && !!norm(w.tenant) && !!norm(f.tenant) && norm(w.tenant) !== norm(f.tenant);
    if (!w || swapped) { if (total(f) >= 1 || swapped) out.push({ unitRef: f.unitRef, tenant: f.tenant ?? "", from: swapped ? null : 0, to: total(f) }); continue; }
    const moved = Math.abs(total(f) - total(w)) > MOVE_FLOOR
      || PARTS.some((p) => Math.abs(f[p] - w[p]) > MOVE_FLOOR || (f[p] >= 1) !== (w[p] >= 1));
    if (moved) out.push({ unitRef: f.unitRef, tenant: f.tenant ?? "", from: total(w), to: total(f) });
  }
  for (const w of was.values()) if (total(w) >= 1) out.push({ unitRef: w.unitRef, tenant: w.tenant ?? "", from: total(w), to: null });
  const size = (m: MovedTenant) => Math.abs((m.to ?? 0) - (m.from ?? 0));
  return out.sort((a, b) => size(b) - size(a) || a.unitRef.localeCompare(b.unitRef));
}

/** The figures a sign-off was given on: kept with it, or — for the fourteen
 *  made on 12/21–22/26, before they were kept — the estimates that carried its
 *  fingerprint that day. */
export function signedFiguresOf(s: { fp: string; figures?: SignedFigure[] }): SignedFigure[] | null {
  if (s.figures?.length) return s.figures;
  const seed = (SIGNED as unknown as Record<string, { rows: [string, number, number, number][] }>)[s.fp];
  return seed ? seed.rows.map(([unitRef, cam, ins, ret]) => ({ unitRef, cam, ins, ret })) : null;
}

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
/** "Traffic Tech, Inc. $355 → $290" */
export const movedText = (m: MovedTenant) =>
  `${m.tenant || m.unitRef} ${m.from == null ? "new tenant" : usd(m.from)} → ${m.to == null ? "no longer billed" : usd(m.to)}`;
