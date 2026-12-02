import { describe, expect, it } from "vitest";
import { buildInvoices } from "./buildInvoices";
import type { AllocationTable, PayrollParseResult } from "../payroll/types";

// Synthetic payroll: one person split three ways, so each property's share
// is a third of a cent-odd figure and rounding leaves pennies over.
describe("payroll invoices — to the cent", () => {
  const table: AllocationTable = {
    employees: [
      { name: "Cal Cane", employeeId: "9", recoverable: false, top: { "3610": 1 / 3, "3620": 1 / 3, "3640": 1 / 3 }, allocations: { "3610": 1 / 3, "3620": 1 / 3, "3640": 1 / 3 }, marketingToGroups: {} },
    ],
    prs: { salaryREC: {}, salaryNR: {} },
    propertyMeta: {},
  } as AllocationTable;
  const payroll = {
    payDate: "08/28/2026",
    totals: { salaryAmt: 1000.01, overtimeAmt: 0, overtimeHours: 0, holAmt: 0, holHours: 0, er401kAmt: 10.01, otherAmt: 0, taxesErAmt: 76.51 },
    employees: [
      { name: "Cal Cane", employeeId: "9", salaryAmt: 1000.01, overtimeAmt: 0, overtimeHours: 0, holAmt: 0, holHours: 0, er401kAmt: 10.01, otherAmt: 0, taxesErAmt: 76.51 },
    ],
  } as PayrollParseResult;

  it("leaves pennies over when each share is rounded on its own", () => {
    const share = (1000.01 + 10.01 + 76.51) / 3;
    expect(Math.round(share * 100) * 3).not.toBe(Math.round((1000.01 + 10.01 + 76.51) * 100));
  });

  it("adds up to the payroll exactly, the pennies on the largest invoice", () => {
    const inv = buildInvoices(payroll, table);
    const cents = (n: number) => Math.round(n * 100);
    expect(inv.reduce((t, i) => t + cents(i.total), 0)).toBe(cents(1000.01 + 10.01 + 76.51));
    // Each invoice's figures are whole cents and add to its own total.
    for (const i of inv) {
      const parts = [i.salaryNR, i.salaryREC, i.overtime, i.holNR, i.holREC, i.er401kNR, i.er401kREC, i.otherNR, i.otherREC, i.taxesErNR, i.taxesErREC];
      for (const p of parts) expect(Math.abs(p * 100 - cents(p))).toBeLessThan(1e-6);
      expect(parts.reduce((t, p) => t + cents(p), 0)).toBe(cents(i.total));
    }
  });
});
