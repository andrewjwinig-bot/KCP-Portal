import { describe, it, expect } from "vitest";
import { poolOf, poolTotals, feeCheck, condoCheck, judgePool } from "./poolTracker";
import type { Reprojection } from "@/lib/financials/reprojections/compute";

const m12 = (v: number) => Array(12).fill(v);
const line = (label: string, actual: number[], budget: number[], through: number) => {
  const blended = budget.map((b, i) => (i < through ? actual[i] : b));
  return { label, mask: "", actual, budget, blended, reprojTotal: blended.reduce((a, b) => a + b, 0), budgetTotal: budget.reduce((a, b) => a + b, 0), variance: null };
};
const rp = (through: number, opts: { snow?: number[]; fee?: number[]; condo?: number[] } = {}): Reprojection => {
  const rev = m12(100_000);
  const sections = [
    { name: "Revenues", role: "revenue", lines: [line("Base Rent", rev, rev, through)] },
    { name: "Reimbursements", role: "reimbursement", lines: [line("Common Area", m12(10_000), m12(10_000), through)] },
    { name: "Reimbursable Expenses", role: "reimbursable-expense", lines: [
      line("Snow Removal", opts.snow ?? m12(1_000), m12(1_000), through),
      line("Management Fee", opts.fee ?? m12(6_000), m12(6_000), through),
      ...(opts.condo ? [line("Other-Condo Fee", opts.condo, m12(4_118), through)] : []),
    ] },
  ];
  const tot = (s: number[]) => ({ actual: s, budget: s, blended: s, reprojTotal: 0, budgetTotal: 0, variance: null });
  return { propertyCode: "X", propertyName: "X", year: 2026, actualThroughMonth: through, sections, rollups: { totalRevenues: tot(rev.map((v) => v + 10_000)) }, unbudgetedAccounts: [] } as unknown as Reprojection;
};

describe("the CAM pool tracker", () => {
  it("the pool is the recoverable lines' actuals to date — no budget", () => {
    const snow = m12(1_000); snow[0] = 9_000; snow[1] = 6_000;
    const { lines, through, recoveries } = poolOf(rp(11, { snow }));
    expect(through).toBe(11);
    expect(lines.find((l) => l.label === "Snow Removal")!.ytdActual).toBe(24_000);
    expect(recoveries.ytdBilled).toBe(110_000);
    expect(poolTotals(lines).ytdActual).toBe(24_000 + 66_000);
  });
  it("a management fee month off its rate is named; a steady rate passes", () => {
    const steady = feeCheck(rp(6, { fee: m12(6_600) }))!;
    expect(steady.ok).toBe(true);
    expect(steady.detail).toMatch(/6\.00% of revenue every month/);
    const fee = m12(6_600); fee[2] = 0; fee[3] = 13_200;
    const off = feeCheck(rp(6, { fee }))!;
    expect(off.ok).toBe(false);
    expect(off.detail).toMatch(/Mar -\$6,600, Apr \+\$6,600/);
  });
  it("the condo fee against the condo budget's quarterly fee, a third a month", () => {
    expect(condoCheck(rp(6, { condo: m12(4_118) }), 12_354)!.ok).toBe(true);
    const c = condoCheck(rp(6, { condo: m12(5_000) }), 12_354)!;
    expect(c.ok).toBe(false);
    expect(condoCheck(rp(6), 12_354)).toBeNull();
  });
  it("status: a failed check or a known error is 'check'; budget never decides it", () => {
    const base = { code: "X", name: "X", kind: "office" as const, through: 11, recoveries: { ytdBilled: 0 }, pool: { ytdActual: 0 }, lines: [], issues: [] };
    expect(judgePool({ ...base, checks: [] })).toBe("on-track");
    expect(judgePool({ ...base, checks: [{ what: "Management fee", ok: false, detail: "" }] })).toBe("check");
    expect(judgePool({ ...base, through: 0, checks: [] })).toBe("no-gl");
  });
});
