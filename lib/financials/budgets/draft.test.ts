import { describe, it, expect, vi } from "vitest";

const loadReprojection = vi.fn();
vi.mock("@/lib/financials/reprojections/load", () => ({ loadReprojection: (...a: any[]) => loadReprojection(...a) }));

const projectLeaseRevenue = vi.fn();
vi.mock("./leaseRevenue", () => ({ projectLeaseRevenue: (...a: any[]) => projectLeaseRevenue(...a) }));

vi.mock("./reimbursementEstimate", () => ({ estimateReimbursements: async () => null }));
vi.mock("./leasingAssumptions", () => ({ getLeasingAssumptions: async () => ({}) }));
let typedDoc: Record<string, any> = {};
vi.mock("./lineOverrideStore", () => ({ getLineOverrides: async () => typedDoc }));
// No prior budget of record, so bucketed lines keep the base-bucket rule
// (itemizing from last year's budget is tested in lineItems.test.ts).
vi.mock("./storage", () => ({ listBudgets: async () => [] }));
// Every building's fee kept as $0, so 2010's fee roll-up builds nothing (and
// no test writes into the repo's data folder).
vi.mock("./feeRollupStore", () => ({
  getFeeRows: async () => ({ get: (code: string) => ({ code, name: code, months: new Array(12).fill(0), total: 0 }) }),
  upsertFeeRow: async () => {},
}));
let t12Result: any = null;
vi.mock("@/lib/financials/t12/load", () => ({ loadT12: async () => t12Result }));
// No payroll budget unless a test sets one (payroll flow: payrollFlow.test.ts).
let payrollDoc: any = null;
vi.mock("./payrollFlowLoad", () => ({ payrollDocForBudgets: async () => (payrollDoc ? { doc: payrollDoc, seeded: false } : null) }));

const noLeases = { rentalMonthly: new Array(12).fill(0), rentalTotal: 0, inPlaceUnits: 0, expiring: [], vacant: [], hasData: false };

import { buildBudgetDraft } from "./draft";

const line = (label: string, mask: string, monthly: number) => ({
  label, mask, actual: [], budget: [], blended: new Array(12).fill(monthly), reprojTotal: monthly * 12, budgetTotal: 0, variance: null,
});
const section = (name: string, role: string, lines: any[]) => ({ name, role, lines, subtotal: {} as any });

function fakeReproj() {
  return {
    reprojection: {
      propertyCode: "1100", propertyName: "Parkwood", year: 2026, actualThroughMonth: 7,
      sections: [
        section("Revenues", "revenue", [line("Rental income", "4*", 5000)]),
        section("Non-Reimbursable Expenses", "non-reimbursable-expense", [line("Utilities", "6*", 1000)]),
        section("Debt Service", "debt-service", [line("Mortgage", "9*", 2000)]),
      ],
      rollups: {} as any, unbudgetedAccounts: [],
    },
    meta: { propertyCode: "1100", propertyName: "Parkwood", year: 2026, budgetYear: 2026 },
    notes: {},
  };
}

