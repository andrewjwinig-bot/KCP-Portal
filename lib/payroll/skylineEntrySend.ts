// The Skyline payroll entry (skylineEntry.ts): BUILT when Harry imports the
// Payroll Register (/api/parse-payroll) and EMAILED to Marie and Randy once
// every invoice for that pay date has reached AvidXchange (owner, 12/2026:
// "send the file as soon as the invoices go to avid"), once per pay date. It
// is checked against those invoices — same register, same pay period — and an
// entry that doesn't tie (to itself or to the invoices) goes to Drew instead,
// saying why, never to the people who would import it.
//
// Stored and emailed: account-level lines only. No names, no one's pay.

import "server-only";
import { createMapStore } from "@/lib/collectionStore";
import { sendMailDetailed, VERIFIED_FROM, isMailConfigured } from "@/lib/mail";
import { portalEmail } from "@/lib/email/portalEmail";
import { invoicerAllocation } from "@/lib/allocation/invoicerAllocation";
import { makeAllocationMatcher } from "@/lib/invoicing/buildInvoices";
import { buildSkylineEntry, importLines, invoiceTie, money, readRegister, skylineEntryXlsx, type SkylineEntry } from "./skylineEntry";

type Stored = SkylineEntry & { builtAt: string; sentAt?: string; sentTo?: string[]; heldAt?: string };

const store = createMapStore<Stored>({ prefix: "payroll-skyline-entry" });
const keyOf = (payDate: string) => {
  const m = payDate.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}` : payDate.replace(/[^0-9]+/g, "-");
};

const TO = (process.env.PAYROLL_SKYLINE_TO ?? "mjaster@kormancommercial.com, rlee@kormancommercial.com").trim();
const DREW = "dwinig@kormancommercial.com";

/** Every kept entry, keyed by pay date (YYYY-MM-DD). */
export async function storedSkylineEntries(): Promise<Record<string, SkylineEntry>> {
  return store.all();
}

/** Build from the register Harry imported and keep it for the send. */
export async function buildAndStoreSkylineEntry(register: Buffer): Promise<SkylineEntry | null> {
  const reg = readRegister(register);
  if (!reg.payDate || !reg.people.length) return null;
  const { table } = await invoicerAllocation(reg.payDate, reg.people);
  const match = makeAllocationMatcher(table);
  const entry = buildSkylineEntry({ register: reg, match });
  const prior = await store.get(keyOf(reg.payDate)).catch(() => null);
  // Once sent, a re-import never replaces what Marie and Randy were sent.
  if (prior?.sentAt) return prior;
  await store.set(keyOf(reg.payDate), { ...entry, builtAt: new Date().toISOString() });
  return entry;
}

export function entryEmail(e: SkylineEntry, held = false, tie: { ties: boolean; text: string } | null = null) {
  const why = [...(tie && !tie.ties ? [tie.text] : []), ...e.notes];
  return portalEmail({
    subject: held ? `HELD: Payroll entry for Skyline · ${e.payDate} doesn't tie` : `Payroll entry for Skyline · ${e.periodCode} · Pay date ${e.payDate}`,
    eyebrow: "Payroll",
    title: held ? `The ${e.payDate} payroll entry doesn't tie` : `${e.periodCode} is ready to import`,
    lead: held
      ? "It was not sent to Marie and Randy. Fix the register or the allocation and re-import it on the Payroll Invoicer."
      : "Every invoice for this payroll has reached AvidXchange. Import the attached entry into Skyline.",
    figure: { value: money(e.debits), label: "Payroll posted" },
    rows: [
      { label: "Pay date", value: e.payDate },
      { label: "Period", value: e.periodCode, code: true },
      { label: "Lines", value: String(importLines(e).length) },
      { label: "Nets to", value: money(e.lines.reduce((a, l) => a + l.amount, 0)) },
      ...(tie ? [{ label: "Invoices", value: tie.ties ? `Ties · ${money(e.invoiced)}` : "Doesn't tie", tone: tie.ties ? ("good" as const) : ("bad" as const) }] : []),
    ],
    table: {
      title: "By pool",
      columns: ["Pool", "Salaries", "Fringe", "Taxes", "Total"],
      rows: e.byPool.map((p) => [p.label, money(p.salary), money(p.fringe), money(p.tax), money(p.salary + p.fringe + p.tax)]),
      total: ["Total", money(e.byPool.reduce((a, p) => a + p.salary, 0)), money(e.byPool.reduce((a, p) => a + p.fringe, 0)), money(e.byPool.reduce((a, p) => a + p.tax, 0)), money(e.debits)],
    },
    note: why.length ? { label: held ? "Why" : "Note", text: why.join(" ") } : undefined,
    footer: "Allocated by the portal's payroll allocation",
  });
}

/** After every invoice reached Avid: email the entry, once per pay date. */
export async function sendSkylineEntry(payDate: string, invoiceTotal?: number | null): Promise<{ sent: boolean; reason?: string }> {
  if (!isMailConfigured()) return { sent: false, reason: "mail-not-configured" };
  const e = await store.get(keyOf(payDate)).catch(() => null);
  if (!e) return { sent: false, reason: "no-entry" };
  if (e.sentAt) return { sent: false, reason: "already-sent" };
  const tie = invoiceTie(e, invoiceTotal);
  const held = !e.ties || (tie != null && !tie.ties);
  if (held && e.heldAt) return { sent: false, reason: "held" };
  const mail = entryEmail(e, held, tie);
  const to = held ? DREW : TO;
  const r = await sendMailDetailed({
    from: VERIFIED_FROM, to, bcc: held ? undefined : DREW,
    subject: mail.subject, htmlBody: mail.html, textBody: mail.text,
    attachments: [{
      name: `${e.periodCode} - Korman Payroll Entry.xlsx`,
      content: skylineEntryXlsx(e),
      contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }],
  }).catch(() => ({ ok: false }));
  if (!r.ok) return { sent: false, reason: "send-failed" };
  const now = new Date().toISOString();
  await store.set(keyOf(payDate), held ? { ...e, heldAt: now } : { ...e, sentAt: now, sentTo: to.split(/\s*,\s*/) });
  return { sent: !held, reason: held ? "held" : undefined };
}
