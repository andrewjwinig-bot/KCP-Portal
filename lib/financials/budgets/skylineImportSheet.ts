// THE SKYLINE BUDGET IMPORT, laid out as the team's own budget workbooks lay
// it out (owner, 12/2026: "the area inside the box is what gets imported to
// skyline so every property will need these … everything outside the shaded
// box is to help me verify … they need to match the budgeted figures
// exactly"). One sheet per Skyline property:
//
//   Budget Import - 3610A
//   Expense | Account | 1 … 12 | | Total | Budget | Check
//   Water & Sewer | 6130-8502 | 324.08 … | | =SUM | 3,889.00 | =Total−Budget
//
// THE SHADED BOX (Account + the twelve months) is what Skyline reads — a GL
// per row, revenue as a credit (negative), whole cents, nothing else inside
// it. Everything around it is for checking: the line's name, the month
// numbers, a live row total, the BUDGET'S own figure for that account and a
// Check that reads "-" when the row ties. A row total under the box sums each
// month. The figures inside the box are VALUES, never formulas, so the import
// reads what the budget says even if a formula is never calculated.

import type ExcelJS from "exceljs";
import { COLOR, FMT, FONT_NAME, newWorkbook } from "@/lib/excel/theme";

export type SkylineImportRow = {
  label: string;
  glAccount: string;
  /** Twelve months, Skyline's sign: revenue negative (a credit). */
  months: number[];
  /** The budget's figure for this account, same sign — the Check's other side. */
  budget: number;
};

export type SkylineImportSheet = {
  code: string;
  rows: SkylineImportRow[];
  /** A figure the box's net must equal — a property's −1 × Cash Flow After
   *  Debt Service — checked under the Total row. */
  netCheck?: { label: string; value: number };
};

const cents = (v: number) => Math.round((v || 0) * 100) / 100;
const col = (n: number) => String.fromCharCode(64 + n); // 1 → A (columns stay under Z)

