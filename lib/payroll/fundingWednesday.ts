// THE WEDNESDAY BEFORE PAY DAY: is the payroll account (Chase x1622, 2000 LIK
// Clearing) going to cover Friday's payroll? (owner, 12/2026: "a reminder on
// the wednesday before pay day if the clearing account wont have enough").
// The import-time check (fundingCheckSend.ts) runs only when Harry imports
// the register, which is often after the money needed to be moved. This runs
// two days ahead whatever has been imported: the payroll is that pay date's
// register if it is in, else the last one kept (an estimate, said so), against
// the last Bank Balances import. Short → Drew and Harry are emailed once per
// pay date. Covered → nothing.

import "server-only";
import { createMapStore } from "@/lib/collectionStore";
import { sendMailDetailed, VERIFIED_FROM, isMailConfigured } from "@/lib/mail";
import { portalEmail } from "@/lib/email/portalEmail";
import { loadBalances, todayET } from "@/lib/financials/bank-balances/store";
import { accountId } from "@/lib/financials/bank-balances/entities";
import { money } from "./skylineEntry";
import { storedSkylineEntries } from "./skylineEntrySend";
import { cashNeeded, checkFunding, PAYROLL_ACCOUNT } from "./fundingCheck";
import { daysBetween, nextPayDay } from "./payDays";

const sent = createMapStore<{ need: number; balance: number; sentAt: string }>({ prefix: "payroll-funding-wednesday" });
const TO = (process.env.PAYROLL_FUNDING_TO ?? "dwinig@kormancommercial.com, hfeldman@kormancommercial.com").trim();
const fmt = (iso: string) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}/${iso.slice(0, 4)}`;

/** Days before pay day the check runs (Wednesday for a Friday pay day). */
export const DAYS_AHEAD = 2;

export async function wednesdayFundingCheck(now = new Date()) {
  const today = todayET(now);
  const payDay = nextPayDay(today);
  if (daysBetween(today, payDay) !== DAYS_AHEAD) return { skipped: `pay day ${payDay} is not ${DAYS_AHEAD} days out` };

  const entries = await storedSkylineEntries();
  const own = entries[payDay];
  const lastKey = Object.keys(entries).filter((k) => k < payDay).sort().pop();
  const basis = own ?? (lastKey ? entries[lastKey] : null);
  if (!basis) return { skipped: "no payroll on file to estimate from" };
  const need = cashNeeded(basis);
  const estimated = !own;

  const acct = (await loadBalances().catch(() => null))?.accounts[accountId(PAYROLL_ACCOUNT.bank, PAYROLL_ACCOUNT.last4)];
  if (!acct) return { skipped: "no Bank Balances import for the payroll account" };
  const c = checkFunding(need, acct.balance, acct.asOf, payDay);
  if (c.covered) return { payDay, covered: true, need, balance: c.balance };

  const prior = await sent.get(payDay).catch(() => null);
  if (prior) return { payDay, covered: false, alreadySent: prior.sentAt };
  if (!isMailConfigured()) return { payDay, covered: false, mail: "not configured" };

  const payroll = estimated ? `${money(need)} · est. from the ${fmt(lastKey!)} payroll` : `${money(need)} · ${basis.periodCode}`;
  const mail = portalEmail({
    subject: `Payroll Friday ${fmt(payDay)}: the payroll account may be short ~${money(c.shortfall)}`,
    eyebrow: "Payroll",
    title: `Fund ${PAYROLL_ACCOUNT.label} before Friday`,
    lead: `Friday's payroll ${estimated ? "(not imported yet — estimated from the last one) " : ""}takes more than the account's last imported balance.`,
    figure: { value: money(c.shortfall), label: "Approx. shortfall" },
    rows: [
      { label: "Bank balance", value: `${money(c.balance)} · as of ${fmt(c.asOf)}`, ...(c.stale ? { tone: "warn" as const } : {}) },
      { label: "Payroll", value: payroll },
      { label: "Approx. shortfall", value: money(c.shortfall), tone: "bad" },
      { label: "Pay date", value: fmt(payDay) },
    ],
    note: {
      label: "Note",
      text: `Payroll = net pay, every tax, 401(k), loans and HSA — what leaves the account. The balance is the last Bank Balances import${c.stale ? `, ${c.ageDays} days old — import a fresh one to check` : ""}; anything cleared or deposited since is not in it.`,
    },
    link: { label: "Open Bank Balances", path: "/financials/cash-analysis" },
  });
  const r = await sendMailDetailed({ from: VERIFIED_FROM, to: TO, subject: mail.subject, htmlBody: mail.html, textBody: mail.text }).catch(() => ({ ok: false }));
  if (r.ok) await sent.set(payDay, { need, balance: c.balance, sentAt: new Date().toISOString() });
  return { payDay, covered: false, need, balance: c.balance, shortfall: c.shortfall, estimated, emailed: !!r.ok };
}
