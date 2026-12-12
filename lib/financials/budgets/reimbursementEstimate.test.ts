import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/cam/retail/registry", () => ({ RETAIL_RECON_FIXTURES: { "2300": { byYear: { 2024: {}, 2025: {} } } } }));
vi.mock("@/lib/cam/office/registry", () => ({ OFFICE_RECON_FIXTURES: { "4070": { byYear: { 2025: {} } } } }));

const loadRetailRecon = vi.fn();
const loadOfficeRecon = vi.fn();
vi.mock("@/lib/cam/retail/loadResult", () => ({ loadRetailRecon: (...a: any[]) => loadRetailRecon(...a) }));
vi.mock("@/lib/cam/office/loadResult", () => ({ loadOfficeRecon: (...a: any[]) => loadOfficeRecon(...a), loadBaseYearResets: async () => ({}), loadSnowExclusions: async () => ({}) }));

vi.mock("@/lib/rentroll/current", () => ({ resolveCurrentRentroll: async () => null }));

// The unit page's methodology: empty unless a test sets one.
const configs: Record<string, Partial<import("@/lib/cam/config").CamConfig>> = {};
vi.mock("@/lib/cam/configStorage", async () => {
  const { emptyCamConfig } = await import("@/lib/cam/config");
  return { getOrEmptyCamConfig: async (u: string) => ({ ...emptyCamConfig(u), ...(configs[u] ?? {}) }) };
});

import { estimateReimbursements, tenancyMonths, type SuiteTenancy } from "./reimbursementEstimate";

const suite = (unitRef: string, months: number[], assumedFrom = 13, status: SuiteTenancy["status"] = "contracted"): SuiteTenancy => ({
  unitRef, tenant: "T", sqft: 1000, months, status,
  assumed: months.map((_, i) => i + 1 >= assumedFrom),
});
const flat = (n: number) => new Array(12).fill(n);

