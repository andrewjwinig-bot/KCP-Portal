import { describe, it, expect, vi } from "vitest";

// END TO END: the REAL estimate engine on a realistic tenant, then the
// independent checks on its output. A clean run must raise NO error (a check
// that cries wolf gets ignored), and each planted mistake must be caught by
// name and figure.

vi.mock("@/lib/cam/retail/registry", () => ({ RETAIL_RECON_FIXTURES: { "2300": { byYear: { 2025: {} } } } }));
vi.mock("@/lib/cam/office/registry", () => ({ OFFICE_RECON_FIXTURES: { "4070": { byYear: { 2025: {} } } } }));
const loadRetailRecon = vi.fn();
const loadOfficeRecon = vi.fn();
vi.mock("@/lib/cam/retail/loadResult", () => ({ loadRetailRecon: (...a: any[]) => loadRetailRecon(...a) }));
vi.mock("@/lib/cam/office/loadResult", () => ({ loadOfficeRecon: (...a: any[]) => loadOfficeRecon(...a), loadBaseYearResets: async () => ({}), loadSnowExclusions: async () => ({}) }));
vi.mock("@/lib/rentroll/current", () => ({ resolveCurrentRentroll: async () => null }));

import { estimateReimbursements, type ReimbursementEstimate } from "./reimbursementEstimate";
import { estimateRows } from "./estimatesByTenant";
import { figuresOf, type SignedFigure } from "./signedFigures";
import { speculative } from "./estimateWhy";
import { estimateReview, gateOf, gateText, inputIssues, recomputeTenant, tenantReview, propertyIssues, propertyNotes, PROPERTY_KEY, type SectionLite } from "./estimateReview";
import type { TenantRevenueRow } from "./draft";

const flat = (n: number) => new Array(12).fill(n);
const suite = (unitRef: string) => ({ unitRef, tenant: "T", sqft: 5000, months: flat(500), status: "contracted" as const, assumed: flat(0).map(() => false) });

function revenueOf(est: ReimbursementEstimate, billing: { cam: number; ins: number; ret: number }): TenantRevenueRow[] {
  return est.tenants.map((t) => ({
    unitRef: t.unitRef, tenant: t.name, sqft: 5000, status: "contracted", rent: flat(500),
    cam: t.cam, ins: t.ins, ret: t.ret, assumed: t.assumed, method: t.method, billing,
  }) as TenantRevenueRow);
}

// The draft: three reimbursable CAM lines (snow on its own account), the
// Insurance line with its buckets, and the recovery income lines.
const camLines = [
  { label: "Snow Removal", mask: "6370-8502", glAccounts: ["6370-8502"], total: 40000, basisTotal: 30000 },
  { label: "Parking Lot Maintenance", mask: "6360-8502", glAccounts: ["6360-8502"], total: 56000, basisTotal: 20000 },
  { label: "Landscaping", mask: "6380-8502", glAccounts: ["6380-8502"], total: 60000, basisTotal: 60000 },
  { label: "Insurance", mask: "6510-*", total: 81164, basisTotal: 94000,
    subLines: [{ account: "Liability", total: 68972, basisTotal: 82476 }, { account: "Property", total: 12192, basisTotal: 11524 }] },
];
const sectionsWith = (rec: { cam: number; ins: number; ret: number }): SectionLite[] => [
  { name: "Reimbursable Expenses", role: "reimbursable-expense", lines: camLines },
  { name: "Reimbursements", role: "reimbursement", lines: [
    { label: "Common Area Maintenance", mask: "4910-*", total: rec.cam },
    { label: "Insurance", mask: "4930-*", total: rec.ins },
    { label: "Real Estate Taxes", mask: "4920-*", total: rec.ret },
  ] },
];

