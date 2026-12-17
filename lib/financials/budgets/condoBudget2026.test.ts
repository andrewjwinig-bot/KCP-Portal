import { describe, it, expect } from "vitest";
import { condoBudget2026, withCondoBudget2026 } from "./condoBudget2026";
import { resolvePropertyBudget } from "@/lib/financials/operating-statements/budgetCrosswalk";

describe("the condo's 2026 budget of record", () => {
  const wb = condoBudget2026();
  const p = wb.properties[0];
  const total = (name: string) => p.rollups.find((r) => r.name === name)!.total;
  it("ties to the workbook: $222,372 of assessments, $221,047.30 of expenses", () => {
    expect(total("Total Revenues")).toBe(222_372);
    expect(total("Total Operating Expenses")).toBeCloseTo(221_047.3, 1);
    expect(total("Net Operating Income")).toBeCloseTo(1_324.7, 1);
  });
  it("is laid under the stored budgets only while none carries the condo for 2026", () => {
    expect(withCondoBudget2026([]).map((w) => w.id)).toEqual(["condo-2026"]);
    const other = { ...wb, id: "published-condo-2026" };
    expect(withCondoBudget2026([other]).map((w) => w.id)).toEqual(["published-condo-2026"]);
  });
  it("is the condo's budget for its statement and reprojection", async () => {
    const r = await resolvePropertyBudget(["CONDO", "PIIICO"], 2026, withCondoBudget2026([]));
    expect(r?.budgetYear).toBe(2026);
    const snow = r!.lines.find((l) => l.glAccount === "6370-8502")!;
    expect(snow.months.reduce((a, b) => a + b, 0)).toBe(40_000);
  });
});