describe("recoveries follow the rent months", () => {
  it("pays from the first rent month to the last — a free-rent month inside the lease still pays", () => {
    const m = [0, 0, 100, 0, 100, 100, 100, 100, 0, 0, 0, 0];
    expect(tenancyMonths(suite("x", m)).months).toEqual([false, false, true, true, true, true, true, true, false, false, false, false]);
  });

  it("a lease ending with no decision stops paying when its rent stops; a renewal carries on, assumed", async () => {
    loadRetailRecon.mockResolvedValue({ result: { tenants: [
      { unitRef: "2300-1", name: "Ends", camDue: 12000, insDue: 0, retDue: 0, occPct: 1 },
      { unitRef: "2300-2", name: "Renews", camDue: 12000, insDue: 0, retDue: 0, occPct: 1 },
      { unitRef: "2300-3", name: "Holdover", camDue: 12000, insDue: 0, retDue: 0, occPct: 1 },
    ] } });
    const ends = flat(0).map((_, i) => (i < 6 ? 500 : 0));
    const e = (await estimateReimbursements("2300", 2026, 0, {
      poolRatios: { cam: 1, ins: 1, ret: 1 },
      tenancy: [suite("2300-1", ends, 13, "expiring"), suite("2300-2", flat(500), 7, "expiring"), suite("2300-3", flat(0), 13, "holdover")],
    }))!;
    const [a, b, c] = e.tenants;
    expect(a.cam).toEqual([...new Array(6).fill(1000), ...new Array(6).fill(0)]);
    expect(a.note).toMatch(/Lease ends Jun — no decision yet/);
    expect(b.camAnnual).toBe(12000);
    expect(b.assumed.slice(6).every(Boolean)).toBe(true);
    expect(b.assumed.slice(0, 6).some(Boolean)).toBe(false);
    expect(c.camAnnual).toBe(0);
    // The building total is the sum of the tenants, month by month.
    expect(e.monthly.cam[0]).toBe(2000);
    expect(e.monthly.cam[11]).toBe(1000);
  });

  it("a backed-out lease pays no recoveries from its month — even with no rent row to follow", async () => {
    // Rite Aid at 7010: on the reconciliation, but matched to no rent row, so
    // the tenancy fell back to a full year and the back-out was never read.
    loadRetailRecon.mockResolvedValue({ result: { tenants: [
      { unitRef: "2300-9", name: "Rite Aid", camDue: 12000, insDue: 1200, retDue: 2400, occPct: 1 },
      { unitRef: "2300-8", name: "Half year", camDue: 12000, insDue: 0, retDue: 0, occPct: 1 },
    ] } });
    const e = (await estimateReimbursements("2300", 2026, 0, {
      poolRatios: { cam: 1, ins: 1, ret: 1 },
      tenancy: [],
      assumptions: {
        "2300-9": { unitRef: "2300-9", kind: "stop", startMonth: 1 },
        "2300-8": { unitRef: "2300-8", kind: "stop", startMonth: 7 },
      },
    }))!;
    const [rite, half] = e.tenants;
    expect(rite.camAnnual + rite.insAnnual + rite.retAnnual).toBe(0);
    expect(rite.note).toMatch(/Backed out from Jan/);
    expect(half.cam).toEqual([...new Array(6).fill(1000), ...new Array(6).fill(0)]);
  });

  it("a tenant on no reconciliation is estimated from its LEASE shares on the budget — never held flat", async () => {
    loadRetailRecon.mockResolvedValue({ result: { tenants: [
      { unitRef: "2300-1", name: "Old", camDue: 12000, insDue: 0, retDue: 0, occPct: 1, camDenom: 10000, insDenom: 10000, retDenom: 10000, camPoolFull: 100000, insPool: 0, retPool: 50000 },
    ] } });
    configs["2300-7"] = { cam: { stipulatedPrs: 5, adminFeePct: 10 }, ins: { stipulatedPrs: 0, adminFeePct: null }, ret: { stipulatedPrs: 4, adminFeePct: null }, retDiscountPct: 2 };
    const e = (await estimateReimbursements("2300", 2026, 0, {
      poolRatios: { cam: 1, ins: 1, ret: 1 },
      tenancy: [
        suite("2300-1", flat(500)),
        { ...suite("2300-9", flat(400)), sqft: 1000, billing: { cam: 300, ins: 0, ret: 120 } },
        { ...suite("2300-7", flat(400)), sqft: 1000 },
      ],
      statementBilling: new Map([["2300-9", { cam: 310 }]]),
    }))!;
    const { getCategoryDenominator } = await import("@/lib/cam/propertyRules");
    // No stipulated share: SF ÷ the category's GLA × the budget pool.
    const n = e.tenants.find((t) => t.unitRef === "2300-9")!;
    expect(n.camAnnual).toBe(Math.round((1000 / getCategoryDenominator("2300", "cam", "T", 10000)) * 100000));
    expect(n.insAnnual).toBe(0); // no INS pool at this centre
    expect(n.method).toMatchObject({ kind: "new", assumption: "lease" });
    expect(n.note).toBe("New tenant — lease share of the 2026 budget");
    // A stipulated share + admin + RET discount, from the unit page.
    const s7 = e.tenants.find((t) => t.unitRef === "2300-7")!;
    expect(s7.camAnnual).toBe(5000 + 500);
    expect(s7.retAnnual).toBe(Math.round(2000 * 0.98));
    delete configs["2300-7"];
  });

  it("a stipulated lease share spanning two suites bills once (From The Boot, 400 + 404)", async () => {
    loadRetailRecon.mockResolvedValue({ result: { tenants: [
      { unitRef: "2300-1", name: "Old", camDue: 12000, insDue: 0, retDue: 0, occPct: 1, camDenom: 10000, insDenom: 10000, retDenom: 10000, camPoolFull: 100000, insPool: 0, retPool: 0 },
    ] } });
    const share = { cam: { stipulatedPrs: 10, adminFeePct: null }, ins: { stipulatedPrs: 0, adminFeePct: null }, ret: { stipulatedPrs: 10, adminFeePct: null } };
    configs["2300-400"] = share; configs["2300-404"] = share;
    const boot = (u: string): SuiteTenancy => ({ ...suite(u, flat(400)), tenant: "From The Boot", sqft: 1500 });
    const e = (await estimateReimbursements("2300", 2026, 0, {
      poolRatios: { cam: 1, ins: 1, ret: 1 },
      tenancy: [suite("2300-1", flat(500)), boot("2300-400"), boot("2300-404")],
    }))!;
    const a = e.tenants.find((t) => t.unitRef === "2300-400")!, b = e.tenants.find((t) => t.unitRef === "2300-404")!;
    expect(a.camAnnual + b.camAnnual).toBe(10000);
    expect(b.note).toMatch(/Billed on 2300-400 — one lease/);
    delete configs["2300-400"]; delete configs["2300-404"];
  });

  it("scales a part-year recon tenant up to a full year", async () => {
    loadRetailRecon.mockResolvedValue({ result: { tenants: [
      { unitRef: "2300-1", name: "Half", camDue: 6000, insDue: 600, retDue: 3000, occPct: 0.5 },
    ] } });
    const e = (await estimateReimbursements("2300", 2026, 0, { poolRatios: { cam: 1, ins: 1, ret: 1 }, tenancy: [suite("2300-1", flat(500))] }))!;
    expect(e.tenants[0].camAnnual).toBe(12000);
    expect(e.tenants[0].retAnnual).toBe(6000);
    expect(e.tenants[0].method).toMatchObject({ kind: "retail", reconOcc: 0.5 });
  });
});