async function retailCase() {
  loadRetailRecon.mockResolvedValue({ result: { tenants: [{
    unitRef: "2300-1", name: "Acme", sqft: 5000, occPct: 1, camPrs: 5, insPrs: 5, retPrs: 5, adminFeePct: 10,
    camDenom: 100000, insDenom: 100000, retDenom: 100000, camPoolFull: 100000, camPoolEffective: 100000, insPool: 11645, retPool: 40000,
    camDue: 5500, insDue: 582, retDue: 2000,
    camSchedule: [
      { glAccount: "6370-8502", label: "Snow Removal", amount: 20000, billed: true, nonControllable: true },
      { glAccount: "6360-8502", label: "Parking Lot Maintenance", amount: 20000, billed: true, nonControllable: false },
      { glAccount: "6380-8502", label: "Landscaping", amount: 50000, billed: true, nonControllable: false },
      // No budget line carries this one — estimated from the recon × the ratio.
      { glAccount: "6999-8502", label: "Misc Repairs", amount: 10000, billed: true, nonControllable: false },
    ],
    adminExcludedLabels: ["Landscaping"],
  }] } });
  const est = (await estimateReimbursements("2300", 2027, 3, {
    poolRatios: { cam: 1.05, ins: 1.05, ret: 1.1 }, tenancy: [suite("2300-1")], camLines,
  }))!;
  const revenue = revenueOf(est, { cam: 500, ins: 50, ret: 170 });
  const rows = estimateRows(revenue, est);
  const total = (p: "cam" | "ins" | "ret") => revenue.reduce((a, r) => a + r[p].reduce((x, y) => x + y, 0), 0);
  return { est, revenue, rows, sections: sectionsWith({ cam: total("cam"), ins: total("ins"), ret: total("ret") }) };
}

describe("check 1 — the independent recompute", () => {
  it("a clean retail tenant raises no error, and nothing about the budget is raised", async () => {
    const { rows, revenue, sections } = await retailCase();
    const items = recomputeTenant(rows[0], sections);
    expect(items.filter((i) => i.severity === "error")).toEqual([]);
    // "Misc Repairs" has no budget line — that is the budget's call, never
    // raised on the estimates (owner: "the budgets are made").
    const review = estimateReview(rows, revenue, sections, 2025, "retail");
    expect(review.tenants).toEqual([]);
    expect(propertyIssues(review)).toEqual([]);
  });

  it("catches an estimate that does not follow its own working", async () => {
    const { rows, sections } = await retailCase();
    const bad = { ...rows[0], next: { ...rows[0].next, cam: rows[0].next.cam + 40, total: rows[0].next.total + 40 } };
    const err = recomputeTenant(bad, sections).find((i) => i.kind === "recompute");
    expect(err?.severity).toBe("error");
    expect(err?.text).toMatch(/^CAM: estimate is \$[\d,]+\/mo, but .* pool × 5\.00% \+ 10% admin on/);
  });

  it("catches a budget line the estimate did not use", async () => {
    const { rows, sections } = await retailCase();
    const changed = sections.map((s) => ({ ...s, lines: s.lines.map((l) => (l.label === "Parking Lot Maintenance" ? { ...l, total: 66000 } : l)) }));
    const err = recomputeTenant(rows[0], changed).find((i) => i.kind === "line-budget");
    expect(err?.text).toBe("Parking Lot Maintenance (6360-8502): the estimate used $56,000, but the budget carries $66,000.");
  });

  it("a recon tax charge that is not pool × share is a review item, never an error", async () => {
    loadRetailRecon.mockResolvedValue({ result: { tenants: [{
      unitRef: "2300-1", name: "Acme", sqft: 5000, occPct: 1, camPrs: 0, insPrs: 0, retPrs: 5, adminFeePct: 0,
      camDenom: 0, insDenom: 0, retDenom: 100000, camPoolFull: 0, camPoolEffective: 0, insPool: 0, retPool: 40000,
      camDue: 0, insDue: 0, retDue: 2400, camSchedule: [], adminExcludedLabels: [],
    }] } });
    const est = (await estimateReimbursements("2300", 2027, 3, { poolRatios: { cam: 1, ins: 1, ret: 1.1 }, tenancy: [suite("2300-1")] }))!;
    const rows = estimateRows(revenueOf(est, { cam: 0, ins: 0, ret: 200 }), est);
    const items = recomputeTenant(rows[0], undefined, 2025);
    expect(items.filter((i) => i.severity === "error")).toEqual([]);
    expect(items[0].text).toBe("Real Estate Taxes: the 2025 recon billed $2,400, not its pool × share ($40,000 × 5.00% = $2,000); the estimate follows the recon. Check the 2025 recon.");
  });

  it("square feet that disagree with the rent roll are a notice, never a problem", async () => {
    const { rows, sections } = await retailCase();
    const e = { ...rows[0], sqft: 5200 };
    const item = recomputeTenant(e, sections).find((i) => i.kind === "sqft");
    expect(item?.severity).toBe("review");
    expect(item?.text).toBe("Square feet: the last reconciliation uses 5,000 SF, the rent roll 5,200 SF — the estimate follows the reconciliation's.");
    const t = tenantReview(e, null, sections);
    expect(t.items.filter((i) => i.kind === "sqft")).toEqual([]);
    expect(t.notes?.[0]).toMatch(/^Square feet/);
  });

  it("an office tenant: the increase over base, line by line, recomputed — clean, and caught when off", async () => {
    loadOfficeRecon.mockResolvedValue({ result: { tenants: [{
      unitRef: "4070-1", name: "OSSV", sqft: 2000, proRataPct: 4, baseYear: 2019, opexBaseTotal: 90000, opexActualTotal: 110000,
      retLine: { actual: 50000, baseCost: 40000 }, opexAmountDue: 800, retAmountDue: 400,
      opexLines: [{ glAccount: "6220-8502", label: "Building Maintenance", actual: 60000, baseCost: 50000 },
        { glAccount: "6380-8502", label: "Landscaping", actual: 50000, baseCost: 40000 }],
    }] } });
    const est = (await estimateReimbursements("4070", 2027, 3, {
      poolRatios: { cam: 1.05, ins: 1, ret: 1.04 }, tenancy: [suite("4070-1")],
      accountBudgets: new Map([["6220-8502", 66000], ["6380-8502", 30000]]),
    }))!;
    const rows = estimateRows(revenueOf(est, { cam: 40, ins: 0, ret: 10 }), est);
    expect(recomputeTenant(rows[0], undefined).filter((i) => i.severity === "error")).toEqual([]);
    const bad = { ...rows[0], next: { ...rows[0].next, cam: rows[0].next.cam + 20, total: rows[0].next.total + 20 } };
    expect(recomputeTenant(bad, undefined)[0].text).toMatch(/^CAM: estimate is \$\d+\/mo, but \$16,000 over base × 4\.00%/);
  });
});

