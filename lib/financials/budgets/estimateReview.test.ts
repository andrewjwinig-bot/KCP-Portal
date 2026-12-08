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
vi.mock("@/lib/cam/office/loadResult", () => ({ loadOfficeRecon: (...a: any[]) => loadOfficeRecon(...a) }));
vi.mock("@/lib/rentroll/current", () => ({ resolveCurrentRentroll: async () => null }));

import { estimateReimbursements, type ReimbursementEstimate } from "./reimbursementEstimate";
import { estimateRows } from "./estimatesByTenant";
import { estimateReview, gateOf, recomputeTenant, TIE_KEY, type SectionLite } from "./estimateReview";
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
  it("a clean retail tenant raises no error; the unmatched line is listed for review", async () => {
    const { rows, sections } = await retailCase();
    const items = recomputeTenant(rows[0], sections);
    expect(items.filter((i) => i.severity === "error")).toEqual([]);
    const review = estimateReview(rows, [], sections, 2025, "retail");
    expect(review.tenants[0].items.map((i) => i.kind)).toContain("ratio-line");
    expect(review.tenants[0].items.find((i) => i.kind === "ratio-line")!.text).toMatch(/^Misc Repairs: no 2027 budget line matched it/);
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

  it("catches square feet that disagree with the rent roll", async () => {
    const { rows, sections } = await retailCase();
    const err = recomputeTenant({ ...rows[0], sqft: 5200 }, sections).find((i) => i.kind === "sqft");
    expect(err?.text).toBe("Square feet: the reconciliation uses 5,000 SF, the rent roll 5,200 SF.");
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
    const rows = estimateRows(revenueOf(est, { cam: 70, ins: 0, ret: 30 }), est);
    expect(recomputeTenant(rows[0], undefined).filter((i) => i.severity === "error")).toEqual([]);
    const bad = { ...rows[0], next: { ...rows[0].next, cam: rows[0].next.cam + 20, total: rows[0].next.total + 20 } };
    expect(recomputeTenant(bad, undefined)[0].text).toMatch(/^CAM: estimate is \$\d+\/mo, but \$16,000 over base × 4\.00%/);
  });
});

describe("a mixed centre (7010) names its snow", () => {
  it("splits the pool-ratio CAM into Snow Removal and All other CAM, and the why still adds up", async () => {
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
    expect(w[0]).toBe("Snow Removal (+$73/mo, full share) — left out of '26 estimate; now included at half the 3-year average.");
    const sum = w.reduce((a, b) => { const m = /\(([+−])\$([\d,]+)\/mo/.exec(b); return m ? a + (m[1] === "−" ? -1 : 1) * Number(m[2].replace(/,/g, "")) : a; }, 0);
    expect(Math.abs(sum - rows[0].change)).toBeLessThanOrEqual(1);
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
  });
});

describe("check 2 — the gate", () => {
  it("blocks until every exception is signed off on the current figures, and reopens when they move", async () => {
    const { rows, revenue, sections } = await retailCase();
    const review = estimateReview(rows, revenue, sections, 2025, "retail");
    expect(gateOf(review, {}).blocked).toBe(true);
    const signed = Object.fromEntries(review.tenants.map((t) => [t.key, { fp: t.fp, by: "Drew", at: "2026-12-08" }]));
    expect(gateOf(review, signed).blocked).toBe(false);
    // The budget moves the estimate: the sign-off no longer covers it.
    const moved = estimateReview(rows.map((e) => ({ ...e, next: { ...e.next, cam: e.next.cam + 5 } })), revenue, sections, 2025, "retail");
    expect(gateOf(moved, signed).open.length).toBe(1);
  });

  it("a tie-out that fails blocks until someone accepts the gap on those figures", async () => {
    const { rows, revenue, sections } = await retailCase();
    const off = sections.map((s) => ({ ...s, lines: s.lines.map((l) => (l.label === "Real Estate Taxes" ? { ...l, total: l.total + 1200 } : l)) }));
    const review = estimateReview(rows, revenue, off, 2025, "retail");
    const tenants = Object.fromEntries(review.tenants.map((t) => [t.key, { fp: t.fp, by: "Drew", at: "x" }]));
    expect(gateOf(review, tenants).tieOpen).toBe(true);
    expect(gateOf(review, { ...tenants, [TIE_KEY]: { fp: review.tie.fp, by: "Drew", at: "x", note: "Billboard RET" } }).blocked).toBe(false);
  });
});

import { reviewLabel } from "./estimateReview";
describe("reviewLabel", () => {
  it("names each kind once, leaving out the recon standing when others are there", () => {
    expect(reviewLabel([
      { kind: "set-by-hand", severity: "review", text: "" },
      { kind: "new-tenant", severity: "review", text: "" },
      { kind: "stipulated", severity: "review", text: "" },
      { kind: "stipulated", severity: "review", text: "" },
    ])).toBe("Set by hand · Lease share");
    expect(reviewLabel([{ kind: "not-on-recon", severity: "review", text: "" }])).toBe("Not on recon");
  });
});
