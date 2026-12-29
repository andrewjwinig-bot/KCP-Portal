import { describe, it, expect, vi, beforeEach } from "vitest";

// Office tenants are measured against THEIR OWN base year in the budget year
// (owner, 12/2026: "make sure you are accurately calculating the office
// tenants against their stipulated base years"), and the why names the lines
// over that base — never a catch-up to the recon year.

vi.mock("server-only", () => ({}));
vi.mock("@/lib/cam/retail/registry", () => ({ RETAIL_RECON_FIXTURES: {} }));
vi.mock("@/lib/cam/office/registry", () => ({
  OFFICE_RECON_FIXTURES: { "4070": { byYear: { 2025: { resets: {} } }, pool: { values: { "6220-8502": { 2025: 60000 }, "6370-8502": { 2025: 20000 } } } } },
}));
const loadOfficeRecon = vi.fn();
const resets = vi.fn(async () => ({}));
const snow = vi.fn(async () => ({}));
vi.mock("@/lib/cam/retail/loadResult", () => ({ loadRetailRecon: async () => null }));
vi.mock("@/lib/cam/office/loadResult", () => ({
  loadOfficeRecon: (...a: any[]) => loadOfficeRecon(...a),
  loadBaseYearResets: () => resets(), loadSnowExclusions: () => snow(),
}));
const roll = vi.fn(async (): Promise<any> => null);
vi.mock("@/lib/rentroll/current", () => ({ resolveCurrentRentroll: () => roll() }));

import { estimateReimbursements, effectiveBase } from "./reimbursementEstimate";
import { officeWhy, officeTenantWhy } from "./officeWhy";

// The building: Building Maintenance and Snow, history 2019 → 2025; RET too.
const pool = {
  retAccount: "1040-0000",
  values: {
    "6220-8502": { 2019: 40000, 2022: 50000, 2025: 60000 },
    "6370-8502": { 2019: 10000, 2022: 12000, 2025: 20000 },
    "1040-0000": { 2019: 30000, 2022: 35000, 2025: 40000 },
  },
};
const tenant = (over: Record<string, unknown> = {}) => ({
  unitRef: "4070-1", name: "Acme", sqft: 2000, proRataPct: 10, baseYear: 2019,
  opexBaseTotal: 50000, opexActualTotal: 80000, retLine: { actual: 40000, baseCost: 30000 },
  opexAmountDue: 3000, retAmountDue: 1000,
  opexLines: [
    { glAccount: "6220-8502", label: "Building Maintenance", actual: 60000, baseCost: 40000 },
    { glAccount: "6370-8502", label: "Snow Removal", actual: 20000, baseCost: 10000 },
  ],
  ...over,
});
const run = async (t: Record<string, unknown>, extra: Record<string, unknown> = {}) => {
  loadOfficeRecon.mockResolvedValue({ result: { tenants: [t] }, pool });
  const est = (await estimateReimbursements("4070", 2027, 3, {
    poolRatios: { cam: 1, ins: 1, ret: 1 },
    accountBudgets: new Map([["6220-8502", 66000], ["6370-8502", 22000]]),
    retBudgetPool: 42000,
    ...extra,
  }))!;
  return est.tenants[0];
};

beforeEach(() => { resets.mockResolvedValue({}); snow.mockResolvedValue({}); roll.mockResolvedValue(null); });