describe("the hover's working ties to the year", () => {
  it("expense × PRS + admin = the CAM year; INS and RET = expense × PRS", async () => {
    // Recon: CAM pool $100,000, PRS 5%, admin 10% → due $5,500. INS pool
    // $20,000 → $1,000. RET pool $40,000 → $2,000.
    loadRetailRecon.mockResolvedValue({ result: { tenants: [
      { unitRef: "2300-1", name: "Acme", sqft: 5000, occPct: 1, camPrs: 5, insPrs: 5, retPrs: 5, adminFeePct: 10,
        camDenom: 100000, insDenom: 100000, retDenom: 100000, camPoolFull: 100000, camPoolEffective: 100000, insPool: 20000, retPool: 40000,
        camDue: 5500, insDue: 1000, retDue: 2000 },
    ] } });
    const e = (await estimateReimbursements("2300", 2026, 0, { poolRatios: { cam: 1.1, ins: 1.05, ret: 1 }, tenancy: [suite("2300-1", flat(500))] }))!;
    const m = e.tenants[0].method as any;
    expect(m.basis.cam).toMatchObject({ expense: 110000, gla: 100000, sf: 5000, prs: 5, share: 5500, admin: 550, year: 6050 });
    expect(m.basis.ins).toMatchObject({ expense: 21000, share: 1050, year: 1050 });
    expect(m.basis.ret).toMatchObject({ expense: 40000, share: 2000, year: 2000 });
    expect(e.tenants[0].camAnnual).toBe(m.basis.cam.year);
  });
});

describe("INS off the budget's property insurance", () => {
  it("reads the Insurance line's Property bucket, not the whole line's change", async () => {
    loadRetailRecon.mockResolvedValue({ result: { tenants: [
      { unitRef: "2300-1", name: "Grocer", sqft: 56648, occPct: 1, camPrs: 0, insPrs: 68.41, retPrs: 0, adminFeePct: 0,
        camDenom: 0, insDenom: 82809, retDenom: 0, camPoolFull: 0, camPoolEffective: 0, insPool: 11645, retPool: 0,
        camDue: 0, insDue: 7966, retDue: 0, camSchedule: [], adminExcludedLabels: [] },
    ] } });
    const e = (await estimateReimbursements("2300", 2027, 3, {
      poolRatios: { cam: 1, ins: 1.3, ret: 1 }, tenancy: [suite("2300-1", flat(500))],
      camLines: [{ label: "Insurance", mask: "6510-*", total: 81164, basisTotal: 94000,
        subLines: [{ account: "Liability", total: 68972, basisTotal: 82476 }, { account: "Property", total: 12192, basisTotal: 11524 }] }],
    }))!;
    expect(e.tenants[0].insAnnual).toBe(Math.round(12192 * 0.6841)); // 8,341 — not 11,645 × 1.03 × 1.3
    expect((e.tenants[0].method as any).basis.ins).toMatchObject({ expense: 12192, actual: 11645, projected: 11524 });
  });
});

describe("estimateReimbursements", () => {
  it("scales the latest retail recon to the budget year (CAM/INS/RET)", async () => {
    loadRetailRecon.mockResolvedValue({ result: { tenants: [
      { unitRef: "2300-1", name: "Acme", camDue: 10000, insDue: 1000, retDue: 5000 },
    ] } });
    const e = (await estimateReimbursements("2300", 2027, 3))!;   // 1.03^(2027-2025) = 1.0609
    expect(e.kind).toBe("retail");
    expect(e.reconYear).toBe(2025);       // latest available
    expect(loadRetailRecon).toHaveBeenCalledWith("2300", 2025);
    expect(e.factor).toBe(1.0609);
    expect(e.tenants[0].camAnnual).toBe(10609);
    expect(e.tenants[0].camMonthly).toBe(884); // 10609/12
    expect(e.totals.retAnnual).toBe(5305);
  });

  it("uses opex/ret for an office property and reports no INS", async () => {
    loadOfficeRecon.mockResolvedValue({ result: { tenants: [
      { unitRef: "4070-1", name: "OSSV", opexAmountDue: 8000, retAmountDue: 400 },
    ] } });
    const e = (await estimateReimbursements("4070", 2026, 0))!;   // 0% → factor 1
    expect(e.kind).toBe("office");
    expect(e.factor).toBe(1);
    expect(e.tenants[0].camAnnual).toBe(8000);
    expect(e.tenants[0].insAnnual).toBe(0);
    expect(e.totals.retAnnual).toBe(400);
  });

  it("returns null for a property with no recon fixture", async () => {
    expect(await estimateReimbursements("0000", 2027, 3)).toBeNull();
  });
});
