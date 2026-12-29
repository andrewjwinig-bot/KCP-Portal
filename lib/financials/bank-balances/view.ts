// The bank-balance view: each line's accounts and balance, the reserve held
// back against it, and what is left — net available cash. The reserve is the
// Cash Analysis's own (the budget's Big Projects over the next three months,
// or the figure typed over it on the Cash Sheet), keyed the same way, so the
// two views can never disagree about it. A security-deposit line reserves its
// whole balance: it is tenants' money.

import "server-only";
import { bigProjectsReserveFor } from "@/lib/financials/cash-sheet/reserves";
import { getMonth } from "@/lib/financials/cash-sheet/store";
import { monthKey } from "@/lib/financials/cash-sheet/util";
import { BANK_ACCOUNTS } from "@/lib/properties/data";
import { BALANCE_ACCOUNTS, BALANCE_GROUPS, accountId, entityFor, type BalanceGroup } from "./entities";
import { loadBalances, loadSnapshots, type StoredBalance } from "./store";
import { priorFor } from "./weekOverWeek";
import { ACCRUED_ACCOUNTS, accruedBalance } from "./accrued";
import { listLoans } from "@/lib/debt/storage";
import { summarizeLoan, monthlyOutlay } from "@/lib/debt/amortization";
import { openCreditTenants } from "@/lib/statements/openCreditTenants";
import { interestOf } from "@/lib/bank-rec/accounts";
import { creditsForLine, netCreditsByProperty, type LineCredits } from "./tenantCredits";

// A fund's loan is booked on its holding entity; the cash is the fund's line.
const LOAN_TO_ROW: Record<string, string> = { "3600": "PJV3", "4000": "PNIPLX" };

export type ViewAccount = {
  id: string; bank: string; last4: string; name: string; link: string | null;
  balance: number | null; available: number | null; asOf: string | null;
  /** About a week earlier (`priorFor`); null when no snapshot is that old. */
  prior: { balance: number; asOf: string } | null;
  /** The account's interest rate, kept on the bank account registry
   *  (`interest` in lib/bank-rec/accounts.ts); null where it earns none. */
  rate?: { rate: number; asOf: string; source: string } | null;
};
const rateFor = (last4: string, bank: string) => {
  const i = interestOf(last4, bank) ?? interestOf(last4);
  return i ? { rate: i.rate, asOf: i.asOf, source: i.source } : null;
};
export type ViewRow = {
  key: string; name: string; group: BalanceGroup; restricted: boolean;
  accounts: ViewAccount[];
  /** Null when none of the line's accounts has been imported. */
  balance: number | null;
  /** Everything held back: the Big Projects part (typed or the budget's) plus
   *  the tenants' net credits (`tenantCredits.ts`). */
  reserves: number; reservesAuto: number; reservesOverridden: boolean;
  /** The Big Projects part alone — what the reserve cell types over. */
  reservesCapex?: number;
  /** Tenants' net open credits on this line's properties, held in reserve. */
  tenantCredits?: LineCredits | null;
  netAvailable: number | null;
  /** Week over week: balance − last week's, only when EVERY imported account
   *  of the line has a baseline (a half-compared line would mislead). */
  change: number | null;
  priorBalance: number | null;
  priorAsOf: string | null;
  /** Outstanding loan principal today (Debt Tracker) — context, never netted
   *  out of available cash. Null when the line carries no loan. */
  debt: number | null;
  /** The month's debt service — each loan's next payment incl. escrow (owner:
   *  "debt … should be monthly view not total"). What the column shows. */
  debtService: number | null;
  loans: { lender: string; balance: number; ratePct: number; maturity: string; status: string; nextDate: string | null; nextOutlay: number | null }[];
  /** Hands-off money (the Leonard Korman Trust): never imported — its balance
   *  is accrued from a statement anchor — and held back in full. */
  handsOff?: { accrued: boolean; anchor: { year: number; month: number; balance: number }; rate: number; monthlyFee: number };
};
export type BalanceView = {
  ym: string;
  rows: ViewRow[];
  groups: BalanceGroup[];
  /** Imported balances that match no known account — never dropped silently. */
  unmatched: StoredBalance[];
  /** Loan principal whose property has no line here. */
  unplacedDebt: number;
  /** Monthly debt service of those loans. */
  unplacedDebtService: number;
  /** Every line's tenant credits together, and the report date they read. */
  tenantCredits?: { total: number; asOf: string | null };
  byBank: { bank: string; asOf: string | null; importedAt: string | null; importedBy: string | null; accounts: number }[];
};

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function linkFor(last4: string): string | null {
  for (const list of Object.values(BANK_ACCOUNTS)) {
    const a = list.find((x) => x.last4 === last4);
    if (a) return a.link;
  }
  return null;
}

