import { describe, it, expect } from "vitest";
import { payrollFindings, isoPayDate, type PropertyPayroll } from "./payrollPosting";
import type { CodingLine } from "./codingChecks";
import type { GlTransaction } from "./glParser";

const MAINT = "6030-8502";
const lines: CodingLine[] = [{
  key: "Reimbursable Expenses::Maintenance Salaries", section: "Reimbursable Expenses", label: "Maintenance Salaries",
  role: "reimbursable-expense", mask: MAINT, accounts: [MAINT], budgetMonths: null, ytdActual: 0,
}];
const pr = (payDate: string, n: string, amt: number): PropertyPayroll =>
  ({ payDate, invoiceNumber: n, total: amt, lines: [{ accCode: MAINT, amount: amt }] });
const tx = (month: number, amount: number, ref = "", description = "LIK Management"): GlTransaction =>
  ({ month, date: `2026-${String(month).padStart(2, "0")}-15`, vendor: "LIK Management", description, ref, amount });

describe("is every payroll in the GL?", () => {
  const payrolls = [
    pr("2026-10-09", "PR450010261", 1_900), pr("2026-10-23", "PR450010262", 1_900),
    pr("2026-11-06", "PR450011261", 1_950), pr("2026-11-20", "PR450011262", 1_950),
  ];
  it("names the pay period missing from a month that is partly posted", () => {
    const cy = { [MAINT]: [tx(10, 1_900, "PR450010261"), tx(10, 1_900, "PR450010262"), tx(11, 1_950, "PR450011261")] };
    const f = payrollFindings({ year: 2026, period: 11, lines, cy, payrolls });
    expect(f).toHaveLength(1);
    expect(f[0].kind).toBe("payroll");
    expect(f[0].month).toBe(11);
    expect(f[0].reason).toBe("Payroll not posted: the Nov 20 payroll (invoice PR450011262, $1,950) isn't in the GL — Nov shows 1 of 2 payrolls (Nov 6 posted).");
  });
  it("an earlier month missing a payroll is a known error; the newest month a look", () => {
    const cy = { [MAINT]: [tx(10, 1_900, "PR450010261"), tx(11, 1_950, "PR450011261")] };
    const f = payrollFindings({ year: 2026, period: 11, lines, cy, payrolls });
    expect(f.map((x) => [x.month, x.tier])).toEqual([[10, "fix"], [11, "look"]]);
  });
  it("the newest month with nothing posted yet is not flagged — it isn't entered", () => {
    const cy = { [MAINT]: [tx(10, 1_900, "PR450010261"), tx(10, 1_900, "PR450010262")] };
    expect(payrollFindings({ year: 2026, period: 11, lines, cy, payrolls })).toHaveLength(0);
  });
  it("found by amount on its account when the GL carries no invoice number", () => {
    const cy = { [MAINT]: [tx(10, 1_900), tx(10, 1_900), tx(11, 1_950), tx(12, 1_950)] };
    expect(payrollFindings({ year: 2026, period: 11, lines, cy, payrolls })).toHaveLength(0);
  });
  it("one GL charge counts for one payroll only", () => {
    const cy = { [MAINT]: [tx(10, 1_900), tx(11, 1_950)] };
    const f = payrollFindings({ year: 2026, period: 11, lines, cy, payrolls });
    expect(f.map((x) => x.month)).toEqual([10, 11]);
  });
  it("reads the saved pay date in either form", () => {
    expect(isoPayDate("11/20/2026")).toBe("2026-11-20");
    expect(isoPayDate("2026-11-20")).toBe("2026-11-20");
  });
});
