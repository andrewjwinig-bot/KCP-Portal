// The 12/2026 budget audit's recovery findings, pinned (synthetic figures):
// a back-out WINDOW stops a non-recon tenant's recoveries, a new office lease
// is priced from its lease's terms (not "$0, base year 2027"), and a 7010
// office suite not on the office recon recovers from the OFFICE pot.
import { describe, it, expect, vi } from "vitest";

vi.mock("@/lib/cam/retail/registry", () => ({ RETAIL_RECON_FIXTURES: {
  "2300": { byYear: { 2025: {} } },
  "7010": { byYear: { 2025: {} }, mixedOfficeCode: "7010O", gla: 70000 },
  "7010O": { byYear: { 2025: {} }, gla: 12000 },
} }));
vi.mock("@/lib/cam/office/registry", () => ({ OFFICE_RECON_FIXTURES: {
  "4080": { byYear: { 2025: {} }, pool: { values: { "6120-8502": { "2025": 100000 } } } },
} }));

const loadRetailRecon = vi.fn();
const loadOfficeRecon = vi.fn();
vi.mock("@/lib/cam/retail/loadResult", () => ({ loadRetailRecon: (...a: any[]) => loadRetailRecon(...a) }));
vi.mock("@/lib/cam/office/loadResult", () => ({ loadOfficeRecon: (...a: any[]) => loadOfficeRecon(...a), loadBaseYearResets: async () => ({}), loadSnowExclusions: async () => ({}) }));
vi.mock("@/lib/rentroll/current", () => ({ resolveCurrentRentroll: async () => null }));
const unitConfigs: Record<string, any> = {};
vi.mock("@/lib/cam/office/unitConfig", () => ({ getUnitConfig: async (u: string) => unitConfigs[u] ?? {} }));

const configs: Record<string, Partial<import("@/lib/cam/config").CamConfig>> = {};
vi.mock("@/lib/cam/configStorage", async () => {
  const { emptyCamConfig } = await import("@/lib/cam/config");
  return { getOrEmptyCamConfig: async (u: string) => ({ ...emptyCamConfig(u), ...(configs[u] ?? {}) }) };
});

import { estimateReimbursements, type SuiteTenancy } from "./reimbursementEstimate";

const suite = (unitRef: string, months: number[], over: Partial<SuiteTenancy> = {}): SuiteTenancy =>
  ({ unitRef, tenant: "T", sqft: 1000, months, status: "contracted", assumed: months.map(() => false), ...over });
const flat = (n: number) => new Array(12).fill(n);

