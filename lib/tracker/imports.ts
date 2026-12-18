// Recurring data imports — the files that have to be refreshed for the portal
// to stay current, surfaced in the weekly digest so nothing goes stale.
//
// This is the source of truth for "what do I need to import." Add/adjust
// entries here; the weekly email and (later) the dashboard read from it.

import { workday, type TaskOwner } from "./taskDefs";

export type ImportCadence = "monthly" | "weekly" | "biweekly" | "quarterly" | "as-needed";

export type ImportReminder = {
  id: string;
  /** The file / report to import. */
  label: string;
  cadence: ImportCadence;
  /** When it's due, in plain words (e.g. "By the 1st"). */
  when: string;
  /** Where it's imported. */
  link: string;
  /** What it feeds / why it matters. */
  feeds: string;
  /**
   * The earliest weekday this can be done (0 = Sunday … 6 = Saturday).
   *
   * A weekly import is not outstanding just because the week has started. The
   * AP Selection Report reflects bills that are PAID on Wednesday, so before
   * Wednesday there is nothing to import — flagging it on Monday is a false
   * alarm, and a reminder that cries wolf twice a week stops being read.
   */
  dueFromWeekday?: number;
  /**
   * The earliest DAY OF THE MONTH this can be done.
   *
   * Skyline cannot export a month's Detailed GL until that period is posted and
   * closed, which lands around the 20th. Before then August's GL does not exist
   * to import, so asking for it is the monthly version of nagging about the AP
   * report on a Monday — and a card that is amber for two-thirds of every month
   * stops meaning anything.
   *
   * It also gives OVERDUE a real date instead of a guess: past the day and not
   * done is late, and the card can say so rather than waiting for the month to
   * be three-quarters gone.
   */
  dueFromDay?: number;
  /**
   * Which period this import is for, when it is outstanding.
   *
   * They differ: a rent roll due "by the 1st" is THIS month's, while a GL due
   * "at monthly close" is LAST month's. Saying "August" on a card in September
   * is the difference between a nag and an instruction.
   */
  periodIs?: "current-month" | "prior-month" | "this-week";
  /** A monthly import counts as done only if it happened on or after this day
   *  — the Credit Balance Report is re-run on the 20th for the tenant
   *  notices, so a mid-month import from the 3rd does not satisfy it. */
  satisfiedFromDay?: number;
  /** A due day on a weekend moves to the next work day (owner: "on the 15th or
   *  closest business day to it"). */
  nextWorkday?: boolean;
  /** Who imports it — Drew unless said otherwise (`ownerOf`). The CC statement
   *  and the payroll report are Harry's. */
  owner?: TaskOwner;
};

/** A biweekly import (payroll) is done if it happened in the last 14 days, and
 *  late once three weeks have gone by without one. */
const BIWEEKLY_DAYS = 14;
const BIWEEKLY_LATE_DAYS = 21;
const daysSince = (iso: string | undefined, now: Date) => {
  if (!iso) return Infinity;
  const t = new Date(iso).getTime();
  return Number.isNaN(t) ? Infinity : (now.getTime() - t) / 86_400_000;
};

export const IMPORT_REMINDERS: ImportReminder[] = [
  { id: "imp-rentroll", label: "Rent Roll", cadence: "monthly", when: "By the 1st",
    link: "/rentroll", feeds: "Rent Roll, CAM recon, deposits, commissions" },
  { id: "imp-gl", label: "General Ledger", cadence: "monthly", when: "By the 20th",
    link: "/financials/operating-statements", feeds: "Operating Statements & Bank Balances", periodIs: "prior-month", dueFromDay: 20 },
  // Bank balances replaced the AP Selection Report (owner: "swap my task to
  // import the cash balances vs the ap selection reports"): Cash Analysis reads
  // the banks now, and the week's import sends ownership the cash position.
  { id: "imp-bank", label: "Bank Balances", cadence: "weekly", when: "Every Monday",
    link: "/financials/cash-analysis", feeds: "Bank Balances + the Monday cash position email", dueFromWeekday: 1 },
  // No separate "2000 G&A GL" row (owner): 2000 is one of the GLs the General
  // Ledger row already counts, and importing it there sends the Allocated
  // Expenses to AvidXchange on its own.
  { id: "imp-cc", label: "Credit Card Statement", cadence: "monthly", when: "At monthly close",
    link: "/expenses", feeds: "Credit Card Expense Coder", periodIs: "prior-month", owner: "harry" },
  // Each pay period's payroll report, into the Payroll Invoicer — recorded
  // when the period is saved (`/api/periods`).
  { id: "imp-payroll", label: "Payroll Report", cadence: "biweekly", when: "Each pay period",
    link: "/", feeds: "Payroll invoices to Avid", owner: "harry" },
  // The Skyline "Statement" report — every tenant's open charges. It is an
  // OPEN-ITEMS report read as of WHEN IT IS RUN, so it is THIS month's, not
  // last month's, and the portal shows whatever the last import said: a tenant
  // who has paid keeps showing the charge until it is re-run. Due with the
  // tracker's own "Laser Statements" task on the 5th (Skyline's name for the
  // report — owner).
  { id: "imp-stmts", label: "Laser Statements", cadence: "monthly", when: "By the 5th",
    link: "/tenant-statements", feeds: "Tenant portal open A/R + statement PDFs",
    periodIs: "current-month", dueFromDay: 5 },
  // Skyline's Credit Balance report, re-run on the 20th: the import (by anyone)
  // builds the month's tenant account notices and emails Greg to approve them.
  { id: "imp-aging", label: "Credit Balance Report", cadence: "monthly", when: "On the 20th (next business day)",
    link: "/tenant-statements/credits", feeds: "The monthly tenant account notices (Greg approves)",
    periodIs: "current-month", dueFromDay: 20, satisfiedFromDay: 20, nextWorkday: true },
];

