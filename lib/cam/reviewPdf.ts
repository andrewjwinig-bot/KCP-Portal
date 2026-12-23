// THE METHODOLOGY REVIEW SHEET — one landscape section per building, a row per
// tenant with the terms the coming recon will apply and a box to tick, what is
// still to settle in amber under the tenant, and a sign-off line (owner,
// 12/17/26: Nancy "could review the fixed items already to confirm base year
// resets, lease terms, the snow exclusions"). The same rows the page shows.

import "server-only";
import { jsPDF } from "jspdf";
import { useHanken } from "@/lib/pdf/fonts/hankenGrotesk";
import type { ReviewBuildingWithMarks } from "./reviewYearLoad";
import type { ReviewTenant } from "./reviewYear";

type RGB = [number, number, number];
const NAVY: RGB = [11, 74, 125], INK: RGB = [16, 24, 40], MUTED: RGB = [102, 112, 133];
const HAIR: RGB = [234, 236, 240], BAND: RGB = [244, 246, 249], WARN: RGB = [181, 71, 8], GOOD: RGB = [6, 118, 71];

const OFFICE_COLS = ["Share", "Base year", "Stop", "Gross-up", "Snow"];
const RETAIL_COLS = ["CAM share", "INS share", "RET share", "Admin fee", "Excluded lines"];
const termOf = (t: ReviewTenant, label: string) => t.terms.find((x) => x.label === label)?.value ?? "—";
const othersOf = (t: ReviewTenant, cols: string[]) =>
  t.terms.filter((x) => !cols.includes(x.label)).map((x) => `${x.label}: ${x.value}`);