export async function buildSkylineImportWorkbook(sheets: SkylineImportSheet[], tie?: TieSheet): Promise<Buffer> {
  const wb = newWorkbook();
  for (const sh of sheets) addSheet(wb, sh);
  if (tie) addTieSheet(wb, tie);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** A sheet that ties several import sheets back to one budget — the condo's
 *  four buildings back to the association, account by account. */
export type TieSheet = {
  title: string;
  columns: string[];
  rows: { label: string; glAccount: string; values: number[]; budget: number }[];
};

function addTieSheet(wb: ExcelJS.Workbook, t: TieSheet) {
  const ws = wb.addWorksheet(t.title.slice(0, 31));
  const n = t.columns.length;
  ws.columns = [{ width: 30 }, { width: 13 }, ...t.columns.map(() => ({ width: 13 })), { width: 14 }, { width: 14 }, { width: 10 }];
  const font = (o: Partial<ExcelJS.Font> = {}) => ({ name: FONT_NAME, size: 11, ...o });
  ws.getCell("A1").value = t.title;
  ws.getCell("A1").font = font({ bold: true, size: 14 });
  const head = ws.getRow(3);
  ["Expense", "Account", ...t.columns, "Sum", "Budget", "Check"].forEach((h, i) => {
    const c = head.getCell(i + 1); c.value = h; c.font = font({ bold: true }); c.alignment = { horizontal: i === 0 ? "left" : "center" };
  });
  t.rows.forEach((r, i) => {
    const row = ws.getRow(4 + i), rr = 4 + i;
    row.getCell(1).value = r.label;
    row.getCell(2).value = r.glAccount;
    r.values.forEach((v, j) => { const c = row.getCell(3 + j); c.value = cents(v); c.numFmt = FMT.importCents; });
    const sumV = cents(r.values.reduce((a, v) => a + cents(v), 0));
    const first = col(3), lastC = col(2 + n);
    row.getCell(3 + n).value = { formula: `SUM(${first}${rr}:${lastC}${rr})`, result: sumV };
    row.getCell(4 + n).value = cents(r.budget);
    row.getCell(5 + n).value = { formula: `ROUND(${col(3 + n)}${rr}-${col(4 + n)}${rr},2)`, result: cents(sumV - r.budget) };
    for (const k of [3 + n, 4 + n, 5 + n]) row.getCell(k).numFmt = FMT.importCents;
    row.getCell(5 + n).font = font({ color: { argb: Math.abs(sumV - r.budget) >= 0.005 ? COLOR.negative : COLOR.positive } });
  });
  ws.views = [{ state: "frozen", ySplit: 3 }];
}

function addSheet(wb: ExcelJS.Workbook, sh: SkylineImportSheet) {
  const ws = wb.addWorksheet(`Budget Import - ${sh.code}`.slice(0, 31));
  // A Expense · B Account · C–N months · O gap · P Total · Q Budget · R Check
  ws.columns = [
    { width: 30 }, { width: 13 }, ...Array.from({ length: 12 }, () => ({ width: 12 })),
    { width: 3 }, { width: 14 }, { width: 14 }, { width: 10 },
  ];
  const font = (o: Partial<ExcelJS.Font> = {}) => ({ name: FONT_NAME, size: 11, ...o });

  const t = ws.getCell("A1");
  t.value = `Budget Import - ${sh.code}`;
  t.font = font({ bold: true, size: 14 });

  const head = ws.getRow(3);
  head.getCell(1).value = "Expense";
  head.getCell(2).value = "Account";
  for (let m = 1; m <= 12; m++) head.getCell(2 + m).value = m;
  head.getCell(16).value = "Total";
  head.getCell(17).value = "Budget";
  head.getCell(18).value = "Check";
  head.eachCell((c, n) => {
    c.font = font({ italic: n !== 2, color: { argb: COLOR.muted } });
    c.alignment = { horizontal: n === 1 ? "right" : "center" };
  });

  const first = 4;
  const last = first + sh.rows.length - 1;
  sh.rows.forEach((r, i) => {
    const row = ws.getRow(first + i);
    const months = r.months.map(cents);
    row.getCell(1).value = r.label;
    row.getCell(1).font = font({ italic: true });
    row.getCell(1).alignment = { horizontal: "right" };
    row.getCell(2).value = r.glAccount;
    row.getCell(2).alignment = { horizontal: "center" };
    months.forEach((v, m) => {
      const c = row.getCell(3 + m);
      c.value = v;
      c.numFmt = FMT.importCents;
    });
    const tot = cents(months.reduce((a, v) => a + v, 0));
    const r0 = first + i;
    row.getCell(16).value = { formula: `SUM(C${r0}:N${r0})`, result: tot };
    row.getCell(17).value = cents(r.budget);
    row.getCell(18).value = { formula: `ROUND(P${r0}-Q${r0},2)`, result: cents(tot - r.budget) };
    for (const n of [16, 17, 18]) row.getCell(n).numFmt = FMT.importCents;
    row.getCell(18).font = font({ color: { argb: Math.abs(tot - r.budget) >= 0.005 ? COLOR.negative : COLOR.positive } });
  });

  // THE BOX — what Skyline imports: Account through month 12.
  if (sh.rows.length) {
    for (let r = first; r <= last; r++) {
      for (let c = 2; c <= 14; c++) {
        const cell = ws.getCell(`${col(c)}${r}`);
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF2F2F2" } };
        cell.border = {
          top: r === first ? { style: "medium" } : undefined,
          bottom: r === last ? { style: "medium" } : undefined,
          left: c === 2 ? { style: "medium" } : undefined,
          right: c === 14 ? { style: "medium" } : undefined,
        };
      }
    }
    // Under the box, outside it: each month's net, to tie to the budget.
    const tr = ws.getRow(last + 2);
    tr.getCell(1).value = "Net (revenue negative)";
    tr.getCell(1).font = font({ italic: true, color: { argb: COLOR.muted } });
    tr.getCell(1).alignment = { horizontal: "right" };
    for (let c = 3; c <= 17; c++) {
      if (c === 15) continue;
      const L = col(c);
      const vals = sh.rows.map((r) => c <= 14 ? cents(r.months[c - 3]) : c === 16 ? cents(r.months.reduce((a, v) => a + v, 0)) : cents(r.budget));
      const cell = tr.getCell(c);
      cell.value = { formula: `SUM(${L}${first}:${L}${last})`, result: cents(vals.reduce((a, v) => a + v, 0)) };
      cell.numFmt = FMT.importCents;
      cell.font = font({ italic: true, color: { argb: COLOR.muted } });
    }
    if (sh.netCheck) {
      const net = cents(sh.rows.reduce((a, r) => a + r.months.reduce((x, v) => x + cents(v), 0), 0));
      const cr = ws.getRow(last + 3);
      cr.getCell(1).value = sh.netCheck.label;
      cr.getCell(1).font = font({ italic: true, color: { argb: COLOR.muted } });
      cr.getCell(1).alignment = { horizontal: "right" };
      cr.getCell(16).value = cents(sh.netCheck.value);
      cr.getCell(16).numFmt = FMT.importCents;
      cr.getCell(17).value = "Check";
      cr.getCell(17).font = font({ italic: true, color: { argb: COLOR.muted } });
      cr.getCell(17).alignment = { horizontal: "right" };
      const diff = cents(net - sh.netCheck.value);
      cr.getCell(18).value = { formula: `ROUND(P${last + 2}-P${last + 3},2)`, result: diff };
      cr.getCell(18).numFmt = FMT.importCents;
      cr.getCell(18).font = font({ color: { argb: Math.abs(diff) >= 0.5 ? COLOR.negative : COLOR.positive } });
    }
  }
  ws.views = [{ state: "frozen", ySplit: 3 }];
}
