// INTEREST INCOME IS CALCULATED FROM THE MONEY MARKET, NOT TYPED (owner,
// 12/21/26, Brookwood: "calculate the interest revenue only on this MM account
// vs typed"). A property whose Interest Income line is the interest a money
// market pays (the interest stays in the account and compounds) is budgeted as
// that account's balance × the bank's rate: the latest Bank Balances import (or
// the figure the bank showed when this was set) rolled to January 1 at the
// rate, then each month's interest on actual days, compounded daily as Liberty
// does, added back to the balance. Locked in the grid — change the rate here.
// Pure, client-safe.

import { UNIQUE_BANK_ACCOUNTS } from "@/lib/bank-rec/accounts";

export type InterestAccount = {
  /** Statement / budget key of the property. */
  code: string;
  bank: string;
  last4: string;
  name: string;
  /** Annual nominal rate, compounded daily (rate / 365 a day). */
  rate: number;
  /** The balance the bank showed with the rate, used when no Bank Balances
   *  import carries the account. */
  fallback: { balance: number; asOf: string };
};

/** The ONE money market whose interest is a property's Interest Income — its
 *  rate and the balance the bank showed live on the bank account registry
 *  (`interest` in `lib/bank-rec/accounts.ts`), never here. */
export const INTEREST_INCOME_ACCOUNTS: { code: string; last4: string }[] = [
  { code: "2300", last4: "x6888" }, // Brookwood, Liberty Business Money Market Special 3.15%
  { code: "4500", last4: "x8086" }, // Gray's Ferry, Liberty Business Money Market Special 3.00%
];

export function interestAccountFor(code: string): InterestAccount | undefined {
  const e = INTEREST_INCOME_ACCOUNTS.find((a) => a.code === String(code));
  const acct = e && UNIQUE_BANK_ACCOUNTS.find((a) => a.last4 === e.last4);
  if (!e || !acct?.interest) return undefined;
  return {
    code: e.code, bank: acct.bank, last4: acct.last4,
    name: `${acct.accountName.replace(/\s+/g, " ").trim()} (${acct.bank.replace(/ Bank$/, "")} ${acct.last4})`,
    rate: acct.interest.rate,
    fallback: { balance: acct.interest.balance ?? 0, asOf: acct.interest.asOf },
  };
}

/** An Interest Income line (revenue), by its name. */
export const isInterestIncomeLine = (label: string) => /^interest\s+income\b/i.test(label.trim());

const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const growth = (rate: number, days: number) => Math.pow(1 + rate / 365, days);

export type InterestBudget = {
  /** Balance on the date it was read. */
  balance: number;
  asOf: string;
  /** Balance rolled to January 1 of the budget year. */
  opening: number;
  rate: number;
  /** Each month's interest, whole dollars. */
  months: number[];
  /** Balance at December 31 with the year's interest in it. */
  closing: number;
};

/** The budget year's interest on `balance` read on `asOf`. */
export function interestBudget(balance: number, asOf: string, year: number, rate: number): InterestBudget {
  const start = Date.UTC(year, 0, 1);
  const read = Date.parse(`${asOf.slice(0, 10)}T00:00:00Z`);
  const days = Number.isFinite(read) ? Math.max(0, Math.round((start - read) / 86_400_000)) : 0;
  const opening = balance * growth(rate, days);
  let bal = opening;
  const months: number[] = [];
  for (let m = 1; m <= 12; m++) {
    const interest = bal * (growth(rate, daysIn(year, m)) - 1);
    months.push(Math.round(interest));
    bal += interest;
  }
  return { balance, asOf: asOf.slice(0, 10), opening: Math.round(opening * 100) / 100, rate, months, closing: Math.round(bal * 100) / 100 };
}
