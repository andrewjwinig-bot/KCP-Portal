// A check request goes STRAIGHT to AvidXchange when it is saved (owner,
// 12/2026: "remove the approval process and just send them right to avid to
// follow that workflow of approvals in avid"). The PDF — SKYCHECK across its
// top — goes through the same helper every invoice uses: one PDF, one email.

import "server-only";
import { deliverInvoicesToAvid } from "@/lib/invoicing/avidDelivery";
import { checkRequestFileName } from "./pdf";
import { checkRequestPdf } from "./withAttachments";
import { requests } from "./store";
import type { CheckRequest } from "./types";

/** Send a request to AvidXchange; marks it sent once it is there. */
export async function sendToAvid(r: CheckRequest, by: string | null) {
  const pdf = Buffer.from(await checkRequestPdf(r));
  const res = await deliverInvoicesToAvid({
    source: "check-request",
    label: "Sky Check Request",
    period: r.number,
    periodLabel: r.number,
    invoices: [{ propertyLabel: `${r.vendorName} (${r.entity})`, fileName: checkRequestFileName(r), pdf }],
    byProperty: [{ code: r.entity, name: r.entityName || r.entity, amount: r.total }],
    total: r.total,
    teamCc: [],
    vendorCode: r.vendorCode || undefined,
    by,
  });
  if (res.avidSent + res.alreadySent >= 1) {
    const done: CheckRequest = { ...r, status: "sent", sentAt: r.sentAt ?? new Date().toISOString() };
    await requests.set(done.id, done);
    return { request: done, res };
  }
  return { request: r, res };
}
