// Which month each operating statement's GL is OWED through. Client-safe: the
// Operating Statements page's "Time to post" banner, the dashboard's GL
// coverage, the weekly digest and the Review all read it.
//
// Most statements are imported monthly — owed through the prior month. The
// land holdings are imported QUARTERLY (owner, 10/2026: "i dont think we need to
// do the land properties every month but every quarter, since there is a lot
// less activity"): Interstate (0800), Lincoln (0900), Kosano (2070) and the two
// Nockamixon holding partnerships around it (2040, 2080) owe a GL through the
// last completed quarter. They stay in the statement picker, Reprojections and
// the flags; only what is owed changes.

export const QUARTERLY_STATEMENTS = new Set(["0800", "0900", "2070", "2040", "2080", "1500", "9200"]);
export const isQuarterlyStatement = (keyOrCode: string | null | undefined) => QUARTERLY_STATEMENTS.has(String(keyOrCode ?? "").toUpperCase());

/** The month a monthly statement's GL should be posted through (prior month). */
export function expectedPostedThrough(now = new Date()): { year: number; period: number } {
  return now.getMonth() === 0
    ? { year: now.getFullYear() - 1, period: 12 }          // January → prior December
    : { year: now.getFullYear(), period: now.getMonth() }; // else prior month (getMonth() is already 1-behind, 1-indexed)
}

/**
 * A month is DUE from the 20th of the month after (owner, 12/2026: "im so
 * confused why would it tell me its time to post november if it isnt" — the
 * team posts PM and AP ~the 20th, the tracker's own due day). Before then the
 * month before it is what is owed, so "Time to post Nov" does not appear on
 * December 1st and nag for three weeks.
 */
export const POST_DUE_DAY = 20;
export function dueThrough(now = new Date()): { year: number; period: number } {
  const p = expectedPostedThrough(now);
  if (now.getDate() >= POST_DUE_DAY) return p;
  return p.period === 1 ? { year: p.year - 1, period: 12 } : { year: p.year, period: p.period - 1 };
}

const quarterOf = (m: { year: number; period: number }) => {
  const q = m.period - (m.period % 3);
  return q > 0 ? { year: m.year, period: q } : { year: m.year - 1, period: 12 };
};

/** What one statement OWES today: the month due (above), or — for a quarterly
 *  (land) statement — the end of the last quarter due. Drives the "Time to
 *  post" banner, the dashboard / digest reminders and the Review's coverage. */
export function expectedPostedThroughFor(keyOrCode: string | null | undefined, now = new Date()): { year: number; period: number } {
  const m = dueThrough(now);
  return isQuarterlyStatement(keyOrCode) ? quarterOf(m) : m;
}

/** The month being POSTED this month (the prior month, due or not) — what an
 *  import completes the month-end tasks against. */
export function postingThroughFor(keyOrCode: string | null | undefined, now = new Date()): { year: number; period: number } {
  const m = expectedPostedThrough(now);
  return isQuarterlyStatement(keyOrCode) ? quarterOf(m) : m;
}
