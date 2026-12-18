// The year's schedule as a workbook, in the old sheet's layout: an account per
// column, a month per row, totals as live formulas.

import "server-only";
import { COLOR, FMT, FONT_NAME, footNote, headerBand, liveFormula, liveSum, newWorkbook, PRINT_WIDE, titleBlock, totalEmphasis } from "@/lib/excel/theme";
import { FEE_PAYABLE_TO, UO_INCOME_ACCOUNT, type MgmtFeeInterestResult } from "./compute";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export async function buildXlsx(r: MgmtFeeInterestResult): Promise<Buffer> {
  const wb = newWorkbook();
  const ws = wb.addWorksheet(`${r.year} Mgmt Fees on Interest`, { pageSetup: PRINT_WIDE });
  const n = r.accounts.length, width = n + 2;
  let row = titleBlock(ws, { entity: "LIK Management Inc", document: "Management Fees on Interest Income — Liberty Bank", asOf: `${r.year}`, width });
  const col = (i: number) => ws.getColumn(i + 2).letter;
  const L = (i: number) => col(i);
  ws.getColumn(1).width = 30;
  r.accounts.forEach((_, i) => { ws.getColumn(i + 2).width = 16; });
  ws.getColumn(n + 2).width = 16;

  headerBand(ws, row, ["", ...r.accounts.map((a) => `${a.code} ${a.last4}`), "Total"]); row++;
  ws.getCell(row, 1).value = "Account";
  r.accounts.forEach((a, i) => { const c = ws.getCell(row, i + 2); c.value = a.name; c.alignment = { wrapText: true, horizontal: "right" }; });
  ws.getRow(row).height = 30; row++;

  const first = row;
  for (let m = 0; m < 12; m++, row++) {
    ws.getCell(row, 1).value = `Interest credited ${MON[m]}`;
    r.accounts.forEach((a, i) => { const c = ws.getCell(row, i + 2); c.value = a.months[m] ?? null; c.numFmt = FMT.moneyCents; });
  }
  const last = row - 1;
  const lineTotal = (label: string, vals: number[], grand: number, f: (i: number) => { formula: string; evaluated: number }, opts?: { grand?: boolean }) => {
    ws.getCell(row, 1).value = label;
    r.accounts.forEach((_, i) => { const c = ws.getCell(row, i + 2); const x = f(i); c.value = liveFormula(x.formula, vals[i], x.evaluated); c.numFmt = FMT.moneyCents; totalEmphasis(c, opts); });
    const t = ws.getCell(row, n + 2);
    t.value = liveSum(`${L(0)}${row}:${L(n - 1)}${row}`, grand, vals); t.numFmt = FMT.moneyCents; totalEmphasis(t, opts);
    ws.getCell(row, 1).font = { name: FONT_NAME, bold: true };
    return row++;
  };
  const interestRow = lineTotal("Total interest", r.accounts.map((a) => a.interest), r.totals.interest,
    (i) => ({ formula: `SUM(${L(i)}${first}:${L(i)}${last})`, evaluated: r.accounts[i].interest }));
  ws.getCell(row, 1).value = `+ U&O income (GL ${UO_INCOME_ACCOUNT})`;
  r.accounts.forEach((a, i) => { const c = ws.getCell(row, i + 2); c.value = a.uo; c.numFmt = FMT.moneyCents; });
  const uoRow = row++;
  const incomeRow = lineTotal("Total interest income", r.accounts.map((a) => a.income), r.totals.income,
    (i) => ({ formula: `${L(i)}${interestRow}+${L(i)}${uoRow}`, evaluated: r.accounts[i].interest + r.accounts[i].uo }));
  ws.getCell(row, 1).value = "Interest goes to";
  r.accounts.forEach((a, i) => { const c = ws.getCell(row, i + 2); c.value = a.disposition; c.alignment = { horizontal: "right", wrapText: true }; c.font = { name: FONT_NAME, color: { argb: COLOR.muted } }; });
  row++;
  ws.getCell(row, 1).value = "Mgmt fee %";
  r.accounts.forEach((a, i) => { const c = ws.getCell(row, i + 2); c.value = a.feePct ?? "No fee"; if (a.feePct != null) c.numFmt = FMT.percent; c.alignment = { horizontal: "right" }; });
  const pctRow = row++;
  ws.getCell(row, 1).value = `Total due LIK (payable to ${FEE_PAYABLE_TO})`;
  r.accounts.forEach((a, i) => {
    const c = ws.getCell(row, i + 2);
    c.value = a.fee == null ? null : liveFormula(`ROUND(${L(i)}${incomeRow}*${L(i)}${pctRow},2)`, a.fee, Math.round(a.income * (a.feePct ?? 0) * 100) / 100);
    c.numFmt = FMT.moneyCents; totalEmphasis(c, { grand: true });
  });
  const t = ws.getCell(row, n + 2);
  t.value = liveSum(`${L(0)}${row}:${L(n - 1)}${row}`, r.totals.fee, r.accounts.map((a) => a.fee ?? 0)); t.numFmt = FMT.moneyCents; totalEmphasis(t, { grand: true });
  ws.getCell(row, 1).font = { name: FONT_NAME, bold: true };
  row += 2;
  footNote(ws, row, `Interest from Liberty Bank's Credit Interest report, by the month it was credited. U&O income is the property's 1% U&O discount on GL ${UO_INCOME_ACCOUNT}. LIK's own accounts (2010) carry no fee.`, width);
  return Buffer.from(await wb.xlsx.writeBuffer());
}
