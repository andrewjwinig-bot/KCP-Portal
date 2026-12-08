// The Flags page's two small stores:
//
// THE LAST SWEEP — the review is a slow read (every property, every month), so
// each full run is kept and a dashboard card (Randy's) reads the kept one
// instead of sweeping on every load. It says when it was taken.
//
// "MARKED FIXED" — a tick on a To Fix item, by whoever corrected it (Randy).
// A tick never hides the item: it stays listed, struck through with who and
// when, until the next GL import makes the error itself go away. So a tick
// can't make a real error disappear. Keyed by the item's stable id
// (`flagTier.ts`), per year.

import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import type { ReviewResult } from "./review";
import type { FixMarks } from "./fixListPdf";

const SWEEP = "flags-review-sweep";
const MARKS = "flags-fix-marks";

/** Bump when what gets flagged changes: a sweep kept under older rules is
 *  not served (the download, Randy's card and the page's first frame then run
 *  a fresh one) — a re-download after a rules change read the old list. */
export const REVIEW_RULES_VERSION = 3;

export async function saveReviewSweep(r: ReviewResult): Promise<void> {
  await storeJSON(SWEEP, String(r.year), { ...r, rulesVersion: REVIEW_RULES_VERSION });
}

/** `anyRules`: the page may open on a sweep kept under older rules — it shows
 *  at once and the page refreshes it behind (a full sweep takes minutes). A
 *  download never does. */
export async function getReviewSweep(year: number, opts?: { anyRules?: boolean }): Promise<ReviewResult | null> {
  const kept = ((await getJSON(SWEEP, String(year)).catch(() => null)) as (ReviewResult & { rulesVersion?: number }) | null) ?? null;
  if (!kept) return null;
  return opts?.anyRules || kept.rulesVersion === REVIEW_RULES_VERSION ? kept : null;
}

export async function getFixMarks(year: number): Promise<FixMarks> {
  return ((await getJSON(MARKS, String(year)).catch(() => null)) as FixMarks | null) ?? {};
}

/** Tick (by = who) or untick (by = null) one item. Read fresh, write once. */
export async function setFixMark(year: number, id: string, by: string | null): Promise<FixMarks> {
  const marks = ((await getJSON(MARKS, String(year), { retryOnMiss: false })) as FixMarks | null) ?? {};
  if (by) marks[id] = { by, at: new Date().toISOString() };
  else delete marks[id];
  await storeJSON(MARKS, String(year), marks);
  return marks;
}
