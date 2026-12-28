import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { estimateSplitOf, fitSplit, splitDetail, splitMatches, splitMoved } from "./estimateSplit";
import { layKeptSplits, newLockSplits } from "./keptEstimates";
import { withLock } from "./estimateLock";
import { estimateSupportPdf } from "./estimateSupportPdf";
import type { EstimateRow } from "./estimatesByTenant";
import type { KeptProperty, KeptTenant } from "./keptEstimates";

// "Of the $65 CAM estimate, snow is $X of that" (owner, 12/28/26): the tenant's
// own dollars, adding to the figure billed to the cent.
const line = (label: string, budget: number, x: object = {}) => ({ label, glAccount: "", actual: budget, projected: budget, budget, from: "account", billed: true, adminExcluded: false, ...x });
const row = (method: unknown, next: { cam?: number; ins?: number; ret?: number }, why: object[], x: object = {}): EstimateRow => {
  const n = { cam: 0, ins: 0, ret: 0, ...next };
  return { unitRef: "1100-1", tenant: "Acme", sqft: 1000, method, next: { ...n, total: n.cam + n.ins + n.ret }, why, now: null, recon: null, change: 0, changePct: null, reason: "", ...x } as unknown as EstimateRow;
};
const part = (p: string, next: number, year: number, x: object = {}) => ({ part: p, now: 0, recon: null, next, year, months: 12, overridden: false, ...x });
const adds = (e: EstimateRow) => estimateSplitOf(e)!.parts.map((p) => Math.round(p.lines.reduce((a, l) => a + l.monthly, 0) * 100) / 100);
const lines = (e: EstimateRow, i = 0) => estimateSplitOf(e)!.parts[i].lines.map((l) => [l.label, l.monthly]);

// 1% of $78,000 = $65 a month; snow is $12,000 of it = $10.
const retail = { kind: "retail", basis: {
  cam: { expense: 78_000, prs: 1, share: 780, admin: 0, adminPct: 0, year: 780, lines: [line("Snow Removal", 12_000, { from: "snow-avg", fullBudget: 24_000 }), line("Landscaping", 66_000), line("Security", 50_000, { billed: false })] },
  ret: { expense: 24_000, prs: 1, share: 240, admin: 0, adminPct: 0, discountPct: 0, year: 240 },
} };

describe("a retail tenant's estimate, by expense", () => {
  const e = row(retail, { cam: 65, ret: 20 }, [part("cam", 65, 780), part("ret", 20, 240)]);
  it("of the $65 of CAM, snow is $10 — and a line the lease leaves out is not there", () => {
    expect(lines(e)).toEqual([["Landscaping", 55], ["Snow Removal", 10]]);
    expect(adds(e)).toEqual([65, 20]);
    expect(splitDetail(estimateSplitOf(e)!.parts[1])).toEqual([]); // taxes: one expense, one row
  });
  it("carries the tenant's dollars only — never the building's cost or the share", () => {
    expect(JSON.stringify(estimateSplitOf(e))).not.toMatch(/78000|12000|24000|prs|expense/i);
  });
  it("the admin fee, the $5 rounding, a held and a hand-set charge are each their own row", () => {
    const m = { ...retail, basis: { cam: { ...retail.basis.cam, admin: 78, adminPct: 10, year: 858 } } };
    // $71.50 a month, billed as $70.
    expect(lines(row(m, { cam: 70 }, [part("cam", 70, 858)]))).toEqual([["Landscaping", 55], ["Snow Removal", 10], ["Administrative Fee (10%)", 6.5], ["Rounding to the nearest $5", -1.5]]);
    expect(lines(row(retail, { cam: 90 }, [part("cam", 90, 780, { held: 65 })])).at(-1)).toEqual(["Kept at your current monthly amount", 25]);
    expect(lines(row(retail, { cam: 60 }, [part("cam", 60, 720, { overridden: true })])).at(-1)).toEqual(["Adjustment", -5]);
  });
  it("a tenant there part of the year pays the same monthly amounts", () => {
    expect(lines(row(retail, { cam: 65 }, [part("cam", 65, 260, { months: 4 })]))).toEqual([["Landscaping", 55], ["Snow Removal", 10]]);
  });
  it("a charge settled at reconciliation says the year, not a month", () => {
    const s = estimateSplitOf(row(retail, { cam: 65 }, [part("cam", 65, 780), part("ret", 0, 240, { annual: 240, months: 1 })], { annual: { ret: 240 } }))!;
    expect(s.parts[1]).toEqual({ part: "ret", monthly: 0, lines: [], year: 240 });
    expect(s.total).toBe(65);
  });
  it("a mixed centre splits its pool the way the reconciled lines it grew from are", () => {
    const m = { kind: "retail", basis: { cam: { expense: 120_000, prs: 1, share: 1_200, admin: 120, adminPct: 10, year: 1_320,
      snow: { budget: 24_000, full: 48_000, recon: 40_000, adminExcluded: false, avg: true }, reconLines: [{ label: "Security", actual: 60_000 }, { label: "Landscaping", actual: 20_000 }] } } };
    // $20 snow; the other $80 is 60 : 20; the 10% fee is $10.
    expect(lines(row(m, { cam: 110 }, [part("cam", 110, 1_320)]))).toEqual([["Security", 60], ["Snow Removal", 20], ["Landscaping", 20], ["Administrative Fee (10%)", 10]]);
  });
});

