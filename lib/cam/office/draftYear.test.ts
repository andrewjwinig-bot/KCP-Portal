import { describe, it, expect } from "vitest";
import { draftOfficeYear, carriedExclusion } from "./draftYear";
import { grossUpFactor, poolWithGlYear, needsGlYear, scheduleAccounts } from "./glYear";
import { OFFICE_RECON_FIXTURES } from "./registry";
import type { DraftTenant } from "../draftYear";

const t = (x: Partial<DraftTenant>): DraftTenant => ({
  unitRef: "4070-103", name: "Bucks County Transportation", sqft: 1285, leaseFrom: "2/15/2011", leaseTo: "2/28/2031",
  months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], atYearEnd: true, movedInUS: null, movedOutISO: null, occPct: 1,
  status: "continuing", priorSqft: null, priorTenant: null, ...x,
});

describe("draftOfficeYear — the 2026 office recon year off its rent rolls", () => {
  const prior = OFFICE_RECON_FIXTURES["4070"].byYear[2025];
  const y = draftOfficeYear(2026, [
    t({}),
    t({ unitRef: "4070-115", name: "GLT Transportation, LLC", sqft: 1693, atYearEnd: false, movedOutISO: "2026-11-30" }),
    t({ unitRef: "4070-999", name: "Brand New Co", status: "new" }),
  ], prior, { resets: {}, unitShare: {}, metaBaseYear: {} });
  it("a 2025 reset carries in as the new base year; escrow is left to the GL", () => {
    expect(y.leaseConfig["4070-103"].baseYear).toBe(2025);
    expect(y.leaseConfig["4070-103"].proRataPct).toBe(2.2);
    expect(y.leaseConfig["4070-103"].opexEscrow).toBeUndefined();
    expect(y.resets["4070-103"]).toBeUndefined();
  });
  it("a mid-year move-out is on the roster with its date", () => {
    expect(y.roster.find((u) => u.unitRef === "4070-115")!.movedOut).toBe("11/30/2026");
  });
  it("a new tenant with no lease terms and nothing on the unit page has no config (the page warns)", () => {
    expect(y.leaseConfig["4070-999"]).toBeUndefined();
  });
  it("Salem Financial takes its lease's terms", () => {
    const s = draftOfficeYear(2026, [t({ unitRef: "4060-500", name: "Salem Financial", sqft: 18474, status: "new" })], OFFICE_RECON_FIXTURES["4060"].byYear[2025], { resets: {}, unitShare: {}, metaBaseYear: {} });
    expect(s.leaseConfig["4060-500"]).toMatchObject({ baseYear: 2026, proRataPct: 18.02, grossUp: true });
  });
  it("only a lease-level exclusion carries", () => {
    expect(carriedExclusion("J.J. White — gross lease")).toBeTruthy();
    expect(carriedExclusion("CIMPLIFI — lease commences 2026 (no 2025 occupancy)")).toBeUndefined();
  });
});

describe("glYear — a year's expenses off the GL", () => {
  it("one Parking Lot line takes sweeping (6330) and repairs (6360) unless the schedule lists both", () => {
    expect(scheduleAccounts("6360-8502", ["6360-8502", "6220-8502"])).toEqual(["6360-8502", "6330-8502"]);
    expect(scheduleAccounts("6330-8502", ["6330-8502"])).toEqual(["6330-8502", "6360-8502"]);
    expect(scheduleAccounts("6360-8502", ["6360-8502", "6330-8502"])).toEqual(["6360-8502"]);
    expect(scheduleAccounts("6220-8502", ["6220-8502"])).toEqual(["6220-8502"]);
  });

  it("the gross-up is 95% ÷ the average occupancy; 40C0 never grosses", () => {
    expect(grossUpFactor("4070", [0.66, 0.68])).toBe(1.418);
    expect(grossUpFactor("40C0", [0.5])).toBe(1);
    expect(grossUpFactor("4070", [])).toBeNull();
  });
  it("fills only an unkeyed year, the -95 lines at the factor", () => {
    const pool = OFFICE_RECON_FIXTURES["4070"].pool;
    expect(needsGlYear(pool, 2025)).toBe(false);
    expect(needsGlYear(pool, 2026)).toBe(true);
    const byAccount: Record<string, number> = {};
    for (const l of pool.opexLines) byAccount[l.glAccount] = 1000;
    byAccount[pool.retAccount] = 5000;
    const p = poolWithGlYear(pool, { year: 2026, byAccount, through: 11, factor: 1.4, avgOccupancy: 0.68 });
    const gu = pool.opexLines.find((l) => l.grossUpAccount)!;
    expect(p.values[gu.glAccount]["2026"]).toBe(1000);
    expect(p.values[gu.grossUpAccount!]["2026"]).toBe(1400);
    expect(p.values[pool.retAccount]["2026"]).toBe(5000);
    expect(p.values[gu.glAccount]["2025"]).toBe(pool.values[gu.glAccount]["2025"]);
  });
});
