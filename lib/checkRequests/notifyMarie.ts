// RANDY'S CHECK REQUESTS ARE COPIED TO MARIE (owner, 12/2026: "give randy
// access to submit check requests. send marie an email when randy submits any
// check requests"). Randy is still read-only while onboarding; submitting a
// check request is the one write he has (`READ_ONLY_EXTRA_WRITES` in
// lib/users.ts), and Marie sees each one — the request, its coding, whether it
// reached AvidXchange, and the PDF — the moment he submits it. Once per
// request (`notifiedMarieAt`), however many times it is re-sent.

import "server-only";
import { portalEmail } from "@/lib/email/portalEmail";
import { sendMailDetailed, VERIFIED_FROM } from "@/lib/mail";
import { checkRequestFileName } from "./pdf";
import { checkRequestPdf } from "./withAttachments";
import { vendorDisplayName } from "./vendorName";
import { requests } from "./store";
import type { CheckRequest } from "./types";

/** Whose submissions Marie is copied on. */
export const NOTIFY_MARIE_FOR: ReadonlySet<string> = new Set(["randy"]);
const TO = (process.env.CHECK_REQUEST_NOTIFY_TO ?? "mjaster@kormancommercial.com").trim();

const money = (n: number) => `$${(Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return y && m && d ? new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : iso;
};

/** Email Marie the request Randy just submitted. Returns the request as saved. */
export async function notifyMarie(r: CheckRequest, submitter: string, sentToAvid: boolean): Promise<CheckRequest> {
  if (r.notifiedMarieAt) return r;
  const vendor = vendorDisplayName(r.vendorName);
  const mail = portalEmail({
    subject: `Check request from ${submitter}: ${vendor} — ${money(r.total)}`,
    eyebrow: "Check Request",
    title: `${submitter} submitted a check request`,
    figure: { value: money(r.total), label: vendor },
    rows: [
      { label: "Request #", value: r.number, code: true },
      { label: "Paid by", value: `${r.entity}${r.entityName ? ` · ${r.entityName}` : ""}` },
      { label: "Vendor", value: `${r.vendorCode ? `${r.vendorCode} · ` : ""}${vendor}` },
      { label: "Due", value: r.dueDate ? date(r.dueDate) : "" },
      { label: "Description", value: r.purpose },
      { label: "AvidXchange", value: sentToAvid ? "Sent — approve it in AvidXchange" : "Not sent yet — it can be sent from Check Requests", tone: sentToAvid ? "good" : "warn" },
    ],
    table: {
      columns: ["Invoice #", "Account", "Amount"],
      rows: r.lines.map((l) => [l.invoice || r.number, l.account ? `${l.account}${l.sub ? `-${l.sub}` : ""}` : "To be coded", money(l.amount)]),
      total: ["Total", "", money(r.total)],
      align: ["left", "left", "right"],
    },
    link: { label: "Open Check Requests", path: "/check-requests" },
    footer: "The request is attached as it went to AvidXchange.",
  });
  const pdf = Buffer.from(await checkRequestPdf(r));
  const res = await sendMailDetailed({
    from: VERIFIED_FROM, to: TO, subject: mail.subject, htmlBody: mail.html, textBody: mail.text,
    attachments: [{ name: checkRequestFileName(r), content: pdf, contentType: "application/pdf" }],
  }).catch((e) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }));
  if (!res.ok) {
    console.warn(`[check-requests] Marie not notified of ${r.number}:`, "error" in res ? res.error : "");
    return r;
  }
  const done: CheckRequest = { ...r, notifiedMarieAt: new Date().toISOString() };
  await requests.set(done.id, done);
  return done;
}
