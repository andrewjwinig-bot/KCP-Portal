// 2010's management-fee revenue is the sum of every fee-paying building's
// budgeted fee — which takes every building's whole draft to know. Built on
// each open of 2010's draft it took minutes (owner: "taking a very very very
// very long time to load"). So the buildings' fees are KEPT, one row per
// building per budget year: a building's own draft writes its row each time
// it is built (opening it, or a book's roll-up building it), and 2010 reads
// the rows, building only the buildings with no row yet.
//
// ONE DOCUMENT PER BUILDING (`budget-fee-rollup-rows/<year>-<code>`; 12/2026
// audit): it was one shared document rewritten whole by every building, so
// two drafts built at once (a book's four workers, the CAM estimates' three)
// lost one building's fee — and 2010's 4510 stopped tying to the 6610s. The
// old shared document is still read beneath the rows.

import "server-only";
import { getJSON, storeJSON, listJSON } from "@/lib/storage";
import type { FeeRollupRow } from "./draft";

const PREFIX = "budget-fee-rollup";
const ROW_PREFIX = "budget-fee-rollup-rows";
type Kept = FeeRollupRow & { at: string; year?: number };
type Doc = { rows: Record<string, Kept> };

/** Every kept building row for the year, by building code. */
export async function getFeeRows(budgetYear: number): Promise<Map<string, FeeRollupRow>> {
  const out = new Map<string, FeeRollupRow>();
  const doc = (await getJSON(PREFIX, String(budgetYear)).catch(() => null)) as Doc | null;
  for (const r of Object.values(doc?.rows ?? {})) out.set(r.code.toUpperCase(), r);
  const rows = (await listJSON(ROW_PREFIX, { fresh: true })) as Kept[];
  for (const r of rows) if (r?.year === budgetYear && r.code) out.set(r.code.toUpperCase(), r);
  return out;
}

/** One building's fee, written when its draft is built. A $0 fee is kept as
 *  a row too, so a building whose fee went to nothing stops counting. */
export async function upsertFeeRow(budgetYear: number, row: FeeRollupRow): Promise<void> {
  const code = row.code.toUpperCase();
  await storeJSON(ROW_PREFIX, `${budgetYear}-${code}`, { ...row, code, year: budgetYear, at: new Date().toISOString() });
}