/** A recorded import event (client-safe mirror of the server store's value). */
export type ImportEvent = { at: string; by?: string | null };

/**
 * How much of a multi-file import has actually landed.
 *
 * THE CLICK-LOG IS NOT THE ANSWER for the GL. `reminderSatisfied` asks "did an
 * import happen this calendar month", which is a different question from "has
 * August been imported" — so re-uploading a July file on September 2nd marked
 * September done and August was never asked for. The row read green while
 * thirteen properties were outstanding.
 *
 * The ledger already knows: `outstandingGlUploads` compares every mapped
 * property's newest posted period against the one due. Where a reminder has
 * that evidence, it OVERRIDES the timestamp — done means every property is in,
 * not that somebody uploaded something.
 *
 * `behind` names the first few properties still missing, because "4 still to
 * import" is a number and "4 still to import — 1100, 2300, 4500, 9510" is a
 * list you can work.
 */
export type ImportCoverage = { done: number; total: number; behind: string[] };

/**
 * Has this week reached the day the import can actually be done?
 *
 * Only meaningful for a weekly reminder carrying `dueFromWeekday`. Everything
 * else is due as soon as its period starts.
 */
export function reminderDueYet(reminder: ImportReminder, now: Date): boolean {
  if (reminder.dueFromDay != null) return now.getDate() >= dueDayIn(reminder, now);
  if (reminder.cadence !== "weekly" || reminder.dueFromWeekday == null) return true;
  // Days elapsed since Monday, for both — so a Sunday reminder is the END of
  // its week rather than the start of the next one.
  const sinceMon = (d: number) => (d + 6) % 7;
  return sinceMon(now.getDay()) >= sinceMon(reminder.dueFromWeekday);
}

/**
 * Is there anything to do about this reminder right now?
 *
 * The question the dashboard and the digest are actually asking. A reminder
 * whose day has not come is NOT outstanding — it is simply not yet due, which
 * is a different thing from having been missed.
 */
export function reminderOutstanding(
  reminder: ImportReminder,
  lastAt: string | undefined,
  now: Date,
  coverage?: ImportCoverage | null,
): boolean {
  return reminderDueYet(reminder, now) && !reminderSatisfied(reminder, lastAt, now, coverage);
}

/** A reminder's due day this month — a weekend moves to the next work day
 *  (the Credit Balance Report due Sunday the 20th is due Monday the 21st). */
export function dueDayIn(reminder: ImportReminder, now: Date): number {
  if (reminder.dueFromDay == null) return 1;
  return reminder.nextWorkday ? workday(now.getFullYear(), now.getMonth(), reminder.dueFromDay) : reminder.dueFromDay;
}

/** Is a reminder satisfied by its last import, given its cadence?
 *  weekly → imported within the current week (Mon–now); monthly/quarterly →
 *  imported within the current calendar month. Pure — safe on client + server. */
export function reminderSatisfied(
  reminder: ImportReminder,
  lastAt: string | undefined,
  now: Date,
  coverage?: ImportCoverage | null,
): boolean {
  // Evidence beats a timestamp. A partial import is NOT done, however recent.
  if (coverage && coverage.total > 0) return coverage.done >= coverage.total;
  if (reminder.cadence === "biweekly") return daysSince(lastAt, now) <= BIWEEKLY_DAYS;
  if (!lastAt) return false;
  const at = new Date(lastAt);
  if (Number.isNaN(at.getTime())) return false;
  if (reminder.cadence === "weekly") {
    const sinceMon = (now.getDay() + 6) % 7;
    const weekStart = new Date(now.getFullYear(), now.getMonth(), now.getDate() - sinceMon);
    return at >= weekStart;
  }
  if (reminder.satisfiedFromDay != null && at.getDate() < reminder.satisfiedFromDay) return false;
  return at.getFullYear() === now.getFullYear() && at.getMonth() === now.getMonth();
}

