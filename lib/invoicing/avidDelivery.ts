// Shared delivery to AvidXchange for every invoicer (Allocated, Credit Card,
// Payroll). AvidXchange CANNOT open a ZIP and ingests ONE invoice per email, so
// each invoice PDF is sent as its OWN email with a single PDF attachment — never
// a zip, never several invoices in one message. The cc'd team (controller + Drew
// + optionally Harry) get ONE separate summary email instead of being copied on
// every invoice; that email carries the per-building summary and the internal
// xlsx references (and may include the full zip, which is fine for them since
// only Avid can't open it).

import "server-only";
import { sendMail, isMailConfigured } from "@/lib/mail";
import { getAvidSent, saveAvidSent } from "./avidSentStore";
import { recordAvidSend, type AvidSource } from "./avidSendLog";
import { getJSON, storeJSON, deleteJSON } from "@/lib/storage";
import { randomUUID } from "node:crypto";
import { teamSummaryEmail } from "./teamSummaryEmail";

// ONE delivery per (source, period) at a time. The sent-ledger is read once and
// then every invoice not on it is mailed, so two runs at once — a double-click
// on Send, the morning cron overlapping a button press — each read "not sent"
// and each emailed every invoice. A run takes a lock first and leaves if
// another holds a fresh one; a lock older than LOCK_STALE_MS is a run that
// died, and is taken over. Blob writes are not atomic, so the lock is written,
// then read back to confirm it is ours before anything is sent.
const LOCK_PREFIX = "avid-send-locks";
const LOCK_STALE_MS = 10 * 60 * 1000;
const lockId = (source: string, period: string) => `${source}-${period}`.replace(/[^a-zA-Z0-9_-]+/g, "_");

async function takeLock(source: string, period: string): Promise<string | null> {
  const id = lockId(source, period);
  const held = (await getJSON(LOCK_PREFIX, id).catch(() => null)) as { token: string; at: string } | null;
  if (held && Date.now() - Date.parse(held.at) < LOCK_STALE_MS) return null;
  const token = randomUUID();
  await storeJSON(LOCK_PREFIX, id, { token, at: new Date().toISOString() });
  const back = (await getJSON(LOCK_PREFIX, id).catch(() => null)) as { token: string } | null;
  return back?.token === token ? token : null;
}
async function releaseLock(source: string, period: string, token: string): Promise<void> {
  const id = lockId(source, period);
  const held = (await getJSON(LOCK_PREFIX, id).catch(() => null)) as { token: string } | null;
  if (held?.token === token) await deleteJSON(LOCK_PREFIX, id).catch(() => {});
}

const AVID_TO = "kormancommercial@avidbill.com";
const REPORT_FROM = "dwinig@kormancommercial.com"; // verified Postmark sender
const CONTROLLER = "mjaster@kormancommercial.com"; // Marie

const PDF = "application/pdf";

export type AvidInvoicePdf = {
  /** Human label for the property/payee, e.g. "4500 — Grays Ferry". */
  propertyLabel: string;
  /** Attachment filename, e.g. "2026-07 - 4500 - Grays Ferry.pdf". */
  fileName: string;
  pdf: Buffer;
};
export type AvidReference = { name: string; content: Buffer; contentType: string };

