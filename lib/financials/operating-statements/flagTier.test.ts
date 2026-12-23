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

import { worthYourTime } from "./flagTier";
describe("GL-detail findings and the Worth Your Time list", () => {
  const moved = "Sharp Sweeping LLC $850 posted to 6360-8502 Parking Lot Maintenance — last year it billed Parking Lot Cleaning every month. Likely miscoded.";
  const r = result([prop({
    lines: [
      { lineKey: "Exp::Parking Lot Maintenance", section: "Exp", line: "Parking Lot Maintenance", months: [month({
        flags: [moved], tier: "fix", checks: [{ kind: "moved", tier: "fix", reason: moved, amount: 850 }],
      })] },
      { lineKey: "Exp::Electric", section: "Exp", line: "Electric", months: [month({ flags: ["Jumped: $2,600 vs ~$2,000 a month before"], variance: -600 })] },
      { lineKey: "Exp::Waste", section: "Exp", line: "Waste", months: [month({
        flags: ["Possibly paid twice"], checks: [{ kind: "duplicate", tier: "fix", reason: "Possibly paid twice", amount: 1_240 }],
      })] },
    ],
  })]);
  const items = flagItems(r);

  it("one item per finding, with its own label and to-do, and no duplicate trend item", () => {
    const m = items.find((i) => i.kind === "coding")!;
    expect(m.tier).toBe("fix");
    expect(m.why).toBe(moved);
    expect(m.todo).toMatch(/reclass every month affected/);
    expect(items.filter((i) => i.lineKey === "Exp::Parking Lot Maintenance")).toHaveLength(1);
    expect(items.find((i) => i.kind === "duplicate")!.todo).toMatch(/ask the vendor for a credit/);
  });

  it("ranks dollars × confidence — a likely double-pay above a bigger trend", () => {
    const top = worthYourTime(items);
    expect(top[0].kind).toBe("duplicate");
    expect(top.map((i) => i.kind)).toEqual(["duplicate", "coding", "trend"]);
  });
});

describe("a pattern across months is one item", () => {
  it("folds a year of the same move into its months and dollars in all", () => {
    const why = "Sharp Sweeping LLC $850 posted to Parking Lot Maintenance — likely miscoded.";
    const months = [1, 2, 3].map((m) => month({
      period: m, monthLabel: ["Jan", "Feb", "Mar"][m - 1], flags: [why], tier: "fix",
      checks: [{ kind: "moved", tier: "fix", reason: why, amount: 850, sig: "moved|sharp|a|b" }],
    }));
    const items = flagItems(result([prop({ lines: [{ lineKey: "Exp::PLM", section: "Exp", line: "Parking Lot Maintenance", months }] })]));
    expect(items).toHaveLength(1);
    expect(items[0].amount).toBe(2_550);
    expect(items[0].monthLabel).toBe("Jan–Mar");
    expect(items[0].why).toMatch(/3 months \(Jan–Mar\), \$2,550 in all\.$/);
  });
});

import { groupIssues, topIssues, monthsLabel } from "./flagTier";
describe("one issue per problem, not one row per month (owner, 12/2026)", () => {
  const billingMonth = (period: number) => month({ period, monthLabel: ["", "January", "February", "March", "April"][period], billing: "Suite 101 not billed $500", flags: ["Suite 101 not billed $500"], variance: 500, tier: "fix" });
  const r = result([prop({
    lines: [
      { lineKey: "Rev::Rental income", section: "Rev", line: "Rental income", months: [1, 2, 3, 4].map(billingMonth) },
      { lineKey: "Exp::Electric", section: "Exp", line: "Electric", months: [month({ period: 2, flags: ["Jumped"], variance: -9_000 })] },
    ],
  })]);
  const issues = groupIssues(flagItems(r));
  it("a tenant billed wrong four months is ONE issue, its months and dollars added", () => {
    const b = issues.find((x) => x.kind === "billing")!;
    expect(issues.filter((x) => x.kind === "billing")).toHaveLength(1);
    expect(b.months).toEqual([1, 2, 3, 4]);
    expect(b.monthsLabel).toBe("Jan–Apr");
    expect(b.amount).toBe(2_000);
  });
  it("ranks the certain error above a bigger trend, and keeps only issues worth the time", () => {
    expect(issues[0].kind).toBe("billing");
    expect(topIssues(issues, 1)).toHaveLength(1);
  });
  it("a multi-month issue names the month its reason is about", () => {
    const b = issues.find((x) => x.kind === "billing")!;
    expect(b.why).toMatch(/^\w{3}: Suite 101 not billed \$500$/);
    expect(issues.find((x) => x.kind === "trend")!.why).toBe("Jumped");
  });
  it("months read as runs", () => {
    expect(monthsLabel([1, 2, 3, 5, 7, 8])).toBe("Jan–Mar, May, Jul, Aug");
  });
});

import { foldMonths, monthRuns } from "./flagTier";
describe("foldMonths", () => {
  const item = (period: number) => ({
    id: `4080|prepaid|not-amortized|Reimb::Real Estate Taxes|${period}`, tier: "fix" as const, kind: "prepaid" as const,
    propertyKey: "4080", propertyCode: "4080", propertyName: "Building 8", section: "Reimb", line: "Real Estate Taxes",
    lineKey: "Reimb::Real Estate Taxes", period, monthLabel: "x", amount: 13138, actual: 0, budget: 13138, variance: -13138,
    why: "w", todo: "t", note: null, noteSource: null,
  });
  it("folds a line's months into one item", () => {
    const out = foldMonths([5, 6, 7, 8, 9].map(item));
    expect(out).toHaveLength(1);
    expect(out[0].amount).toBe(65690);
    expect(out[0].monthLabel).toBe("May–Sep");
  });
  it("month runs", () => expect(monthRuns([1, 3, 4])).toBe("Jan, Mar–Apr"));
});