describe("recoveries — the 12/2026 audit", () => {
  it("a tenant on no recon, BACKED OUT Jun–Aug, pays no recoveries Jun–Aug", async () => {
    loadRetailRecon.mockResolvedValue({ result: { tenants: [
      { unitRef: "2300-1", name: "Old", camDue: 12000, insDue: 0, retDue: 0, occPct: 1, camDenom: 10000, insDenom: 10000, retDenom: 10000, camPoolFull: 120000, insPool: 0, retPool: 0 },
    ] } });
    configs["2300-7"] = { cam: { stipulatedPrs: 10, adminFeePct: null }, ins: { stipulatedPrs: 0, adminFeePct: null }, ret: { stipulatedPrs: 0, adminFeePct: null } } as any;
    const rent = flat(400).map((v, i) => (i >= 5 && i <= 7 ? 0 : v));
    const e = (await estimateReimbursements("2300", 2026, 0, {
      poolRatios: { cam: 1, ins: 1, ret: 1 },
      tenancy: [suite("2300-1", flat(500)), suite("2300-7", rent)],
      assumptions: { "2300-7": { unitRef: "2300-7", kind: "stop", startMonth: 6, endMonth: 8 } as any },
    }))!;
    const t = e.tenants.find((x) => x.unitRef === "2300-7")!;
    expect(t.cam.slice(5, 8)).toEqual([0, 0, 0]);
    expect(t.cam[4]).toBeGreaterThan(0);
    expect(t.cam[8]).toBeGreaterThan(0);
  });

  it("a NEW office lease with a 2026 base year (CIMPLIFI 4080-221) owes 2027 over 2026 at its lease share", async () => {
    loadOfficeRecon.mockResolvedValue({ result: { tenants: [
      { unitRef: "4080-1", name: "Old", isVacant: false, grossUp: true, proRataPct: 10, baseYear: 2020, opexActualTotal: 100000, opexBaseTotal: 80000, opexAmountDue: 2000, retAmountDue: 0,
        opexLines: [{ label: "Electric", glAccount: "6120-8502", actual: 100000, baseCost: 80000 }], retLine: { actual: 50000, baseCost: 50000 } },
    ] }, pool: { values: { "6120-8502": { "2025": 100000 } }, retAccount: "6410-8502" } });
    const e = (await estimateReimbursements("4080", 2027, 0, {
      poolRatios: { cam: 1.1, ins: 1, ret: 1 },
      accountBudgets: new Map([["6120-8502", 110000]]),
      accountBasis: new Map([["6120-8502", 105000]]),
      retBudgetPool: 50000, retBasisPool: 50000,
      tenancy: [suite("4080-1", flat(500)), suite("4080-221", flat(900), { tenant: "CIMPLIFI" })],
    } as any))!;
    const t = e.tenants.find((x) => x.unitRef === "4080-221")!;
    // (2027 budget 110,000 − 2026 base 105,000) × 2.84% = 142
    expect(t.camAnnual).toBeCloseTo(142, 0);
    expect(t.method?.kind).toBe("office");
    expect((t.method as any).newLease).toBeTruthy();
    expect((t.method as any).baseYear).toBe(2026);
  });

  it("at 7010 an office suite NOT on the office recon recovers from the office pot", async () => {
    loadRetailRecon.mockImplementation(async (code: string) => code === "7010O"
      ? { result: { tenants: [{ unitRef: "7010-203", name: "Med", camDue: 18000, insDue: 180, retDue: 4300, occPct: 1, camDenom: 12000, insDenom: 12000, retDenom: 12000, camPoolFull: 100000, insPool: 1500, retPool: 24000, sqft: 2157, camPrs: 18, insPrs: 18, retPrs: 18 }] } }
      : { result: { tenants: [{ unitRef: "7010-12301", name: "Retail A", camDue: 30000, insDue: 1000, retDue: 20000, occPct: 1, camDenom: 70000, insDenom: 70000, retDenom: 70000, camPoolFull: 400000, insPool: 10000, retPool: 200000, sqft: 5000, camPrs: 7, insPrs: 7, retPrs: 7 }] } });
    const e = (await estimateReimbursements("7010", 2027, 0, {
      poolRatios: { cam: 1, ins: 1, ret: 1 }, officePoolRatios: { cam: 1, ins: 1, ret: 1 },
      tenancy: [suite("7010-12301", flat(5000)), suite("7010-203", flat(3000)), suite("7010-206", flat(1500), { tenant: "New Office Co", sqft: 1200 })],
    }))!;
    const t = e.tenants.filter((x) => x.unitRef === "7010-206");
    expect(t).toHaveLength(1);
    expect(t[0].portion).toBe("office");
    // Parkwood's office suites are usually GROSS: nothing unless the unit page sets a share
    expect(t[0].camAnnual).toBe(0);
    expect(t[0].retAnnual).toBe(0);
    // …and with a share on its unit page, it pays from the OFFICE pot
    configs["7010-206"] = { cam: { stipulatedPrs: 10, adminFeePct: null }, ins: { stipulatedPrs: 10, adminFeePct: null }, ret: { stipulatedPrs: 10, adminFeePct: null } } as any;
    const e2 = (await estimateReimbursements("7010", 2027, 0, {
      poolRatios: { cam: 1, ins: 1, ret: 1 }, officePoolRatios: { cam: 1, ins: 1, ret: 1 },
      tenancy: [suite("7010-12301", flat(5000)), suite("7010-203", flat(3000)), suite("7010-206", flat(1500), { tenant: "New Office Co", sqft: 1200 })],
    }))!;
    const t2 = e2.tenants.find((x) => x.unitRef === "7010-206")!;
    expect(t2.portion).toBe("office");
    expect(t2.camAnnual).toBeCloseTo(10000, -1); // 10% × the 100,000 office pool
  });

  it("a NEW office lease's share on its UNIT PAGE wins over the lease file", async () => {
    unitConfigs["4080-221"] = { proRataPct: 5 };
    const e = (await estimateReimbursements("4080", 2027, 0, {
      poolRatios: { cam: 1.1, ins: 1, ret: 1 },
      accountBudgets: new Map([["6120-8502", 110000]]),
      accountBasis: new Map([["6120-8502", 105000]]),
      retBudgetPool: 50000, retBasisPool: 50000,
      tenancy: [suite("4080-1", flat(500)), suite("4080-221", flat(900), { tenant: "CIMPLIFI" })],
    } as any))!;
    expect(e.tenants.find((x) => x.unitRef === "4080-221")!.camAnnual).toBeCloseTo(250, 0); // 5,000 × 5%
    delete unitConfigs["4080-221"];
  });
});
