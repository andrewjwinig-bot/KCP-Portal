import { describe, it, expect } from "vitest";
import { flagItems, byProperty } from "./flagTier";
import { buildFixListPdf } from "./fixListPdf";
import type { ReviewMonth, ReviewProperty, ReviewResult } from "./review";

const month = (over: Partial<ReviewMonth>): ReviewMonth => ({
  period: 9, monthLabel: "Sep", flags: [], actual: 1000, budget: 400, variance: -600, note: null, ...over,
});

const prop = (over: Partial<ReviewProperty>): ReviewProperty => ({
  key: "9510", propertyCode: "9510", propertyName: "Shops of Lafayette Hill", hasData: true,
  latestPeriod: 9, latestMonthLabel: "Sep", monthsCovered: 9, lines: [], flaggedMonthCount: 0,
  issues: [], tieOut: null, coverage: null, ...over,
});

const result = (properties: ReviewProperty[]): ReviewResult => ({
  year: 2026, generatedAt: "2026-11-30T12:00:00Z", properties,
  totals: { flaggedMonthCount: 0, issueCount: 0, propertiesWithIssues: 0, tieOutIssues: 0, coverageGaps: 0 },
});

describe("flagItems — To Fix vs To Look At", () => {
  const r = result([
    prop({
      issues: [{ type: "not-posted", lineKey: "Exp::Real Estate Taxes", section: "Exp", line: "Real Estate Taxes", period: 9, monthLabel: "Sep", expected: 12000 }],
      tieOut: { checked: 40, mismatches: 2 },
      lines: [
        { lineKey: "Rev::Common Area", section: "Rev", line: "Common Area", months: [month({ billing: "Wawa not billed $7,917", flags: ["Wawa not billed $7,917"] })] },
        { lineKey: "Exp::Parking Lot", section: "Exp", line: "Parking Lot", months: [month({ flags: ["Up vs last year"], verdict: "fix", note: "Repaving — capitalize to 1460", noteSource: "ai" })] },
        { lineKey: "Exp::Electric", section: "Exp", line: "Electric", months: [month({ flags: ["Up 40% vs its recent months"] })] },
      ],
    }),
    prop({ key: "1100", propertyCode: "1100", propertyName: "Parkwood Commons",
      lines: [{ lineKey: "Exp::Snow", section: "Exp", line: "Snow", months: [month({ flags: ["Higher than last year"] })] }] }),
  ]);
  const items = flagItems(r);

  it("known errors are To Fix", () => {
    const fix = items.filter((i) => i.tier === "fix").map((i) => i.kind).sort();
    expect(fix).toEqual(["billing", "gl-tie", "not-posted", "verdict"]);
  });

  it("a trend alone is only To Look At", () => {
    const look = items.filter((i) => i.tier === "look");
    expect(look.map((i) => i.line).sort()).toEqual(["Electric", "Snow"]);
  });

  it("every item says why and what to do", () => {
    for (const i of items) { expect(i.why).toBeTruthy(); expect(i.todo).toBeTruthy(); }
  });

  it("ids are stable and unique", () => {
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    expect(flagItems(r).map((i) => i.id)).toEqual(items.map((i) => i.id));
  });

  it("groups by property", () => {
    const g = byProperty(items.filter((i) => i.tier === "fix"));
    expect(g.map((x) => x.propertyCode)).toEqual(["9510"]);
  });

  it("prints a PDF", () => {
    const buf = buildFixListPdf({ year: 2026, generatedAt: r.generatedAt, items, tiers: ["fix", "look"], marks: {} });
    expect(Buffer.from(buf).subarray(0, 4).toString()).toBe("%PDF");
  });
});

import { isManagementFeeLine } from "./flagRules";
describe("the management fee is billed every month", () => {
  it("recognises the chart's spellings", () => {
    expect(isManagementFeeLine("Management Fee")).toBe(true);
    expect(isManagementFeeLine("Mgmt Fees - Other")).toBe(true);
    expect(isManagementFeeLine("Building Maintenance")).toBe(false);
  });
  it("a $0 fee month is To Fix, said as this month's entry", () => {
    const items = flagItems(result([prop({
      issues: [{ type: "not-posted", lineKey: "Exp::Management Fee", section: "Exp", line: "Management Fee", period: 8, monthLabel: "Aug", expected: 1800, monthly: true }],
    })]));
    expect(items[0].tier).toBe("fix");
    expect(items[0].why).toContain("$0 for Aug");
  });
});
