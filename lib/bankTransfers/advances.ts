// ADVANCES BETWEEN OUR ACCOUNTS MUST COME BACK (owner, 12/2026: "if you see
// the word Advance or ADV … prompt a reminder to me in like a week to refund
// the advance if it hasnt been made already … that way no advances get
// forgotten"). Pure: the transfer log in, the advances still open out.
//
// An ADVANCE is a transfer whose description says "advance" / "adv", dated on
// or after ADVANCE_FROM (going forward only). It is REPAID by any later
// transfer going the OTHER way between the same two accounts — however it is
// described — oldest advance first, in part if need be. A transfer marked
// repaid by hand (`advanceSettled`, money returned another way) is closed.
// Due a week after it went out; a reminder is owed from then until it is back.

import type { BankTransfer } from "./storage";

/** Advances are tracked from 11/19/26 on (owner: "start going forward today
 *  and not look in the past", then "start tracking from 11/19 so the 40k shows
 *  up") — earlier ones are never chased. */
export const ADVANCE_FROM = "2026-11-19";
/** Days an advance may stay out before the reminder. */
export const ADVANCE_DUE_DAYS = 7;

export const isAdvanceText = (s: string | undefined | null) => /\badv(ance[sd]?)?\b|\badvance/i.test(s ?? "");

export type OpenAdvance = {
  id: string;
  date: string;
  fromLabel: string;
  toLabel: string;
  amount: number;
  repaid: number;
  outstanding: number;
  description: string;
  /** Who logged the advance ("Drew", "Harry"), when recorded. */
  by: string | null;
  /** YYYY-MM-DD — a week after it went out. */
  due: string;
  daysOut: number;
  overdue: boolean;
};

const DAY = 86_400_000;
const dayNum = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) / DAY;
const isoOf = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
const cents = (n: number) => Math.round(n * 100) / 100;
const pair = (a: string, b: string) => `${a.trim().toLowerCase()}→${b.trim().toLowerCase()}`;

/** Every advance still owed, oldest first. `today` is YYYY-MM-DD (Eastern). */
export function openAdvances(transfers: BankTransfer[], today: string): OpenAdvance[] {
  const ordered = [...transfers]
    .filter((t) => /^\d{4}-\d{2}-\d{2}$/.test(t.date) && (t.amount || 0) > 0)
    .sort((a, b) => a.date.localeCompare(b.date) || a.createdAt.localeCompare(b.createdAt));
  // Open advances by direction (from → to), oldest first.
  const open = new Map<string, { t: BankTransfer; left: number }[]>();
  for (const t of ordered) {
    let amt = t.amount;
    // Money going back the other way repays what went out first.
    const owed = open.get(pair(t.toLabel, t.fromLabel)) ?? [];
    for (const a of owed) {
      if (amt <= 0) break;
      const take = Math.min(a.left, amt);
      a.left = cents(a.left - take);
      amt = cents(amt - take);
    }
    if (t.date >= ADVANCE_FROM && isAdvanceText(t.description) && !t.advanceSettled && amt > 0.004) {
      const k = pair(t.fromLabel, t.toLabel);
      open.set(k, [...(open.get(k) ?? []), { t, left: amt }]);
    }
  }
  const out: OpenAdvance[] = [];
  for (const list of open.values()) for (const { t, left } of list) {
    if (left <= 0.004) continue;
    const due = isoOf(dayNum(t.date) + ADVANCE_DUE_DAYS);
    out.push({
      id: t.id, date: t.date, fromLabel: t.fromLabel, toLabel: t.toLabel,
      amount: t.amount, repaid: cents(t.amount - left), outstanding: left,
      description: t.description, by: t.createdBy ?? null, due,
      daysOut: Math.max(0, dayNum(today) - dayNum(t.date)),
      overdue: today >= due,
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}