describe("buildBudgetDraft", () => {
  it("grows expenses by the % but carries revenue and debt flat", async () => {
    loadReprojection.mockResolvedValue(fakeReproj());
    projectLeaseRevenue.mockResolvedValue(noLeases);
    const d = (await buildBudgetDraft("1100", 2027, 3))!;
    expect(d.basisYear).toBe(2026);

    const rev = d.sections.find((s) => s.role === "revenue")!.lines[0];
    expect(rev.months.every((m) => m === 5000)).toBe(true);   // flat
    expect(rev.source).toBe("reproj-flat");

    const exp = d.sections.find((s) => s.role === "non-reimbursable-expense")!.lines[0];
    expect(exp.months.every((m) => m === 1030)).toBe(true);   // 1000 × 1.03
    expect(exp.source).toBe("reproj-growth");
    expect(exp.basisTotal).toBe(12000);

    const debt = d.sections.find((s) => s.role === "debt-service")!.lines[0];
    expect(debt.months.every((m) => m === 2000)).toBe(true);  // flat

    // Rollups: revenue 60k, opex 12.36k (grown), NOI = 47.64k. Debt is below NOI.
    expect(d.rollups.totalRevenues.total).toBe(60000);
    expect(d.rollups.totalOperatingExpenses.total).toBe(12360);
    expect(d.rollups.netOperatingIncome.total).toBe(47640);
  });

  it("replaces the rental line with the lease projection and surfaces leasing flags", async () => {
    loadReprojection.mockResolvedValue(fakeReproj());
    projectLeaseRevenue.mockResolvedValue({
      rentalMonthly: new Array(12).fill(6000), rentalTotal: 72000, inPlaceUnits: 3,
      expiring: [{ unitRef: "1100-5", tenant: "Acme", leaseTo: "6/30/2027", monthlyRent: 2000, annualRent: 24000, holdover: false }],
      vacant: [{ unitRef: "1100-9", sqft: 800 }], hasData: true,
    });
    const d = (await buildBudgetDraft("1100", 2027, 3))!;
    const rev = d.sections.find((s) => s.role === "revenue")!.lines[0];
    expect(rev.source).toBe("leases");
    expect(rev.total).toBe(72000);              // from the lease projection, not 60k reproj
    expect(d.rollups.totalRevenues.total).toBe(72000);
    expect(d.leasing?.inPlaceUnits).toBe(3);
    expect(d.leasing?.expiring).toHaveLength(1);
    expect(d.leasing?.vacant).toHaveLength(1);
  });

  it("returns null when there's no current-year reprojection to seed from", async () => {
    loadReprojection.mockResolvedValue(null);
    projectLeaseRevenue.mockResolvedValue(noLeases);
    expect(await buildBudgetDraft("9999", 2027, 3)).toBeNull();
  });

  it("drops an empty Condo Assn line from a shopping centre, but keeps one that carries money", async () => {
    const r = fakeReproj();
    (r.reprojection.sections as any[]).push(section("Reimbursements", "reimbursement", [line("Condo Assn", "4970-*", 0)]));
    loadReprojection.mockResolvedValue(r);
    projectLeaseRevenue.mockResolvedValue(noLeases);
    const d = (await buildBudgetDraft("1100", 2027, 3))!;   // 1100 is a shopping centre
    expect(d.sections.flatMap((s) => s.lines).some((l) => l.label === "Condo Assn")).toBe(false);

    const r2 = fakeReproj();
    (r2.reprojection.sections as any[]).push(section("Reimbursements", "reimbursement", [line("Condo Assn", "4970-*", 50)]));
    loadReprojection.mockResolvedValue(r2);
    const d2 = (await buildBudgetDraft("1100", 2027, 3))!;
    expect(d2.sections.flatMap((s) => s.lines).some((l) => l.label === "Condo Assn")).toBe(true);
  });

  it("0% growth carries expenses flat too", async () => {
    loadReprojection.mockResolvedValue(fakeReproj());
    projectLeaseRevenue.mockResolvedValue(noLeases);
    const d = (await buildBudgetDraft("1100", 2027, 0))!;
    const exp = d.sections.find((s) => s.role === "non-reimbursable-expense")!.lines[0];
    expect(exp.months.every((m) => m === 1000)).toBe(true);
  });

  it("keeps a multi-account line's GL sub-lines, each grown on its own months, the line their sum", async () => {
    const r = fakeReproj();
    const bm = line("Office Center/Other", "6220-8502,6220-8503", 700) as any;
    bm.accounts = [
      { account: "6220-8502", actual: [], budget: [], blended: new Array(12).fill(500) },
      { account: "6220-8503", actual: [], budget: [], blended: new Array(12).fill(200) },
    ];
    (r.reprojection.sections[1].lines as any[]).push(bm);
    (r.reprojection as any).accountNames = { "6220-8502": "Bldg Maint - CAM" };
    loadReprojection.mockResolvedValue(r);
    projectLeaseRevenue.mockResolvedValue(noLeases);
    const d = (await buildBudgetDraft("1100", 2027, 3))!;
    const l = d.sections.find((s) => s.role === "non-reimbursable-expense")!.lines.find((x) => x.label === "Office Center/Other")!;
    expect(l.subLines?.map((x) => x.account)).toEqual(["6220-8502", "6220-8503"]);
    expect(l.subLines?.[0].months[0]).toBe(515);   // 500 × 1.03
    expect(l.subLines?.[1].months[0]).toBe(206);   // 200 × 1.03
    expect(l.months[0]).toBe(721);                  // their sum
    expect(l.subLines?.[0].name).toBe("Bldg Maint - CAM");
    expect(l.subLines?.every((x) => x.typeable)).toBe(true);
  });

  it("budgets a bucketed line through its buckets — the base is the line, a typed Big Project adds once", async () => {
    const r = fakeReproj();
    const ls = line("Landscaping", "6400-*", 1000) as any;
    ls.accounts = [
      { account: "6400-8502", actual: [], budget: [], blended: new Array(12).fill(600) },
      { account: "6400-8503", actual: [], budget: [], blended: new Array(12).fill(400) },
    ];
    (r.reprojection.sections[1].lines as any[]).push(ls);
    loadReprojection.mockResolvedValue(r);
    projectLeaseRevenue.mockResolvedValue(noLeases);
    typedDoc = { "Non-Reimbursable Expenses::Landscaping#Big Projects": { months: [5000, null, null, null, null, null, null, null, null, null, null, null] } };
    try {
      const d = (await buildBudgetDraft("1100", 2027, 3))!;
      const l = d.sections.find((s) => s.role === "non-reimbursable-expense")!.lines.find((x) => x.label === "Landscaping")!;
      expect(l.subLines?.map((x) => x.account)).toEqual(["Contractual", "Recurring", "Big Projects"]);   // buckets, not accounts
      expect(l.subLines?.find((x) => x.bucket === "base")?.months[0]).toBe(1030);
      expect(l.subLines?.find((x) => x.account === "Big Projects")?.total).toBe(5000);
      expect(l.months[0]).toBe(6030);          // 1,030 + 5,000 — once, though applyTyped runs twice
      expect(l.total).toBe(1030 * 12 + 5000);
    } finally { typedDoc = {}; }
  });

  it("TI is ONLY the leasing calls' TI — $0 until one carries it, never last year grown", async () => {
    const r = fakeReproj();
    (r.reprojection.sections as any[]).splice(2, 0, section("Capital", "capital", [line("Tenant improvements", "1440-0000", 5000)]));
    loadReprojection.mockResolvedValue(r);
    const leases = { rentalMonthly: new Array(12).fill(6000), rentalTotal: 72000, inPlaceUnits: 3, expiring: [], vacant: [], hasData: true };
    projectLeaseRevenue.mockResolvedValue({ ...leases, tiMonthly: new Array(12).fill(0) });
    let ti = (await buildBudgetDraft("1100", 2027, 3))!.sections.find((s) => s.role === "capital")!.lines[0];
    expect(ti.total).toBe(0);                  // not 5,000 × 12 × 1.03
    expect(ti.source).toBe("leases");
    const keyed = new Array(12).fill(0); keyed[5] = 24000;   // a lease-up's TI in June
    projectLeaseRevenue.mockResolvedValue({ ...leases, tiMonthly: keyed });
    ti = (await buildBudgetDraft("1100", 2027, 3))!.sections.find((s) => s.role === "capital")!.lines[0];
    expect(ti.months[5]).toBe(24000);
    expect(ti.total).toBe(24000);
  });

  it("keeps capital BELOW NOI — it is not an operating expense", async () => {
    const r = fakeReproj();
    (r.reprojection.sections as any[]).splice(2, 0, section("Capital", "capital", [line("Tenant improvements", "1440-0000", 5000)]));
    loadReprojection.mockResolvedValue(r);
    projectLeaseRevenue.mockResolvedValue(noLeases);
    const d = (await buildBudgetDraft("1100", 2027, 3))!;
    expect(d.rollups.totalOperatingExpenses.total).toBe(12360);   // utilities only
    expect(d.rollups.netOperatingIncome.total).toBe(47640);       // untouched by capital
  });
});

