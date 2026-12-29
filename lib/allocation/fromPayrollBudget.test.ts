import { withEastwickCode } from "./fromPayrollBudget";
import { describe, it, expect } from "vitest";
import { seedPayrollBudget } from "../financials/budgets/payrollBudget";
import { allocatedTotal, budgetAllocationTable, employeeShares, fillFromBudget, samePerson } from "./fromPayrollBudget";
import { buildInvoices } from "../invoicing/buildInvoices";
import type { AllocationTable } from "../types";

const doc = seedPayrollBudget(2027);
const sum = (o: Record<string, number>) => Object.values(o).reduce((s, v) => s + v, 0);

describe("the invoicer's allocation from the payroll budget", () => {
  it("matches register spellings", () => {
    expect(samePerson("Lee, Randolph", "LEE, RANDOLPH J")).toBe(true);
    expect(samePerson("Lee, Randolph", "Randolph Lee Default - #31")).toBe(true);
    expect(samePerson("Feldman, Harry I.", "FELDMAN, ALISON")).toBe(false);
    expect(samePerson("Korman Feldman, Alison", "FELDMAN, ALISON K")).toBe(true);
  });

  it("Randy: 25% LIK, 12 JV III, 25 NI LLC, 38 SC — to the buildings, 100%", () => {
    const e = doc.employees.find((x) => x.id === "lee-randolph")!;
    const s = employeeShares(doc, e);
    expect(sum(s)).toBeCloseTo(1, 6);
    expect(s["2010"]).toBeCloseTo(0.25, 6);
    expect((s["3610"] + s["3620"] + s["3640"])).toBeCloseTo(0.12, 6);
    expect(s["3620"]).toBeCloseTo(0.12 * 0.35, 6); // JV III office basis = Alt 30/35/35
    expect(["4050", "4060", "4070", "4080", "40A0", "40B0", "40C0"].reduce((t, k) => t + (s[k] || 0), 0)).toBeCloseTo(0.25, 6);
    expect(s["9510"] ?? 0).toBe(0); // SC office basis is Alt, 9510 at 0
  });

  it("Marketing stays its own column, never spread to the buildings (billed on the Allocated Expenses)", () => {
    const e = doc.employees.find((x) => (x.alloc?.marketing || 0) > 0)!;
    const s = employeeShares(doc, e);
    expect(s.Marketing).toBeCloseTo((e.alloc.marketing || 0) / 100, 6);
    expect(sum(s)).toBeCloseTo(1, 4);
  });

  it("Harry leaves Middletown off (the accepted ~95%)", () => {
    const e = doc.employees.find((x) => x.id === "feldman-harry")!;
    expect(sum(employeeShares(doc, e))).toBeCloseTo(0.95, 6);
  });

  it("maintenance is recoverable", () => {
    const t = budgetAllocationTable(doc, []);
    expect(t.employees.find((e) => /Loiseau/.test(e.name))!.recoverable).toBe(true);
    expect(t.employees.find((e) => /Lee/.test(e.name))!.recoverable).toBe(false);
  });

  it("fills a missing employee into the workbook, named as the register names him", () => {
    const wb: AllocationTable = { employees: [{ name: "Drew Winig", recoverable: false, top: { "2010": 1 } }], prs: { salaryREC: {}, salaryNR: {} }, propertyMeta: { "2010": { code: "2010", label: "LIK Management" } } };
    const { table, filled } = fillFromBudget(wb, doc, [{ name: "LEE, RANDOLPH" }, { name: "NOBODY, ANYONE" }], { "3610": "Building 1" });
    expect(filled).toEqual(["LEE, RANDOLPH"]);
    expect(table.propertyMeta["3610"].label).toBe("Building 1");
    const payroll = { payDate: "12/12/2026", totals: {} as any, employees: [
      { name: "LEE, RANDOLPH", salaryAmt: 4615.38, overtimeAmt: 0, overtimeHours: 0, holAmt: 0, holHours: 0, er401kAmt: 0, otherAmt: 0, taxesErAmt: 0 },
    ] } as any;
    const inv = buildInvoices(payroll, table);
    expect(inv.reduce((t, i) => t + i.total, 0)).toBeCloseTo(4615.38, 1);
    expect(inv.find((i) => i.propertyKey === "2010")!.total).toBeCloseTo(4615.38 * 0.25, 1);
  });

  it("replaces a workbook row short of 100% with a budget row that reaches it — never one that doesn't", () => {
    const wb: AllocationTable = { employees: [{ name: "Harry Feldman", recoverable: false, top: { "1100": 0.8486, "0800": 0.05, "Eastwick": 0.05 }, allocations: { "1100": 0.8486, "0800": 0.05, "Eastwick": 0.05 } }], prs: { salaryREC: {}, salaryNR: {} }, propertyMeta: {} };
    const harry = [{ name: "FELDMAN, HARRY" }];
    const with90 = { ...doc, employees: doc.employees.map((e) => /Feldman/.test(e.name) ? { ...e, alloc: { sc: 90, interstate: 5, eastwick: 5 } } : e) };
    const a = fillFromBudget(wb, with90 as any, harry, {}, { onlyComplete: true });
    expect(a.filled).toEqual(["FELDMAN, HARRY"]);
    expect(a.table.employees).toHaveLength(1);
    expect(allocatedTotal(a.table.employees[0])).toBeCloseTo(1, 3);
    // A budget still carrying Middletown is short too — the workbook row stays.
    const b = fillFromBudget(wb, doc, harry, {}, { onlyComplete: true });
    expect(b.filled).toEqual([]);
    expect(b.table).toBe(wb);
  });
});

describe("Eastwick is 9200, never 1500", () => {
  const wb: AllocationTable = {
    employees: [{ name: "Drew Winig", recoverable: false, top: { "1500": 0.01, "Eastwick JV": 0.05 }, allocations: { "1500": 0.01, "Eastwick JV": 0.05 } }],
    prs: { salaryREC: {}, salaryNR: {} },
    propertyMeta: { "1500": { code: "1500", label: "Eastwick" }, "Eastwick JV": { code: "Eastwick JV", label: "Eastwick JV" } },
  };
  it("re-keys the workbook's name column and leaves 1500 alone", () => {
    const t = withEastwickCode(wb, { "9200": "Eastwick JV XII" });
    expect(t.employees[0].allocations).toEqual({ "1500": 0.01, "9200": 0.05 });
    expect(t.propertyMeta).toEqual({ "1500": { code: "1500", label: "Eastwick" }, "9200": { code: "9200", label: "Eastwick JV XII" } });
  });
  it("lands a budget share on 9200 though 1500 is also called Eastwick (12/16/26)", () => {
    const harry = doc.employees.find((e) => e.id === "feldman-harry")!;
    const { table } = fillFromBudget(withEastwickCode(wb), doc, [{ name: "FELDMAN, HARRY" }]);
    const row = table.employees.find((e) => /FELDMAN/.test(e.name))!;
    expect(row.allocations!["9200"]).toBeCloseTo((harry.alloc.eastwick || 0) / 100, 6);
    expect(row.allocations!["1500"]).toBeLessThan(0.02);
  });
});
