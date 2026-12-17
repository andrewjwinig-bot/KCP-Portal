import { describe, it, expect } from "vitest";
import { condoBudget2026, condoDraftSeeds2027, withCondoBudget2026 } from "./condoBudget2026";
import mappings from "@/data/operating-statements/line-mappings.json";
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

describe("the 2027 condo draft's fixed starting figures", () => {
  const seeds = condoDraftSeeds2027();
  const total = (k: string) => seeds[k].months.reduce((a, b) => a + b, 0);
  it("is each 2026 line +3%, month by month", () => {
    expect(total("Reimbursable Expenses::Snow Removal")).toBe(41_202); // $9,750 × 1.03 rounds to $10,043 a month
    expect(total("Reimbursable Expenses::Parking Lot Maintenance")).toBe(41_200);
    expect(seeds["Reimbursable Expenses::Insurance"].months[10]).toBe(3_090);
    expect(total("Non-Reimbursable Expenses::General & Administrative")).toBe(1_485);
    expect(seeds["Reimbursable Expenses::Landscaping#@line"]).toBeDefined();
  });
  it("leaves the taxes and the management fee to their own rules", () => {
    expect(Object.keys(seeds).some((k) => /Real Estate Taxes|Management Fee/.test(k))).toBe(false);
  });
  it("names lines the condo's statement mapping carries", () => {
    const m = (mappings as Record<string, { sections: { name: string; lines: { label: string }[] }[] }>).CONDO;
    const have = new Set(m.sections.flatMap((s) => s.lines.map((l) => `${s.name}::${l.label}`)));
    for (const k of Object.keys(seeds)) expect(have.has(k.replace(/#@line$/, ""))).toBe(true);
  });
});