import { tieRecoveries } from "./draft";

describe("tieRecoveries", () => {
  const sec = (lines: any[]) => [{ name: "Reimbursements", role: "reimbursement", lines, subtotal: [], total: 0 }] as any;
  const l = (label: string, mask: string, months: number[]) => ({ label, mask, months, total: months.reduce((a, b) => a + b, 0), basisTotal: 0, source: "cam-estimate" });
  const est = { kind: "retail" as const, monthly: { cam: new Array(12).fill(100), ins: new Array(12).fill(10), ret: new Array(12).fill(50) } };

  it("ties a category split across two lines, month by month", () => {
    const t = tieRecoveries(est, sec([
      l("Common Area Maintenance", "4910-0000", new Array(12).fill(60)),
      l("CAM - Other", "4910-8501", new Array(12).fill(40)),
      l("Insurance", "4930-0000", new Array(12).fill(10)),
      l("Real Estate Taxes", "4920-0000", new Array(12).fill(50)),
    ]));
    expect(t.map((x) => x.ties)).toEqual([true, true, true]);
    expect(t[0].lines).toHaveLength(2);
  });

  it("flags a category with money and no line to land on", () => {
    const t = tieRecoveries(est, sec([
      l("Common Area Maintenance", "4910-0000", new Array(12).fill(100)),
      l("Real Estate Taxes", "4920-0000", new Array(12).fill(50)),
    ]));
    const ins = t.find((x) => x.basis === "ins")!;
    expect(ins.ties).toBe(false);
    expect(ins.lines).toHaveLength(0);
    expect(ins.estimateTotal).toBe(120);
  });
});

import { combineTenantRevenue } from "./draft";

