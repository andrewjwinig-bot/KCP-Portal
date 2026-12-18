// The ONE way to get the year's Flags to Investigate sweep inside a request:
// the kept sweep when it is current, else the next STEP of a run in progress
// (`reviewStep`), so no request outruns Vercel's 300-second limit. A step that
// does not finish keeps its progress and says how far it got; the caller asks
// again. Used by the review page, the checklist download and the checklist
// email (12/10/26: the review route timed out four times in a week, and the
// checklist / email still ran the whole sweep in one request).
import "server-only";
import { reviewStep, type ReviewProperty, type ReviewResult } from "./review";
import { clearReviewRun, getReviewRun, getReviewSweep, saveReviewRun, REVIEW_RULES_VERSION } from "./flagStore";

/** `result` null = still building, `done` of `total` properties reviewed. */
export type SweepStep = { result: ReviewResult | null; fromSnapshot: boolean; done: number; total: number };

export async function sweepStep(year: number, opts: { useKept?: boolean; deadlineMs?: number } = {}): Promise<SweepStep> {
  if (opts.useKept !== false) {
    const kept = await getReviewSweep(year);
    if (kept) return { result: kept, fromSnapshot: true, done: 0, total: 0 };
  }
  const run = await getReviewRun(year);
  const step = await reviewStep(year, {
    done: run?.done as Record<string, ReviewProperty | null> | undefined,
    deadlineAt: Date.now() + (opts.deadlineMs ?? 230_000),
  });
  if (!step.result) {
    await saveReviewRun(year, { rulesVersion: REVIEW_RULES_VERSION, startedAt: run?.startedAt ?? new Date().toISOString(), done: step.done });
    return { result: null, fromSnapshot: false, done: step.total - step.remaining, total: step.total };
  }
  await clearReviewRun(year);
  return { result: step.result, fromSnapshot: false, done: step.total, total: step.total };
}
