// INTEREST INCOME IS CALCULATED FROM THE MONEY MARKET, NOT TYPED (owner,
// 12/21/26, Brookwood: "calculate the interest revenue only on this MM account
// vs typed"). A property whose Interest Income line is the interest a money
// market pays (the interest stays in the account and compounds) is budgeted as
// that account's balance × the bank's rate: the latest Bank Balances import (or
// the figure the bank showed when this was set) rolled to January 1 at the
// rate, then each month's interest on actual days, compounded daily as Liberty
// does, added back to the balance. Locked in the grid — change the rate here.
// Pure, client-safe.

export type InterestAccount = {
  /** Statement / budget key of the property. */
  code: string;
  bank: string;
  last4: string;
  name: string;
  /** Annual nominal rate, compounded daily (rate / 365 a day). */
  rate: number;
  /** The balance the bank showed when this was set, used when no Bank
   *  Balances import carries the account. */
  fallback: { balance: number; asOf: string };
};

export const INTEREST_ACCOUNTS: InterestAccount[] = [
  // Liberty x6888 "Business Money Market Special", 3.150% (Account Details,
  // 12/21/26: balance $1,268,307.41; 2026 YTD interest $39,463.69).
  { code: "2300", bank: "Liberty Bank", last4: "x6888", name: "Brookwood Money Market (Liberty x6888)", rate: 0.0315,
    fallback: { balance: 1_268_307.41, asOf: "2026-12-21" } },
];

export const interestAccountFor = (code: string): InterestAccount | undefined =>
  INTEREST_ACCOUNTS.find((a) => a.code === String(code));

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
