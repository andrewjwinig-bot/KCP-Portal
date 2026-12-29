import { describe, expect, it } from "vitest";
import { interestBudget, interestAccountFor, isInterestIncomeLine } from "./interestIncome";

describe("money market interest income", () => {
  it("rolls the balance to January 1 and compounds month by month", () => {
    const b = interestBudget(1_268_307.41, "2026-12-21", 2027, 0.0315);
    expect(b.opening).toBeGreaterThan(1_268_307.41);
    expect(b.opening).toBeLessThan(1_270_500);
    // ~$3,400 a month on ~$1.27M at 3.15%, rising as it compounds
    expect(b.months[0]).toBeGreaterThan(3_300);
    expect(b.months[0]).toBeLessThan(3_500);
    expect(b.months[11]).toBeGreaterThan(b.months[10] - 200);
    const year = b.months.reduce((a, v) => a + v, 0);
    expect(year).toBeGreaterThan(40_000);
    expect(year).toBeLessThan(41_000);
    expect(Math.abs(b.closing - b.opening - year)).toBeLessThan(12);
  });

  it("knows Brookwood's money market and the line", () => {
    expect(interestAccountFor("2300")?.last4).toBe("x6888");
    expect(interestAccountFor("4500")?.last4).toBe("x8086");
    expect(isInterestIncomeLine("Interest Income")).toBe(true);
    expect(isInterestIncomeLine("Interest")).toBe(false);
  });
});

describe("the U&O discount is not the bank's interest (same GL account)", () => {
  it("only the City payments, the latest carried to months not posted", async () => {
    const { uoDiscountMonths } = await import("./interestIncome");
    const u = uoDiscountMonths([
      { month: 1, amount: -90, description: "January PHL U&O Pmt" }, { month: 1, amount: -2_100, vendor: "Interest 02/05 Liberty" },
      { month: 2, amount: -95, description: "February PHL U&O Pmt" },
    ]);
    expect(u.months).toEqual([90, ...new Array(11).fill(95)]);
    expect(u.posted).toBe(185);
  });
  it("Revere's line is the money market alone", () => {
    expect(interestAccountFor("7300")).toMatchObject({ last4: "x8177", rate: 0.03, interestOnly: true });
  });
});

describe("rates live on the bank account registry", () => {
  it("Brookwood x6888 at 3.15% and Gray's Ferry x8086 at 3.00%", async () => {
    const { interestAccountFor } = await import("./interestIncome");
    const { interestOf } = await import("@/lib/bank-rec/accounts");
    expect(interestAccountFor("2300")?.rate).toBe(0.0315);
    expect(interestAccountFor("4500")?.rate).toBe(0.03);
    expect(interestAccountFor("4500")?.fallback.balance).toBe(852_535.25);
    expect(interestOf("x8086", "Liberty Bank")?.rate).toBe(0.03);
    expect(interestAccountFor("7010")?.last4).toBe("x9436");
    expect(interestAccountFor("9510")).toBeUndefined();
  });
});
