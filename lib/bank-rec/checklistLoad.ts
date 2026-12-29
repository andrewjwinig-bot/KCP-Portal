// BANK RECS — the month's checklist, loaded (server). See checklist.ts.

import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import { UNIQUE_BANK_ACCOUNTS } from "@/lib/bank-rec/accounts";
import { EXTRA_ACCOUNTS } from "@/lib/financials/bank-balances/entities";
import { bankRecKey, shiftPeriod } from "@/lib/bank-rec/util";
import { SKYLINE_KEY_BY_LAST4 } from "./monthFiles";
import { filesFor } from "./store";
import { buildChecklist, checklistSummary, type ChecklistRow } from "./checklist";
import { portalEmail } from "@/lib/email/portalEmail";
import { sendMailDetailed } from "@/lib/mail";

const ROSTER = [...UNIQUE_BANK_ACCOUNTS, ...EXTRA_ACCOUNTS];

/** Who is told the recs are done, so she can do Management Fees. */
export const BANK_RECS_DONE_TO = (process.env.BANK_RECS_DONE_TO || "trovkin@kormancommercial.com").trim(); // Tanya
/** Copied: Marie, whose recs they are. */
export const BANK_RECS_DONE_CC = (process.env.BANK_RECS_DONE_CC ?? "mjaster@kormancommercial.com").trim();

export type TanyaNotice = { sentAt: string; by: string | null; to: string; messageId?: string };

export type Checklist = {
  period: string;
  rows: ChecklistRow[];
  summary: ReturnType<typeof checklistSummary>;
  tanya: TanyaNotice | null;
  /** Newest file read for the month. */
  updatedAt: string | null;
  comments: Record<string, string>;
};

export async function loadChecklist(period: string): Promise<Checklist> {
  const [files, priorFiles, checked, tanya, comments] = await Promise.all([
    filesFor(period), filesFor(shiftPeriod(period, -1)),
    getJSON("bank-rec", "checked") as Promise<Record<string, boolean> | null>,
    getJSON("bank-rec-tanya", period) as Promise<TanyaNotice | null>,
    getJSON("bank-rec", "comments") as Promise<Record<string, string> | null>,
  ]);
  const manual: Record<string, boolean> = {};
  for (const a of ROSTER) if (checked?.[bankRecKey(a.last4, period)]) manual[a.last4] = true;
  const rows = buildChecklist({
    period,
    accounts: ROSTER.map((a) => ({ last4: a.last4, bank: a.bank, accountName: a.accountName, skylineKey: SKYLINE_KEY_BY_LAST4[a.last4] ?? null })),
    files, priorFiles, manual,
  });
  const mine: Record<string, string> = {};
  for (const a of ROSTER) { const c = comments?.[bankRecKey(a.last4, period)]; if (c) mine[a.last4] = c; }
  const updatedAt = files.map((f) => f.uploadedAt).sort().pop() ?? null;
  return { period, rows, summary: checklistSummary(rows), tanya, updatedAt, comments: mine };
}

/** A hand tick on an account (a rec kept outside the folder). */
export async function setManual(period: string, last4: string, done: boolean): Promise<void> {
  const stored = ((await getJSON("bank-rec", "checked", { retryOnMiss: true })) ?? {}) as Record<string, boolean>;
  const key = bankRecKey(last4, period);
  if (done) stored[key] = true; else delete stored[key];
  await storeJSON("bank-rec", "checked", stored);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const label = (p: string) => { const [y, m] = p.split("-").map(Number); return `${MONTHS[m - 1]} ${y}`; };

/** Tell Tanya every bank rec for the month is done — the last step of
 *  Marie's instructions. Only once every account is done; once per month
 *  unless `again`. */
export async function tellTanya(period: string, by: string | null, again = false): Promise<{ ok: boolean; error?: string; notice?: TanyaNotice }> {
  const c = await loadChecklist(period);
  if (!c.summary.allDone) return { ok: false, error: `${c.summary.total - c.summary.done} account${c.summary.total - c.summary.done === 1 ? " is" : "s are"} not done yet.` };
  if (c.tanya && !again) return { ok: true, notice: c.tanya };
  const m = portalEmail({
    subject: `Bank recs done — ${label(period)}: you can do Management Fees`,
    eyebrow: "Bank Recs",
    title: `${label(period)} bank recs are done`,
    lead: "Every account is reconciled in Skyline, with its Rec1 and Rec2 saved — Management Fees can be done.",
    rows: [
      { label: "Accounts", value: `${c.summary.done} of ${c.summary.total} done`, tone: "good" },
    ],
    link: { label: "Open Bank Recs", path: `/bank-rec?period=${period}` },
    footer: by ? `Sent by ${by}` : undefined,
  });
  const res = await sendMailDetailed({ to: BANK_RECS_DONE_TO, cc: BANK_RECS_DONE_CC || undefined, subject: m.subject, textBody: m.text, htmlBody: m.html });
  if (!res.ok) return { ok: false, error: res.error ?? "The email did not send." };
  const notice: TanyaNotice = { sentAt: new Date().toISOString(), by, to: BANK_RECS_DONE_TO, messageId: res.messageId };
  await storeJSON("bank-rec-tanya", period, notice);
  return { ok: true, notice };
}
