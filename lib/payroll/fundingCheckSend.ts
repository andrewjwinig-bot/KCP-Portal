// Run when Harry imports the Payroll Register: does the latest imported
// balance of the payroll account (fundingCheck.ts) cover what this payroll
// takes out of it? If not, Drew and Harry are emailed the balance, the
// payroll and the approximate shortfall — once per pay date (again only if
// the payroll's cash changes on a re-import). The Payroll Invoicer shows the
// same check. Approximate by nature: the balance is the last Bank Balances
// import, so anything cleared since is not in it — the email says so.

import "server-only";
import { createMapStore } from "@/lib/collectionStore";
import { sendMailDetailed, VERIFIED_FROM, isMailConfigured } from "@/lib/mail";
import { portalEmail } from "@/lib/email/portalEmail";
import { loadBalances, todayET } from "@/lib/financials/bank-balances/store";
import { accountId } from "@/lib/financials/bank-balances/entities";
import { money, type SkylineEntry } from "./skylineEntry";
import { cashNeeded, checkFunding, isoOfPayDate, PAYROLL_ACCOUNT, type FundingCheck } from "./fundingCheck";

type Alert = { need: number; balance: number; shortfall: number; sentAt: string; sentTo: string[] };
const store = createMapStore<Alert>({ prefix: "payroll-funding-alerts" });

const TO = (process.env.PAYROLL_FUNDING_TO ?? "dwinig@kormancommercial.com, hfeldman@kormancommercial.com").trim();

export type FundingResult = (FundingCheck & { account: string; alerted: boolean }) | { account: string; noBalance: true };

const fmtDate = (iso: string) => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}/${iso.slice(0, 4)}`;

export function fundingEmail(e: Pick<SkylineEntry, "payDate" | "periodCode">, c: FundingCheck) {
  return portalEmail({
    subject: `Payroll ${e.payDate}: the payroll account may be short ~${money(c.shortfall)}`,
    eyebrow: "Payroll",
    title: `Fund ${PAYROLL_ACCOUNT.label} before ${e.payDate}`,
    lead: "The payroll Harry just processed takes more than the account's last imported balance.",
    figure: { value: money(c.shortfall), label: "Approx. shortfall" },
    rows: [
      { label: "Bank balance", value: `${money(c.balance)} · as of ${fmtDate(c.asOf)}`, ...(c.stale ? { tone: "warn" as const } : {}) },
      { label: "Payroll", value: `${money(c.need)} · ${e.periodCode}` },
      { label: "Approx. shortfall", value: money(c.shortfall), tone: "bad" },
      { label: "Pay date", value: e.payDate },
    ],
    note: {
      label: "Note",
      text: `Payroll = net pay, every tax withheld and the employer's, 401(k), loans and HSA — what leaves the account. The balance is the last Bank Balances import${c.stale ? `, ${c.ageDays} days before the pay date — import a fresh one to check` : ""}; anything cleared or deposited since is not in it.`,
    },
    link: { label: "Open Bank Balances", path: "/financials/cash-analysis" },
  });
}

export async function runFundingCheck(e: SkylineEntry): Promise<FundingResult | null> {
  const need = cashNeeded(e);
  if (!(need > 0)) return null;
  const acct = (await loadBalances().catch(() => null))?.accounts[accountId(PAYROLL_ACCOUNT.bank, PAYROLL_ACCOUNT.last4)];
  if (!acct) return { account: PAYROLL_ACCOUNT.label, noBalance: true };
  const on = isoOfPayDate(e.payDate) ?? todayET();
  const c = checkFunding(need, acct.balance, acct.asOf, on);
  if (c.covered) return { ...c, account: PAYROLL_ACCOUNT.label, alerted: false };

  const key = on;
  const prior = await store.get(key).catch(() => null);
  if (prior && prior.need === need) return { ...c, account: PAYROLL_ACCOUNT.label, alerted: true };
  if (!isMailConfigured()) return { ...c, account: PAYROLL_ACCOUNT.label, alerted: false };
  const mail = fundingEmail(e, c);
  const r = await sendMailDetailed({ from: VERIFIED_FROM, to: TO, subject: mail.subject, htmlBody: mail.html, textBody: mail.text }).catch(() => ({ ok: false }));
  if (r.ok) await store.set(key, { need, balance: c.balance, shortfall: c.shortfall, sentAt: new Date().toISOString(), sentTo: TO.split(/\s*,\s*/) });
  return { ...c, account: PAYROLL_ACCOUNT.label, alerted: !!r.ok };
}
