import { describe, it, expect } from "vitest";
import { averageSnow, isSnowLine, snowYearsText, type SnowYear } from "./snowAverage";

const yr = (year: number, from: SnowYear["from"], jan: number, feb: number, dec = 0): SnowYear => {
  const months = [jan, feb, 0, 0, 0, 0, 0, 0, 0, 0, 0, dec];
  return { year, from, months, total: jan + feb + dec, accounts: { "6370-8502": months } };
};

describe("snow at its trailing three-year average", () => {
  it("averages the three years month by month, with no growth", () => {
    const a = averageSnow([yr(2024, "actual", 30000, 14290), yr(2025, "actual", 40000, 7294), yr(2026, "reprojection", 20000, 2000, 900)])!;
    expect(a.months[0]).toBe(30000);
    expect(a.months[1]).toBe(7861);
    expect(a.months[11]).toBe(300);
    expect(a.average).toBe(38161);
    expect(a.accounts["6370-8502"][0]).toBe(30000);
    expect(snowYearsText(a)).toBe("2024 $44,290 · 2025 $47,294 · 2026 $22,900 (reproj.)");
  });

  it("averages the years there are, but needs at least two", () => {
    expect(averageSnow([yr(2025, "actual", 10000, 0), yr(2026, "reprojection", 20000, 0)])!.average).toBe(15000);
    expect(averageSnow([yr(2026, "reprojection", 20000, 0)])).toBeNull();
  });

  it("is the expense line only", () => {
    expect(isSnowLine("reimbursable-expense", "Snow Removal")).toBe(true);
    expect(isSnowLine("reimbursement", "Snow Removal")).toBe(false);
  });
});

describe("snow's share of the tenants' estimates", () => {
  it("is half for 2027, carried forward until revisited, full before", async () => {
    const { snowEstimateShare, snowShareText } = await import("./snowAverage");
    expect(snowEstimateShare(2026)).toBe(1);
    expect(snowEstimateShare(2027)).toBe(0.5);
    expect(snowEstimateShare(2028)).toBe(0.5);
    expect(snowShareText(0.5)).toBe("half the 3-year average");
    expect(snowShareText(1)).toBe("the 3-year average");
  });
});