describe("the estimate against the budget's own lines", () => {
  const office = (over: Record<string, unknown> = {}) => ({ unitRef: "40C0-CP", tenant: "Polymershapes", now: { cam: 3500, ins: 350, ret: 1790, total: 5640 }, next: { cam: 3500, ins: 350, ret: 1990, total: 5840 },
    why: [], method: { kind: "office", proRataPct: 100, noBaseStop: true, lines: [
      { label: "Parking Lot Maint.", account: "6360-8502", budget: 2455, base: 0, over: 2455, fromLine: true },
      { label: "Insurance", account: "6510-8502", budget: 8116, base: 0, over: 8116, fromLine: true },
    ] }, ...over }) as any;
  const budget: SectionLite[] = [{ role: "reimbursable-expense", lines: [
    { label: "Parking Lot Maintenance", mask: "6360-8502", total: 1537 }, { label: "Parking Lot Cleaning", mask: "6330-8502", total: 918 },
    { label: "Insurance", mask: "6510-8501,6510-8502", total: 8116, subLines: [{ account: "Liability", total: 1930 }] },
    { label: "Electric", mask: "6120-8502", total: 9000 }, { label: "Real Estate Taxes", mask: "6410-8502", total: 23880 },
  ] }];

  it("is quiet when every line and category follows the budget (sweeping rides on Parking Lot Maint.)", () => {
    expect(inputIssues([office()], budget, "office")).toEqual([]);
  });
  it("names a line on another figure, one on no estimate, and a category that disappears", () => {
    const e = office({ next: { cam: 3850, ins: 0, ret: 1990, total: 5840 } });
    e.method.lines[1] = { ...e.method.lines[1], budget: 10965, fromLine: false };
    const more: SectionLite[] = [{ ...budget[0], lines: [...budget[0].lines, { label: "Trash Removal", mask: "6270-8502", total: 4200 }] }];
    expect(inputIssues([e], more, "office")).toEqual([
      "Trash Removal: $4,200 in the budget is on no tenant's estimate.",
      "Insurance: the estimates use $10,965, not the budget's $8,116.",
      "Polymershapes: Insurance is billed $350/mo today and $0 in the estimate.",
    ]);
  });
  it("adds up the dollars: a line that takes only part of its accounts is caught", () => {
    const e = office();
    e.method.lines[0] = { ...e.method.lines[0], budget: 1537 };
    expect(inputIssues([e], budget, "office")).toEqual(["Parking Lot Maintenance + Parking Lot Cleaning: the estimates use $1,537, not the budget's $2,455."]);
  });
  it("a tenant who has left is no category change", () => {
    expect(inputIssues([office({ next: { cam: 0, ins: 0, ret: 0, total: 0 } })], budget, "office")).toEqual([]);
  });
});

