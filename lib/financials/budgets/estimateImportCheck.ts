// HAS THE MASTER IMPORT BEEN LOADED INTO SKYLINE? (owner, 12/2026: "it should
// lock once i import it into skyline"). The portal can't see Skyline, but it
// sees what Skyline bills: the rent roll. When the master import is
// downloaded, each property's file is kept (`exported` on the kept estimates);
// once a rent roll FOR THE BUDGET YEAR carries those CAM (seq 2 → Operating
// Expense) and RET (seq 4 → Real Estate Tax) charges, the import has happened
// and the property locks at what was exported. Pure.

import type { SkylineChargeRow } from "@/lib/cam/office/exports";

type RollUnit = { unitRef: string; opexMonth?: number; reTaxMonth?: number };
type ExportedTenant = { unitRef: string; charges: SkylineChargeRow[]; now?: { cam: number; ret: number } | null };

/** The share of the exported charges a tenant needs on the roll — every
 *  tenant whose CAM or RET MOVED, so a roll still billing last year's
 *  estimates never reads as imported. */
export const IMPORT_MATCH_SHARE = 0.8;

const unitOf = (r: string) => r.replace(/-CU$/i, "").toUpperCase();
const amt = (cs: SkylineChargeRow[], seq: number) => cs.filter((c) => c.seq === seq).reduce((s, c) => s + c.amount, 0);

/** True when the roll bills what was exported. Tenants whose exported CAM and
 *  RET equal what they were billed before tell nothing (both rolls agree), so
 *  they are judged only when no one moved. */
export function rollShowsImport(exported: ExportedTenant[], units: RollUnit[]): boolean {
  const roll = new Map<string, { cam: number; ret: number }>();
  for (const u of units) {
    const k = unitOf(u.unitRef);
    const r = roll.get(k) ?? { cam: 0, ret: 0 };
    roll.set(k, { cam: r.cam + (u.opexMonth ?? 0), ret: r.ret + (u.reTaxMonth ?? 0) });
  }
  const rows = exported.map((t) => ({ t, cam: amt(t.charges, 2), ret: amt(t.charges, 4) }))
    .filter((r) => r.cam > 0 || r.ret > 0);
  const moved = rows.filter((r) => !r.t.now || Math.abs(r.cam - r.t.now.cam) >= 1 || Math.abs(r.ret - r.t.now.ret) >= 1);
  const judged = moved.length ? moved : rows;
  if (!judged.length) return false;
  const hits = judged.filter((r) => {
    const on = roll.get(unitOf(r.t.unitRef));
    return !!on && Math.abs(on.cam - r.cam) < 1 && Math.abs(on.ret - r.ret) < 1;
  }).length;
  return hits / judged.length >= IMPORT_MATCH_SHARE;
}