describe("combineTenantRevenue", () => {
  const f = (n: number) => new Array(12).fill(n);
  const rr = (unitRef: string, tenant: string, rent: number, status: any = "contracted") => ({ unitRef, tenant, sqft: 1000, months: f(rent), assumed: new Array(12).fill(false), status });
  const t = (unitRef: string, cam: number) => ({ unitRef, name: "x", cam: f(cam), ins: f(0), ret: f(0), assumed: new Array(12).fill(false), monthsActive: 12, camAnnual: 0, insAnnual: 0, retAnnual: 0, camMonthly: 0, insMonthly: 0, retMonthly: 0 });

  it("keeps every rent suite (vacancies too), in order, with its recoveries beside it", () => {
    const rows = combineTenantRevenue(
      [rr("A-1", "Acme", 1000), rr("A-2", "", 0, "vacant"), rr("A-3", "Gross Co", 800)],
      { tenants: [t("A-1-CU", 200)] } as any,
    );
    expect(rows.map((r) => r.unitRef)).toEqual(["A-1", "A-2", "A-3"]);
    expect(rows[0].cam[0]).toBe(200);
    expect(rows[1].rent[0] + rows[1].cam[0]).toBe(0);
    expect(rows[2].cam[0]).toBe(0);
  });

  it("appends a recovery with no rent-side suite rather than dropping it", () => {
    const rows = combineTenantRevenue([rr("A-1", "Acme", 1000)], { tenants: [t("Z-9", 50)] } as any);
    expect(rows).toHaveLength(2);
    expect(rows[1]).toMatchObject({ unitRef: "Z-9", recoveryOnly: true });
  });
});

describe("2010's payroll comes from the LIK Payroll Budget", () => {
  it("LIK Management Clearing (8000-*) carries everyone allocated to LIK", async () => {
    const { seedPayrollBudget, allocatePayroll } = await import("./payrollBudget");
    payrollDoc = seedPayrollBudget(2027);
    const lik = allocatePayroll(payrollDoc).misc.find((m) => m.code === "2010")!.annual;
    const r = fakeReproj();
    r.reprojection.propertyCode = "2010"; r.meta.propertyCode = "2010";
    r.reprojection.sections = [
      section("Revenues", "revenue", [line("Management Fees", "4510-*", 60000)]),
      section("Reimbursable Expenses", "reimbursable-expense", [line("LIK Management Clearing", "8000-*", 100)]),
    ] as any;
    loadReprojection.mockResolvedValue(r);
    projectLeaseRevenue.mockResolvedValue(noLeases);
    const d = (await buildBudgetDraft("2010", 2027, 3))!;
    const l = d.sections.find((s) => s.role === "reimbursable-expense")!.lines[0];
    expect(l.source).toBe("pool");
    expect(Math.abs(l.total - lik)).toBeLessThan(1);
    expect(l.pool?.[0]).toMatchObject({ gl: "8000-9900", payrollBudget: true });
    payrollDoc = null;
  });
  it("Drew's auto allowance is its own row under Salaries & Benefits, inside 8000-9900", async () => {
    const { seedPayrollBudget, allocatePayroll, withAutoAllowances } = await import("./payrollBudget");
    payrollDoc = withAutoAllowances(seedPayrollBudget(2027));
    const lik = allocatePayroll(payrollDoc).misc.find((m) => m.code === "2010")!.annual;
    const r = fakeReproj();
    r.reprojection.propertyCode = "2010"; r.meta.propertyCode = "2010";
    r.reprojection.sections = [section("Expenses", "non-reimbursable-expense", [line("Salaries & Benefits", "8000-*", 100)])] as any;
    loadReprojection.mockResolvedValue(r);
    projectLeaseRevenue.mockResolvedValue(noLeases);
    const d = (await buildBudgetDraft("2010", 2027, 3))!;
    const l = d.sections[0].lines[0];
    expect(Math.abs(l.total - lik)).toBeLessThan(2);
    const auto = l.subLines?.find((x) => x.account === "Auto Allowance");
    expect(auto).toMatchObject({ partOf: "8000-9900", typeable: false });
    // Drew is 25% LIK Operating: a quarter of $7,200 + its taxes.
    expect(auto!.total).toBeCloseTo(0.25 * 7200 * 1.0765, -1);
    expect(l.subLines!.reduce((s, x) => s + x.total, 0)).toBeCloseTo(l.total, -1);
    payrollDoc = null;
  });
});

