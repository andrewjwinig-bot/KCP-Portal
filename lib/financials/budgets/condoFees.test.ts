import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { computeCondoFees, mgmtFeeMonths, quarterMonths, unitShares } from "./condoFees";
import { condoSkylineSheets } from "./condoSkyline";
import { buildSkylineImportWorkbook } from "./skylineImportSheet";
import type { PropertyBudget } from "./types";

describe("the JV III condo's assessments", () => {
  it("shares are 6 : 7 : 7 : 7 — the 2026 fees exactly", () => {
    expect(unitShares().map((s) => s.pct)).toEqual([0.2222, 0.2593, 0.2593, 0.2593]);
    // 2026: $55,593 a quarter → 12,354 / 14,413 ×3, as the workbook billed.
    const f26 = computeCondoFees(2026, 55_593 * 4 * 0.97, 0);
    expect(f26.units.map((u) => u.quarterly)).toEqual([12_354, 14_413, 14_413, 14_413]);
  });

  it("assessments cover the expenses, the reserve and 3% of themselves", () => {
    // The 2026 workbook: $221,047 of expenses incl. a $6,671 fee, i.e.
    // $214,376 before the fee.
    const f = computeCondoFees(2027, 214_376, 0);
    const need = 214_376 / 0.97;
    expect(Math.abs(f.total - need)).toBeLessThan(8); // quarterly rounding only
    expect(f.mgmtFee).toBe(Math.round(f.total * 0.03));
    expect(f.units.find((u) => u.code === "3610")!.quarterly).toBe(Math.round((need * 6 / 27) / 4));
    expect(f.units.find((u) => u.code === "3630")!.owned).toBe(false);
    expect(f.units.find((u) => u.code === "3620")!.prior).toBe(14_413);
    expect(f.total).toBe(f.units.reduce((a, u) => a + u.quarterly * 4, 0));
  });

  it("bills monthly — a third of the quarter each month — and adds to the year", () => {
    // Paid quarterly — January, April, July, October (owner, 12/21/26).
    expect(quarterMonths(14_413)).toEqual([14_413, 0, 0, 14_413, 0, 0, 14_413, 0, 0, 14_413, 0, 0]);
    expect(quarterMonths(14_413).reduce((a, v) => a + v, 0)).toBe(14_413 * 4);
    expect(mgmtFeeMonths(6_671).reduce((a, v) => a + v, 0)).toBe(6_671);
    expect(mgmtFeeMonths(6_671).every((v) => v > 0)).toBe(true);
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
    expect(b1.months[0]).toBe(quarterMonths(-fees.units[0].quarterly)[0]);
    expect(b1.months.reduce((a, v) => a + v, 0)).toBe(-fees.units[0].quarterly * 4);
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
    expect(ws.getCell("C4").value).toBe(quarterMonths(-fees.units[0].quarterly)[0]);
    expect(typeof ws.getCell("D5").value).toBe("number");
    expect(wb.getWorksheet("Condo - Ties to Budget")).toBeTruthy();
  });
});

import { quarterToInvoice, condoInvoiceId, buildCondoInvoicePdf, beforePortal, daysLate } from "./condoInvoice";
describe("Building 3's quarterly invoice", () => {
  it("is for the coming quarter from the 15th of the month before", () => {
    expect(quarterToInvoice(new Date("2026-12-14T12:00Z"))).toEqual({ year: 2026, quarter: 4 });
    expect(quarterToInvoice(new Date("2026-12-15T12:00Z"))).toEqual({ year: 2027, quarter: 1 });
    expect(quarterToInvoice(new Date("2027-03-20T12:00Z"))).toEqual({ year: 2027, quarter: 2 });
    expect(quarterToInvoice(new Date("2027-05-02T12:00Z"))).toEqual({ year: 2027, quarter: 2 });
  });
  it("never sends a quarter billed before the portal, and says when one is late", () => {
    expect(beforePortal({ year: 2026, quarter: 4 })).toBe(true);
    expect(beforePortal({ year: 2027, quarter: 1 })).toBe(false);
    expect(daysLate({ year: 2027, quarter: 1 }, new Date("2026-12-15T12:00Z"))).toBe(0);
    expect(daysLate({ year: 2027, quarter: 2 }, new Date("2027-04-05T12:00Z"))).toBe(4);
  });
  it("numbers by quarter and draws a PDF", () => {
    expect(condoInvoiceId({ year: 2027, quarter: 1 })).toBe("CF36300127");
    expect(condoInvoiceId({ year: 2027, quarter: 4 })).toBe("CF36301027");
    const pdf = buildCondoInvoicePdf({ year: 2027, quarter: 1 }, 14_413, 7 / 27);
    expect(new TextDecoder().decode(pdf.slice(0, 5))).toBe("%PDF-");
  });
});

describe("the condo's snow inside each building's fee", () => {
  it("is the building's share of the snow, grossed up for the 3% fee", async () => {
    const { computeCondoFees, snowInFee } = await import("./condoFees");
    const fees = { ...computeCondoFees(2027, 270_000), snow: 27_000 };
    // 3620 holds 7 of 27 parts: 27,000 ÷ 0.97 × 7/27 = 7,216
    expect(snowInFee(fees, "3620")).toBe(7216);
    expect(snowInFee(fees, "3610")).toBe(6186);
    expect(snowInFee({ ...fees, snow: undefined }, "3620")).toBe(0);
  });
});

describe("lines the condo pays at the JV III buildings", () => {
  it("are parking lot cleaning, landscaping and trash removal — never the condo fee or the lot's maintenance", async () => {
    const { CONDO_PAID_AT_BUILDINGS } = await import("./condoFees");
    for (const l of ["Parking Lot Cleaning", "Landscaping", "Trash Removal"]) expect(CONDO_PAID_AT_BUILDINGS.test(l)).toBe(true);
    for (const l of ["Parking Lot Maintenance", "Other-Condo Fee", "Building Maintenance", "Water & Sewer"]) expect(CONDO_PAID_AT_BUILDINGS.test(l)).toBe(false);
  });
});
