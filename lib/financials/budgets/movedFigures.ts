// A figure typed on one budget line that the owner has since asked to be carried
// on ANOTHER (12/22/26: Brookwood's $250,000 roof, from Building Maintenance's
// Big Projects to Capital — it was an operating expense, pulling NOI down).
// Applied to the stored typed months and notes as they are read; the next edit
// saves the moved document, so a move happens once. Only what was typed BEFORE
// the move is carried: a new project on the old row stays where it is typed.
//
// Pure — no storage — so it is tested directly.

import type { LineOverrides } from "./lineOverrides";

export type FigureMove = { from: string; to: string; noteTo: string; before: string };

/** Keyed `<budget year>-<code>`. */
export const FIGURE_MOVES: Record<string, FigureMove[]> = {
  "2027-2300": [{
    from: "Non-Reimbursable Expenses::Building Maintenance#Big Projects",
    to: "Capital::Capital Improvements#1430-0000",
    noteTo: "Capital::Capital Improvements",
    before: "2026-12-23",
  }],
};

export function moveFigures(doc: LineOverrides, moves: FigureMove[] | undefined): LineOverrides {
  let out = doc;
  for (const mv of moves ?? []) {
    const src = out[mv.from];
    if (!src?.months?.some((v) => v) || !src.at || src.at >= mv.before) continue;
    const have = out[mv.to];
    const months = src.months.map((v, i) => (v == null && have?.months?.[i] == null ? null : (v ?? 0) + (have?.months?.[i] ?? 0)));
    const next = { ...out, [mv.to]: { months, by: src.by, at: src.at } };
    delete next[mv.from];
    out = next;
  }
  return out;
}

export function moveNotes<N extends { text: string; at: string }>(notes: Record<string, N>, moves: FigureMove[] | undefined): Record<string, N> {
  let out = notes;
  for (const mv of moves ?? []) {
    const src = out[mv.from];
    if (!src || src.at >= mv.before) continue;
    const have = out[mv.noteTo];
    const next = { ...out, [mv.noteTo]: have ? { ...have, text: `${have.text}; ${src.text}` } : src };
    delete next[mv.from];
    out = next;
  }
  return out;
}