describe("2010 grows off the last twelve months of actuals", () => {
  it("each budget month takes the same calendar month of the trailing year, +3%", async () => {
    const r = fakeReproj();
    r.reprojection.propertyCode = "2010"; r.meta.propertyCode = "2010"; r.reprojection.actualThroughMonth = 8;
    r.reprojection.sections = [section("Non-Reimbursable Expenses", "non-reimbursable-expense", [line("Office Rental", "8110-*", 100)])] as any;
    // The trailing year Sep 25 – Aug 26: last fall at 500, this year at 400.
    const months = [500, 500, 500, 500, 400, 400, 400, 400, 400, 400, 400, 400];
    t12Result = {
      reprojection: { sections: [section("Non-Reimbursable Expenses", "non-reimbursable-expense", [{ ...line("Office Rental", "8110-*", 0), blended: months }])] },
      labels: ["Sep 25", "Oct 25", "Nov 25", "Dec 25", "Jan 26", "Feb 26", "Mar 26", "Apr 26", "May 26", "Jun 26", "Jul 26", "Aug 26"],
      missing: [], span: "Sep 25 – Aug 26",
    };
    loadReprojection.mockResolvedValue(r);
    projectLeaseRevenue.mockResolvedValue(noLeases);
    const d = (await buildBudgetDraft("2010", 2027, 3))!;
    const l = d.sections[0].lines[0];
    expect(l.months).toEqual([412, 412, 412, 412, 412, 412, 412, 412, 515, 515, 515, 515]);
    expect(l.basisTotal).toBe(1200);       // the 26 Reproj column is still the reprojection
    expect(d.growthBasis).toEqual({ kind: "t12", span: "Sep 25 – Aug 26" });
    t12Result = null;
  });
});

describe("2010's Office Rental is its own lease at Building 8", () => {
  it("reads suite 4080-400 off Building 8's rent, locked — not grown", async () => {
    const r = fakeReproj();
    r.reprojection.propertyCode = "2010"; r.meta.propertyCode = "2010";
    r.reprojection.sections = [section("Expenses", "non-reimbursable-expense", [line("Office Rental", "8110-*", 6424)])] as any;
    loadReprojection.mockResolvedValue(r);
    const rent = [5924, 5924, 5924, 5924, 5924, 5924, 5924, 5924, 6102, 6102, 6102, 6102];
    projectLeaseRevenue.mockImplementation(async (codes: string[]) => codes[0] === "4080"
      ? { ...noLeases, hasData: true, rows: [{ unitRef: "4080-400", tenant: "LIK Management", sqft: 4000, months: rent, assumed: rent.map(() => false), status: "contracted" }] }
      : noLeases);
    const d = (await buildBudgetDraft("2010", 2027, 3))!;
    const l = d.sections[0].lines[0];
    expect(l.source).toBe("office-lease");
    expect(l.months).toEqual(rent.map((v, i) => v + 500 + (i === 4 ? 7800 : 0)));   // base rent + electric + the May bump
    expect(l.subLines?.map((x) => [x.account, x.typeable])).toEqual([["Base Rent · 4080-400", false], ["May Rent Adjustment", true], ["Electric", true]]);
    expect(l.subLines?.[0].months).toEqual(rent);
    expect(l.officeLease).toMatchObject({ unitRef: "4080-400", sqft: 4000 });
    projectLeaseRevenue.mockReset();
  });
});

describe("2010's Rent Reimbursement is the shared office, monthly", () => {
  it("602 SF of the office's Office Rental, every month — not a December lump", async () => {
    const r = fakeReproj();
    r.reprojection.propertyCode = "2010"; r.meta.propertyCode = "2010";
    r.reprojection.sections = [
      section("Revenues", "revenue", [line("Rent Reimbursement", "4230-8501", 9500)]),
      section("Expenses", "non-reimbursable-expense", [line("Office Rental", "8110-*", 6424)]),
    ] as any;
    loadReprojection.mockResolvedValue(r);
    const rent = new Array(12).fill(5924);
    projectLeaseRevenue.mockImplementation(async (codes: string[]) => codes[0] === "4080"
      ? { ...noLeases, hasData: true, rows: [{ unitRef: "4080-400", tenant: "LIK Management", sqft: 4000, months: rent, assumed: rent.map(() => false), status: "contracted" }] }
      : noLeases);
    const d = (await buildBudgetDraft("2010", 2027, 3))!;
    const rr = d.sections.find((x) => x.role === "revenue")!.lines.find((x) => x.label === "Rent Reimbursement")!;
    const office = d.sections.find((x) => x.role !== "revenue")!.lines.find((x) => x.label === "Office Rental")!;
    expect(rr.months).toEqual(office.months.map((v) => Math.round(v * 602 / 4000)));
    expect(rr.months[0]).toBe(Math.round(6424 * 602 / 4000));
    expect(rr.source).toBe("office-lease");
    expect(rr.sharedOffice).toEqual({ sharedSqft: 602, officeSqft: 4000 });
    projectLeaseRevenue.mockReset();
  });
});

