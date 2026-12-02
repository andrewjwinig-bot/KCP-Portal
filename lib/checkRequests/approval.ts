// The check request's approval (owner, 12/2026: "would either be DREW or GREG
// … creating that submission would email them a nicely formatted email that
// says new check request to approve … once DREW/GREG approves it would go
// right to Avid"). Saving a request emails its approver (portal look, PDF
// attached, a button to the request); approving stamps the name and date and
// sends the PDF to AvidXchange through the same helper every invoice uses —
// one PDF, one email, SKYCHECK across its top.

import "server-only";
import { portalEmail } from "@/lib/email/portalEmail";
import { sendMailDetailed } from "@/lib/mail";
import { deliverInvoicesToAvid } from "@/lib/invoicing/avidDelivery";
import { buildCheckRequestPdf, checkRequestFileName } from "./pdf";
import { requests } from "./store";
import { APPROVERS, glAccount, type Approver, type CheckRequest } from "./types";

const APPROVER_EMAIL: Record<Approver, string> = {
  drew: (process.env.CHECK_REQUEST_DREW_TO ?? "dwinig@kormancommercial.com").trim(),
  greg: (process.env.CHECK_REQUEST_GREG_TO ?? "gmasciantonio@kormancommercial.com").trim(),
};

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const mdy = (iso: string) => { const [y, m, d] = iso.split("-"); return y && m && d ? `${m}/${d}/${y}` : ""; };

/** Email the approver that a request waits on them. */
export async function notifyApprover(r: CheckRequest): Promise<{ ok: boolean; to: string; error?: string }> {
  if (!r.approver) return { ok: false, to: "", error: "No approver" };
  const to = APPROVER_EMAIL[r.approver];
  const mail = portalEmail({
    subject: `Check request to approve — ${r.vendorName} ${money(r.total)} (${r.number})`,
    eyebrow: "Check Request",
    title: "New check request to approve",
    lead: `${r.preparedBy ?? "Someone"} requested a check to ${r.vendorName}. Approving it sends it to AvidXchange.`,
    leadBold: r.vendorName,
    figure: { value: money(r.total), label: `Pay to ${r.vendorName}` },
    rows: [
      { label: "Request #", value: r.number, code: true },
      { label: "Entity paying", value: `${r.entity}${r.entityName ? ` · ${r.entityName}` : ""}` },
      { label: "Vendor", value: `${r.vendorName}${r.vendorCode ? ` (${r.vendorCode})` : ""}` },
      { label: "Due", value: r.dueDate ? mdy(r.dueDate) : "Upon receipt" },
      { label: "PO #", value: r.poNumber },
      { label: "To approve", value: APPROVERS[r.approver], tone: "warn" },
    ],
    note: r.purpose ? { label: "Purpose", text: r.purpose } : undefined,
    table: {
      columns: ["Invoice # / Reference", "Account", "Amount"],
      align: ["left", "left", "right"],
      rows: r.lines.map((l) => [l.invoice || "—", glAccount(l) || "—", money(l.amount)]),
      total: ["Total", "", money(r.total)],
    },
    link: { label: "Review & Approve", path: `/check-requests?id=${encodeURIComponent(r.id)}` },
    footer: r.preparedBy ? `Prepared by ${r.preparedBy}` : undefined,
  });
  const res = await sendMailDetailed({
    to, subject: mail.subject, textBody: mail.text, htmlBody: mail.html,
    attachments: [{ name: checkRequestFileName(r), content: buildCheckRequestPdf(r), contentType: "application/pdf" }],
  });
  return { ok: res.ok, to, error: res.error };
}

/** Send an approved request to AvidXchange; marks it sent once it is there. */
export async function sendToAvid(r: CheckRequest, by: string | null) {
  const pdf = Buffer.from(buildCheckRequestPdf(r));
  const res = await deliverInvoicesToAvid({
    source: "check-request",
    label: "Check Request",
    period: r.number,
    periodLabel: r.number,
    invoices: [{ propertyLabel: `${r.vendorName} (${r.entity})`, fileName: checkRequestFileName(r), pdf }],
    byProperty: [{ code: r.entity, name: r.entityName || r.entity, amount: r.total }],
    total: r.total,
    teamCc: [],
    vendorCode: r.vendorCode || undefined,
    by,
  });
  const reached = res.avidSent + res.alreadySent >= 1;
  if (reached) {
    const done: CheckRequest = { ...r, status: "sent", sentAt: r.sentAt ?? new Date().toISOString() };
    await requests.set(done.id, done);
    return { request: done, res };
  }
  return { request: r, res };
}
