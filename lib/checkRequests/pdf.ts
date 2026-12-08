// A check request as a PDF, in the portal's invoice look (the teal band, meta
// boxes and total box of `buildAllocInvoicePdf` / `buildCondoInvoicePdf`) —
// the replacement for the "REQUEST FOR CHECK" workbook. Pure.

import jsPDF from "jspdf";
import { submitterFullName } from "./initials";
import { glAccount, type CheckRequest } from "./types";

const TEAL = { r: 10, g: 70, b: 85 };
const SUB = { r: 219, g: 237, b: 245 };

const money = (v: number) => `$${v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const mdy = (s: string) => { const [y, m, d] = (s || "").split("-"); return y && m && d ? `${m}/${d}/${y}` : ""; };

export function buildCheckRequestPdf(r: CheckRequest): Uint8Array {
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  const margin = 40, pageW = doc.internal.pageSize.getWidth(), pageH = doc.internal.pageSize.getHeight();
  const contentW = pageW - margin * 2;
  const band = (x: number, y: number, w: number, h: number) => { doc.setFillColor(TEAL.r, TEAL.g, TEAL.b); doc.rect(x, y, w, h, "F"); };
  const white = (size = 10) => { doc.setTextColor(255, 255, 255); doc.setFont("helvetica", "bold"); doc.setFontSize(size); };
  const black = (bold = false, size = 10) => { doc.setTextColor(0, 0, 0); doc.setFont("helvetica", bold ? "bold" : "normal"); doc.setFontSize(size); };
  const muted = (size = 9) => { doc.setTextColor(110, 110, 110); doc.setFont("helvetica", "normal"); doc.setFontSize(size); };

  // SKYCHECK across the very top — tells AP in AvidXchange / Skyline it is
  // paid by check or already paid (owner).
  // Every request, imported ones too, carries the same band and title (owner).
  const past = r.status === "past";
  band(margin, 18, contentW, 22); white(13);
  doc.text("SKYCHECK", margin + 10, 33.5);
  white(9); doc.text("Paid by check or already paid", margin + contentW - 10, 33, { align: "right", maxWidth: contentW - 140 });

  // Title + the paying entity.
  doc.setFont("helvetica", "bold"); doc.setFontSize(24); doc.setTextColor(TEAL.r, TEAL.g, TEAL.b);
  doc.text("SKY CHECK REQUEST", pageW - margin, 62, { align: "right" });
  // Which cash account pays it (owner) — an imported past request has none on record.
  if (!past || r.cashAccount) {
    doc.setFontSize(11); doc.text(`Cash Acc # ${r.cashAccount ?? 1}`, pageW - margin, 79, { align: "right" });
  }
  // One line always: a long property name shrinks rather than wrapping into the address.
  const ent = r.entity.trim() ? `${r.entity}${r.entityName ? ` · ${r.entityName}` : ""}` : r.entityName;
  let fs = 15; black(true, fs);
  while (fs > 9 && doc.getTextWidth(ent) > contentW - 290) { fs -= 0.5; doc.setFontSize(fs); }
  doc.text(ent, margin, 60);
  black(false, 10);
  doc.text("c/o LIK Management Inc", margin, 78);
  doc.text("8 Neshaminy Interplex; Suite 400", margin, 92);
  doc.text("Trevose, PA  19053", margin, 106);

  // Meta: request # / date, entity / due.
  const mx = pageW - margin - 220, my = 95;
  band(mx, my, 220, 20); white(); doc.text("REQUEST #", mx + 10, my + 14); doc.text("DATE", mx + 140, my + 14);
  black(true); doc.text(r.number, mx + 10, my + 36); doc.text(mdy(r.createdAt.slice(0, 10)), mx + 140, my + 36);
  band(mx, my + 48, 220, 20); white(); doc.text("ENTITY", mx + 10, my + 62); doc.text("DUE DATE", mx + 140, my + 62);
  black(true); doc.text(r.entity, mx + 10, my + 84); doc.text(mdy(r.dueDate) || "Upon receipt", mx + 140, my + 84);

  // Pay to — the vendor, with Skyline's vendor # beside the name.
  band(margin, 130, 260, 18); white(); doc.text("PAY TO", margin + 8, 143);
  doc.text(r.vendorCode ? `VENDOR # ${r.vendorCode}` : "", margin + 252, 143, { align: "right" });
  black(true, 11); doc.text(r.vendorName || "—", margin + 8, 165, { maxWidth: 244 });
  black();
  const addr = r.vendorAddress.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 4);
  addr.forEach((line, i) => doc.text(line, margin + 8, 180 + i * 14, { maxWidth: 244 }));

  // Description (stored as `purpose`).
  let y = 250;
  band(margin, y, contentW, 18); white();
  doc.text("DESCRIPTION", margin + 8, y + 13);
  doc.text(r.poNumber ? `PO # ${r.poNumber}` : "", margin + contentW - 8, y + 13, { align: "right" });
  black(false, 10.5);
  const purpose = doc.splitTextToSize(r.purpose || "—", contentW - 16) as string[];
  purpose.slice(0, 6).forEach((line, i) => doc.text(line, margin + 8, y + 36 + i * 14));
  y += 36 + Math.min(6, purpose.length) * 14 + 14;

  // Coding table.
  const colEntity = margin + contentW - 250, colAcct = margin + contentW - 170;
  band(margin, y, contentW, 18); white();
  // The Purpose says what it is for, so a line carries no description of its
  // own (owner: "seems like the same thing"); one saved before still prints.
  // A past request's INVOICE# is what Marie typed on the line.
  const anyDesc = !past && r.lines.some((l) => l.invoice.trim());
  const colDesc = margin + 100;
  doc.text("INVOICE #", margin + 6, y + 13);
  if (anyDesc) doc.text("NOTE", colDesc, y + 13);
  doc.text("ENTITY", colEntity, y + 13);
  doc.text("ACCOUNT", colAcct, y + 13);
  doc.text("AMOUNT", margin + contentW - 6, y + 13, { align: "right" });
  y += 18;
  black(false, 10);
  r.lines.forEach((l, i) => {
    if (i % 2 === 1) { doc.setFillColor(246, 248, 250); doc.rect(margin, y, contentW, 20, "F"); }
    black(false, 10);
    doc.text(past ? (l.invoice || "—") : r.number, margin + 6, y + 14, { maxWidth: colEntity - margin - 16 });
    if (anyDesc) doc.text(l.invoice || "—", colDesc, y + 14, { maxWidth: colEntity - colDesc - 10 });
    doc.text(l.entity || r.entity, colEntity, y + 14);
    if (glAccount(l)) doc.text(glAccount(l), colAcct, y + 14);
    else { muted(9); doc.text("To be coded", colAcct, y + 14); black(false, 10); }
    doc.text(money(l.amount), margin + contentW - 6, y + 14, { align: "right" });
    y += 20;
  });
  doc.setFillColor(SUB.r, SUB.g, SUB.b); doc.rect(margin, y + 4, contentW, 20, "F");
  doc.setFont("helvetica", "bold"); doc.setTextColor(TEAL.r, TEAL.g, TEAL.b);
  doc.text("Total", margin + 6, y + 18);
  doc.text(money(r.total), margin + contentW - 6, y + 18, { align: "right" });
  y += 60;

  // Sign-off.
  const sig = (label: string, value: string, x: number) => {
    muted(8.5); doc.text(label, x, y);
    black(true, 11); doc.text(value, x, y + 18);
    doc.setDrawColor(180, 180, 180); doc.setLineWidth(0.7); doc.line(x, y + 24, x + 150, y + 24);
  };
  sig("SUBMITTED BY", submitterFullName(r.preparedBy), margin);
  sig("DATE SUBMITTED", mdy(new Date(r.createdAt).toLocaleDateString("en-CA", { timeZone: "America/New_York" })), margin + 180);
  if (past) sig("APPROVED BY", r.approvedBy ?? "", margin + 360);
  else { muted(8.5); doc.text("Approved in AvidXchange", margin + 360, y); }

  // Footer — payable line + the total box.
  black(true); doc.text(`Payable to ${r.vendorName || "—"}`, margin, pageH - 88, { maxWidth: contentW - 240 });
  doc.text("Korman Commercial Properties", margin, pageH - 72);
  band(margin + contentW - 220, pageH - 95, 220, 40);
  white(20);
  doc.text("TOTAL", margin + contentW - 210, pageH - 68);
  doc.text(money(r.total).replace("$", "$ "), margin + contentW - 10, pageH - 68, { align: "right" });
  return new Uint8Array(doc.output("arraybuffer"));
}

export const checkRequestFileName = (r: CheckRequest) =>
  `${r.number} - ${r.vendorName || "Vendor"} ${r.total.toFixed(2)}.pdf`.replace(/[\\/:*?"<>|]+/g, " ");