describe("2010's Business Taxes are its four filings", () => {
  it("E-collect + NJ Revenue in April, PA State in August, NJ Taxation in December — each typeable", async () => {
    const r = fakeReproj();
    r.reprojection.propertyCode = "2010"; r.meta.propertyCode = "2010";
    r.reprojection.sections = [section("Expenses", "non-reimbursable-expense", [line("Business Taxes", "8210-*", 200)])] as any;
    loadReprojection.mockResolvedValue(r);
    projectLeaseRevenue.mockResolvedValue(noLeases);
    const d = (await buildBudgetDraft("2010", 2027, 3))!;
    const l = d.sections[0].lines[0];
    expect(l.source).toBe("schedule");
    expect(l.subLines?.map((x) => [x.account, x.total, x.typeable])).toEqual([
      ["E-collect", 1600, true], ["N.J. Div of Revenue", 500, true], ["PA Dept of State", 50, true], ["NJ Div of Taxation", 100, true],
    ]);
    expect(l.months[3]).toBe(2100);
    expect(l.months[7]).toBe(50);
    expect(l.months[11]).toBe(100);
    expect(l.total).toBe(2250);
  });
});

describe("2010's Legal & Accounting carries Rockwood Wealth Management", () => {
  it("$5,000 a quarter (Jan / Apr / Jul / Oct) as its own typeable row, added to the line", async () => {
    const r = fakeReproj();
    r.reprojection.propertyCode = "2010"; r.meta.propertyCode = "2010";
    r.reprojection.sections = [section("Expenses", "non-reimbursable-expense", [line("Legal & Accounting", "8310-*", 100)])] as any;
    loadReprojection.mockResolvedValue(r);
    projectLeaseRevenue.mockResolvedValue(noLeases);
    const d = (await buildBudgetDraft("2010", 2027, 3))!;
    const l = d.sections[0].lines[0];
    const rw = l.subLines!.find((x) => x.account === "Rockwood Wealth Management")!;
    expect(rw.months).toEqual([5000, 0, 0, 5000, 0, 0, 5000, 0, 0, 5000, 0, 0]);
    expect(rw.typeable).toBe(true);
    const rest = l.subLines!.filter((x) => x !== rw).reduce((a, x) => a + x.total, 0);
    expect(l.total).toBe(rest + 20_000);
  });
});

describe("2010 budgets no capital and no debt", () => {
  it("drops the Capital section from 2010's draft", async () => {
    const r = fakeReproj();
    r.reprojection.propertyCode = "2010"; r.meta.propertyCode = "2010";
    r.reprojection.sections = [
      section("Expenses", "non-reimbursable-expense", [line("Bank Fees", "8190-*", 100)]),
      section("Capital", "capital", [line("Capital Improvements", "1400-*", 500)]),
      section("Debt Service", "debt-service", [line("Interest", "9210-*", 300)]),
    ] as any;
    (r.reprojection.sections[0] as any).lines.push(line("Interest Expense", "9210-0000", 40));
    loadReprojection.mockResolvedValue(r);
    projectLeaseRevenue.mockResolvedValue(noLeases);
    const d = (await buildBudgetDraft("2010", 2027, 3))!;
    expect(d.sections.map((s) => s.role)).toEqual(["non-reimbursable-expense"]);
    expect(d.sections[0].lines.map((l) => l.label)).toEqual(["Bank Fees"]);
  });
});

describe("water & sewer off the GL", () => {
  it("is the last twelve months of bills by month, +3%, account by account", async () => {
    const { applyWaterT12 } = await import("./draft");
    const bills = [0, 0, 900, 0, 0, 1200, 0, 0, 1500, 0, 0, 1000];
    const sections: any[] = [{ name: "Reimbursable Expenses", role: "reimbursable-expense", lines: [
      { label: "Water & Sewer", mask: "6130-*", months: new Array(12).fill(400), total: 4800,
        subLines: [{ account: "6130-8502", months: new Array(12).fill(400), total: 4800, basisTotal: 4600, typeable: true }] },
    ] }];
    const t12: any = {
      lines: new Map([["Reimbursable Expenses::Water & Sewer", bills]]),
      accounts: new Map([["Reimbursable Expenses::Water & Sewer", new Map([["6130-8502", bills]])]]),
      covered: new Array(12).fill(true), span: "Dec 25 – Nov 26",
    };
    applyWaterT12(sections, t12, 1.03);
    const l = sections[0].lines[0];
    expect(l.months[2]).toBe(927);
    expect(l.months[0]).toBe(0);
    expect(l.total).toBe(Math.round(4600 * 1.03));
    expect(l.glPriced).toMatch(/Last 12 months of GL water bills/);
    expect(sections[0].total).toBe(l.total);
  });

  it("leaves the line alone when the GL is missing a month", async () => {
    const { applyWaterT12 } = await import("./draft");
    const sections: any[] = [{ name: "X", role: "reimbursable-expense", lines: [{ label: "Water & Sewer", months: new Array(12).fill(400), total: 4800 }] }];
    const covered = new Array(12).fill(true); covered[11] = false;
    applyWaterT12(sections, { lines: new Map([["X::Water & Sewer", new Array(12).fill(500)]]), accounts: new Map(), covered, span: "" } as any, 1.03);
    expect(sections[0].lines[0].total).toBe(4800);
  });
});

