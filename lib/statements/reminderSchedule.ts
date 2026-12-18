// The monthly tenant notice calendar (owner, 11/2026):
//
//   the 20th        — Drew re-imports the Credit Balance Report; the import
//                     builds the month's notices and emails Greg to approve
//                     them ("allow enough time for tenants to apply their
//                     credits/pay their charges before the next months
//                     statement goes out"). Moved from the 15th to the 20th
//                     (owner, 12/18/26), so the notices go out closer to the
//                     statements and on fresher balances.
//   the 25th        — statements go out
//   the business day before the 25th
//                   — Drew and Tami get every credit a tenant asked us to
//                     apply, so none is missed on the statements
//
// Pure and client-safe. Dates are Eastern calendar dates, YYYY-MM-DD.

export const NOTICE_DAY = 20;
export const STATEMENT_DAY = 25;

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}`;

/** Today in Eastern time, YYYY-MM-DD. */
export function etToday(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

/** The month after `ym` (YYYY-MM). */
export function nextMonthOf(ym: string): string {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
}

/** Thanksgiving and the day after — the only office holidays that can fall
 *  on the business day before the 25th (Nov 22–28). */
function holidays(y: number): Set<string> {
  const nov1 = new Date(Date.UTC(y, 10, 1)).getUTCDay();
  const thanks = 1 + ((4 - nov1 + 7) % 7) + 21;
  return new Set([ymd(y, 11, thanks), ymd(y, 11, thanks + 1), ymd(y, 12, 24), ymd(y, 12, 25)]);
}

export function isBusinessDay(iso: string): boolean {
  const d = new Date(`${iso}T12:00:00Z`);
  const dow = d.getUTCDay();
  return dow !== 0 && dow !== 6 && !holidays(d.getUTCFullYear()).has(iso);
}

/** The business day before the 25th of `ym` — when the credit summary goes. */
export function creditSummaryDay(ym: string): string {
  const y = Number(ym.slice(0, 4)), m = Number(ym.slice(5, 7));
  const d = new Date(Date.UTC(y, m - 1, STATEMENT_DAY));
  do d.setUTCDate(d.getUTCDate() - 1); while (!isBusinessDay(d.toISOString().slice(0, 10)));
  return d.toISOString().slice(0, 10);
}

/** The last day a tenant can ask us to apply a credit for `ym`'s notice: the
 *  day before statements go out. */
export function applyDeadline(ym: string): string {
  return ymd(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)), STATEMENT_DAY - 1);
}

/** `n` business days after `iso` (weekends and the holidays above skipped). */
export function addBusinessDays(iso: string, n: number): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  for (let k = 0; k < n;) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (isBusinessDay(d.toISOString().slice(0, 10))) k++;
  }
  return d.toISOString().slice(0, 10);
}

/** If Greg has not sent the notices (owner: "if greg doesnt approve or
 *  forgets it will send automatically"): a reminder one business day after
 *  they are built, and every ticked notice goes on its own after two. */
export const REMIND_AFTER_BUSINESS_DAYS = 1;
export const AUTO_SEND_AFTER_BUSINESS_DAYS = 2;

/** THE AUTOMATIC SEND IS 48 HOURS AFTER GREG IS EMAILED (owner, 11/24/26:
 *  "tighten the automatic send time to 48 hours … gives him a chance but not
 *  too much time will pass"), the reminder at 24. Counted in business days at
 *  the same time of day, so a Friday email sends Tuesday, not Sunday. */
export const REMIND_AFTER_HOURS = 24;
export const AUTO_SEND_AFTER_HOURS = 48;

/** `hours` (whole days of 24) after the moment `at`, weekends and holidays
 *  skipped (judged by the Eastern date), same time of day. */
export function addBusinessHours(at: string, hours: number): string {
  const d = new Date(at);
  for (let k = 0; k < Math.round(hours / 24);) {
    d.setUTCDate(d.getUTCDate() + 1);
    if (isBusinessDay(etDateOf(d))) k++;
  }
  return d.toISOString();
}

/** The Eastern calendar date of a moment. */
export function etDateOf(d: Date): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
  return p;
}
