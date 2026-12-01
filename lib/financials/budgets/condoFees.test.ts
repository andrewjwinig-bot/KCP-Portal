import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { computeCondoFees, mgmtFeeMonths, quarterMonths, unitShares } from "./condoFees";
import { condoSkylineSheets } from "./condoSkyline";
import { buildSkylineImportWorkbook } from "./skylineImportSheet";
import type { PropertyBudget } from "./types";

describe("the JV III condo's assessments", () => {
  it("shares are the workbook's Building % — SF over 192,356, 4 places", () => {
    expect(unitShares().map((s) => s.pct)).toEqual([0.2274, 0.2575, 0.2575, 0.2575]);
  });

  it("assessments cover the expenses, the reserve and 3% of themselves", () => {
    // The 2026 workbook: $221,047 of expenses incl. a $6,671 fee, i.e.
    // $214,376 before the fee.
    const f = computeCondoFees(2027, 214_376, 0);
    const need = 214_376 / 0.97;
    expect(Math.abs(f.total - need)).toBeLessThan(8); // quarterly rounding only
    expect(f.mgmtFee).toBe(Math.round(f.total * 0.03));
    expect(f.units.find((u) => u.code === "3610")!.quarterly).toBe(Math.round((need * 43_742 / 192_356) / 4));
    expect(f.units.find((u) => u.code === "3630")!.owned).toBe(false);
    expect(f.units.find((u) => u.code === "3620")!.prior).toBe(14_413);
    expect(f.total).toBe(f.units.reduce((a, u) => a + u.quarterly * 4, 0));
  });

  it("bills in January, April, July and October; the fee adds to the year", () => {
    expect(quarterMonths(100)).toEqual([100, 0, 0, 100, 0, 0, 100, 0, 0, 100, 0, 0]);
    expect(mgmtFeeMonths(6_671).reduce((a, v) => a + v, 0)).toBe(6_671);
  });
});

describe("the condo's Skyline imports tie to the cent", () => {
  const fees = computeCondoFees(2027, 214_376, 0);
  const water = [220, 220, 220, 2200, 2200, 2200, 2500, 2500, 2200, 2200, 220, 220];
  const condo = {
    propertyCode: "PIIICO", propertyName: "JV III Condo", rentableSqft: 0, occupancyPct: [], occupancySqft: [],
    sections: [
      { name: "Reimbursements", lines: [{ glAccount: "4970-8502", subCategory: null, label: "Condo Expense Reimbursement", months: quarterMonths(fees.total / 4), total: fees.total, totalPsf: null, input: null, notes: null }] },
      { name: "Reimbursable Expenses", lines: [{ glAccount: "6130-8502", subCategory: null, label: "Water & Sewer", months: water, total: 17_100, totalPsf: null, input: null, notes: null }] },
    ],
    rollups: [],
    skylineImport: [
      { label: "Condo Expense Reimbursement", glAccount: "4970-8502", months: quarterMonths(-fees.total / 4), total: -fees.total },
      { label: "Water & Sewer", glAccount: "6130-8502", months: water, total: 17_100 },
    ],
    skylineImportTotal: 0,
  } as unknown as PropertyBudget;
  const { sheets, tie } = condoSkylineSheets(condo, fees);

  it("a sheet per building, each paying its own assessment", () => {
    expect(sheets.map((s) => s.code)).toEqual(["3610A", "3620A", "3630A", "3640A"]);
    const b1 = sheets[0].rows.find((r) => r.glAccount === "4970-8502")!;
    expect(b1.months[0]).toBe(-fees.units[0].quarterly);
  });

  it("the four add back to the condo's budget for every account and every month", () => {
    for (const r of tie.rows) expect(Math.round(r.values.reduce((a, v) => a + v, 0) * 100) / 100).toBe(r.budget);
    for (let m = 0; m < 12; m++) {
      const sum = sheets.reduce((a, s) => a + s.rows.find((r) => r.glAccount === "6130-8502")!.months[m], 0);
      expect(Math.round(sum * 100) / 100).toBe(water[m]);
    }
  });

  it("the box is Account + twelve months, values not formulas", async () => {
    const buf = await buildSkylineImportWorkbook(sheets, tie);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    const ws = wb.getWorksheet("Budget Import - 3610A")!;
    expect(ws.getCell("A1").value).toBe("Budget Import - 3610A");
    expect(ws.getCell("B4").value).toBe("4970-8502");
    expect(ws.getCell("C4").value).toBe(-fees.units[0].quarterly);
    expect(typeof ws.getCell("D5").value).toBe("number");
    expect(wb.getWorksheet("Condo - Ties to Budget")).toBeTruthy();
  });
});
