// Month-over-month signals for a statement line, so auto-explain can hunt for
// things that look "off" (a line that jumped vs recent months, a missing or
// extra recurring payment) — not just actual-vs-budget variance.
//
// Pure (operates on numeric series) so it's unit-tested.

/** This month's amount departs materially from the mean of the prior months.
 *  Needs ≥3 months so there's a pattern to break. */
export function amountAnomaly(amounts: number[]): boolean {
  if (amounts.length < 3) return false;
  const last = amounts[amounts.length - 1];
  const prior = amounts.slice(0, -1);
  const avg = prior.reduce((a, b) => a + b, 0) / prior.length;
  const diff = Math.abs(last - avg);
  if (diff < 500) return false; // immaterial dollar move
  return Math.abs(avg) < 1 ? true : diff / Math.abs(avg) > 0.4; // >40% off the recent run
}

/** Prior months all share one transaction count and this month breaks it —
 *  e.g. utilities that post twice a month suddenly post once (missed bill) or
 *  three times (possible double-pay). Needs ≥3 months. */
export function countAnomaly(counts: number[]): boolean {
  if (counts.length < 3) return false;
  const last = counts[counts.length - 1];
  const prior = counts.slice(0, -1);
  return prior[0] > 0 && prior.every((c) => c === prior[0]) && last !== prior[0];
}

/** This month departs materially from the same month last year. */
export function yoyAnomaly(thisYear: number | null, lastYear: number | null): boolean {
  if (thisYear == null || lastYear == null) return false;
  const diff = Math.abs(thisYear - lastYear);
  if (diff < 500) return false;
  return Math.abs(lastYear) < 1 ? true : diff / Math.abs(lastYear) > 0.4;
}

const dollars = (n: number) => `${n < 0 ? "-" : ""}$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

/**
 * An EXTREME swing against the same month last year — the one comparison a
 * rent line is still held to (owner, 12/2026: "sometimes it is good to compare
 * to this period last year for extreme outliers"). Escalations and turnover
 * move rent every year, so the ordinary 40% / $500 test is noise there; half
 * the line gone or doubled, by $5,000 or more, is not.
 */
export const EXTREME_YOY_DOLLARS = 5_000;
export const EXTREME_YOY_SHARE = 0.5;
export function extremeYoyReason(thisYear: number | null | undefined, lastYear: number | null | undefined): string | null {
  if (thisYear == null || lastYear == null) return null;
  const diff = thisYear - lastYear;
  if (Math.abs(diff) < EXTREME_YOY_DOLLARS) return null;
  if (Math.abs(lastYear) >= 1 && Math.abs(diff) / Math.abs(lastYear) < EXTREME_YOY_SHARE) return null;
  const pct = Math.abs(lastYear) >= 1 ? ` (${diff > 0 ? "+" : "-"}${Math.round((Math.abs(diff) / Math.abs(lastYear)) * 100)}%)` : "";
  return `Extreme swing: ${dollars(thisYear)} vs ${dollars(lastYear)} the same month last year${pct}`;
}

/**
 * THE NEW LEVEL IS ALREADY ESTABLISHED (owner, 12/2026, on 1100's landscaping:
 * "that Hampton Property Maintenance charge existed in October, September,
 * August and beyond … clearly an established trend that this is the new
 * contract so it should be ok"). This month sits within 15% of the three months
 * before it, and those three are steady among themselves — so whatever moved
 * against last year moved months ago and has been the run rate since. The
 * months it first landed were flagged; repeating it every month after is noise.
 */
export function establishedLevel(amounts: number[]): boolean {
  if (amounts.length < 4) return false;
  const last = amounts[amounts.length - 1];
  const prior = amounts.slice(-4, -1);
  const avg = prior.reduce((x, y) => x + y, 0) / prior.length;
  if (Math.abs(avg) < 1) return false;
  const near = (a: number) => Math.abs(a - avg) / Math.abs(avg) <= 0.15;
  return prior.every(near) && near(last);
}

/**
 * Reasons a line is worth a look this month — SPECIFIC, with the figures
 * (owner, 12/2026: "more intuitive and advanced and specific … so i dont get
 * overwhelmed"). "Jumped: $28,350 vs ~$590 a month before" says what to look
 * at; "amount differs sharply from recent months" sent someone to the GL to
 * find out.
 */
export function trendFlags(amounts: number[], counts: number[], thisYearSameMonth: number | null = null, lastYearSameMonth: number | null = null): string[] {
  const out: string[] = [];
  // A line that has settled at a new level (a new contract, a rate change) is
  // not "jumped" every month after: the month it landed was flagged.
  if (amountAnomaly(amounts) && !establishedLevel(amounts)) {
    const last = amounts[amounts.length - 1];
    const prior = amounts.slice(0, -1);
    const avg = prior.reduce((x, y) => x + y, 0) / prior.length;
    out.push(`${last > avg ? "Jumped" : "Dropped"}: ${dollars(last)} vs ~${dollars(avg)} a month before`);
  }
  if (countAnomaly(counts)) {
    const prior = counts[0], last = counts[counts.length - 1];
    out.push(`${last} charge${last === 1 ? "" : "s"} this month vs ${prior} every month before — ${last < prior ? "a bill missing?" : "billed twice?"}`);
  }
  if (yoyAnomaly(thisYearSameMonth, lastYearSameMonth) && !establishedLevel(amounts)) {
    out.push(`${dollars(thisYearSameMonth!)} vs ${dollars(lastYearSameMonth!)} the same month last year`);
  }
  return out;
}