describe("the base year in the budget year", () => {
  it("a reset before the budget year moves the base whole; one inside it blends by month", () => {
    expect(effectiveBase(2019, { resetDate: "2025-07-01", newBaseYear: 2025 }, 2027)).toMatchObject({ year: 2025, parts: [{ year: 2025, weight: 1 }], reset: { date: "2025-07-01", from: 2019 } });
    expect(effectiveBase(2019, { resetDate: "2027-04-01", newBaseYear: 2027 }, 2027).parts).toEqual([{ year: 2019, weight: 0.25 }, { year: 2027, weight: 0.75 }]);
    expect(effectiveBase(2025, { resetDate: "2025-07-01", newBaseYear: 2025 }, 2027)).toEqual({ year: 2025, parts: [{ year: 2025, weight: 1 }] });
    expect(effectiveBase(2019, undefined, 2027).reset).toBeUndefined();
  });

  it("line by line against the tenant's own base: over × share", async () => {
    const t = await run(tenant());
    // (66,000 − 40,000) + (22,000 − 10,000) = 38,000 × 10% = 3,800; RET (42,000 − 30,000) × 10% = 1,200.
    expect(t.camAnnual).toBe(3800);
    expect(t.retAnnual).toBe(1200);
  });

  it("a base-year RESET since the recon measures against the NEW base — not the old one", async () => {
    resets.mockResolvedValue({ "4070-1": { resetDate: "2025-07-01", originalBaseYear: 2019, newBaseYear: 2025 } });
    const t = await run(tenant());
    // (66,000 − 60,000) + (22,000 − 20,000) = 8,000 × 10%; RET (42,000 − 40,000) × 10%.
    expect(t.camAnnual).toBe(800);
    expect(t.retAnnual).toBe(200);
    expect(t.method).toMatchObject({ kind: "office", baseYear: 2025, reset: { date: "2025-07-01", from: 2019 } });
  });

  it("what THIS year is costing: this year's lines and tax over the base in force this year", async () => {
    const basis = { accountBasis: new Map([["6220-8502", 63000], ["6370-8502", 9000]]), retBasisPool: 41000 };
    // (63,000 − 40,000) + 0 on snow under its base = 23,000 × 10%; RET (41,000 − 30,000) × 10%.
    expect((await run(tenant(), basis)).method).toMatchObject({ thisYear: { cam: 2300, ret: 1100 } });
    // Its own base year is this year: nothing over it yet.
    expect((await run(tenant({ baseYear: 2026 }), basis)).method).toMatchObject({ thisYear: { cam: 0, ret: 0 } });
    // A reset inside the BUDGET year has not moved this year's base.
    resets.mockResolvedValue({ "4070-1": { resetDate: "2027-04-01", originalBaseYear: 2019, newBaseYear: 2027 } });
    expect((await run(tenant(), basis)).method).toMatchObject({ thisYear: { cam: 2300, ret: 1100 } });
  });

  it("a base year of THIS year is measured against this year's reprojection, not $0", async () => {
    const t = await run(tenant({ baseYear: 2026 }), {
      accountBasis: new Map([["6220-8502", 63000], ["6370-8502", 21000]]), retBasisPool: 41000,
    });
    // (66,000 − 63,000) + (22,000 − 21,000) = 4,000 × 10%; RET (42,000 − 41,000) × 10%.
    expect(t.camAnnual).toBe(400);
    expect(t.retAnnual).toBe(100);
  });

  it("a grossed-up line is its budget at the BUDGET year's occupancy, not the recon year's factor", async () => {
    pool.values["6250-8502"] = { 2019: 50000, 2022: 55000, 2025: 60000 } as any;
    pool.values["6250-8502-95"] = { 2019: 80000, 2022: 90000, 2025: 98400 } as any;
    const t = tenant({ opexLines: [{ glAccount: "6250-8502-95", label: "Cleaning (95%)", actual: 98400, baseCost: 80000 }] });
    const extra = { accountBudgets: new Map([["6250-8502", 66000]]), grossUp: { budget: 1.5, thisYear: 1.6 }, accountBasis: new Map([["6250-8502", 62000]]) };
    const m = (await run(t, extra)).method as any;
    // $66,000 × 1.5 = $99,000 at 95%, $19,000 over the $80,000 base.
    expect(m.lines[0]).toMatchObject({ budget: 99000, base: 80000, over: 19000, grossedUp: true });
    // This year the same way: $62,000 × 1.6 = $99,200, $19,200 over base × 10%.
    expect(m.thisYear.cam).toBe(1920);
    expect(officeWhy(m, 2027)[1]).toBe("**Cleaning** (+$158/mo) — $80K in '19, $99K in '27 (+24%), both at 95% occupied.");
  });

  it("sweeping on its own account still counts in Parking Lot Maint.", async () => {
    const t = tenant({ opexLines: [{ glAccount: "6360-8502", label: "Parking Lot Maint.", actual: 10000, baseCost: 6000 }] });
    const m = (await run(t, { accountBudgets: new Map([["6360-8502", 8000], ["6330-8502", 3000]]) })).method as any;
    expect(m.lines[0]).toMatchObject({ budget: 11000, over: 5000, fromLine: true });
  });

  it("a tenant billed insurance on its own line keeps it — out of CAM, the total unchanged", async () => {
    const lines = [{ glAccount: "6220-8502", label: "Building Maintenance", actual: 60000, baseCost: 40000 }, { glAccount: "6510-8502", label: "Insurance", actual: 9000, baseCost: 0 }];
    const extra = { accountBudgets: new Map([["6220-8502", 66000], ["6510-8502", 8000]]) };
    roll.mockResolvedValue(null);
    const together = await run(tenant({ opexLines: lines }), extra);
    expect([together.camAnnual, together.insAnnual]).toEqual([3400, 0]);
    roll.mockResolvedValue({ properties: [{ propertyCode: "4070", units: [{ unitRef: "4070-1", occupantName: "Acme", sqft: 2000, otherMonth: 350 }] }] });
    const apart = await run(tenant({ opexLines: lines }), extra);
    expect([apart.camAnnual, apart.insAnnual]).toEqual([2600, 800]);
    expect(apart.method).toMatchObject({ insSeparate: true });
  });

  it("a base year of the budget year recovers nothing", async () => {
    const t = await run(tenant({ baseYear: 2027 }));
    expect(t.camAnnual + t.retAnnual).toBe(0);
  });

  it("snow the lease bills direct is in neither the base nor the estimate", async () => {
    snow.mockResolvedValue({ "4070-1": { effectiveMonth: 7, effectiveYear: 2025 } });
    const t = await run(tenant());
    // (66,000 − 40,000) × 10%, and none of the $22,000 of snow.
    expect(t.camAnnual).toBe(2600);
    expect((t.method as any).lines.find((l: any) => /Snow/.test(l.label))).toMatchObject({ budget: 0, base: 0, over: 0 });
    const { officeNotedLines, SNOW_DIRECT_TENANT } = await import("./officeWhy");
    expect(officeWhy(t.method as any, 2027)).toContain("**Snow** billed direct per lease, not in the estimate.");
    expect(officeNotedLines(t.method as any, 2027)).toEqual([SNOW_DIRECT_TENANT]);
    // From July of the budget year: the estimate carries the half before it.
    snow.mockResolvedValue({ "4070-1": { effectiveMonth: 7, effectiveYear: 2027 } });
    // (66,000 − 40,000) + (22,000 − 10,000) ÷ 2 = 32,000 × 10%.
    expect((await run(tenant())).camAnnual).toBe(3200);
    // A tenant with no base stop pays its share of everything but the snow it
    // is invoiced for: half of the 22,000, for the months before July.
    expect((await run(tenant({ noBaseStop: true }))).camAnnual).toBe(7700);
  });
});