function money(n: number): string {
  return "$" + (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export type DeliverResult = {
  /** Invoices actually emailed on THIS call. */
  avidSent: number;
  /** Invoices skipped because a prior run already delivered them. */
  alreadySent: number;
  invoiceCount: number;
  teamNotified: boolean;
  emailed: boolean;
  mailConfigured: boolean;
  /** True once every invoice AND the team summary have been delivered — the
   *  caller marks the period done only then, so a partial failure can be retried. */
  allDelivered: boolean;
  /** Another run is delivering this period right now — nothing was sent. */
  inProgress?: boolean;
};

export async function deliverInvoicesToAvid(opts: DeliverOpts): Promise<DeliverResult> {
  if (!isMailConfigured()) {
    return { avidSent: 0, alreadySent: 0, invoiceCount: opts.invoices.length, teamNotified: false, emailed: false, mailConfigured: false, allDelivered: false };
  }
  const token = await takeLock(opts.source, opts.period);
  if (!token) {
    console.warn(`[avid] ${opts.source} ${opts.period}: another delivery is in progress — not sending twice`);
    return { avidSent: 0, alreadySent: 0, invoiceCount: opts.invoices.length, teamNotified: false, emailed: false, mailConfigured: true, allDelivered: false, inProgress: true };
  }
  try {
    return await deliverLocked(opts);
  } finally {
    await releaseLock(opts.source, opts.period, token);
  }
}

type DeliverOpts = {
  /** Dedup namespace, e.g. "allocated" | "credit-card" | "payroll". */
  source: string;
  /** "Allocated Expenses" | "Credit Card Expenses" | "Payroll". */
  label: string;
  /** Dedup key — also what the AP send log records. */
  period: string;
  /** How the period READS in the emails (e.g. "July 2026" for a full-year GL
   *  keyed "2026-01_to_2026-07"). Defaults to `period`. */
  periodLabel?: string;
  invoices: AvidInvoicePdf[];
  byProperty: { code: string; name: string; amount: number }[];
  total: number;
  /** People cc'd on the team summary besides the controller (e.g. Drew, Harry). */
  teamCc: string[];
  /** Internal xlsx references for the team summary (never sent to Avid). */
  references?: AvidReference[];
  /** Zip of all invoice PDFs for the team's records only (Avid never receives it). */
  archiveZip?: Buffer | null;
  /** Payroll: reassure the figures are property-level only. */
  privacyNote?: boolean;
  /** AvidXchange vendor code to state in each invoice email (Allocated: LIKM4). */
  vendorCode?: string;
  by?: string | null;
};

async function deliverLocked(opts: DeliverOpts): Promise<DeliverResult> {
  const invoiceCount = opts.invoices.length;
  const shown = opts.periodLabel || opts.period;
  if (!isMailConfigured()) {
    return { avidSent: 0, alreadySent: 0, invoiceCount, teamNotified: false, emailed: false, mailConfigured: false, allDelivered: false };
  }

  // 1) One email per invoice PDF → Avid (no zip, no cc). Retry-safe: skip any
  // invoice a prior run already delivered, and record each success so a retry
  // only re-sends what didn't go out.
  const sent = await getAvidSent(opts.source, opts.period);
  let avidSent = 0, alreadySent = 0;
  for (const inv of opts.invoices) {
    if (sent.invoices[inv.fileName]) { alreadySent++; continue; }
    const ok = await sendMail({
      to: AVID_TO,
      from: REPORT_FROM,
      subject: `${opts.label} — ${inv.propertyLabel} — ${shown}`,
      textBody: `Attached is the ${shown} ${opts.label.toLowerCase()} invoice for ${inv.propertyLabel}.${opts.vendorCode ? `\n\nVendor: ${opts.vendorCode}` : ""}\n\n— KCP Portal`,
      attachments: [{ name: inv.fileName, content: inv.pdf, contentType: PDF }],
    });
    if (ok) {
      avidSent++;
      sent.invoices[inv.fileName] = new Date().toISOString();
      // The ledger IS the guard against a resend, so a failed save stops the
      // run: going on would mail invoices a retry cannot know were sent.
      let saved = false;
      for (let i = 0; i < 2 && !saved; i++) {
        try { await saveAvidSent(sent); saved = true; } catch (e) { if (i) console.error(`[avid] ${opts.source} ${opts.period}: could not record ${inv.fileName} as sent — stopping`, e); }
      }
      if (!saved) break;
    }
  }
  const allInvoicesSent = opts.invoices.every((inv) => !!sent.invoices[inv.fileName]);

  // 2) One summary email → the team (their record; NOT sent to Avid). Send it
  // once all invoices are out and it hasn't gone yet, or when new invoices went
  // out this call (so the summary reflects the latest send).
  const bp = opts.byProperty;
  const teamAttachments = [...(opts.references ?? [])];
  if (opts.archiveZip) teamAttachments.push({ name: `${shown} - ${opts.label} Invoices.zip`, content: opts.archiveZip, contentType: "application/zip" });
  const cc = opts.teamCc.filter((x) => x && x !== CONTROLLER).join(", ");

  // ONE summary per batch, and only once EVERY invoice in it has reached Avid
  // (owner: Marie books the JE from it, so it must never describe a partial
  // send). A partial send emails no one — the sender sees it and the AP Outbox
  // flags it; the retry that finishes the batch sends the one summary. A later
  // send under the same period (another quarter's commission) gets its own.
  const needSummary = allInvoicesSent && (!sent.teamSummaryAt || avidSent > 0);
  let teamOk = !!sent.teamSummaryAt;
  if (needSummary) {
    const summaryMail = teamSummaryEmail({
      label: opts.label, periodLabel: shown,
      sent: Object.keys(sent.invoices).length, invoiceCount,
      byProperty: bp, total: opts.total, by: opts.by,
      privacyNote: opts.privacyNote, attached: teamAttachments.map((a) => a.name),
    });
    teamOk = await sendMail({
      to: CONTROLLER,
      ...(cc ? { cc } : {}),
      from: REPORT_FROM,
      subject: summaryMail.subject,
      textBody: summaryMail.text,
      htmlBody: summaryMail.html,
      attachments: teamAttachments.map((a) => ({ name: a.name, content: a.content, contentType: a.contentType })),
    });
    if (teamOk && !sent.teamSummaryAt) {
      sent.teamSummaryAt = new Date().toISOString();
      try { await saveAvidSent(sent); } catch { /* best-effort */ }
    }
  }

  const allDelivered = allInvoicesSent && !!sent.teamSummaryAt;

  // Audit log — the AP outbox. Record whenever something actually went out.
  const deliveredCount = Object.keys(sent.invoices).length;
  if (avidSent > 0 || teamOk) {
    try {
      await recordAvidSend({
        source: opts.source as AvidSource,
        label: opts.label,
        period: opts.period,
        sentAt: new Date().toISOString(),
        sentBy: opts.by ?? null,
        invoiceCount: deliveredCount,
        propertyCount: opts.byProperty.length,
        total: opts.total,
        partial: !allDelivered,
      });
    } catch { /* best-effort — the send still succeeded */ }
  }

  return { avidSent, alreadySent, invoiceCount, teamNotified: teamOk, emailed: avidSent > 0 || teamOk, mailConfigured: true, allDelivered };
}
