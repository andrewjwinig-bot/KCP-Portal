import { describe, it, expect } from "vitest";
import { budgetedIncomeOut, glIncomeOf, glIncomeSourcesFor } from "./glIncome";
import type { GlTransaction } from "@/lib/financials/operating-statements/glParser";

const tx = (month: number, amount: number, description: string, vendor?: string): GlTransaction =>
  ({ month, date: null, description, ref: "", amount, vendor });

describe("income the rent roll does not carry, read off the GL", () => {
  const src = glIncomeSourcesFor("4500")[0];
  it("lays Clear Channel's billboard rent over the last twelve posted months", () => {
    const cur = { "4990-0000": [tx(3, -6000, "Billboard rent", "Clear Channel Outdoor"), tx(9, -6000, "Billboard rent", "CLEAR CHANNEL")],
      "4230-0000": [tx(1, -5000, "Rent 4500-3021", "Wakefern")] };
    const prev = { "4990-0000": [tx(3, -5800, "Billboard", "Clear Channel"), tx(11, -5800, "Billboard", "Clear Channel")] };
    const inc = glIncomeOf(src, cur, prev, 2026, 10)!;
    expect(inc.months[2]).toBe(6000);    // March 2026, not March 2025
    expect(inc.months[8]).toBe(6000);
    expect(inc.months[10]).toBe(5800);   // November 2025 fills the year
    expect(inc.months.reduce((a, b) => a + b, 0)).toBe(17800);
    expect(inc.account).toBe("4990-0000");
    expect(inc.postedByAccount["4990-0000"][2]).toBe(6000);
    expect(inc.postedByAccount["4230-0000"]).toBeUndefined();
    expect(inc.window).toBe("Nov 25 – Oct 26");
  });
  it("finds it by unit ref too, and nothing for another tenant", () => {
    const cur = { "4230-0000": [tx(5, -2000, "Rent 4500-3000")] };
    expect(glIncomeOf(src, cur, {}, 2026, 10)!.months[4]).toBe(2000);
    expect(glIncomeOf(src, { "4230-0000": [tx(5, -2000, "Rent 4500-3021", "Wakefern")] }, {}, 2026, 10)).toBeNull();
  });
  it("only 4500 carries one", () => {
    expect(glIncomeSourcesFor("2300")).toEqual([]);
  });
});

describe("a month not posted yet already carries the income in this year's budget (12/22/26: December twice)", () => {
  const income = new Array(12).fill(2000);
  it("takes December's budgeted billboard out, leaves the posted months to the GL", () => {
    expect(budgetedIncomeOut(new Array(12).fill(2000), income, 11)).toEqual([...new Array(11).fill(0), 2000]);
    expect(budgetedIncomeOut(new Array(12).fill(1900), income, 11)[11]).toBe(1900); // last year's rate
  });
  it("keeps the line's other income", () => {
    expect(budgetedIncomeOut(new Array(12).fill(5000), income, 11)[11]).toBe(2000);
    expect(budgetedIncomeOut(new Array(12).fill(300), income, 11)[11]).toBe(0);
  });
});