describe("the why names the lines over base — no catch-up", () => {
  it("biggest line over base first, in dollars a month, with the base year", async () => {
    const t = await run(tenant(), { retBudgetPool: 43000 });
    const lines = officeWhy(t.method as any, 2027);
    expect(lines).toEqual([
      "**Base year '19** · 10% share",
      "**Building Maint.** (+$217/mo) — $40K in '19, $66K in '27 (+65%).",
      "**RET** (+$108/mo) — $30K in '19, $43K in '27 (+43%).",
      "**Snow Removal** (+$100/mo) — $10K in '19, $22K in '27 (+120%), at half the 3-yr avg.",
    ]);
    expect(lines.join(" ")).not.toMatch(/catch-up|vs '25/);
  });

  it("a reset says so first; every line under base says nothing to recover", async () => {
    resets.mockResolvedValue({ "4070-1": { resetDate: "2025-07-01", originalBaseYear: 2019, newBaseYear: 2025 } });
    const t = await run(tenant(), { accountBudgets: new Map([["6220-8502", 58000], ["6370-8502", 19000]]), retBudgetPool: 39000 });
    expect(officeWhy(t.method as any, 2027)).toEqual([
      "**Base year reset 7/25 from '19 to '25** · 10% share",
      "Every line at or under its '25 base — nothing to recover.",
    ]);
  });

  it("the tenant's PDF never carries the building's cost — only the expense and its note", async () => {
    const { officeNotedLines } = await import("./officeWhy");
    const t = await run(tenant(), { retBudgetPool: 43000 });
    const notes = { find: (l: string) => (/Building/.test(l) ? "$31,000 for the alarm panel" : null) };
    expect(officeNotedLines(t.method as any, 2027, notes)).toEqual(["**Building Maint.** (+$217/mo) — $31,000 for the alarm panel."]);
    expect(officeWhy(t.method as any, 2027, notes)[1]).toBe("**Building Maint.** (+$217/mo) — $40K in '19, $66K in '27 (+65%); $31,000 for the alarm panel.");
  });

  it("the tenant's PDF says how, and the expenses doing most of it", async () => {
    const t = await run(tenant(), { retBudgetPool: 43000 });
    expect(officeTenantWhy(t.method as any, 2027)).toBe("Your 2027 estimate is your 10% share of each expense's increase over your 2019 base year — mainly Building Maintenance and Real Estate Taxes.");
  });
});
