import { describe, it, expect } from "vitest";
import { propertyReport, bookReport, lineBasis } from "./budgetReport";
import { budgetReportPdf } from "./budgetReportPdf";
import type { BudgetDraft } from "./draft";

const m = (n: number) => new Array(12).fill(n / 12);
const line = (label: string, total: number, basisTotal: number, extra: Record<string, unknown> = {}) =>
  ({ label, months: m(total), total, basisTotal, source: "reproj-growth", ...extra });
const sec = (name: string, role: string, lines: ReturnType<typeof line>[]) =>
  ({ name, role, lines, subtotal: m(lines.reduce((t, l) => t + l.total, 0)), total: lines.reduce((t, l) => t + l.total, 0) });

const draft = {
  propertyCode: "9510", propertyName: "Shops of Lafayette Hill", budgetYear: 2027, basisYear: 2026, growthPct: 3,
  sections: [
    sec("Revenues", "revenue", [line("Rental Income", 900000, 980000, { source: "leases" })]),
    sec("Reimbursements", "reimbursement", [line("Common Area", 200000, 190000, { source: "cam-estimate" })]),
    sec("Reimbursable Expenses", "reimbursable-expense", [
      line("Real Estate Taxes", 60000, 99999, { inputKind: "ret", priorBills: 58000 }),
      line("Parking Lot Maintenance", 45000, 20000, { source: "items", subLines: [
        { account: "Big Projects", label: "Big Projects", bucket: "seeded", months: m(25000), total: 25000, basisTotal: 0, items: [
          { account: "Big Projects/Repave → lot", label: "Repave → lot", months: m(25000), total: 25000, basisTotal: 0 }] },
      ] }),
    ]),
    sec("Capital", "capital", [line("Tenant Improvements", 30000, 0, { source: "leases" })]),
    sec("Debt Service", "debt-service", [line("Interest", 100000, 104000, { source: "loans" })]),
  ],
  rollups: {} as never,
  leasing: { rentRows: [
    { unitRef: "9510-416", tenant: "Rite Aid", sqft: 10000, months: new Array(12).fill(0), assumed: new Array(12).fill(false), status: "contracted", stopped: { from: 0, to: 11, notes: "bankruptcy" }, billing: { cam: 0, ins: 0, ret: 0, rent: 8000 } },
    { unitRef: "9510-428", tenant: "", sqft: 1500, months: [0, 0, 0, 0, 0, 3000, 3000, 3000, 3000, 3000, 3000, 3000], assumed: [false, false, false, false, false, true, true, true, true, true, true, true], status: "lease-up" },
  ] },
  deals: [{ unitRef: "9510-428", tenant: "", kind: "lease-up", month: 5, sqft: 1500, ti: 15000, lc: 9000, commission: 1500, tiPsf: 10, lcPct: 6, termYears: 5, annualRent: 36000 }],
  notes: { "Reimbursable Expenses::Parking Lot Maintenance": { text: "repave the → lot", by: "Drew", at: "" } },
} as unknown as BudgetDraft;

describe("the budget report", () => {
  const p = propertyReport(draft);
  it("measures against the grid's comparison (a tax line against its bills)", () => {
    expect(lineBasis(draft.sections[2].lines[0])).toBe(58000);
    expect(p.revenue).toEqual({ basis: 1170000, budget: 1100000 });
    expect(p.opex).toEqual({ basis: 78000, budget: 105000 });
    expect(p.noi).toEqual({ basis: 1092000, budget: 995000 });
    expect(p.cashFlow.budget).toBe(995000 - 30000 - 100000);
  });
  it("names the drivers, the tenants, the big projects and the deals", () => {
    expect(p.drivers[0]).toMatchObject({ label: "Rental Income", effect: -80000 });
    expect(p.drivers.find((d) => d.label === "Parking Lot Maintenance")!.why).toBe("repave the → lot");
    expect(p.rent[0]).toMatchObject({ tenant: "Rite Aid", kind: "Backed out", effect: -96000 });
    expect(p.rent.find((r) => r.kind === "Lease-up")!.effect).toBe(21000);
    expect(p.projects).toEqual([{ line: "Parking Lot Maintenance", name: "Repave → lot", amount: 25000 }]);
    expect(p.deals[0].ti).toBe(15000);
    expect(p.headline).toMatch(/^NOI down \$97,000/);
    expect(p.deals[0].paybackMonths).toBe(8.5); // $25,500 ÷ $3,000 a month
    expect(p.synopsis.join(" ")).toMatch(/Rite Aid \(backed out from Jan\) takes \$96,000/);
    expect(p.synopsis.join(" ")).toMatch(/earned back in about 8\.5 months of the new rent on 5-year terms/);
    expect(p.taxes[0]).toMatchObject({ line: "Real Estate Taxes", basis: 58000, budget: 60000 });
  });
  it("draws the summary PDF (unicode in notes is made safe)", async () => {
    const bytes = await budgetReportPdf(bookReport("Shopping Centers", [draft, { ...draft, propertyCode: "1100", propertyName: "Parkwood Commons" } as BudgetDraft]), { built: "Dec 20, 2026" });
    expect(bytes.length).toBeGreaterThan(2000);
    if (process.env.REPORT_OUT) (await import("node:fs")).writeFileSync(process.env.REPORT_OUT, bytes);
  });
});