describe("the old Office Rent line", () => {
  it("is removed, its 2026 figure moved onto Other G&A", async () => {
    const { applySharedOfficeBudget } = await import("./draft");
    const sections: any[] = [{ name: "Non-Reimbursable Expenses", role: "non-reimbursable-expense", lines: [
      { label: "Office Rent", mask: "8110-8501", months: new Array(12).fill(31), total: 377, basisTotal: 377, source: "reproj-growth" },
      { label: "Other G&A", mask: "8990-8501", months: new Array(12).fill(0), total: 0, source: "reproj-growth" },
    ] }];
    applySharedOfficeBudget(sections, "4050", { rental: new Array(12).fill(13000), officeSqft: 4900, billedRental: new Array(12).fill(0) }, 1.03, 11);
    expect(sections[0].lines.map((l: any) => l.label)).toEqual(["Other G&A"]);
    const ga = sections[0].lines[0];
    expect(ga.total).toBeGreaterThan(0);
    expect(ga.basisTotal).toBe(377);   // the old line's 2026 figure moves here
  });
});

describe("capital is typed, never grown", () => {
  it("starts Capital Improvements and Extraordinary Expense at $0", async () => {
    const r = fakeReproj();
    r.reprojection.sections.push(section("Capital", "capital", [
      line("Capital Improvements", "1430-0000", 4000), line("Tenant improvements", "1440-0000", 2000), line("Extraordinary Expense", "6990-8599", 500),
    ]));
    loadReprojection.mockResolvedValue(r);
    projectLeaseRevenue.mockResolvedValue(noLeases);
    const d = (await buildBudgetDraft("1100", 2027, 3))!;
    const cap = d.sections.find((s) => s.role === "capital")!;
    const by = (label: string) => cap.lines.find((l) => l.label === label)!;
    expect(by("Capital Improvements").total).toBe(0);
    expect(by("Capital Improvements").source).toBe("manual");
    expect(by("Extraordinary Expense").total).toBe(0);
    expect(by("Tenant improvements").source).not.toBe("manual");   // the deals' own rule
  });
});

describe("a real estate tax line compares with the year's tax bills", () => {
  it("lays 4080's 2026 bills on its RET line, not the GL", async () => {
    const { withPriorTaxBills } = await import("./draft");
    const sections: any[] = [{ name: "Reimbursable Expenses", role: "reimbursable-expense", lines: [
      { label: "Real Estate Taxes", months: new Array(12).fill(0), total: 150162, basisTotal: 46000, inputKind: "ret" },
      { label: "Insurance", months: new Array(12).fill(0), total: 65522, basisTotal: 18260, inputKind: "insurance" },
    ] }];
    withPriorTaxBills(sections, "4080", 2026);
    const ret = sections[0].lines[0];
    expect(ret.priorBills).toBeGreaterThan(150162);          // 2026 values were higher
    expect(150162 / ret.priorBills - 1).toBeLessThan(0);    // so 2027 reads DOWN, not +225%
    expect(sections[0].lines[1].priorBills).toBeUndefined();
  });
  it("leaves a property the bill calendar doesn't know alone", async () => {
    const { withPriorTaxBills } = await import("./draft");
    const sections: any[] = [{ name: "X", role: "reimbursable-expense", lines: [{ label: "Real Estate Taxes", months: [], total: 100, inputKind: "ret" }] }];
    withPriorTaxBills(sections, "ZZZZ", 2026);
    expect(sections[0].lines[0].priorBills).toBeUndefined();
  });
});

