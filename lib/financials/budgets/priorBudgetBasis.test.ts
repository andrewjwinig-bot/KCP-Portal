import { describe, it, expect } from "vitest";
import { grownPrior, priorMonthsForGl, PRIOR_BUDGET_ACCOUNTS } from "./priorBudgetBasis";
import type { PropertyBudget } from "./types";

const line = (glAccount: string | null, months: number[], isSubtotal = false) => ({ glAccount, label: "x", months, total: months.reduce((a, b) => a + b, 0), isSubtotal });
const budget = { sections: [{ name: "Reimbursable Expenses", lines: [
  line("6130-8502", [903, 920, 962, 947, 1573, 2023, 2235, 2707, 3096, 2023, 1042, 975]),
  line("6130-8502", new Array(12).fill(10), true),
  line("6350-8502", new Array(12).fill(295.68)),
] }] } as unknown as PropertyBudget;

describe("office lines on last year's budget +3%", () => {
  it("reads last year's budgeted months for the account (subtotals ignored)", () => {
    expect(priorMonthsForGl(budget, "6130-8502")![7]).toBe(2707);
    expect(priorMonthsForGl(budget, "6270-8502")).toBeNull();
  });
  it("grows each month 3%, keeping the shape (4050's water peaks in summer)", () => {
    const m = grownPrior(priorMonthsForGl(budget, "6130-8502")!);
    expect(m[0]).toBe(Math.round(903 * 1.03));
    expect(m[8]).toBe(Math.round(3096 * 1.03));
    expect(grownPrior(priorMonthsForGl(budget, "6350-8502")!)[0]).toBe(Math.round(295.68 * 1.03));
  });
  it("covers the lines the 2026 workbooks grew from the prior business plan", () => {
    for (const gl of ["6130-8502", "6270-8502", "6350-8502", "8190-8501", "8310-8501", "8990-8501", "8990-9800"]) expect(gl in PRIOR_BUDGET_ACCOUNTS).toBe(true);
  });
});
