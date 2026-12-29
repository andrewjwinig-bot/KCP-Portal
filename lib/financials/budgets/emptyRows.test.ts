import { describe, expect, it } from "vitest";
import { rowIsEmpty, staysWhenEmpty, type EmptyRow } from "./emptyRows";

const row = (o: Partial<EmptyRow> = {}): EmptyRow => ({ label: "Property", months: new Array(12).fill(0), total: 0, basisTotal: 0, ...o });

describe("empty rows on the budget draft", () => {
  it("is $0 in the budget, this year and last year's budget", () => {
    expect(rowIsEmpty(row())).toBe(true);
    expect(rowIsEmpty(row({ total: 472, months: [472, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }))).toBe(false);
    expect(rowIsEmpty(row({ basisTotal: 1200 }))).toBe(false); // spent this year, nothing next year
    expect(rowIsEmpty(row({ prior: 7200 }))).toBe(false); // 2010's Liability, last year's budget
    expect(rowIsEmpty(row({ priorBills: 9000 }))).toBe(false);
  });
  it("never hides money that nets to zero, or sits in a row, an item or a property", () => {
    expect(rowIsEmpty(row({ months: [100, -100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] }))).toBe(false);
    expect(rowIsEmpty(row({ subLines: [row(), row({ prior: 50 })] }))).toBe(false);
    expect(rowIsEmpty(row({ items: [row({ total: 10 })] }))).toBe(false);
    expect(rowIsEmpty(row({ byProperty: [{ total: 500 }, { total: -500 }] }))).toBe(false);
    expect(rowIsEmpty(row({ subLines: [row(), row()] }))).toBe(true);
  });
  it("keeps the rows a new plan is typed into", () => {
    expect(staysWhenEmpty("capital", "Capital Improvements")).toBe(true);
    expect(staysWhenEmpty("capital", "Extraordinary Expense")).toBe(false);
    expect(staysWhenEmpty("reimbursable-expense", "Big Projects", true)).toBe(true);
    expect(staysWhenEmpty("non-reimbursable-expense", "Big Projects", true)).toBe(false);
    expect(staysWhenEmpty("non-reimbursable-expense", "Management Fee")).toBe(false);
  });
});
