// A note on any budget line, one document per (budget year, property), keyed
// like the typed months (`section::label`). Anyone working the budget can
// leave one — "insurance quote due in November", "Greg: roof patch in the
// spring" — so the reason for a figure travels with it instead of living in
// an email thread.

import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import { withCurrentLineKeys } from "@/lib/financials/operating-statements/lineRenames";
import { FIGURE_MOVES, moveNotes } from "./movedFigures";

export type LineNote = { text: string; by: string; at: string };
export type LineNotes = Record<string, LineNote>;

const PREFIX = "budget-line-notes";
const idFor = (budgetYear: number, propertyCode: string) => `${budgetYear}-${propertyCode.toUpperCase()}`;

/** Notes retired because the figure under them changed (owner, 12/8/26: "delete
 *  that $10k note … itll be replaced with the actual source"): 9000's 2027
 *  Insurance note from the $10,000 acquisition-underwriting placeholder — the
 *  line is the cited 26-27 LIK Management Allocation + flood policies now.
 *  Removed from the stored doc the first time it is read; only a note written
 *  before 12/9/26, so a new note on the line is never touched. */
const RETIRED: Record<string, (key: string, note: LineNote) => boolean> = {
  "2027-9000": (key, n) => n.at < "2026-12-09" && /::Insurance(#|$)/.test(key) && /10,000|10k\b|\$10\s?k|underwrit|estimate/i.test(n.text),
};

export async function getLineNotes(budgetYear: number, propertyCode: string): Promise<LineNotes> {
  const id = idFor(budgetYear, propertyCode);
  const doc = moveNotes(withCurrentLineKeys(propertyCode, ((await getJSON(PREFIX, id)) as LineNotes | null) ?? {}), FIGURE_MOVES[id]);
  const retired = RETIRED[id];
  const drop = retired ? Object.keys(doc).filter((k) => retired(k, doc[k])) : [];
  if (!drop.length) return doc;
  const kept = { ...doc };
  for (const k of drop) delete kept[k];
  await storeJSON(PREFIX, id, kept).catch(() => {});
  return kept;
}

/** Set a line's note; an empty text removes it. */
export async function setLineNote(budgetYear: number, propertyCode: string, key: string, text: string, by: string): Promise<LineNotes> {
  const doc = { ...(await getLineNotes(budgetYear, propertyCode)) };
  const t = text.trim();
  if (t) doc[key] = { text: t.slice(0, 2000), by, at: new Date().toISOString() };
  else delete doc[key];
  await storeJSON(PREFIX, idFor(budgetYear, propertyCode), doc);
  return doc;
}
