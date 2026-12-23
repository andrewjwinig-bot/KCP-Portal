// BUILDING 3'S QUARTERLY CONDO FEE INVOICE (owner, 12/2026: "generate the
// invoice automatically but email it to drew first to send"). Building 3
// (3630) sits in the Neshaminy III Condominium Association but is Jefferson's,
// so its quarterly assessment — the condo budget's (condoFees.ts) — is
// invoiced. Drawn in the portal's invoice look (the teal band, meta box,
// Bill To, description bar, total box of `buildAllocInvoicePdf`). Pure: the
// send is `condoInvoiceSend.ts`.

import jsPDF from "jspdf";
import { BUILDING_3_OWNER, CONDO_FEE_MONTHS } from "./condoFees";

const TEAL = { r: 10, g: 70, b: 85 };
const SUB = { r: 219, g: 237, b: 245 };
const MONTH = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type CondoQuarter = { year: number; quarter: 1 | 2 | 3 | 4 };

/** The quarter's billing month (0-based): Jan / Apr / Jul / Oct. */
export const billingMonth = (q: CondoQuarter) => CONDO_FEE_MONTHS[q.quarter - 1];

/** CF + 3630 + MMYY of the quarter's first month — CF36300127. Deterministic,
 *  so the same quarter always carries the same number. */
export const condoInvoiceId = (q: CondoQuarter) =>
  `CF3630${String(billingMonth(q) + 1).padStart(2, "0")}${String(q.year).slice(2)}`;

const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
/** Dated, and due, the 1st of the quarter. */
export const condoInvoiceDate = (q: CondoQuarter) => iso(q.year, billingMonth(q), 1);

/** The quarter to invoice on a given day: from the 15th of the month BEFORE a
 *  quarter starts (Dec 15 for Q1) through that quarter's end, so Drew has it
 *  ahead of the 1st and a missed day is caught up. */
export function quarterToInvoice(now: Date): CondoQuarter {
  const y = now.getUTCFullYear(), m = now.getUTCMonth(), d = now.getUTCDate();
  // Month before a quarter start, on/after the 15th → the coming quarter.
  if ([2, 5, 8, 11].includes(m) && d >= 15) {
    return m === 11 ? { year: y + 1, quarter: 1 } : { year: y, quarter: ((m + 1) / 3 + 1) as 2 | 3 | 4 };
  }
  return { year: y, quarter: (Math.floor(m / 3) + 1) as 1 | 2 | 3 | 4 };
}

/** The first quarter the PORTAL invoices (12/4/26: the first daily run caught
 *  up Q4 2026 — dated 10/1, already under way and billed by hand — and emailed
 *  it as new). Every quarter before this was invoiced outside the portal and
 *  is never sent, even by the catch-up. */
export const CONDO_INVOICE_FROM: CondoQuarter = { year: 2027, quarter: 1 };
export const beforePortal = (q: CondoQuarter) =>
  q.year * 4 + q.quarter < CONDO_INVOICE_FROM.year * 4 + CONDO_INVOICE_FROM.quarter;

/** Days the invoice is past its date when sent (0 if on time). */
export function daysLate(q: CondoQuarter, now: Date): number {
  const due = Date.UTC(q.year, billingMonth(q), 1);
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Math.max(0, Math.round((today - due) / 86_400_000));
}

export const quarterLabel = (q: CondoQuarter) =>
  `Q${q.quarter} ${q.year} (${MONTH[billingMonth(q)]} – ${MONTH[billingMonth(q) + 2]})`;