describe("a mixed centre (7010) names its snow", () => {
  it("splits the pool-ratio CAM into Snow Removal and All other CAM, and the why names the snow", async () => {
    const { plainWhy, whyPlain } = await import("./estimateWhy");
    loadRetailRecon.mockResolvedValue({ result: { tenants: [{
      unitRef: "2300-1", name: "Dunkin", sqft: 2000, occPct: 1, camPrs: 4, insPrs: 0, retPrs: 0, adminFeePct: 10,
      camDenom: 50000, insDenom: 0, retDenom: 0, camPoolFull: 300000, camPoolEffective: 300000, insPool: 0, retPool: 0,
      camDue: 13200, insDue: 0, retDue: 0,
      camSchedule: [{ glAccount: "6370-8502", label: "Snow Removal", amount: 50000, billed: true, nonControllable: true }],
      adminExcludedLabels: [],
    }] } });
    // Pool-ratio (no camLines): the 7010 path. Snow in the retail pool: $40,000
    // budget, the estimate carrying half.
    const est = (await estimateReimbursements("2300", 2027, 3, {
      poolRatios: { cam: 1.05, ins: 1, ret: 1 }, tenancy: [suite("2300-1")],
      mixedSnow: { budget: 20000, full: 40000, avg: true },
    }))!;
    const rows = estimateRows(revenueOf(est, { cam: 900, ins: 0, ret: 0 }), est);
    const w = plainWhy(rows[0], 2025).map(whyPlain);
    // $20,000 × 4% × 1.10 = $880 a year = $73/mo.
    expect(w).toContain("Snow (+$73/mo) — new in '27, half the 3-yr avg.");
    expect(w.join(" ")).not.toMatch(/Catch-up/);
  });
});

describe("what this year is costing, at a mixed centre", () => {
  it("is known for every tenant — the pools this year, snow left out", async () => {
    const { currentCost } = await import("./estimateWhy");
    loadRetailRecon.mockResolvedValue({ result: { tenants: [{
      unitRef: "2300-1", name: "Pat's", sqft: 2000, occPct: 1, camPrs: 4, insPrs: 4, retPrs: 4, adminFeePct: 10,
      camDenom: 50000, insDenom: 50000, retDenom: 50000, camPoolFull: 300000, camPoolEffective: 300000, insPool: 10000, retPool: 100000,
      camDue: 13200, insDue: 400, retDue: 4000,
      camSchedule: [{ glAccount: "6370-8502", label: "Snow Removal", amount: 50000, billed: true, nonControllable: true }],
      adminExcludedLabels: [],
    }] } });
    const est = (await estimateReimbursements("2300", 2027, 3, {
      poolRatios: { cam: 1, ins: 1, ret: 1 }, tenancy: [suite("2300-1")], retThisYear: { retail: 90000 },
      mixedSnow: { budget: 20000, full: 40000, avg: true, other: { budget: 280000, projected: 266000 } },
    }))!;
    const c = currentCost(estimateRows(revenueOf(est, { cam: 900, ins: 30, ret: 300 }), est)[0])!;
    // CAM: (300,000 × 1.03 − 20,000 snow) × 4% × 1.10 × 95%; INS 10,300 × 4%; RET 90,000 × 4%.
    const cam = (309_000 - 20_000) * 0.04 * 1.1 * 0.95;
    expect(Math.abs(c.cost - (cam + 412 + 3_600) / 12)).toBeLessThanOrEqual(1);
    expect(c.billed).toBe(1_230);
  });
});

