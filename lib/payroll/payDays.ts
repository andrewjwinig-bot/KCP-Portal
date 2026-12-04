// The biweekly pay-day calendar — ONE source (invoice numbers, the Wednesday
// funding check, the dashboard's pay-day marker). Paydays are every 14 days
// from a known Friday. Pure and client-safe.

/** A known biweekly payday (a Friday): 5/8/2026. */
export const PAYDAY_ANCHOR_UTC = Date.UTC(2026, 4, 8);
const DAY = 86_400_000;

const utc = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));
const iso = (t: number) => new Date(t).toISOString().slice(0, 10);

/** The next pay day on or after `todayISO` (YYYY-MM-DD). */
export function nextPayDay(todayISO: string): string {
  const t = utc(todayISO);
  const k = Math.ceil((t - PAYDAY_ANCHOR_UTC) / (14 * DAY));
  return iso(PAYDAY_ANCHOR_UTC + k * 14 * DAY);
}

/** Whole days from `fromISO` to `toISO`. */
export function daysBetween(fromISO: string, toISO: string): number {
  return Math.round((utc(toISO) - utc(fromISO)) / DAY);
}

/** The dashboard's line: "Pay day today", "Pay day tomorrow", "Pay day Friday",
 *  else "Next pay day Dec 18". `today` = true only on the day itself. */
export function payDayLabel(todayISO: string): { label: string; today: boolean; payDay: string; days: number } {
  const payDay = nextPayDay(todayISO);
  const days = daysBetween(todayISO, payDay);
  const d = new Date(utc(payDay));
  const weekday = d.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long" });
  const short = d.toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  const label = days === 0 ? "Pay day today" : days === 1 ? "Pay day tomorrow" : days < 7 ? `Pay day ${weekday}` : `Next pay day ${short}`;
  return { label, today: days === 0, payDay, days };
}
