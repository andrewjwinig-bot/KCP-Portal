import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";
import { buildSkylineEntry, ENTRY_LINES, invoiceTie, periodCodeOf, poolOfKey, readRegister, readRegisterGrid, skylineEntryXlsx } from "./skylineEntry";
import type { AllocationEmployee, AllocationTable, PayrollParseResult } from "../types";
import { buildInvoices } from "../invoicing/buildInvoices";
import { reconcilePayroll } from "./tieOut";

// A synthetic Payroll Register (By Pay Statements) in the export's layout:
// Pay Type | Hrs | Rate | Amt · Deductions | EE Amt | ER Amt · Taxes | Amt ·
// Net Pay | Amt — one column to the right, as the workbook's copy sits.
// Never the real register: it carries everyone's pay.
const H = [null, "Pay Type", "Hrs", "Rate", "Amt", null, "Deductions", "EE Amt", "ER Amt", null, "Taxes", "Amt", null, "Net Pay", "Amt"];
const row = (cells: Record<number, unknown>) => Array.from({ length: 15 }, (_, i) => (i in cells ? cells[i] : null));
const person = (name: string, id: number, o: { pay: [string, number][]; ded?: [string, number, number | null][]; eeTax: number; erTax: number; net: number }) => [
  row({ 1: `${name}  Default - #${id}   ` }),
  H,
  ...o.pay.map(([l, a], i) => row({ 1: l, 4: a, ...(o.ded?.[i] ? { 6: o.ded[i][0], 7: o.ded[i][1], 8: o.ded[i][2] } : {}), ...(i === 0 ? { 10: "FIT", 13: "Checking (1234)", 14: o.net } : {}) })),
  row({ 1: "Totals:", 4: o.pay.reduce((s, [, a]) => s + a, 0), 10: "FICA", 11: 1 }),
  row({ 10: "Totals:", 11: o.eeTax }),
  row({ 10: "FICA", 11: o.erTax }),
  row({ 10: "ER Totals:", 11: o.erTax }),
  row({ 10: "All Totals:", 11: o.eeTax + o.erTax }),
];

// A (office, 4900 + 2010) — 2,000 pay, 401k 100 EE / 50 ER, taxes 300 / 150 → net 1,600
// B (maintenance, recoverable, the funds) — 1,000 pay incl. 200 commission,
//   medical 40 EE, taxes 100 / 80 → net 860
const grid: unknown[][] = [
  [null, null, null, "Payroll Register (By PST)"],
  [null, null, null, "Pay Dates: Specific Payroll: Biweekly Regular 08/28/2026"],
  ...person("Alex Able", 1, { pay: [["Salary", 2000]], ded: [["401k", 100, 50]], eeTax: 300, erTax: 150, net: 1600 }),
  ...person("Bea Baker", 2, { pay: [["Regular", 800], ["Commissions", 200]], ded: [["Medical", 40, null]], eeTax: 100, erTax: 80, net: 860 }),
  ["Total"],
  H,
  row({ 1: "Salary", 4: 3000, 6: "Totals:", 7: 140, 8: 50, 13: "Direct Deposit", 14: 2460 }),
  row({ 10: "Totals:", 11: 400 }),
  row({ 10: "ER Totals:", 11: 230 }),
];

const alloc: Record<string, AllocationEmployee> = {
  "1": { name: "Alex Able", recoverable: false, allocations: { "2010": 0.25, "4900": 0.75 } },
  "2": { name: "Bea Baker", recoverable: true, pools: { niLlc: 0.5, sc: 0.5 } },
};
const match = (p: { employeeId?: string }) => alloc[p.employeeId ?? ""];