describe("a vendor posted to the wrong line (Wrightstown → Parking Lot Cleaning)", () => {
  it("prices cleaning from its bills and takes them off maintenance", async () => {
    const { applyVendorMoves } = await import("./draft");
    const { ymOf } = await import("./glContractPricing");
    const z = () => new Array(12).fill(0);
    const maint = { label: "Parking Lot Maintenance", months: new Array(12).fill(1000), total: 12000, glAccounts: ["6360-8502"], source: "reproj-growth" };
    const clean = { label: "Parking Lot Cleaning", months: new Array(12).fill(100), total: 1200, glAccounts: ["6340-8502"], source: "reproj-growth" };
    const sections: any[] = [{ name: "Reimbursable Expenses", role: "reimbursable-expense", lines: [maint, clean], subtotal: z(), total: 0 }];
    // Wrightstown $600 every month on the MAINTENANCE account, Dec 25 – Nov 26.
    const bills = Array.from({ length: 12 }, (_, i) => ({ ym: ymOf(2025, 12) + i, vendor: "Wrightstown General Contractor", amount: 600 }));
    const data = { throughYm: ymOf(2026, 11), billsFor: (a: Iterable<string>) => [...a].includes("6360-8502") ? bills : [] };
    const filtered = applyVendorMoves(sections, data)!;
    expect(clean.months.every((m: number) => m === 600)).toBe(true);    // the contract, held flat
    expect((clean as any).glPriced).toMatch(/Wrightstown/);
    expect(maint.months[0]).toBe(1000 - 618);                            // its 600 × 1.03 off
    expect(filtered.billsFor(["6360-8502"])).toHaveLength(0);             // maintenance never prices it
  });
  it("does nothing once the bills are reclassed", async () => {
    const { applyVendorMoves } = await import("./draft");
    const maint = { label: "Parking Lot Maintenance", months: new Array(12).fill(1000), total: 12000, glAccounts: ["6360-8502"] };
    const sections: any[] = [{ name: "R", role: "reimbursable-expense", lines: [maint, { label: "Parking Lot Cleaning", months: [], total: 0, glAccounts: ["6340-8502"] }] }];
    const data = { throughYm: 24323, billsFor: () => [] as any[] };
    expect(applyVendorMoves(sections, data)).toBe(data);
    expect(maint.total).toBe(12000);
  });
});

describe("a GL-priced line drops months typed before the GL pricing", () => {
  it("ignores a stand-in typed earlier, keeps one typed after", async () => {
    const { typedLine, GL_LINES_PRICED_SINCE } = await import("./draft");
    const sec: any = { name: "Reimbursable Expenses", role: "reimbursable-expense", lines: [] };
    const l: any = { label: "Parking Lot Cleaning", months: new Array(12).fill(600), total: 7200, glPriced: "From the GL: Wrightstown", source: "reproj-growth" };
    const key = "Reimbursable Expenses::Parking Lot Cleaning";
    const old = typedLine(sec, l, { [key]: { months: new Array(12).fill(100), at: "2026-12-01T00:00:00Z" } } as any);
    expect(old.months[0]).toBe(600);
    const later = new Date(Date.parse(GL_LINES_PRICED_SINCE) + 60000).toISOString();
    const kept = typedLine(sec, l, { [key]: { months: new Array(12).fill(100), at: later } } as any);
    expect(kept.months[0]).toBe(100);
  });
});

describe("Sharp's is the landscaping contract wherever it posts", () => {
  it("is found on any account of the property", async () => {
    const { KNOWN_CONTRACTS } = await import("./draft");
    const k = KNOWN_CONTRACTS.find((x) => x.line.test("Landscaping"))!;
    expect(k.vendor.test("SHARP'S LANDSCAPING, INC.")).toBe(true);
    expect(k.vendor.test("Sharps Landscaping")).toBe(true);
    expect(k.vendor.test("Sharpe Electric")).toBe(false);
  });
});

import { contractVendors, NOT_A_CONTRACTOR } from "./draft";
describe("a law firm is never a maintenance contract", () => {
  it("leaves Blank Rome LLP out of Building Maintenance's vendors", () => {
    const bills = [] as { ym: number; vendor: string; amount: number }[];
    for (let m = 0; m < 12; m++) {
      bills.push({ ym: 2026 * 12 + m - 3, vendor: "Blank Rome LLP", amount: 1200 });
      bills.push({ ym: 2026 * 12 + m - 3, vendor: "Kastle Systems", amount: 450 });
    }
    const sections = [{ name: "Reimbursable Expenses", role: "reimbursable-expense", lines: [
      { label: "Building Maintenance", glAccounts: ["6220-8502"], months: Array(12).fill(0) },
    ] }] as never;
    const data = { billsFor: () => bills, throughYm: 2026 * 12 + 8 };
    const v = [...contractVendors(sections, data).values()].flat().map((x) => x.vendor);
    expect(v.some((n) => /kastle/i.test(n))).toBe(true);
    expect(v.some((n) => /blank rome/i.test(n))).toBe(false);
  });
  it("names the professional firms, not the trades", () => {
    for (const n of ["Blank Rome LLP", "EisnerAmper LLP", "Smith Law Offices", "Jones CPA", "Liberty Bank"]) expect(NOT_A_CONTRACTOR.test(n)).toBe(true);
    for (const n of ["Kastle Systems", "Sharp's Landscaping, Inc.", "Orkin", "Otis Elevator", "Wrightstown General Contractor", "Cintas Corporation"]) expect(NOT_A_CONTRACTOR.test(n)).toBe(false);
  });
});