describe("an office tenant's, over its base year", () => {
  const l = (label: string, budget: number, base: number) => ({ label, account: "", budget, base, over: Math.max(0, budget - base), fromLine: true });
  const office = (x: object = {}) => ({ kind: "office", proRataPct: 1, baseYear: 2023, noBaseStop: false, recon: { cam: 0, ins: 0, ret: 0 }, lines: [l("Cleaning (95%)", 100_000, 76_000), l("Snow Removal", 12_000, 0), l("Trash Removal", 1_000, 13_000)], ...x });
  it("only what is over the base, and says which base", () => {
    const e = row(office(), { cam: 30 }, [part("cam", 30, 360)]);
    expect(lines(e)).toEqual([["Cleaning", 20], ["Snow Removal", 10]]);
    expect(estimateSplitOf(e)!.parts[0].basis).toBe("Your share of each expense above your 2023 base year");
  });
  it("a stop on the total takes the falls off", () => {
    const e = row(office({ check: { aggregate: true, baseUnknown: false, opexBaseTotal: 89_000 } }), { cam: 20 }, [part("cam", 20, 240)]);
    expect(lines(e)).toEqual([["Cleaning", 20], ["Snow Removal", 10], ["Expenses below your base year", -10]]);
  });
  it("snow billed direct is said, and is not a line", () => {
    const e = row(office({ snowOut: 1, lines: [l("Cleaning", 100_000, 76_000), l("Snow Removal", 0, 0)] }), { cam: 20 }, [part("cam", 20, 240)]);
    expect(lines(e)).toEqual([["Cleaning", 20]]);
    expect(estimateSplitOf(e)!.notes).toEqual(["Snow Removal — billed separately under your lease, not part of this estimate."]);
  });
});

describe("the breakdown of a LOCKED estimate", () => {
  const split = estimateSplitOf(row(retail, { cam: 65, ret: 20 }, [part("cam", 65, 780), part("ret", 20, 240)]))!;
  const money = (cam: number, ret = 20) => ({ cam, ins: 0, ret, total: cam + ret });
  const t = (cam: number, s?: typeof split) => ({ unitRef: "1100-1", tenant: "Acme", next: money(cam), ...(s ? { split: s } : {}) }) as unknown as KeptTenant;
  const lock = (cam: number) => ({ code: "1100", year: 2027, by: "DREW", at: "2026-12-23T00:00:00Z", tenants: [t(cam)] });
  it("is kept beside the lock once, while the budget still gives the locked figures", () => {
    const kept = newLockSplits(lock(65), { tenants: [t(65, split)] })!;
    expect(layKeptSplits(lock(65), kept).tenants[0].split).toBe(split);
    // Already kept: nothing to write, even as the budget moves on.
    expect(newLockSplits(lock(65), { tenants: [t(80, split)] }, kept)).toBeNull();
    // Unlocked and signed again at another figure: the old one is not its breakdown.
    expect(layKeptSplits(lock(80), kept).tenants[0].split).toBeUndefined();
  });
  it("once the budget has moved, the difference is its own row — never spread over the expenses", () => {
    expect(splitMatches(split, money(100))).toBe(false);
    const f = fitSplit(split, money(100))!;
    expect(f.parts[0].lines).toEqual([{ label: "Landscaping", monthly: 55 }, { label: "Snow Removal", monthly: 10 }, { label: "Not in the budget now", monthly: 35, kind: "moved" }]);
    expect([f.total, splitMoved(f), splitMoved(split)]).toEqual([120, true, false]);
    const row0 = { code: "1100", name: "x", year: 2027, at: "", tenants: [t(65, split)] } as KeptProperty;
    expect(withLock(row0, lock(65)).tenants[0].split).toBe(split);
    expect(splitMoved(withLock(row0, lock(100)).tenants[0].split)).toBe(true);
  });
  it("prints as a second page only when asked for", async () => {
    const d = { propertyName: "Parkwood Commons", propertyCode: "1100", tenant: "Acme", unitRef: "1100-1", sqft: 1000, year: 2027, reconYear: 2025, history: [{ label: "Total a month", recon: null, now: 60, next: 85, bold: true }], why: [] };
    const pages = async (x: object) => (Buffer.from(await (await estimateSupportPdf([{ ...d, ...x }], "December 28, 2026")).arrayBuffer()).toString("latin1").match(/\/Type \/Page\b/g) ?? []).length;
    expect([await pages({}), await pages({ split })]).toEqual([1, 2]);
  });
});
