// Ticks and sign-offs on a coming year's methodology review — one document per
// building per year (`cam-methodology-review/<year>-<code>`). A tick says a
// tenant's terms were checked; the sign-off says the building's were, AS THEY
// STOOD (`fp`): a term that changes afterwards reopens it.

import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";

const PREFIX = "cam-methodology-review";

export type ReviewMark = { by: string; at: string };
export type ReviewMarks = {
  ticks: Record<string, ReviewMark>;
  signoff: (ReviewMark & { fp: string }) | null;
};

const empty = (): ReviewMarks => ({ ticks: {}, signoff: null });

export async function getReviewMarks(year: number, code: string): Promise<ReviewMarks> {
  const d = (await getJSON(PREFIX, `${year}-${code}`).catch(() => null)) as ReviewMarks | null;
  return d ? { ticks: d.ticks ?? {}, signoff: d.signoff ?? null } : empty();
}

export async function setReviewTick(year: number, code: string, unitRef: string, on: boolean, by: string): Promise<ReviewMarks> {
  const d = (await getJSON(PREFIX, `${year}-${code}`, { retryOnMiss: true })) as ReviewMarks | null ?? empty();
  const ticks = { ...(d.ticks ?? {}) };
  if (on) ticks[unitRef] = { by, at: new Date().toISOString() };
  else delete ticks[unitRef];
  const next = { ticks, signoff: d.signoff ?? null };
  await storeJSON(PREFIX, `${year}-${code}`, next);
  return next;
}

export async function setReviewSignoff(year: number, code: string, fp: string | null, by: string): Promise<ReviewMarks> {
  const d = (await getJSON(PREFIX, `${year}-${code}`, { retryOnMiss: true })) as ReviewMarks | null ?? empty();
  const next = { ticks: d.ticks ?? {}, signoff: fp ? { by, at: new Date().toISOString(), fp } : null };
  await storeJSON(PREFIX, `${year}-${code}`, next);
  return next;
}
