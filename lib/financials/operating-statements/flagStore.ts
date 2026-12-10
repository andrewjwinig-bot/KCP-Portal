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
import { getJSON, storeJSON, deleteJSON } from "@/lib/storage";
import { listGls } from "./statementStore";
import type { ReviewResult } from "./review";
import type { FixMarks } from "./fixListPdf";

const SWEEP = "flags-review-sweep";
const MARKS = "flags-fix-marks";

/** Bump when what gets flagged changes: a sweep kept under older rules is
 *  not served (the download, Randy's card and the page's first frame then run
 *  a fresh one) — a re-download after a rules change read the old list. */
export const REVIEW_RULES_VERSION = 22;

export async function saveReviewSweep(r: ReviewResult): Promise<void> {
  await storeJSON(SWEEP, String(r.year), { ...r, rulesVersion: REVIEW_RULES_VERSION });
}

/** The newest GL upload for a year — a sweep taken before it is out of date. */
async function newestUploadFor(year: number): Promise<string | null> {
  const gls = await listGls().catch(() => []);
  return gls.filter((g) => g.year === year).map((g) => g.uploadedAt).sort().pop() ?? null;
}

/** `anyRules`: the page may open on a sweep kept under older rules — it shows
 *  at once and the page refreshes it behind (a full sweep takes minutes). A
 *  download never does. `allowStale`: the same for a sweep taken BEFORE the
 *  newest GL import — only the page, which refreshes behind it, may show one
 *  (12/9/26: a full-year GL re-import still read "debt not posted" on
 *  Randy's card and the Errors to Fix PDF, both off the sweep kept before it). */
export async function getReviewSweep(year: number, opts?: { anyRules?: boolean; allowStale?: boolean }): Promise<(ReviewResult & { stale?: boolean }) | null> {
  const kept = ((await getJSON(SWEEP, String(year)).catch(() => null)) as (ReviewResult & { rulesVersion?: number }) | null) ?? null;
  if (!kept) return null;
  if (!(opts?.anyRules || kept.rulesVersion === REVIEW_RULES_VERSION)) return null;
  const newest = await newestUploadFor(year);
  const stale = !!newest && (!kept.generatedAt || newest > kept.generatedAt);
  if (stale && !opts?.allowStale) return null;
  return { ...kept, stale };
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

// ── A sweep in progress, carried between steps (`reviewStep`) ──────────────
// Only a run started in the last 20 minutes under the current rules is
// continued; anything older starts over, so a resumed sweep is never built
// from figures read long ago.
const RUN = "flags-review-run";
const RUN_MAX_AGE_MS = 20 * 60_000;
export type ReviewRun = { rulesVersion: number; startedAt: string; done: Record<string, unknown> };

export async function getReviewRun(year: number, now = Date.now()): Promise<ReviewRun | null> {
  const r = (await getJSON(RUN, String(year)).catch(() => null)) as ReviewRun | null;
  if (!r || r.rulesVersion !== REVIEW_RULES_VERSION) return null;
  if (!(now - Date.parse(r.startedAt) < RUN_MAX_AGE_MS)) return null;
  return r;
}
export async function saveReviewRun(year: number, run: ReviewRun): Promise<void> {
  await storeJSON(RUN, String(year), run);
}
export async function clearReviewRun(year: number): Promise<void> {
  await deleteJSON(RUN, String(year)).catch(() => {});
}
