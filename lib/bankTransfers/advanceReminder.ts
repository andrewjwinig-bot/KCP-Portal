// The weekly "advance not repaid" email (advances.ts decides what is open).
// Run daily by /api/cron/advances: an advance a week old and still out is
// emailed to Drew (`ADVANCE_REMIND_TO` overrides), then again every week until
// the money comes back or it is marked repaid on Bank Transfers. One email per
// run listing every advance owed; each advance remembers when it was last sent.

import "server-only";
import { createMapStore } from "@/lib/collectionStore";
import { sendMailDetailed, VERIFIED_FROM, isMailConfigured } from "@/lib/mail";
import { portalEmail } from "@/lib/email/portalEmail";
import { todayET } from "@/lib/financials/bank-balances/store";
import { listBankTransfers } from "./storage";
import { openAdvances, type OpenAdvance } from "./advances";

const store = createMapStore<{ lastSentAt: string }>({ prefix: "bank-transfer-advance-reminders" });
const TO = (process.env.ADVANCE_REMIND_TO ?? "dwinig@kormancommercial.com").trim();
const REMIND_EVERY_DAYS = 7;

const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const fmtDay = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function advanceEmail(owed: OpenAdvance[]) {
  const total = owed.reduce((s, a) => s + a.outstanding, 0);
  return portalEmail({
    subject: `Advance not repaid · ${money(total)}${owed.length > 1 ? ` across ${owed.length} advances` : ` · ${owed[0].fromLabel} to ${owed[0].toLabel}`}`,
    eyebrow: "Bank Transfers",
    title: owed.length === 1 ? "An advance hasn't come back yet" : `${owed.length} advances haven't come back yet`,
    lead: "Transfer it back, or mark it repaid on Bank Transfers if it was returned another way.",
    figure: { value: money(total), label: "Still owed" },
    rows: [],
    table: {
      columns: ["Sent", "By", "From", "To", "Note", "Owed", "Days out"],
      align: ["left", "left", "left", "left", "left", "right", "right"],
      rows: owed.map((a) => [fmtDay(a.date), a.by ?? "—", a.fromLabel, a.toLabel, a.description || "—", money(a.outstanding), String(a.daysOut)]),
    },
    link: { label: "Open Bank Transfers", path: "/bank-transfers" },
  });
}

export async function remindAdvances(now = new Date()): Promise<{ owed: number; sent: boolean; reason?: string }> {
  const today = todayET(now);
  const { transfers } = await listBankTransfers();
  const overdue = openAdvances(transfers, today).filter((a) => a.overdue);
  if (!overdue.length) return { owed: 0, sent: false, reason: "none-owed" };
  const due: OpenAdvance[] = [];
  for (const a of overdue) {
    const last = await store.get(a.id).catch(() => null);
    const since = last ? (now.getTime() - Date.parse(last.lastSentAt)) / 86_400_000 : Infinity;
    if (since >= REMIND_EVERY_DAYS - 0.5) due.push(a);
  }
  if (!due.length) return { owed: overdue.length, sent: false, reason: "reminded-this-week" };
  if (!isMailConfigured()) return { owed: overdue.length, sent: false, reason: "mail-not-configured" };
  // The email lists every advance still owed, not only the ones due a reminder today.
  const mail = advanceEmail(overdue);
  const r = await sendMailDetailed({ from: VERIFIED_FROM, to: TO, subject: mail.subject, htmlBody: mail.html, textBody: mail.text }).catch(() => ({ ok: false }));
  if (!r.ok) return { owed: overdue.length, sent: false, reason: "send-failed" };
  const at = now.toISOString();
  for (const a of overdue) await store.set(a.id, { lastSentAt: at });
  return { owed: overdue.length, sent: true };
}
