import jsPDF from "jspdf";
import { toMoney } from "../expenses/utils";

// ─── Types ───────────────────────────────────────────────────────────────────

export type AllocLineItem = {
  accountCode: string;    // e.g. "8220-9301"
  accountName: string;
  accountSuffix: "9301" | "9302" | "9303";
  grossAmount: number;    // total GL net for this account code
  allocPct: number;       // 0..1
  allocAmount: number;    // grossAmount * allocPct (penny-rounded)
};

export type BuildAllocInvoicePdfArgs = {
  propertyId: string;
  propertyName: string;
  periodText: string;
  periodEndDate: string;   // YYYY-MM-DD
  statementMonth: string;  // YYYY-MM
  invoiceDate: string;     // YYYY-MM-DD
  invoiceId: string;
  lineItems: AllocLineItem[];
  /**
   * Per base-account balance carried forward from prior months (held under $100
   * and now billing). Keyed by base account code (e.g. "8220"). The account's
   * -8501 total is its this-month suffix rows PLUS this carried amount, with a
   * small "incl. $X carried forward" note beneath. A base present here with no
   * suffix rows is a pure carryover flush (e.g. a year-end December bill).
   */
  carriedForward?: Record<string, { amount: number; accountName: string }>;
  grandTotal: number;
  /** A copy REBUILT from the GL after the fact (`reconstructMonth`), not the
   *  invoice as it went to AvidXchange — stamped on every page so it can never
   *  be mistaken for, or re-submitted as, the original. */
  reconstructed?: boolean;
};

// ─── Colors ──────────────────────────────────────────────────────────────────

const TEAL        = { r: 10,  g: 70,  b: 85  };
const SUBTOTAL_BG = { r: 219, g: 237, b: 245 };

// ─── Helpers ─────────────────────────────────────────────────────────────────

function formatDateDisplay(yyyymmdd: string): string {
  const [y, m, d] = (yyyymmdd || "").split("-");
  if (!y || !m || !d) return yyyymmdd || "";
  return `${m}/${d}/${y}`;
}

function formatStatementMonth(yyyymm: string): string {
  const [y, m] = (yyyymm || "").split("-").map(Number);
  if (!y || !m) return yyyymm || "";
  return new Date(y, m - 1, 1).toLocaleString(undefined, { month: "long", year: "numeric" });
}

function truncate(s: string, maxChars: number): string {
  return s.length > maxChars ? s.slice(0, maxChars - 1) + "…" : s;
}

// ─── ID generator ────────────────────────────────────────────────────────────

// The invoice # AvidXchange sees (owner: "AEXXXX (allocated expense)", the way
// payroll's read PR…): AE + property + MMYY of the month billed — Gray's Ferry,
// July 2026 → AE45000726. A late-charge (catch-up) invoice is a TRUE-UP of a
// month already billed: TU + property + MMYY of the month it was sent with.
// Deterministic, so the same month and building always carry the same number
// and Avid's duplicate check can catch a resend. It used to be the property +
// a RANDOM two digits, which said nothing and could collide across months.
export function makeAllocInvoiceId(propId: string, statementMonth?: string | null, trueUp = false): string {
  const clean = String(propId || "ALI").replace(/[^A-Z0-9]/gi, "").toUpperCase();
  const months = String(statementMonth ?? "").match(/\d{4}-\d{2}/g);
  const last = months?.[months.length - 1];
  const mmyy = last ? `${last.slice(5, 7)}${last.slice(2, 4)}` : "";
  return `${trueUp ? "TU" : "AE"}${clean}${mmyy}`;
}

/** The AvidXchange vendor Allocated Expense invoices are coded to — LIKM4, the
 *  LIK clearing vendor (owner, 10/2026 and again 12/2026: "the vendor needs to
 *  be LIKM4, not LIKM1"). Bold in the VENDOR box up top, in the footer, and in
 *  each Avid email, so nobody codes it from the "LIK Management Inc" letterhead
 *  (LIKM1 is the credit-card vendor). */
export const ALLOC_VENDOR_CODE = "LIKM4";

// ─── PDF builder ─────────────────────────────────────────────────────────────