export function buildReviewPdf(opts: { year: number; buildings: ReviewBuildingWithMarks[]; generatedAt: string }): Buffer {
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "letter" });
  useHanken(doc);
  const pageW = doc.internal.pageSize.getWidth(), pageH = doc.internal.pageSize.getHeight();
  const m = 32, W = pageW - m * 2;
  const color = (c: RGB) => doc.setTextColor(c[0], c[1], c[2]);
  let y = m;
  const masthead = () => {
    doc.setFont("Hanken", "bold"); doc.setFontSize(9.5); color(NAVY); doc.text("KORMAN", m, m + 8);
    const kw = doc.getTextWidth("KORMAN");
    doc.setFont("Hanken", "normal"); color(MUTED); doc.text("COMMERCIAL PROPERTIES", m + kw + 10, m + 8);
    doc.setFont("Hanken", "bold"); doc.setFontSize(8);
    doc.text(`${opts.year} CAM / RET RECONCILIATION · METHODOLOGY REVIEW`, pageW - m, m + 8, { align: "right" });
  };
  const newPage = () => { doc.addPage(); masthead(); y = m + 28; };
  const need = (h: number) => { if (y + h > pageH - m - 16) newPage(); };

  masthead();
  y = m + 32;
  doc.setFont("HankenXB", "normal"); doc.setFontSize(20); color(INK);
  doc.text(`${opts.year} Methodology Review`, m, y); y += 15;
  doc.setFont("Hanken", "normal"); doc.setFontSize(9); color(MUTED);
  doc.text(doc.splitTextToSize(
    `The terms each ${opts.year} reconciliation will apply, per tenant, read from the unit pages and last year's reconciliation. ` +
    `Tenants are every one on a ${opts.year} rent roll, movers included. Expenses and estimates billed are not here — they are final once the year's GLs are in. ` +
    `Tick each tenant once its terms match the lease; correct any term on the unit page.`, W) as string[], m, y);
  y += 30;

  for (const b of opts.buildings) {
    const office = b.kind === "office";
    const cols = office ? OFFICE_COLS : RETAIL_COLS;
    // Column layout: box · tenant · SF · occupancy · terms · other.
    const xTen = m + 18, xSf = m + 210, xOcc = m + 262;
    const termX0 = m + 350, termW = office ? 70 : 62;
    const wideLast = office ? 0 : 120; // retail's Excluded lines takes more room
    const xOther = termX0 + termW * cols.length + wideLast;
    need(70);
    doc.setFillColor(...BAND); doc.rect(m, y - 12, W, 19, "F");
    doc.setFont("Hanken", "bold"); doc.setFontSize(11); color(INK);
    doc.text(`${b.code} · ${b.name}`, m + 6, y);
    doc.setFont("Hanken", "normal"); doc.setFontSize(8.5); color(MUTED);
    const todos = b.tenants.filter((t) => t.todo.length).length;
    doc.text(`${b.tenants.length} tenants · ${todos ? `${todos} to settle` : "nothing to settle"}${b.rollThrough ? ` · rent rolls through ${b.rollThrough}` : ""}`, pageW - m - 6, y, { align: "right" });
    y += 18;
    const head = () => {
      doc.setFont("Hanken", "bold"); doc.setFontSize(7.5); color(MUTED);
      doc.text("TENANT", xTen, y); doc.text("SF", xSf + 40, y, { align: "right" }); doc.text("OCCUPANCY", xOcc, y);
      cols.forEach((c, i) => doc.text(c.toUpperCase(), termX0 + termW * i, y));
      doc.text("OTHER TERMS", xOther, y);
      y += 4; doc.setDrawColor(...HAIR); doc.setLineWidth(0.6); doc.line(m, y, pageW - m, y); y += 11;
    };
    head();
    for (const t of b.tenants) {
      doc.setFont("Hanken", "normal"); doc.setFontSize(8.3);
      const other = t.notReconciled ? [t.notReconciled] : othersOf(t, cols);
      const otherLines = doc.splitTextToSize(other.join(" · ") || "—", pageW - m - xOther) as string[];
      const exLines = office ? [] : (doc.splitTextToSize(termOf(t, "Excluded lines"), termW + wideLast - 6) as string[]);
      const nameLines = doc.splitTextToSize(t.name, xSf - xTen - 8) as string[];
      const todoLines = t.todo.flatMap((x) => doc.splitTextToSize(`To settle: ${x}`, W - 30) as string[]);
      const rows = Math.max(nameLines.length + 1, otherLines.length, exLines.length);
      const h = rows * 10 + todoLines.length * 10 + 8;
      if (y + h > pageH - m - 16) { newPage(); head(); }
      const mark = b.marks.ticks[t.unitRef];
      doc.setDrawColor(...MUTED); doc.setLineWidth(0.7); doc.rect(m + 3, y - 7.5, 8.5, 8.5);
      if (mark) { doc.setFont("Hanken", "bold"); color(GOOD); doc.text("x", m + 5.3, y - 0.8); }
      doc.setFont("Hanken", "bold"); color(INK); doc.text(nameLines, xTen, y);
      doc.setFont("Hanken", "normal"); color(NAVY); doc.text(t.unitRef + (t.status === "new" ? "  · NEW" : ""), xTen, y + nameLines.length * 10);
      color(INK);
      doc.text(Math.round(t.sqft).toLocaleString("en-US"), xSf + 40, y, { align: "right" });
      doc.text(doc.splitTextToSize(t.occupancy, termX0 - xOcc - 6) as string[], xOcc, y);
      if (!t.notReconciled) {
        cols.forEach((c, i) => {
          const term = t.terms.find((x) => x.label === c);
          color(term?.flag ? WARN : INK);
          if (!office && c === "Excluded lines") doc.text(exLines, termX0 + termW * i, y);
          else doc.text(doc.splitTextToSize(term?.value ?? "—", termW - 6) as string[], termX0 + termW * i, y);
        });
      }
      color(t.notReconciled ? MUTED : INK); doc.text(otherLines, xOther, y);
      y += rows * 10;
      if (todoLines.length) { color(WARN); doc.setFont("Hanken", "bold"); doc.text(todoLines, xTen, y); y += todoLines.length * 10; }
      if (mark) { doc.setFont("Hanken", "normal"); doc.setFontSize(7.5); color(GOOD); doc.text(`Checked by ${mark.by}, ${new Date(mark.at).toLocaleDateString("en-US", { timeZone: "America/New_York" })}`, xTen, y); y += 9; }
      doc.setDrawColor(...HAIR); doc.setLineWidth(0.5); doc.line(m, y - 4, pageW - m, y - 4);
      y += 6;
    }
    if (b.gone.length) {
      need(24);
      doc.setFont("Hanken", "normal"); doc.setFontSize(8); color(MUTED);
      const t = doc.splitTextToSize(`On the ${opts.year - 1} reconciliation, not on any ${opts.year} rent roll: ${b.gone.map((g) => `${g.name} (${g.unitRef})`).join(", ")}.`, W) as string[];
      doc.text(t, m, y); y += t.length * 10 + 4;
    }
    need(30);
    doc.setFont("Hanken", "normal"); doc.setFontSize(8.5);
    const so = b.marks.signoff;
    if (so && so.fp === b.fingerprint) {
      color(GOOD); doc.text(`Signed off by ${so.by}, ${new Date(so.at).toLocaleDateString("en-US", { timeZone: "America/New_York" })}`, m, y + 8);
    } else {
      color(MUTED); doc.text(so ? "Signed off before a term changed — review again." : "Reviewed by", m, y + 8);
      doc.setDrawColor(...MUTED); doc.line(m + 60, y + 9, m + 260, y + 9);
      doc.text("Date", m + 280, y + 8); doc.line(m + 302, y + 9, m + 400, y + 9);
    }
    y += 34;
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("Hanken", "normal"); doc.setFontSize(7.5); color(MUTED);
    doc.text(`Prepared ${new Date(opts.generatedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York" })} · amber = check against the lease`, m, pageH - m + 8);
    doc.text(`${i} / ${pages}`, pageW - m, pageH - m + 8, { align: "right" });
  }
  return Buffer.from(doc.output("arraybuffer"));
}