describe("Skyline payroll entry", () => {
  const reg = readRegisterGrid(grid);

  it("reads the register by its headings, whatever column it starts in", () => {
    expect(reg.payDate).toBe("08/28/2026");
    expect(reg.people.map((p) => [p.employeeId, p.pay, p.commission, p.net, p.eeTax, p.erTax])).toEqual([
      ["1", 2000, 0, 1600, 300, 150],
      ["2", 1000, 200, 860, 100, 80],
    ]);
    expect(reg.people[0].ee).toEqual({ "401k": 100 });
    expect(reg.people[0].er).toEqual({ "401k": 50 });
    expect(reg.reportTotals).toMatchObject({ pay: 3000, net: 2460, eeTax: 400, erTax: 230 });
  });

  it("balances to the cent, in the workbook's 39 lines", () => {
    const e = buildSkylineEntry({ register: reg, match });
    expect(e.lines).toHaveLength(39);
    expect(e.lines.map((l) => l.account)).toEqual(ENTRY_LINES.map((l) => l.account));
    expect(e.ties).toBe(true);
    expect(Math.round(e.lines.reduce((a, l) => a + l.amount, 0) * 100)).toBe(0);
    const amt = (acct: string, i = 0) => e.lines.filter((l) => l.account === acct)[i]?.amount;
    // Cash out: net 2,460 · taxes 630 · 401k 150 · medical 40 (8000-3100)
    expect([amt("0110-0000", 0), amt("0110-0000", 1), amt("0110-0000", 2), amt("8000-3100")]).toEqual([-2460, -630, -150, -40]);
    // Alex: 25% LIK, 75% Office Works
    expect([amt("8000-0000"), amt("8000-1000"), amt("8000-2000")]).toEqual([500, 12.5, 37.5]);
    expect([amt("8050-0000"), amt("8050-1000"), amt("8050-2000")]).toEqual([1500, 37.5, 112.5]);
    // Bea, recoverable: half NI LLC, half SC — commissions on 8500
    expect([amt("8010-0000"), amt("8010-8500"), amt("8010-2000")]).toEqual([400, 100, 40]);
    expect([amt("8020-0000"), amt("8020-8500"), amt("8020-2000")]).toEqual([400, 100, 40]);
    expect(e.periodCode).toBe("PR082");
  });

  it("posts an allocation short of 100% to Other and says so", () => {
    const e = buildSkylineEntry({ register: reg, match: (p) => p.employeeId === "1" ? { name: "A", recoverable: false, allocations: { "2010": 0.9 } } : match(p) });
    expect(e.lines.find((l) => l.account === "8080-0000")?.amount).toBe(200);
    expect(e.notes.join(" ")).toMatch(/90\.0%.*Other \(8080\)/);
    expect(e.ties).toBe(true);
  });

  it("ties to the invoices sent to AvidXchange", () => {
    const e = buildSkylineEntry({ register: reg, match });
    // Invoices: pay less commissions + 401k match + employer taxes = 2000+50+150 + 800+80
    expect(e.invoiced).toBe(3080);
    expect(invoiceTie(e, 3080)?.ties).toBe(true);
    expect(invoiceTie(e, 3000)?.ties).toBe(false);
  });

  it("maps allocation columns to pools; Butler & Main gets none", () => {
    expect(["2010", "3620", "40B0", "7010", "4900", "Marketing", "0800", "9200 Eastwick", "Middeltown", "9000"].map(poolOfKey))
      .toEqual(["lik", "jv3", "niLlc", "sc", "ow", "marketing", "other", "other", "other", null]);
  });

  it("dates and codes the pay period from the register", () => {
    expect(["08/14/2026", "08/28/2026", "12/31/2026"].map(periodCodeOf)).toEqual(["PR081", "PR082", "PR123"]);
  });

  it("writes a bare machine import: data from row 1, MJ, the pay date", () => {
    const e = buildSkylineEntry({ register: reg, match });
    const wb = XLSX.read(skylineEntryXlsx(e), { type: "buffer", cellDates: true });
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true }) as unknown[][];
    // Every non-zero line, and never a $0 row — Skyline refuses the file with one.
    expect(rows).toHaveLength(e.lines.filter((l) => Math.abs(l.amount) >= 0.005).length);
    expect(rows.length).toBeLessThan(39);
    expect(rows.every((r) => Number(r[7]) !== 0)).toBe(true);
    expect(rows[0].slice(0, 4)).toEqual(["JRNL", 2000, "0110-0000", "MJ"]);
    expect((rows[0][4] as Date).toISOString().slice(0, 10)).toBe("2026-08-28");
    expect(rows[0][6]).toBe("PR082");
  });

  it("reads a real file, not just a grid", () => {
    const ws = XLSX.utils.aoa_to_sheet(grid as unknown[][]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "report");
    const r = readRegister(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer);
    expect(r.people).toHaveLength(2);
  });

  it("equals what the payroll invoices bill — Marketing on the Allocated Expenses, not twice", () => {
    // Workbook-style rows: Alex 50% LIK, 25% Marketing, 25% Building 1 (3610);
    // Bea split straight to buildings, commissions excluded from her invoices.
    const table: AllocationTable = {
      employees: [
        { name: "Alex Able", employeeId: "1", recoverable: false, top: { "2010": 0.5, Marketing: 0.25, "3610": 0.25 }, allocations: { "2010": 0.5, Marketing: 0.25, "3610": 0.25 }, marketingToGroups: {} },
        { name: "Bea Baker", employeeId: "2", recoverable: true, top: { "4050": 0.5, "1100": 0.5 }, allocations: { "4050": 0.5, "1100": 0.5 }, marketingToGroups: {} },
      ],
      prs: { salaryREC: {}, salaryNR: {} },
      propertyMeta: {},
    };
    const payroll: PayrollParseResult = {
      payDate: "08/28/2026",
      totals: { salaryAmt: 2800, overtimeAmt: 0, overtimeHours: 0, holAmt: 0, holHours: 0, er401kAmt: 50, otherAmt: 0, taxesErAmt: 230 },
      employees: [
        { name: "Alex Able", employeeId: "1", salaryAmt: 2000, overtimeAmt: 0, overtimeHours: 0, holAmt: 0, holHours: 0, er401kAmt: 50, otherAmt: 0, taxesErAmt: 150 },
        { name: "Bea Baker", employeeId: "2", salaryAmt: 800, overtimeAmt: 0, overtimeHours: 0, holAmt: 0, holHours: 0, er401kAmt: 0, otherAmt: 0, taxesErAmt: 80, exclusions: [{ label: "Commission", amount: 200 }] },
      ],
    } as PayrollParseResult;
    const invoices = buildInvoices(payroll, table);
    const billed = invoices.reduce((t, i) => t + (i.total || 0), 0);
    const byId = new Map(table.employees.map((e) => [String(e.employeeId), e]));
    const e = buildSkylineEntry({ register: reg, match: (p) => byId.get(p.employeeId ?? "") });
    // Alex 2,200 × 75% (not Marketing) + Bea (800 + 80) = 1,650 + 880
    expect(Math.round(billed * 100) / 100).toBe(2530);
    expect(e.invoiced).toBe(2530);
    expect(invoiceTie(e, billed)?.ties).toBe(true);
    // The entry posts the Marketing share to 7110 (billed on the Allocated Expenses).
    expect(e.lines.find((l) => l.account === "7110-9301")?.amount).toBe(500);
    // And the invoicer's own tie-out no longer calls it unexplained.
    const t = reconcilePayroll(payroll, table, invoices);
    expect(t.marketingTotal).toBe(550);
    expect(t.ties).toBe(true);
  });
});