describe("check 3 — the tie-out to the budget's recovery lines", () => {
  it("ties when the recovery lines are the estimates", async () => {
    const { rows, revenue, sections } = await retailCase();
    const t = estimateReview(rows, revenue, sections, 2025, "retail").tie;
    expect(t.ties).toBe(true);
    for (const p of t.parts) expect(p.budget).toBe(p.imported + p.leaseUps + p.atRecon + p.rounding + p.unexplained);
  });

  it("names the gap when a recovery line carries money no tenant explains", async () => {
    const { rows, revenue, sections } = await retailCase();
    const off = sections.map((s) => ({ ...s, lines: s.lines.map((l) => (l.label === "Real Estate Taxes" ? { ...l, total: l.total + 1200 } : l)) }));
    const t = estimateReview(rows, revenue, off, 2025, "retail").tie;
    expect(t.ties).toBe(false);
    expect(t.parts.find((p) => p.part === "ret")!.unexplained).toBe(1200);
    // It says where: the line, not any tenant.
    expect(t.parts.find((p) => p.part === "ret")!.causes!.join(" ")).toMatch(/\$1,200 of the Real Estate Taxes recovery line comes from no tenant/);
  });

  it("names the tenant whose share of the line its estimate does not bill", async () => {
    const { rows, revenue, sections } = await retailCase();
    const k = rows[0].unitRef.toUpperCase();
    const more = revenue.map((r) => (r.unitRef.toUpperCase() === k ? { ...r, cam: r.cam.map((v, i) => (i === 4 ? v + 3000 : v)) } : r));
    const up = sections.map((s) => ({ ...s, lines: s.lines.map((l) => (l.label === "Common Area Maintenance" ? { ...l, total: l.total + 3000 } : l)) }));
    const cam = estimateReview(rows, more, up, 2025, "retail").tie.parts.find((p) => p.part === "cam")!;
    expect(cam.ties).toBe(false);
    expect(cam.causes!.join(" ")).toContain(rows[0].unitRef);
  });
});

