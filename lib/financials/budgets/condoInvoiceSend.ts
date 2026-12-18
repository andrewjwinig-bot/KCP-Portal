import "server-only";
// Emails Building 3's quarterly condo invoice (condoInvoice.ts) to DREW, who
// sends it on — never to Jefferson directly (owner). Once per quarter
// (`condo-invoices`, recorded after the mail goes so a failure retries next
// day), run by the daily /api/cron/quarterly-cam. The amount is the condo
// budget's for that year (the condo draft's kept fees), else the year's typed
// prior; with neither, nothing goes and the result says why.
import { createMapStore } from "@/lib/collectionStore";
import { sendMailDetailed, VERIFIED_FROM } from "@/lib/mail";
import { portalEmail } from "@/lib/email/portalEmail";
import { CONDO_FEES_PRIOR, CONDO_UNITS } from "./condoFees";
import { getCondoFees } from "./condoFeeStore";
import { beforePortal, buildCondoInvoicePdf, CONDO_INVOICE_FROM, condoInvoiceDate, condoInvoiceId, daysLate, quarterLabel, quarterToInvoice, type CondoQuarter } from "./condoInvoice";

const store = createMapStore<{ at: string; to: string; amount: number; invoiceId: string }>({ prefix: "condo-invoices" });
const TO = () => (process.env.CONDO_INVOICE_TO ?? "dwinig@kormancommercial.com").trim();

/** Building 3's quarterly fee and share for a year. */
export async function building3Fee(year: number): Promise<{ amount: number; share: number } | null> {
  const parts = CONDO_UNITS.reduce((s, u) => s + u.parts, 0);
  const fees = await getCondoFees(year).catch(() => null);
  const u = fees?.units.find((x) => x.code === "3630");
  if (u) return { amount: u.quarterly, share: u.share ?? 7 / parts };
  const prior = CONDO_FEES_PRIOR[year]?.["3630"];
  return prior ? { amount: prior, share: 7 / parts } : null;
}

export async function condoInvoiceFor(q: CondoQuarter): Promise<{ pdf: Uint8Array; amount: number; invoiceId: string } | null> {
  const f = await building3Fee(q.year);
  if (!f || !f.amount) return null;
  return { pdf: buildCondoInvoicePdf(q, f.amount, f.share), amount: f.amount, invoiceId: condoInvoiceId(q) };
}

export async function sendCondoInvoiceToDrew(now = new Date(), opts: { force?: boolean; quarter?: CondoQuarter } = {}): Promise<string> {
  const q = opts.quarter ?? quarterToInvoice(now);
  const key = `${q.year}-Q${q.quarter}`;
  if (beforePortal(q)) return `${key}: invoiced outside the portal — the portal starts with Q${CONDO_INVOICE_FROM.quarter} ${CONDO_INVOICE_FROM.year}`;
  if (!opts.force && (await store.get(key))) return `${key}: already sent`;
  const inv = await condoInvoiceFor(q);
  if (!inv) return `${key}: no ${q.year} condo fee yet — open the JV III Condo budget`;
  const usd = `$${inv.amount.toLocaleString("en-US", { minimumFractionDigits: 2 })}`;
  const late = daysLate(q, now);
  const e = portalEmail({
    subject: `Building 3 condo invoice ${inv.invoiceId} — ${usd} for Q${q.quarter} ${q.year}`,
    eyebrow: "Condo Fees",
    // A catch-up after the quarter's 1st says so, rather than reading as on time.
    title: late ? `Building 3's Q${q.quarter} condo invoice is late — send it now` : `Building 3's Q${q.quarter} condo invoice is ready to send`,
    lead: late
      ? `This quarter began ${late} day${late === 1 ? "" : "s"} ago and the invoice to Jefferson has not gone out. It is attached — check it and send it on.`
      : `The invoice to Jefferson for Building 3's quarterly condominium assessment is attached. Check it and send it on — it has not gone to them.`,
    figure: { value: usd, label: quarterLabel(q) },
    rows: [
      { label: "Invoice #", value: inv.invoiceId, code: true },
      { label: "Dated / due", value: condoInvoiceDate(q) },
      { label: "Basis", value: `${q.year} condo budget, split 6 : 7 : 7 : 7` },
    ],
    link: { label: "Open the condo budget", path: "/financials/budgets/draft" },
  });
  const to = TO();
  const r = await sendMailDetailed({
    from: VERIFIED_FROM, to, subject: e.subject, htmlBody: e.html, textBody: e.text,
    attachments: [{ name: `${inv.invoiceId} - Building 3 Condo Fee Q${q.quarter} ${q.year}.pdf`, content: inv.pdf, contentType: "application/pdf" }],
  }).catch(() => ({ ok: false }));
  if (!r.ok) return `${key}: email failed`;
  await store.set(key, { at: now.toISOString(), to, amount: inv.amount, invoiceId: inv.invoiceId });
  return `${key}: sent to ${to}`;
}