const money = (v: number) => `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const mdy = (s: string) => { const [y, m, d] = s.split("-"); return `${m}/${d}/${y}`; };

export function buildCondoInvoicePdf(q: CondoQuarter, amount: number, sharePct: number): Uint8Array {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const margin = 40, pageW = doc.internal.pageSize.getWidth(), pageH = doc.internal.pageSize.getHeight();
  const contentW = pageW - margin * 2;
  const band = (x: number, y: number, w: number, h: number) => { doc.setFillColor(TEAL.r, TEAL.g, TEAL.b); doc.rect(x, y, w, h, "F"); };
  const white = () => { doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(10); };
  const black = (bold = false, size = 10) => { doc.setTextColor(0, 0, 0); doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(size); };

  doc.setFont("helvetica", "bold"); doc.setFontSize(28); doc.setTextColor(TEAL.r, TEAL.g, TEAL.b);
  doc.text("INVOICE", pageW - margin, 62, { align: "right" });
  black(true, 15); doc.text("Neshaminy III Condominium Association", margin, 60);
  black(false, 10);
  doc.text("c/o LIK Management Inc", margin, 78);
  doc.text("8 Neshaminy Interplex; Suite 400", margin, 92);
  doc.text("Trevose, PA  19053", margin, 106);

  const mx = pageW - margin - 220, my = 95;
  band(mx, my, 220, 20); white(); doc.text("INVOICE #", mx + 10, my + 14); doc.text("DATE", mx + 140, my + 14);
  black(true); doc.text(condoInvoiceId(q), mx + 10, my + 36); doc.text(mdy(condoInvoiceDate(q)), mx + 140, my + 36);
  band(mx, my + 48, 220, 20); white(); doc.text("PROPERTY", mx + 10, my + 62); doc.text("QUARTER", mx + 140, my + 62);
  black(true); doc.text("3630 · Building 3", mx + 10, my + 84); doc.text(`Q${q.quarter} ${q.year}`, mx + 140, my + 84);

  band(margin, 130, 260, 18); white(); doc.text("BILL TO", margin + 8, 143);
  black(true); doc.text(BUILDING_3_OWNER, margin + 8, 165);
  black(); doc.text("Building 3 — 3 Neshaminy Interplex", margin + 8, 180); doc.text("Trevose, PA  19053", margin + 8, 195);

  const barY = 225;
  band(margin, barY, contentW, 18); white();
  doc.text("DESCRIPTION", margin + 8, barY + 13); doc.text("PERIOD", margin + 300, barY + 13);
  doc.text("TERMS", margin + contentW - 8, barY + 13, { align: "right" });
  black(false, 11);
  doc.text("Quarterly condominium assessment", margin + 8, barY + 36);
  doc.text(`${MONTH[billingMonth(q)]} – ${MONTH[billingMonth(q) + 2]} ${q.year}`, margin + 300, barY + 36);
  doc.text(`Due ${mdy(condoInvoiceDate(q))}`, margin + contentW - 8, barY + 36, { align: "right" });

  const t = 278;
  band(margin, t, contentW, 18); white();
  doc.text("ITEM", margin + 6, t + 13); doc.text("SHARE", margin + contentW - 130, t + 13, { align: "right" });
  doc.text("AMOUNT", margin + contentW - 6, t + 13, { align: "right" });
  black(false, 10);
  doc.text(`Building 3's share of the ${q.year} condominium budget — Q${q.quarter}`, margin + 6, t + 36);
  doc.text(`${(sharePct * 100).toFixed(2)}%`, margin + contentW - 130, t + 36, { align: "right" });
  doc.text(money(amount), margin + contentW - 6, t + 36, { align: "right" });
  doc.setFillColor(SUB.r, SUB.g, SUB.b); doc.rect(margin, t + 46, contentW, 20, "F");
  doc.setFont("helvetica", "bold"); doc.setTextColor(TEAL.r, TEAL.g, TEAL.b);
  doc.text("Total due this quarter", margin + 6, t + 60);
  doc.text(money(amount), margin + contentW - 6, t + 60, { align: "right" });
  black(false, 9); doc.setTextColor(110, 110, 110);
  doc.text("Assessments are billed quarterly — January, April, July and October — and split 6 : 7 : 7 : 7 among Buildings 1–4.", margin + 6, t + 86);

  black(true); doc.text("Payable to Neshaminy III Condominium Association", margin, pageH - 88);
  doc.text("Korman Commercial Properties", margin, pageH - 72);
  band(margin + contentW - 220, pageH - 95, 220, 40);
  doc.setFont("helvetica", "bold"); doc.setFontSize(20); doc.setTextColor(255, 255, 255);
  doc.text("TOTAL", margin + contentW - 210, pageH - 68);
  doc.text(money(amount).replace("$", "$ "), margin + contentW - 10, pageH - 68, { align: "right" });
  return new Uint8Array(doc.output("arraybuffer"));
}
