// Is the payroll account funded? (owner, 12/2026: "when payroll is processed
// but it does not look like theres enough money in the bank account to cover
// it … say what the bank balance you have is and what the payroll is and what
// the approx shortfall is"). Payroll is paid out of 2000 LIK Clearing —
// Chase x1622, the account the Skyline entry credits (0110) — so the cash a
// payroll takes is that entry's 0110 lines: net pay, every tax withheld and
// the employer's, 401(k), loans, HSA. Pure; the send is fundingCheckSend.ts.

import type { SkylineEntry } from "./skylineEntry";

/** Chase x1622, 2000 LIK CLEARING — where payroll is drawn. */
export const PAYROLL_ACCOUNT = { bank: "JPM-Chase", last4: "x1622", label: "Chase x1622 · 2000 LIK Clearing" } as const;

/** A balance older than this is said to be old in the alert. */
export const STALE_DAYS = 7;

/** The cash a payroll takes out of the account: every 0110 credit. */
export function cashNeeded(e: Pick<SkylineEntry, "lines">): number {
  const c = e.lines.filter((l) => l.account.startsWith("0110") && l.amount < 0).reduce((a, l) => a - l.amount, 0);
  return Math.round(c * 100) / 100;
}

export type FundingCheck = {
  need: number;
  balance: number;
  asOf: string;
  /** Need less balance, when positive. */
  shortfall: number;
  covered: boolean;
  /** Days between the balance's date and the pay date (or today). */
  ageDays: number;
  stale: boolean;
};

const day = (iso: string) => Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10));

/** `asOf` / `onDate` as YYYY-MM-DD. */
export function checkFunding(need: number, balance: number, asOf: string, onDate: string): FundingCheck {
  const shortfall = Math.max(0, Math.round((need - balance) * 100) / 100);
  const ageDays = Math.max(0, Math.round((day(onDate) - day(asOf)) / 86_400_000));
  return { need, balance, asOf, shortfall, covered: shortfall === 0, ageDays, stale: ageDays > STALE_DAYS };
}

/** "08/28/2026" → "2026-08-28". */
export function isoOfPayDate(payDate: string): string | null {
  const m = payDate.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : null;
}
