// The insurance bill-back invoice — one per property, payable to LIKM4. Drawn
// in the portal's invoice look (the teal band, meta box with the VENDOR,
// Bill To, description bar, line table, TOTAL box) of `buildAllocInvoicePdf`
// and the condo invoice, so every Avid-bound invoice reads alike.

import jsPDF from "jspdf";
import { ALLOC_VENDOR_CODE } from "@/lib/allocated-invoicer/invoice";
import { policyYearLabel, type BillBackProperty, type InsuranceBill } from "./insuranceBillBack";

const TEAL = { r: 10, g: 70, b: 85 };
const SUB = { r: 219, g: 237, b: 245 };
const money = (v: number) => "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const mdy = (s: string) => { const [y, m, d] = s.split("-"); return `${m}/${d}/${y}`; };

export function buildInsuranceInvoicePdf(args: {
  bill: InsuranceBill; property: BillBackProperty; propertyName: string; invoiceNumber: string; invoiceDate: string;
}): Uint8Array {
  const { bill, property, propertyName, invoiceNumber, invoiceDate } = args;
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const margin = 40, pageW = doc.internal.pageSize.getWidth(), pageH = doc.internal.pageSize.getHeight();
  const contentW = pageW - margin * 2;
  const band = (x: number, y: number, w: number, h: number) => { doc.setFillColor(TEAL.r, TEAL.g, TEAL.b); doc.rect(x, y, w, h, "F"); };
  const white = () => { doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(10); };
  const black = (bold = false, size = 10) => { doc.setTextColor(0, 0, 0); doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(size); };

  doc.setFont("helvetica", "bold"); doc.setFontSize(28); doc.setTextColor(TEAL.r, TEAL.g, TEAL.b);
  doc.text("INVOICE", pageW - margin, 62, { align: "right" });
  black(true, 16); doc.text("LIK Management Inc - Clearing", margin, 60);
  black(false, 10);
  doc.text("8 Neshaminy Interplex; Suite 400", margin, 78);
  doc.text("Trevose, PA  19053", margin, 92);

  const mx = pageW - margin - 220, my = 95;
  band(mx, my, 220, 20); white(); doc.text("INVOICE #", mx + 10, my + 14); doc.text("DATE", mx + 140, my + 14);
  black(true); doc.text(invoiceNumber, mx + 10, my + 36); doc.text(mdy(invoiceDate), mx + 140, my + 36);
  band(mx, my + 48, 220, 20); white(); doc.text("VENDOR", mx + 10, my + 62); doc.text("PROPERTY", mx + 140, my + 62);
  black(true, 14); doc.text(ALLOC_VENDOR_CODE, mx + 10, my + 85);
  black(true); doc.text(property.code, mx + 140, my + 84);

  band(margin, 120, 260, 18); white(); doc.text("BILL TO", margin + 8, 133);
  black(true); doc.text(`${property.code} · ${propertyName}`.slice(0, 44), margin + 8, 155);
  black(); doc.text("8 Neshaminy Interplex", margin + 8, 170); doc.text("Suite 400", margin + 8, 185); doc.text("Trevose, PA  19053", margin + 8, 200);

  const barY = 225;
  band(margin, barY, contentW, 18); white();
  doc.text("DESCRIPTION", margin + 8, barY + 13); doc.text("POLICY YEAR", margin + 300, barY + 13);
  doc.text("TERMS", margin + contentW - 8, barY + 13, { align: "right" });
  black(false, 11);
  doc.text("Insurance — share of LIK's policies", margin + 8, barY + 36);
  doc.text(policyYearLabel(bill), margin + 300, barY + 36);
  doc.text("Due on receipt", margin + contentW - 8, barY + 36, { align: "right" });

  let y = 278;
  band(margin, y, contentW, 18); white();
  doc.text("POLICY", margin + 6, y + 13); doc.text("ACCOUNT", margin + contentW - 160, y + 13);
  doc.text("AMOUNT", margin + contentW - 6, y + 13, { align: "right" });
  y += 18;
  const pol = (id: string) => bill.policies.find((p) => p.id === id);
  property.lines.forEach((l, i) => {
    if (i % 2) { doc.setFillColor(247, 250, 252); doc.rect(margin, y, contentW, 22, "F"); }
    const p = pol(l.policyId);
    black(false, 10);
    doc.text(l.line, margin + 6, y + 14);
    if (p?.policyNo) { doc.setFontSize(8); doc.setTextColor(110, 110, 110); doc.text(`${p.carrier} · ${p.policyNo}`, margin + 230, y + 14); }
    black(false, 10);
    doc.text(l.account, margin + contentW - 160, y + 14);
    doc.text(money(l.amount), margin + contentW - 6, y + 14, { align: "right" });
    y += 22;
  });
  doc.setFillColor(SUB.r, SUB.g, SUB.b); doc.rect(margin, y + 4, contentW, 20, "F");
  doc.setFont("helvetica", "bold"); doc.setTextColor(TEAL.r, TEAL.g, TEAL.b);
  doc.text("Total due", margin + 6, y + 18);
  doc.text(money(property.total), margin + contentW - 6, y + 18, { align: "right" });
  black(false, 9); doc.setTextColor(110, 110, 110);
  const note = doc.splitTextToSize(
    `This property's ${(property.share * 100).toFixed(2)}% of ${bill.vendor} invoice #${bill.invoiceNo}, split by the ${bill.payrollYear} payroll allocation, weighted by pay. Workers' compensation follows the salaries it insures; the corporate policies post to Insurance (6510-8501, non-recoverable).`,
    contentW - 12,
  );
  doc.text(note, margin + 6, y + 44);

  black(true); doc.text(`Payable to ${ALLOC_VENDOR_CODE} / LIK Management Clearing`, margin, pageH - 88);
  doc.text("Korman Commercial Properties", margin, pageH - 72);
  band(margin + contentW - 220, pageH - 95, 220, 40);
  doc.setFont("helvetica", "bold"); doc.setFontSize(20); doc.setTextColor(255, 255, 255);
  doc.text("TOTAL", margin + contentW - 210, pageH - 68);
  doc.text(money(property.total).replace("$", "$ "), margin + contentW - 10, pageH - 68, { align: "right" });
  return new Uint8Array(doc.output("arraybuffer"));
}
