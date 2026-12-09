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
export function applyPrepaidCheck(statement: PropertyStatement, ledger: PrepaidLedger, period: number): Record<string, PrepaidFinding> {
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
      const f = prepaidFacts(ledger, kind, period);
      if (!f || !f.any) continue;
      const key = `${sec.name}::${l.label}`;
      const { label } = PREPAID[kind];
      const acct = f.accounts[0].split("-")[0];

      // A prepaid in credit — once per prepaid, on the first line that reads it.
      if (f.hasOpening && f.balance <= -NEGATIVE_MIN && !negDone.has(kind)) {
        negDone.add(kind);
        out[key] = {
          kind: "negative",
          amount: Math.round(-f.balance),
          text: `${label} (${acct}) is in credit ${money(f.balance)} at the end of ${mon} — more was amortized than paid in, or the premium was also expensed directly (counted twice).`,
        };
        continue;
      }

      const em = l.expectedMissing;
      if (!em || em.basis !== "budget" || em.scope !== "period") continue;

      if (f.month <= -1) {
        const amt = -f.month;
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

      const expected = Math.round(f.expected) || em.expected;
      em.expected = expected;
      out[key] = {
        kind: "not-amortized",
        amount: expected,
        text: f.month >= 1
          ? `${money(f.month)} was paid into ${label} (${acct}) in ${mon}, but nothing was expensed to ${l.label}${expected ? ` — expect about ${money(expected)} a month` : ""}.`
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
