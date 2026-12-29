import { describe, it, expect } from "vitest";
import { electricRecoveryMonths, occupancyByMonth, isElectricLine } from "./electricRecovery";
import type { RentRow } from "./leaseRevenue";

const row = (unitRef: string, sqft: number, paysFrom = 0): RentRow => ({
  unitRef, tenant: "T", sqft, months: Array.from({ length: 12 }, (_, i) => (i >= paysFrom ? 1000 : 0)),
  assumed: new Array(12).fill(false), status: "contracted",
});

describe("office electric reimbursement = the bill × occupancy", () => {
  it("reproduces the 2026 workbook (4050: $12,691 bill at 58.58%)", () => {
    expect(electricRecoveryMonths([12691, ...new Array(11).fill(0)], new Array(12).fill(0.5858))[0]).toBe(7434);
  });
  it("follows leasing month by month", () => {
    const occ = occupancyByMonth([row("A", 6000), row("B", 4000, 6)]);
    expect(occ[0]).toBeCloseTo(0.6, 6);
    expect(occ[6]).toBeCloseTo(1, 6);
    const m = electricRecoveryMonths(new Array(12).fill(10000), occ);
    expect(m[0]).toBe(6000);
    expect(m[6]).toBe(10000);
  });
  it("matches only the Electric line", () => {
    expect(isElectricLine("Electric")).toBe(true);
    expect(isElectricLine("Electric - Office Tenants")).toBe(false);
  });
});