export function buildAllocInvoicePdf(args: BuildAllocInvoicePdfArgs): Blob {
  const doc     = new jsPDF({ unit: "pt", format: "letter" });
  const margin  = 40;
  const pageW   = doc.internal.pageSize.getWidth();   // 612
  const pageH   = doc.internal.pageSize.getHeight();  // 792
  const contentW = pageW - margin * 2;                // 532

  // ── PAGE 1 — HEADER ────────────────────────────────────────────────────────

  // "INVOICE" heading (top-right, large teal)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(28);
  doc.setTextColor(TEAL.r, TEAL.g, TEAL.b);
  doc.text("INVOICE", pageW - margin, 62, { align: "right" });

  // Company name / address (top-left)
  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("LIK Management Inc - Clearing", margin, 60);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.text("8 Neshaminy Interplex; Suite 400", margin, 78);
  doc.text("Trevose, PA  19053", margin, 92);

  // Meta box (top-right)
  const metaX = pageW - margin - 220;
  const metaY = 95;

  // Row 1 header: INVOICE # | DATE
  doc.setFillColor(TEAL.r, TEAL.g, TEAL.b);
  doc.rect(metaX, metaY, 220, 20, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("INVOICE #", metaX + 10, metaY + 14);
  doc.text("DATE",       metaX + 140, metaY + 14);

  // Row 1 values
  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(args.invoiceId,                          metaX + 10,  metaY + 36);
  doc.text(formatDateDisplay(args.invoiceDate),     metaX + 140, metaY + 36);

  // Row 2 header: VENDOR | PROPERTY — the vendor large, what Avid codes from
  // (the month is on the PERIOD bar below).
  doc.setFillColor(TEAL.r, TEAL.g, TEAL.b);
  doc.rect(metaX, metaY + 48, 220, 20, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("VENDOR",           metaX + 10,  metaY + 62);
  doc.text("PROPERTY",         metaX + 140, metaY + 62);

  // Row 2 values
  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setFontSize(14);
  doc.text(ALLOC_VENDOR_CODE,                       metaX + 10,  metaY + 85);
  doc.setFontSize(10);
  doc.text(args.propertyId,                         metaX + 140, metaY + 84);

  // Bill To block (left)
  doc.setFillColor(TEAL.r, TEAL.g, TEAL.b);
  doc.rect(margin, 120, 260, 18, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("BILL TO", margin + 8, 133);

  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text(truncate(args.propertyName, 38), margin + 8, 155);
  doc.setFont("helvetica", "normal");
  doc.text("8 Neshaminy Interplex", margin + 8, 170);
  doc.text("Suite 400",             margin + 8, 185);
  doc.text("Trevose, PA  19053",    margin + 8, 200);

  // Description / Period / Terms bar
  const barY = 225;
  doc.setFillColor(TEAL.r, TEAL.g, TEAL.b);
  doc.rect(margin, barY, contentW, 18, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  const periodX  = margin + 270;
  const termsX   = margin + contentW - 8;
  doc.text("DESCRIPTION", margin + 8,  barY + 13);
  doc.text("PERIOD",      periodX,      barY + 13);
  doc.text("TERMS",       termsX,       barY + 13, { align: "right" });

  const periodLabel = args.periodText || formatStatementMonth(args.statementMonth);
  const descMaxW    = periodX - margin - 16;
  const periodW     = termsX - 110 - periodX - 8;

  doc.setTextColor(0, 0, 0);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(11);
  doc.text(`GL Allocated Expenses — ${args.propertyName}`, margin + 8, barY + 36, { maxWidth: descMaxW });
  doc.text(periodLabel, periodX, barY + 36, { maxWidth: periodW });
  doc.text("Due upon receipt", termsX, barY + 36, { align: "right" });

  // ── PAGE 1 — SUMMARY TABLE ─────────────────────────────────────────────────
  // Columns: ACC CODE (90) | ACCOUNT NAME (190) | GROSS AMT (80) | ALLOC % (70) | AMOUNT (102)
  // Total = 532

  const colAccCode   = 90;
  const colAccName   = 190;
  const colGross     = 80;
  const colAllocPct  = 70;
  const colAmount    = contentW - colAccCode - colAccName - colGross - colAllocPct; // 102

  const xAccCode  = margin;
  const xAccName  = xAccCode  + colAccCode;
  const xGross    = xAccName  + colAccName;
  const xAllocPct = xGross    + colGross;
  const xAmount   = xAllocPct + colAllocPct;

  const tableTop   = 278;
  const headerH    = 18;
  const bottomMgn  = 98;

  const drawTableHeader = (yTop: number) => {
    doc.setFillColor(TEAL.r, TEAL.g, TEAL.b);
    doc.rect(margin, yTop, contentW, headerH, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(255, 255, 255);
    doc.text("ACC CODE",     xAccCode  + 6,               yTop + 13);
    doc.text("ACCOUNT NAME", xAccName  + 6,               yTop + 13);
    doc.text("GROSS AMOUNT", xGross    + colGross   - 6,  yTop + 13, { align: "right" });
    doc.text("ALLOC %",      xAllocPct + colAllocPct - 6, yTop + 13, { align: "right" });
    doc.text("AMOUNT",       xAmount   + colAmount   - 6, yTop + 13, { align: "right" });
    doc.setTextColor(0, 0, 0);
  };

  drawTableHeader(tableTop);
  let y = tableTop + headerH;

  // Group line items by base account code (7110, 8220, …). Within each group
  // list a row per allocation suffix (9301, 9302, …) and then an 8501 subtotal
  // — the property's payable account — so the total owed per account is easy to
  // read. (Previously this grouped by suffix, which listed every account twice.)
  const suffixRank: Record<string, number> = { "9301": 0, "9302": 1, "9303": 2 };
  const baseOf = (code: string) => code.replace(/-\d{3,4}$/, "");
  const byBase = new Map<string, AllocLineItem[]>();
  for (const item of args.lineItems) {
    const b = baseOf(item.accountCode);
    const g = byBase.get(b) ?? [];
    g.push(item);
    byBase.set(b, g);
  }
  // Carried-forward-only accounts (held in prior months, now billing with no
  // current-month activity — e.g. a year-end flush) still need a group.
  const cf = args.carriedForward ?? {};
  for (const b of Object.keys(cf)) if (!byBase.has(b)) byBase.set(b, []);
  const bases = [...byBase.keys()].sort((a, b) => a.localeCompare(b));

  // Adaptive vertical rhythm: start from comfortable spacing and, if the whole
  // invoice would spill past page 1, compress the reference rows, the -8501
  // subtotal rows, and the inter-group gaps (each down to a legible floor) to
  // pull it back onto a single page. Beyond the floor it page-breaks as before.
  const ROW_MAX = 20, ROW_MIN = 14;
  const SUB_MAX = 20, SUB_MIN = 15;
  const GAP_MAX = 13, GAP_MIN = 3;
  const NOTE_H  = 11; // "incl. $X carried forward" note (fixed, not scaled)
  const numGroups = bases.length;
  const numRows   = args.lineItems.length;
  const numNotes  = Object.values(cf).filter((v) => (v?.amount ?? 0) > 0).length;
  const notesH    = numNotes * NOTE_H;
  const availH    = (pageH - bottomMgn) - (tableTop + headerH);

  let rowH = ROW_MAX, subRowH = SUB_MAX, gap = GAP_MAX;
  const naturalH = numRows * ROW_MAX + numGroups * (SUB_MAX + GAP_MAX) + notesH;
  if (naturalH > availH && numGroups > 0) {
    const minH = numRows * ROW_MIN + numGroups * (SUB_MIN + GAP_MIN) + notesH;
    // Largest uniform scale t∈[0,1] (max→min) whose total height still fits.
    const span = numRows * (ROW_MAX - ROW_MIN)
      + numGroups * ((SUB_MAX - SUB_MIN) + (GAP_MAX - GAP_MIN));
    const t = span > 0 ? Math.max(0, Math.min(1, (availH - minH) / span)) : 0;
    rowH    = ROW_MIN + t * (ROW_MAX - ROW_MIN);
    subRowH = SUB_MIN + t * (SUB_MAX - SUB_MIN);
    gap     = GAP_MIN + t * (GAP_MAX - GAP_MIN);
  }

  const pageBreak = () => {
    drawPageFooter(doc, margin, pageH, contentW, args.grandTotal);
    doc.addPage();
    y = margin;
    drawTableHeader(y);
    y += headerH;
  };

  for (const base of bases) {
    const group = (byBase.get(base) ?? []).slice()
      .sort((a, b) => (suffixRank[a.accountSuffix] ?? 9) - (suffixRank[b.accountSuffix] ?? 9));
    const prior = cf[base]?.amount ?? 0;
    const accName = group[0]?.accountName ?? cf[base]?.accountName ?? "";

    // Keep an account's rows + its subtotal (+ carry note) together on one page.
    const blockH = group.length * rowH + subRowH + (prior > 0 ? NOTE_H : 0) + gap;
    if (y + blockH > pageH - bottomMgn) pageBreak();

    // The per-suffix rows (9301, 9303, …) are reference detail — muted — and
    // the -8501 row below is the billed total for the account.
    for (const item of group) {
      // Row separator
      doc.setDrawColor(225, 225, 225);
      doc.line(margin, y, margin + contentW, y);

      doc.setFont("helvetica", "normal");
      doc.setFontSize(9.5);
      doc.setTextColor(140, 140, 140);
      const ry = y + rowH - 6;
      doc.text(`${base}-${item.accountSuffix}`,               xAccCode  + 6,               ry);
      doc.text(truncate(item.accountName, 32),                 xAccName  + 6,               ry);
      doc.text(toMoney(item.grossAmount),                      xGross    + colGross   - 6,  ry, { align: "right" });
      doc.text((item.allocPct * 100).toFixed(2) + "%",        xAllocPct + colAllocPct - 6, ry, { align: "right" });
      doc.text(toMoney(item.allocAmount),                      xAmount   + colAmount   - 6, ry, { align: "right" });

      y += rowH;
    }

    // The -8501 total (the property's payable account) — the sum of the suffix
    // rows above and the amount actually billed for this account. This is the
    // headline figure, so it's emphasized.
    const groupTotal = group.reduce((a, r) => a + r.allocAmount, 0) + prior;
    doc.setFillColor(SUBTOTAL_BG.r, SUBTOTAL_BG.g, SUBTOTAL_BG.b);
    doc.rect(margin, y, contentW, subRowH, "F");
    doc.setFont("helvetica", "bold");
    doc.setFontSize(10);
    doc.setTextColor(TEAL.r, TEAL.g, TEAL.b);
    const sy = y + subRowH - 6;
    doc.text(`${base}-8501`, xAccCode + 6, sy);
    doc.text(`${truncate(accName, 28)} — Total`, xAccName + 6, sy);
    doc.setFontSize(11.5);
    doc.text(toMoney(groupTotal), xAmount + colAmount - 6, sy, { align: "right" });
    doc.setTextColor(0, 0, 0);
    y += subRowH;

    // Carried-forward note: this account was held under the hold threshold in prior months and
    // is now billing the accrued total. Show what portion rolled forward.
    if (prior > 0) {
      doc.setFont("helvetica", "italic");
      doc.setFontSize(7.5);
      doc.setTextColor(120, 120, 120);
      doc.text(`incl. ${toMoney(prior)} carried forward from prior months`, xAccName + 6, y + 8);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(0, 0, 0);
      y += NOTE_H;
    }

    // Divider + whitespace between account groups so each account's block is
    // easy to read and code.
    doc.setDrawColor(190, 190, 190);
    doc.line(margin, y + gap * 0.5, margin + contentW, y + gap * 0.5);
    y += gap;
  }

  // Footer / TOTAL box on last page
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`Payable to ${ALLOC_VENDOR_CODE}`,  margin, pageH - 88);
  doc.text("Korman Commercial Properties", margin, pageH - 72);

  doc.setFillColor(TEAL.r, TEAL.g, TEAL.b);
  doc.rect(margin + contentW - 220, pageH - 95, 220, 40, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(255, 255, 255);
  doc.text("TOTAL",                                      margin + contentW - 210, pageH - 68);
  doc.text(toMoney(args.grandTotal).replace("$", "$ "), margin + contentW - 10,  pageH - 68, { align: "right" });
  doc.setTextColor(0, 0, 0);

  if (args.reconstructed) {
    for (let pg = 1; pg <= doc.getNumberOfPages(); pg++) {
      doc.setPage(pg);
      doc.setFillColor(254, 243, 199);
      doc.rect(0, 0, pageW, 22, "F");
      doc.setFont("helvetica", "bold");
      doc.setFontSize(8.5);
      doc.setTextColor(146, 64, 14);
      doc.text("RECONSTRUCTED FROM THE GL — A COPY FOR REFERENCE, NOT THE ORIGINAL INVOICE AS SENT TO AVIDXCHANGE", pageW / 2, 14, { align: "center" });
      doc.setTextColor(0, 0, 0);
    }
  }

  return doc.output("blob") as Blob;
}

function drawPageFooter(
  doc: jsPDF,
  margin: number,
  pageH: number,
  contentW: number,
  grandTotal: number
) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(0, 0, 0);
  doc.text(`Payable to ${ALLOC_VENDOR_CODE}`,  margin, pageH - 88);
  doc.text("Korman Commercial Properties", margin, pageH - 72);

  doc.setFillColor(TEAL.r, TEAL.g, TEAL.b);
  doc.rect(margin + contentW - 220, pageH - 95, 220, 40, "F");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(255, 255, 255);
  doc.text("TOTAL",                                     margin + contentW - 210, pageH - 68);
  doc.text(toMoney(grandTotal).replace("$", "$ "),     margin + contentW - 10,  pageH - 68, { align: "right" });
  doc.setTextColor(0, 0, 0);
}