export async function buildBalanceView(now = new Date()): Promise<BalanceView> {
  const year = now.getFullYear(), month = now.getMonth() + 1;
  const ym = monthKey(year, month);
  const [doc, reserveData, sheet, loans, snapshots, credits] = await Promise.all([loadBalances(), bigProjectsReserveFor(year, month), getMonth(ym), listLoans().catch(() => []), loadSnapshots(),
    openCreditTenants().then((c) => netCreditsByProperty(c.tenants)).catch(() => new Map<string, LineCredits>())]);

  const rows = new Map<string, ViewRow>();
  const known = new Set<string>();
  for (const a of BALANCE_ACCOUNTS) {
    const e = entityFor(a);
    const id = accountId(a.bank, a.last4);
    known.add(id);
    const b = doc.accounts[id];
    let row = rows.get(e.key);
    if (!row) {
      const auto = e.reserveCodes.reduce((s, c) => s + (reserveData.byCode[c.toUpperCase()] ?? 0), 0);
      const ov = sheet?.rows?.[e.key]?.reserves;
      const capex = e.restricted ? 0 : ov != null ? ov : auto;
      const tc = e.restricted ? null : creditsForLine(credits, e.reserveCodes);
      const held = tc && tc.total > 0 ? tc : null;
      row = {
        key: e.key, name: e.name, group: e.group, restricted: !!e.restricted, accounts: [], balance: null,
        reserves: Math.round((capex + (held?.total ?? 0)) * 100) / 100, reservesAuto: auto, reservesOverridden: !e.restricted && ov != null,
        reservesCapex: capex, tenantCredits: held, netAvailable: null,
        change: null, priorBalance: null, priorAsOf: null,
        debt: null, debtService: null, loans: [],
      };
      rows.set(e.key, row);
    }
    if (row.accounts.some((x) => x.id === id)) continue;
    row.accounts.push({ id, bank: a.bank, last4: a.last4, name: a.accountName, link: linkFor(a.last4), balance: b?.balance ?? null, available: b?.available ?? null, asOf: b?.asOf ?? null, prior: b ? priorFor(id, b.asOf, snapshots) : null, rate: rateFor(a.last4, a.bank) });
  }
  // Hands-off accounts nobody imports weekly: accrued from the anchor to today
  // (a week ago for the change), unless an export happened to carry it.
  const today = isoDay(now), weekAgo = isoDay(new Date(now.getTime() - 7 * 86_400_000));
  for (const x of ACCRUED_ACCOUNTS) {
    const id = accountId(x.bank, x.last4);
    known.add(id);
    const b = doc.accounts[id];
    const balance = b?.balance ?? accruedBalance(x, today);
    const asOf = b?.asOf ?? today;
    rows.set(x.key, {
      key: x.key, name: x.name, group: "Management", restricted: false,
      accounts: [{ id, bank: x.bank, last4: x.last4, name: x.name, link: linkFor(x.last4), balance, available: b?.available ?? null, asOf,
        prior: b ? priorFor(id, b.asOf, snapshots) : { balance: accruedBalance(x, weekAgo), asOf: weekAgo },
        rate: rateFor(x.last4, x.bank) ?? { rate: x.rate, asOf: `${x.anchor.year}-${String(x.anchor.month).padStart(2, "0")}-01`, source: "Last statement, compounded daily" } }],
      balance: null, reserves: 0, reservesAuto: 0, reservesOverridden: false, reservesCapex: 0, tenantCredits: null, netAvailable: null,
      change: null, priorBalance: null, priorAsOf: null, debt: null, debtService: null, loans: [],
      handsOff: { accrued: !b, anchor: x.anchor, rate: x.rate, monthlyFee: x.monthlyFee },
    });
  }
  for (const r of rows.values()) {
    const got = r.accounts.filter((a) => a.balance != null);
    r.balance = got.length ? Math.round(got.reduce((s, a) => s + (a.balance ?? 0), 0) * 100) / 100 : null;
    if (got.length && got.every((a) => a.prior)) {
      r.priorBalance = Math.round(got.reduce((s, a) => s + a.prior!.balance, 0) * 100) / 100;
      r.change = Math.round(((r.balance ?? 0) - r.priorBalance) * 100) / 100;
      r.priorAsOf = got.map((a) => a.prior!.asOf).sort()[0];
    }
    if (r.restricted || r.handsOff) r.reserves = r.balance ?? 0;
    r.netAvailable = r.balance == null ? null : Math.round((r.balance - r.reserves) * 100) / 100;
  }

  // Debt: every loan lands on the line holding its cash.
  let unplacedDebt = 0;
  let unplacedDebtService = 0;
  for (const loan of loans) {
    if (!loan.property) continue;
    const sm = summarizeLoan(loan);
    const balance = Math.round(sm.projectedBalance * 100) / 100;
    const row = rows.get(LOAN_TO_ROW[loan.property] ?? loan.property);
    const nextOutlay = sm.nextPayment ? Math.round(monthlyOutlay(loan, sm.nextPayment.payment, sm.nextPayment.date) * 100) / 100 : null;
    if (!row) { unplacedDebt += balance; unplacedDebtService += nextOutlay ?? 0; continue; }
    row.debt = Math.round(((row.debt ?? 0) + balance) * 100) / 100;
    if (nextOutlay != null) row.debtService = Math.round(((row.debtService ?? 0) + nextOutlay) * 100) / 100;
    row.loans.push({
      lender: loan.lender, balance, ratePct: loan.annualRatePct, maturity: loan.maturityDate, status: sm.status,
      nextDate: sm.nextPayment?.date ?? null, nextOutlay,
    });
  }

  const byBankMap = new Map<string, BalanceView["byBank"][number]>();
  for (const b of Object.values(doc.accounts)) {
    const cur = byBankMap.get(b.bank) ?? { bank: b.bank, asOf: null, importedAt: null, importedBy: null, accounts: 0 };
    cur.accounts++;
    if (!cur.asOf || b.asOf > cur.asOf) cur.asOf = b.asOf;
    if (!cur.importedAt || b.importedAt > cur.importedAt) { cur.importedAt = b.importedAt; cur.importedBy = b.importedBy; }
    byBankMap.set(b.bank, cur);
  }

  const order = (g: BalanceGroup) => BALANCE_GROUPS.indexOf(g);
  const held = [...rows.values()].filter((r) => r.balance != null && r.tenantCredits);
  const tenantCredits = {
    total: Math.round(held.reduce((t, r) => t + (r.tenantCredits?.total ?? 0), 0) * 100) / 100,
    asOf: held.map((r) => r.tenantCredits?.asOf ?? "").filter(Boolean).sort().pop() ?? null,
  };
  return {
    ym,
    tenantCredits,
    rows: [...rows.values()].sort((a, b) => order(a.group) - order(b.group) || a.key.localeCompare(b.key)),
    groups: [...BALANCE_GROUPS],
    unplacedDebt,
    unplacedDebtService,
    unmatched: Object.entries(doc.accounts).filter(([id]) => !known.has(id)).map(([, b]) => b),
    byBank: [...byBankMap.values()].sort((a, b) => a.bank.localeCompare(b.bank)),
  };
}
