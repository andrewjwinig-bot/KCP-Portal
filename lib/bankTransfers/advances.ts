// ADVANCES BETWEEN OUR ACCOUNTS MUST COME BACK (owner, 12/2026: "if you see
// the word Advance or ADV … prompt a reminder to me in like a week to refund
// the advance if it hasnt been made already … that way no advances get
// forgotten"). Pure: the transfer log in, the advances still open out.
//
// An ADVANCE is a transfer whose description says "advance" / "adv" (or
// "payroll funding" out of a 2010 account), dated on
// or after ADVANCE_FROM (going forward only). It is REPAID by any later
// transfer going the OTHER way between the same two accounts — however it is
// described — oldest advance first, in part if need be. A transfer marked
// repaid by hand (`advanceSettled`, money returned another way) is closed.
// Due a week after it went out; a reminder is owed from then until it is back.

import type { BankTransfer } from "./storage";
import { UNIQUE_BANK_ACCOUNTS } from "@/lib/bank-rec/accounts";

/** Advances are tracked from 11/19/26 on (owner: "start going forward today
 *  and not look in the past", then "start tracking from 11/19 so the 40k shows
 *  up") — earlier ones are never chased. */
export const ADVANCE_FROM = "2026-11-19";
/** Days an advance may stay out before the reminder. */
export const ADVANCE_DUE_DAYS = 7;

export const isAdvanceText = (s: string | undefined | null) => /\badv(ance[sd]?)?\b|\badvance/i.test(s ?? "");
/** A REPAYMENT, as the owner writes it (12/2026: "in the description i say ADV
 *  or advance or return"): "return", "repay", "reimburse" — never itself an
 *  advance, even "ADV return". */
export const isReturnText = (s: string | undefined | null) => /\b(re-?turn|repa(y|id)|reimburs)/i.test(s ?? "");

/** PAYROLL FUNDING FROM 2010 IS AN ADVANCE (owner, 12/2026: "payroll funding
 *  from 2010 is an advance") — LIK fronts the payroll and the properties pay it
 *  back, so "Payroll funding" out of a 2010 account counts whatever else the
 *  description says. Payroll funding from any other entity is not. */
export const isPayrollFundingText = (s: string | undefined | null) => /\bpayroll\s*fund/i.test(s ?? "");
export const isAdvanceTransfer = (t: Pick<BankTransfer, "description" | "fromLabel">) =>
  isAdvanceText(t.description) || (isPayrollFundingText(t.description) && entityOfLabel(t.fromLabel).code === "2010");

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
  const all: { t: BankTransfer; left: number }[] = [];
  for (const t of ordered) {
    let amt = t.amount;
    const repay = (list: { t: BankTransfer; left: number }[]) => {
      for (const a of list) {
        if (amt <= 0) break;
        const take = Math.min(a.left, amt);
        a.left = cents(a.left - take);
        amt = cents(amt - take);
      }
    };
    // Money going back the other way between the same accounts repays what
    // went out first …
    repay(open.get(pair(t.toLabel, t.fromLabel)) ?? []);
    // … and one described as a RETURN repays between the same ENTITIES, from
    // and to any of their accounts (2010's Liberty account paying back an
    // advance that went out of its Chase account).
    const returned = isReturnText(t.description);
    if (returned && amt > 0) {
      const from = entityOfLabel(t.fromLabel).code, to = entityOfLabel(t.toLabel).code;
      repay(all.filter((a) => a.left > 0 && entityOfLabel(a.t.fromLabel).code === to && entityOfLabel(a.t.toLabel).code === from));
    }
    if (t.date >= ADVANCE_FROM && isAdvanceTransfer(t) && !returned && !t.advanceSettled && amt > 0.004) {
      const k = pair(t.fromLabel, t.toLabel);
      const entry = { t, left: amt };
      open.set(k, [...(open.get(k) ?? []), entry]);
      all.push(entry);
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

// ─── Net due to / due from, by ENTITY ────────────────────────────────────
// (owner, 12/2026: "see like net amount due to due from 2010 and 2000 for the
// advances to see what the net outstanding is"). The open advances above are
// per account; an entity can hold several accounts (2010 banks at Chase,
// Liberty …), so here each account is read as its ENTITY and the open
// advances are netted per pair: 2000 → 2010 $40,000 out and 2010 → 2000
// $10,000 out reads "2010 owes 2000 $30,000".

/** The entity behind an account label "<name> (x1622)". The two clearing
 *  accounts are 2000's (the registry files them under 2010 for the bank rec). */
export function entityOfLabel(label: string): { code: string; name: string } {
  const last4 = /\((x\d{3,4})\)\s*$/i.exec(label)?.[1]?.toLowerCase();
  const acc = last4 ? UNIQUE_BANK_ACCOUNTS.find((a) => a.last4.toLowerCase() === last4) : undefined;
  if (!acc) return { code: label.trim(), name: label.trim() };
  if (/\b2000\b/.test(acc.key) || /\b2000\b/.test(acc.accountName)) return { code: "2000", name: "LIK Clearing" };
  const code = acc.propertyCode ?? acc.accountName;
  return { code, name: ENTITY_NAMES[code] ?? acc.accountName.replace(new RegExp(`^${code}\\s+`), "") };
}

const ENTITY_NAMES: Record<string, string> = {
  "2010": "LIK Management",
  "4000": "NI LLC",
  "3610": "JV III",
};

export type AdvanceNet = {
  /** Owes the money. */
  debtor: { code: string; name: string };
  /** Is owed it. */
  creditor: { code: string; name: string };
  /** Net outstanding, > 0. */
  net: number;
  /** Open advances creditor → debtor (what went out) and the other way. */
  out: number;
  back: number;
  count: number;
};

/** The open advances netted per pair of entities, largest first. A pair that
 *  nets to nothing is left out; an advance inside one entity (between two of
 *  its own accounts) is not a balance between entities. */
export function netAdvancesByEntity(open: OpenAdvance[]): AdvanceNet[] {
  const pairs = new Map<string, { a: { code: string; name: string }; b: { code: string; name: string }; ab: number; ba: number; count: number }>();
  for (const adv of open) {
    const from = entityOfLabel(adv.fromLabel), to = entityOfLabel(adv.toLabel);
    if (from.code === to.code) continue;
    const [a, b] = from.code < to.code ? [from, to] : [to, from];
    const k = `${a.code}|${b.code}`;
    const p = pairs.get(k) ?? { a, b, ab: 0, ba: 0, count: 0 };
    // a → b: b received a's money, so b owes a.
    if (from.code === a.code) p.ab = cents(p.ab + adv.outstanding); else p.ba = cents(p.ba + adv.outstanding);
    p.count++;
    pairs.set(k, p);
  }
  const out: AdvanceNet[] = [];
  for (const p of pairs.values()) {
    const net = cents(p.ab - p.ba);
    if (Math.abs(net) < 0.005) continue;
    out.push(net > 0
      ? { debtor: p.b, creditor: p.a, net, out: p.ab, back: p.ba, count: p.count }
      : { debtor: p.a, creditor: p.b, net: -net, out: p.ba, back: p.ab, count: p.count });
  }
  return out.sort((x, y) => y.net - x.net);
}
