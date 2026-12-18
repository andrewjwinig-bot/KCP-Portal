// PREPAIDS ARE READ BEFORE A $0 INSURANCE / RET MONTH IS CALLED NOT POSTED
// (owner, 12/2026: "we only pay those in the month theyre due then have the
// prepaids amortize the costs … its throwing off like hundreds of errors").
//
// Insurance and real estate taxes are paid into Prepaid Insurance (1910) /
// Prepaid R.E. Taxes (1920) and expensed 1/12 a month. A $0 month on the
// expense line used to be a red "!" on its own; now the prepaid account's
// own month decides:
//   - prepaid CREDITED that month  → it was amortized. The expense landed on
//     another account, so the "!" becomes a "?" naming where it went.
//   - prepaid NOT credited, but holding a balance → not amortized: the "!"
//     stays, with the amount expected (what was paid in ÷ 12).
//   - prepaid in CREDIT at month end → its own "!" (more amortized than paid
//     in, or the premium was also expensed directly).
// A property with no prepaid account at all is left to the old rule.
//
// Pure — the statement route, the Review and the not-posted digest all call it.

import type { PrepaidFinding, PropertyStatement } from "./types";
export type { PrepaidFinding };
import { isPrepaidMonthlyLine } from "./flagRules";

export type PrepaidLedger = {
  monthly: Record<string, number[]>;
  beginning?: Record<string, number> | null;
  names?: Record<string, string> | null;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const NEGATIVE_MIN = 100;
const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

const PREPAID: Record<"ins" | "ret", { prefix: string; label: string }> = {
  ins: { prefix: "1910-", label: "Prepaid Insurance" },
  ret: { prefix: "1920-", label: "Prepaid R.E. Taxes" },
};

export function prepaidKindOf(label: string): "ins" | "ret" | null {
  if (!isPrepaidMonthlyLine(label)) return null;
  return /insurance/i.test(label) ? "ins" : "ret";
}

const isPl = (acct: string) => Number(acct.split("-")[0]) >= 4000;

/** The prepaid family's month nets, its month-end balance, and what a month's
 *  amortization should be (the regular credit, else what was paid in ÷ 12). */
export function prepaidFacts(ledger: PrepaidLedger, kind: "ins" | "ret", period: number) {
  const accts = Object.keys(ledger.monthly).filter((a) => a.startsWith(PREPAID[kind].prefix));
  const begAccts = Object.keys(ledger.beginning ?? {}).filter((a) => a.startsWith(PREPAID[kind].prefix));
  const all = [...new Set([...accts, ...begAccts])];
  if (!all.length) return null;
  const nets = new Array(12).fill(0);
  for (const a of accts) for (let i = 0; i < 12; i++) nets[i] += ledger.monthly[a]?.[i] ?? 0;
  const hasOpening = !!ledger.beginning && begAccts.length > 0;
  const opening = begAccts.reduce((s, a) => s + (ledger.beginning?.[a] ?? 0), 0);
  const balance = hasOpening || accts.length ? opening + nets.slice(0, period).reduce((s, n) => s + n, 0) : 0;
  const credits = nets.slice(0, period).filter((n) => n <= -1).map((n) => -n).sort((x, y) => x - y);
  const paidIn = nets.slice(0, period).filter((n) => n >= 1).reduce((s, n) => s + n, 0);
  const expected = credits.length >= 2 ? credits[Math.floor(credits.length / 2)] : paidIn ? paidIn / 12 : 0;
  const any = all.some((a) => Math.abs(ledger.beginning?.[a] ?? 0) >= 1) || nets.some((n) => Math.abs(n) >= 1);
  return { accounts: all, nets, month: nets[period - 1] ?? 0, balance, hasOpening, expected, paidIn, any };
}

/** Where an amortization credit's debit went: P&L accounts whose month net is
 *  the credit (to $1 / 1%), not on `exclude`. */
export function debitsFor(ledger: PrepaidLedger, amount: number, period: number, exclude: Set<string>): string[] {
  const tol = Math.max(1, amount * 0.01);
  return Object.entries(ledger.monthly)
    .filter(([a, n]) => isPl(a) && !exclude.has(a) && Math.abs((n[period - 1] ?? 0) - amount) <= tol)
    .map(([a]) => a);
}

/**
 * Read the prepaids for every insurance / RET expense line of the month.
 * Mutates the statement: a $0 line whose prepaid WAS amortized loses its
 * not-posted finding; every finding is returned keyed `section::label`.
 */
/** `scheduled` — the Prepaids page's schedule by kind (its bills spread over
 *  the months they cover), when the property's bills are recorded: a month
 *  the schedule puts nothing in is not missing, and a missing month expects
 *  the schedule's figure rather than the GL's usual credit. */
export function applyPrepaidCheck(statement: PropertyStatement, ledger: PrepaidLedger, period: number, scheduled?: Partial<Record<"ins" | "ret", number[]>> | null): Record<string, PrepaidFinding> {
  const out: Record<string, PrepaidFinding> = {};
  const lineOf = new Map<string, string>();
  for (const s of statement.sections) for (const l of s.lines) for (const a of l.accounts) lineOf.set(a, l.label);
  const mon = MONTHS[period - 1];
  const negDone = new Set<string>();

  for (const sec of statement.sections) {
    if (sec.role !== "reimbursable-expense" && sec.role !== "non-reimbursable-expense" && sec.role !== "residential-expense") continue;
    for (const l of sec.lines) {
      const kind = prepaidKindOf(l.label);
      if (!kind) continue;
      // A $0 line whose same-kind SIBLING carries the month (a business
      // park's reimbursable and non-reimbursable RET lines, insurance on one
      // line and liability on another) is the one not used — booked, not
      // missing, prepaid or no prepaid (12/9/26 audit).
      if (l.expectedMissing?.scope === "period" && Math.abs(l.periodActual) < 0.5) {
        const sib = statement.sections.filter((s2) => s2.role === sec.role || s2.role.endsWith("expense"))
          .flatMap((s2) => s2.lines).filter((x) => x !== l && prepaidKindOf(x.label) === kind)
          .reduce((t, x) => t + x.periodActual, 0);
        const want = l.expectedMissing.expected || 0;
        if (sib >= Math.max(1, want * 0.5)) { l.expectedMissing = null; continue; }
      }
      const f = prepaidFacts(ledger, kind, period);
      if (!f || !f.any) continue;
      const key = `${sec.name}::${l.label}`;
      const { label } = PREPAID[kind];
      const acct = f.accounts[0].split("-")[0];

      // A prepaid in credit — once per prepaid, on the first line that reads it.
      // Insurance renews 11/1: the recurring amortization runs on into
      // November while the new premium's invoice is still to come (owner,
      // 12/2026: "we should receive individual invoices soon"), so a prepaid
      // that only went into credit after October is that timing, not an error.
      const octEnd = f.hasOpening ? f.balance - f.nets.slice(10, period).reduce((t, n) => t + n, 0) : 0;
      const renewalTiming = kind === "ins" && period >= 11 && octEnd > -NEGATIVE_MIN;
      if (f.hasOpening && f.balance <= -NEGATIVE_MIN && !negDone.has(kind) && !renewalTiming) {
        negDone.add(kind);
        out[key] = {
          kind: "negative",
          amount: Math.round(-f.balance),
          text: `${label} (${acct}) is in credit ${money(f.balance)} at the end of ${mon} — more was amortized than paid in, or the premium was also expensed directly (counted twice).`,
        };
        // The prepaid's own problem is the finding; a $0 month beside it is
        // not a second one (it would read as the generic "not posted").
        l.expectedMissing = null;
        continue;
      }

      const em = l.expectedMissing;
      if (!em || em.basis !== "budget" || em.scope !== "period") continue;

      if (f.month <= -1) {
        const amt = -f.month;
        // Landed on a SIBLING line of the same kind (a property carrying a
        // reimbursable and a non-reimbursable RET line) — booked right, the
        // empty one is simply not used. No finding.
        const sameKind = new Set(statement.sections.flatMap((s2) => s2.lines.filter((x) => x !== l && prepaidKindOf(x.label) === kind).flatMap((x) => x.accounts)));
        const sibling = sameKind.size ? statement.sections.flatMap((s2) => s2.lines.filter((x) => x !== l && prepaidKindOf(x.label) === kind))
          .reduce((t, x) => t + x.accounts.reduce((u, a) => u + (ledger.monthly[a]?.[period - 1] ?? 0), 0), 0) : 0;
        if (sibling >= amt * 0.9) { l.expectedMissing = null; continue; }
        const went = debitsFor(ledger, amt, period, new Set(l.accounts));
        const where = went.length
          ? went.map((a) => `${a}${lineOf.get(a) ? ` (${lineOf.get(a)})` : " (on no statement line)"}`).join(", ")
          : null;
        l.expectedMissing = null;
        out[key] = {
          kind: "elsewhere",
          amount: Math.round(amt),
          text: where
            ? `Amortized ${money(amt)} from ${label} (${acct}) in ${mon}, but it posted to ${where}, not ${l.label}.`
            : `Amortized ${money(amt)} from ${label} (${acct}) in ${mon}, but the expense isn't on ${l.label} — check where the entry's debit went.`,
        };
        continue;
      }

      // NOTHING TO AMORTIZE (12/9/26 audit): a prepaid empty going into the
      // month with nothing paid in — the year's bill not yet paid, the renewal
      // not yet invoiced — has no entry to book. The bill calendar asks about
      // the payment itself; the month is not "not posted".
      if (f.hasOpening && f.month < 1 && f.balance - f.month <= NEGATIVE_MIN) { l.expectedMissing = null; continue; }
      const sched = scheduled?.[kind]?.[period - 1];
      if (sched != null && sched < 1) { l.expectedMissing = null; continue; }
      const expected = sched != null ? Math.round(sched) : Math.round(f.expected) || em.expected;
      em.expected = expected;
      out[key] = {
        kind: "not-amortized",
        amount: expected,
        text: f.month >= 1
          ? `${money(f.month)} was paid into ${label} (${acct}) in ${mon}, but nothing was expensed to ${l.label}${expected ? ` — expect about ${money(expected)} a month` : ""}.`
          : sched != null
            ? `Nothing was amortized from ${label} (${acct}) in ${mon} — the schedule on Prepaids puts ${money(expected)} there. Book it (the Prepaids page's Skyline Import carries it).`
            : `${label} (${acct}) ${f.hasOpening ? `holds ${money(f.balance)}` : "carries a balance"} but nothing was amortized in ${mon}${expected ? ` — expect about ${money(expected)}${f.paidIn && f.expected === f.paidIn / 12 ? ` (1/12 of the ${money(f.paidIn)} paid in)` : ""}` : ""}.`,
      };
    }
  }
  for (const [k, v] of Object.entries(out)) {
    const [s, lab] = k.split("::");
    const line = statement.sections.find((x) => x.name === s)?.lines.find((x) => x.label === lab);
    if (line) line.prepaid = v;
  }
  return out;
}

// ─── The bill calendar ───────────────────────────────────────────────────
// A bill that came due and was never paid leaves NOTHING to read in the
// prepaid — no balance, no amortization — so the checks above cannot see it.
// Every property pays its own taxes and is invoiced its own insurance (owner,
// 12/2026), so the calendar says what should have been paid when: each tax
// bill in its due month (`taxBillsFor`), the insurance premium at the
// November 1st renewal (`INSURANCE_PREMIUMS`). A bill counts as paid when,
// within a month either side of its due month, the prepaid took in — or the
// expense line itself carried — 40% of it or more (rates and discounts move,
// a payment can combine bills). Judged only once the month after it is in.

export type CalendarBill = { kind: "ins" | "ret"; label: string; dueMonth: number; amount: number };

const PAID_SHARE = 0.4;
const BILL_MIN = 250;
const FULL_MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The bills a property should pay in `year` — the calendar. */
export function billCalendar(code: string, year: number, taxes: (code: string, year: number) => { label: string; dueMonth: number; amount: number }[], premium: ((code: string, year: number) => number | null) | null): CalendarBill[] {
  const out: CalendarBill[] = taxes(code, year).map((b) => ({ kind: "ret" as const, ...b }));
  const ins = premium?.(code, year);
  if (ins && ins > 0) out.push({ kind: "ins", label: "Insurance renewal (11/1)", dueMonth: 11, amount: Math.round(ins) });
  return out.filter((b) => b.amount >= BILL_MIN);
}

/** Bills due by `period` with no payment found — each on the line it belongs to. */
export function missingBills(
  statement: PropertyStatement,
  ledger: PrepaidLedger,
  period: number,
  bills: CalendarBill[],
  firstMonth = 1,
): { lineKey: string; section: string; line: string; finding: PrepaidFinding; dueMonth: number }[] {
  const out: { lineKey: string; section: string; line: string; finding: PrepaidFinding; dueMonth: number }[] = [];
  const lines = statement.sections
    .filter((s) => s.role === "reimbursable-expense" || s.role === "non-reimbursable-expense" || s.role === "residential-expense")
    .flatMap((s) => s.lines.map((l) => ({ s, l, kind: prepaidKindOf(l.label) })))
    .filter((x) => x.kind);
  for (const b of bills) {
    if (b.dueMonth + 1 > period || b.dueMonth - 1 < firstMonth) continue;
    const mine = lines.filter((x) => x.kind === b.kind);
    if (!mine.length) continue;
    const prefix = PREPAID[b.kind].prefix;
    // Paid EARLY counts (12/9/26 audit): Bucks' April bill is usually paid in
    // its February–March discount window, so the window opens three months
    // before the due month.
    const window = [b.dueMonth - 4, b.dueMonth - 3, b.dueMonth - 2, b.dueMonth - 1, b.dueMonth].filter((i) => i >= 0 && i < 12);
    // A property with NOTHING of this kind all year — no prepaid, no expense —
    // has its taxes / insurance paid elsewhere (a tenant who pays its own, a
    // fund); the calendar has no evidence it was ours to pay.
    const anyPrepaid = Object.entries(ledger.monthly).some(([a, n]) => a.startsWith(prefix) && n.slice(0, period).some((x) => Math.abs(x) >= 1))
      || Object.entries(ledger.beginning ?? {}).some(([a, v]) => a.startsWith(prefix) && Math.abs(v) >= 1);
    const anyExpense = mine.some((x) => Math.abs(x.l.ytdActual) >= 1);
    if (!anyPrepaid && !anyExpense) continue;
    // THE EXPENSE IS BEING RECOGNIZED, SO THE BILL WAS PAID (owner, 12/9/26,
    // on Bensalem school bills flagged at 2300 / 4060 / 4080: "is this saying
    // you think we didnt pay our tax bill?"). Where the payment POSTED is not
    // knowable from the calendar — a fund, an escrow, another account — but a
    // line carrying its year-to-date share of the year's bills is evidence it
    // was paid. Only a line recognizing well under that is asked about.
    const yearOfKind = bills.filter((x) => x.kind === b.kind).reduce((t, x) => t + x.amount, 0);
    const ytdOfKind = mine.reduce((t, x) => t + x.l.ytdActual, 0);
    if (yearOfKind > 0 && ytdOfKind >= yearOfKind * (period / 12) * 0.5) continue;
    // A prepaid still holding money at the latest month was funded.
    const prepaidBal = Object.entries(ledger.monthly).filter(([a]) => a.startsWith(prefix))
      .reduce((t, [a, n]) => t + (ledger.beginning?.[a] ?? 0) + n.slice(0, period).reduce((x, y) => x + y, 0), 0)
      + Object.entries(ledger.beginning ?? {}).filter(([a]) => a.startsWith(prefix) && !ledger.monthly[a]).reduce((t, [, v]) => t + v, 0);
    if (prepaidBal >= b.amount * PAID_SHARE) continue;
    // A bill due in the first quarter may have been paid the December before
    // (Philadelphia's discount): the prepaid's opening balance carries it.
    const opening = Object.entries(ledger.beginning ?? {}).filter(([a]) => a.startsWith(prefix)).reduce((t, [, v]) => t + v, 0);
    if (b.dueMonth <= 3 && opening >= b.amount * PAID_SHARE) continue;
    const prepaidIn = window.reduce((s, i) => s + Object.entries(ledger.monthly)
      .filter(([a]) => a.startsWith(prefix)).reduce((t, [, n]) => t + Math.max(0, n[i] ?? 0), 0), 0);
    const expensed = Math.max(...window.map((i) => mine.reduce((s, x) => s + x.l.accounts.reduce((t, a) => t + (ledger.monthly[a]?.[i] ?? 0), 0), 0)));
    if (prepaidIn >= b.amount * PAID_SHARE || expensed >= b.amount * PAID_SHARE) continue;
    // The line that carries the expense (the most activity), else the first.
    const host = mine.slice().sort((x, y) => Math.abs(y.l.ytdActual) - Math.abs(x.l.ytdActual))[0];
    const from = FULL_MONTHS[Math.max(0, b.dueMonth - 5)].slice(0, 3), to = FULL_MONTHS[Math.min(11, b.dueMonth)].slice(0, 3);
    out.push({
      lineKey: `${host.s.name}::${host.l.label}`, section: host.s.name, line: host.l.label, dueMonth: b.dueMonth,
      finding: {
        kind: "bill-missing",
        amount: b.amount,
        text: `The ${b.label} bill (about ${money(b.amount)}) was due in ${FULL_MONTHS[b.dueMonth - 1]}, and nothing was paid into ${PREPAID[b.kind].label} (${prefix.slice(0, 4)}) or expensed ${from}–${to}. Worth confirming it was paid.`,
      },
    });
  }
  return out;
}
