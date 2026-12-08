import { describe, it, expect } from "vitest";
import ExcelJS from "exceljs";
import { reviewFlag, reviewSummary, reviewSummaryPdf, reviewSummaryXlsx } from "./estimateReviewSummary";
import type { KeptProperty, KeptTenant } from "./keptEstimates";

const m = (total: number) => ({ cam: total, ins: 0, ret: 0, total });
const tenant = (unitRef: string, now: number | null, next: number, why: string[] = []): KeptTenant => ({
  unitRef, tenant: `Tenant ${unitRef}`, sqft: 1_000, now: now == null ? null : m(now), next: m(next), recon: m(now ?? 0),
  change: next - (now ?? 0), changePct: now ? ((next - now) / now) * 100 : null, why, overridden: false, charges: [],
});
const prop = (code: string, tenants: KeptTenant[], extra: Partial<KeptProperty> = {}): KeptProperty =>
  ({ code, name: `Property ${code}`, year: 2027, at: "2026-12-08T12:00:00Z", tenants, ...extra });

const props = [
  prop("1100", [tenant("1100-1", 1_000, 1_050), tenant("1100-2", 500, 520)], { gate: { blocked: true, text: "not signed off yet" } }),
  prop("2300", [tenant("2300-1", 1_000, 1_400, ["**Snow Removal** (+$300/mo) — new in '27."]), tenant("2300-2", 2_000, 1_500), tenant("2300-3", null, 300)],
    { gate: { blocked: false, text: "" } }),
];

describe("the review summary", () => {
  it("flags a big increase, a big drop and a new charge, and nothing small", () => {
    expect(reviewFlag(1_000, 1_400)).toBe("Big increase");
    expect(reviewFlag(2_000, 1_500)).toBe("Big decrease");
    expect(reviewFlag(null, 300)).toBe("New charge");
    expect(reviewFlag(1_000, 1_050)).toBeNull(); // 5%
    expect(reviewFlag(200, 280)).toBeNull(); // 40% but $80
  });

  it("sorts properties and tenants by the size of the change, and strips the bold marks", () => {
    const s = reviewSummary(props, 2027);
    expect(s.properties.map((p) => p.code)).toEqual(["2300", "1100"]);
    expect(s.properties[0].tenants.map((t) => t.unitRef)).toEqual(["2300-2", "2300-1", "2300-3"]);
    expect(s.properties[0].tenants[1].why[0]).toBe("Snow Removal (+$300/mo) — new in '27.");
    expect(s.properties[0].flagged).toBe(3);
    expect(s.properties[1].status).toBe("Not signed off");
    expect(s.properties[0].status).toBe("Signed off");
    expect(s.now).toBe(4_500);
    expect(s.next).toBe(4_770);
  });

  it("writes a workbook whose totals are live and tie", async () => {
    const s = reviewSummary(props, 2027);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(await reviewSummaryXlsx(s, "All Properties"));
    expect(wb.worksheets.map((w) => w.name)).toEqual(["Properties", "Tenants"]);
    const ws = wb.getWorksheet("Tenants")!;
    const grand = ws.getColumn(2).values.findIndex((v) => v === "Total — all properties");
    const cell = ws.getRow(grand).getCell(5).value as { formula: string; result: number };
    expect(cell.formula).toMatch(/^E\d+\+E\d+$/);
    expect(cell.result).toBe(4_770);
    const sum = wb.getWorksheet("Properties")!;
    const first = sum.getColumn(1).values.findIndex((v) => v === "2300 · Property 2300");
    expect((sum.getRow(first).getCell(5).value as { formula: string }).formula).toMatch(/^Tenants!E\d+$/);
  });

  it("draws the PDF", async () => {
    const blob = await reviewSummaryPdf(reviewSummary(props, 2027), "All Properties", "December 8, 2026");
    expect(blob.size).toBeGreaterThan(2_000);
  });
});
