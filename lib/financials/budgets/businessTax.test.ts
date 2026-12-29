import { describe, it, expect } from "vitest";
import { businessTax, budgetRevenue, BPT_RATE } from "./businessTax";
import type { PropertyBudget } from "./types";

describe("Bensalem Business Privilege Tax, paid in April", () => {
  it("reproduces the 2026 NI LLC workbook's 4050 payment", () => {
    // 2025 revenue $630,605.56 (July reprojection); 2025 estimate paid
    // $1,365.86 (= 2.25 mills × the 2025 budget revenue); 2026 budget revenue
    // $696,082.05. Workbook April: 1,418.86 − 1,365.86 + 1,566.18 = $1,619.
    const est2025Revenue = 1365.8627 / BPT_RATE;
    const b = businessTax(630605.56, est2025Revenue, 696082.0455);
    expect(b.payment).toBe(1619);
  });
  it("reads a budget of record's total revenue (rents, reimbursements, interest)", () => {
    const line = (glAccount: string | null, total: number, isSubtotal = false) => ({ glAccount, total, isSubtotal, months: [], label: "" });
    const b = { sections: [{ name: "Revenues", lines: [line("4230-8501", 100000), line("9190-8501", 500), line(null, 100500, true)] },
      { name: "Reimbursements", lines: [line("4910-8502", 20000)] }, { name: "Expenses", lines: [line("6130-8502", 9000)] }] } as unknown as PropertyBudget;
    expect(budgetRevenue(b)).toBe(120500);
    expect(budgetRevenue(null)).toBeNull();
  });
});