/**
 * Where a reminder stands right now — which is the only thing the card is
 * being scanned for.
 *
 *   overdue     — its window has passed and it never happened.
 *   due         — its window is open and it has not happened yet.
 *   not-yet-due — its day has not come (the AP report on a Monday).
 *   done        — it happened this period.
 */
export type ReminderStatus = "overdue" | "due" | "not-yet-due" | "done";

/**
 * How far into the period we are, as a fraction — used to tell "due" from
 * "overdue" without inventing a deadline none of these actually carry.
 *
 * A monthly import that has not happened by the last few days of the month is
 * late in a way one that has not happened on the 3rd is not, and the card
 * should not say the same thing about both.
 */
const OVERDUE_AFTER = 0.75;

export function reminderStatus(
  reminder: ImportReminder,
  lastAt: string | undefined,
  now: Date,
  coverage?: ImportCoverage | null,
): ReminderStatus {
  if (reminderSatisfied(reminder, lastAt, now, coverage)) return "done";
  if (!reminderDueYet(reminder, now)) return "not-yet-due";
  if (reminder.cadence === "biweekly") return lastAt && daysSince(lastAt, now) <= BIWEEKLY_LATE_DAYS ? "due" : lastAt ? "overdue" : "due";
  if (reminder.cadence === "weekly") {
    // Its day has passed (reminderDueYet) and it has not happened. By Friday
    // that is late; on the Wednesday itself it is simply today's job.
    return now.getDay() === 0 || now.getDay() > (reminder.dueFromWeekday ?? 3) + 1 ? "overdue" : "due";
  }
  // A reminder with a real deadline is judged against it, not against a guess:
  // past its day and not done is late, the day itself is simply today's job.
  if (reminder.dueFromDay != null) return now.getDate() > dueDayIn(reminder, now) ? "overdue" : "due";
  const days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return now.getDate() / days >= OVERDUE_AFTER ? "overdue" : "due";
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * The period this import is waiting for — "August", "this week".
 *
 * "Due now" is a nag; "August GL, due now" is an instruction. Null when the
 * reminder does not name a period, rather than guessing at one.
 */
export function reminderPeriodLabel(reminder: ImportReminder, now: Date): string | null {
  if (reminder.cadence === "biweekly") return "this pay period";
  const mode = reminder.periodIs ?? (reminder.cadence === "weekly" ? "this-week" : "current-month");
  if (mode === "this-week") return "this week";
  if (mode === "prior-month") {
    const d = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return MONTHS[d.getMonth()];
  }
  return MONTHS[now.getMonth()];
}

/** Sort order: what needs you first, what is finished last. */
const STATUS_RANK: Record<ReminderStatus, number> = { overdue: 0, due: 1, "not-yet-due": 2, done: 3 };

/**
 * The reminders in the order they should be read.
 *
 * NOT most-recent-first. The card is asking "am I on top of these", and
 * recency is the opposite of that signal — newest-first puts what you just did
 * at the top and buries what you forgot at the bottom. Worst first, and within
 * a status the one untouched longest leads.
 */
export function sortByUrgency(
  reminders: ImportReminder[],
  lastAt: (r: ImportReminder) => string | undefined,
  now: Date,
  coverage?: (r: ImportReminder) => ImportCoverage | null | undefined,
): ImportReminder[] {
  return [...reminders].sort((a, b) => {
    const d = STATUS_RANK[reminderStatus(a, lastAt(a), now, coverage?.(a))]
      - STATUS_RANK[reminderStatus(b, lastAt(b), now, coverage?.(b))];
    if (d !== 0) return d;
    const at = (r: ImportReminder) => { const v = lastAt(r); const t = v ? new Date(v).getTime() : 0; return Number.isNaN(t) ? 0 : t; };
    return at(a) - at(b); // longest since it was last done, first
  });
}

/** Import reminders whose cadence makes them relevant in a given week —
 *  weeklies always, monthlies when the week contains the 1st. */
export function importsForWeek(weekStart: Date, weekEnd: Date): ImportReminder[] {
  const spansFirst = (() => {
    const d = new Date(weekStart);
    while (d <= weekEnd) { if (d.getDate() === 1) return true; d.setDate(d.getDate() + 1); }
    return false;
  })();
  return IMPORT_REMINDERS.filter((r) =>
    r.cadence === "weekly" || r.cadence === "biweekly" || (r.cadence === "monthly" && spansFirst) || r.cadence === "quarterly" && spansFirst);
}