describe("check 2 — one sign-off per property", () => {
  it("stands while no tenant's estimate moves, whatever the budget's total does", async () => {
    const { rows, revenue, sections } = await retailCase();
    const review = estimateReview(rows, revenue, sections, 2025, "retail");
    const signed = { [PROPERTY_KEY]: { fp: review.fp!, by: "Drew", at: "2026-12-22", figures: figuresOf(rows) } };
    // The recovery line gains $20: the fingerprint changes, the estimates do not.
    const up = sections.map((s) => ({ ...s, lines: s.lines.map((l) => (l.label === "Common Area Maintenance" ? { ...l, total: l.total + 20 } : l)) }));
    const same = estimateReview(rows, revenue, up, 2025, "retail");
    expect(same.fp).not.toBe(review.fp);
    expect(gateOf(same, signed, figuresOf(rows))).toMatchObject({ blocked: false, moved: [] });
    // A tenant's estimate moves: that tenant is named, old figure to new.
    const later = rows.map((e, i) => (i ? e : { ...e, next: { ...e.next, cam: e.next.cam + 60, total: e.next.total + 60 } }));
    const g = gateOf(estimateReview(later, revenue, sections, 2025, "retail"), signed, figuresOf(later));
    expect(g.moved.map((m) => m.unitRef)).toEqual([rows[0].unitRef]);
    expect(g.blocked).toBe(true);
    expect(gateText({ ...g, issues: [] })).toBe("1 estimate changed since the sign-off");
    // A known problem holds the import, signed or not.
    expect(gateOf({ ...review, inputs: ["Cleaning: off."] }, signed, figuresOf(rows))).toMatchObject({ blocked: true, issues: ["Cleaning: off."] });
  });

  it("held until signed off, released on these figures, reopened when the budget moves", async () => {
    const { rows, revenue, sections } = await retailCase();
    const review = estimateReview(rows, revenue, sections, 2025, "retail");
    expect(gateOf(review, {}).blocked).toBe(true);
    const signed = { [PROPERTY_KEY]: { fp: review.fp!, by: "Drew", at: "2026-12-08" } };
    expect(gateOf(review, signed).blocked).toBe(false);
    const moved = estimateReview(rows.map((e) => ({ ...e, next: { ...e.next, cam: e.next.cam + 5 } })), revenue, sections, 2025, "retail");
    const g = gateOf(moved, signed);
    expect(g.blocked).toBe(true);
    expect(g.stale?.by).toBe("Drew");
  });

  it("a tenant not in yet coming off the estimates keeps the sign-off; any other tenant leaving reopens it", async () => {
    const { rows, revenue, sections } = await retailCase();
    const zero = { cam: 0, ins: 0, ret: 0, total: 0 };
    const late = { ...rows[0], unitRef: "2300-1879", tenant: "Tropical Smoothie Cafe", now: zero, next: { cam: 485, ins: 30, ret: 265, total: 780 }, starts: 7 };
    const gate = (now: typeof rows, figures: SignedFigure[]) => {
      const rv = estimateReview(now, revenue, sections, 2025, "retail");
      return { rv, g: gateOf(rv, { [PROPERTY_KEY]: { fp: "then", by: "Drew", at: "2026-12-22", figures } }, figuresOf(now.filter((e) => !speculative(e)))) };
    };
    const signed = figuresOf([...rows, late]);
    const { rv, g } = gate([...rows, late], signed);
    expect(rv.notIn).toEqual(["2300-1879"]);
    expect(g.moved).toEqual([]);
    expect(g.signoff?.by).toBe("Drew");
    // A sign-off kept with no names (12/22/26) goes by the unit.
    expect(gate([...rows, late], signed.map(({ tenant: _t, ...f }) => f)).g.signoff?.by).toBe("Drew");
    // Someone else gone, beside the same tenant not in yet.
    const gone = gate([...rows, late], [...signed, { unitRef: "2300-9", tenant: "Gone LLC", cam: 200, ins: 0, ret: 0 }]).g;
    expect(gone.signoff).toBeNull();
    expect(gone.moved.map((x) => [x.unitRef, x.to])).toEqual([["2300-9", null]]);
    // The tenant signed off in that suite LEFT, replaced by one not in yet…
    const was = figuresOf([...rows, { ...late, tenant: "Old Bagel Shop" }]);
    expect(gate([...rows, late], was).g.moved.map((x) => x.tenant)).toEqual(["Old Bagel Shop"]);
    // …or by an assumed lease-up of the empty suite, which is no tenant at all.
    const leaseUp = { ...late, tenant: "Lease-up (assumed)", method: { kind: "leaseup" } } as unknown as typeof late;
    const empty = gate([...rows, leaseUp], was);
    expect(empty.rv.notIn).toBeUndefined();
    expect(empty.g.moved.map((x) => x.tenant)).toEqual(["Old Bagel Shop"]);
  });

  it("a tie-out that fails is named, specifically", async () => {
    const { rows, revenue, sections } = await retailCase();
    const off = sections.map((s) => ({ ...s, lines: s.lines.map((l) => (l.label === "Real Estate Taxes" ? { ...l, total: l.total + 1200 } : l)) }));
    const rv = estimateReview(rows, revenue, off, 2025, "retail");
    // A notice, not a problem (owner, 12/17/26).
    expect(propertyIssues(rv)).toEqual([]);
    expect(propertyNotes(rv))
      .toEqual(["Real Estate Taxes estimates are $1,200 a year short of the Real Estate Taxes recovery line. $1,200 of the Real Estate Taxes recovery line comes from no tenant — typed on the line in the budget, not from the tenants' recoveries."]);
  });
});
