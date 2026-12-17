import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { officeTenant, retailTenant, sortForReview, reviewFingerprint } from "./reviewYear";
import type { DraftTenant } from "./draftYear";
import { buildReviewPdf } from "./reviewPdf";

const t = (x: Partial<DraftTenant>): DraftTenant => ({
  unitRef: "4070-103", name: "Bucks County Transportation", sqft: 1285, leaseFrom: "2/15/2011", leaseTo: "2/28/2031",
  months: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12], atYearEnd: true, movedInUS: null, movedOutISO: null, occPct: 1,
  status: "continuing", priorSqft: null, priorTenant: null, ...x,
});

describe("officeTenant — the terms an office recon will apply", () => {
  it("a 2025 reset moves the base year in force for 2026", () => {
    const r = officeTenant(t({}), 2026, {
      prior: { baseYear: 2022, grossUp: true, proRataPct: 2.2 },
      reset: { resetDate: "2025-07-01", originalBaseYear: 2022, newBaseYear: 2025 },
    });
    expect(r.terms.find((x) => x.label === "Base year")!.value).toBe("2025 (reset 7/1/2025 from 2022)");
    expect(r.terms.find((x) => x.label === "Share")!.value).toBe("2.20%");
    expect(r.todo).toEqual([]);
  });
  it("a reset inside the year splits it and is flagged", () => {
    const r = officeTenant(t({}), 2026, { prior: { baseYear: 2020, grossUp: true, proRataPct: 3 }, reset: { resetDate: "2026-06-01", originalBaseYear: 2020, newBaseYear: 2026 } });
    const b = r.terms.find((x) => x.label === "Base year")!;
    expect(b.value).toBe("2020 → 2026 from 6/1/2026");
    expect(b.flag).toBe(true);
  });
  it("a tenant new to the suite takes nothing from the last tenant", () => {
    const r = officeTenant(t({ status: "new", priorTenant: "Old Co" }), 2026, { prior: { baseYear: 2018, grossUp: true, proRataPct: 2 } });
    expect(r.todo[0]).toMatch(/New in the suite \(was Old Co\)/);
    expect(r.todo).toContain("Pro-rata share not set");
    expect(r.todo).toContain("Base year not set");
  });
  it("the unit page's total stop and snow exclusion are said", () => {
    const r = officeTenant(t({ unitRef: "3620-110" }), 2026, { prior: { baseYear: 2017, grossUp: true, proRataPct: 5 }, unit: { aggregateBaseYear: true }, snow: { effectiveMonth: 1, effectiveYear: 2024 } });
    expect(r.terms.find((x) => x.label === "Stop")!.value).toBe("Total Op Ex");
    expect(r.terms.find((x) => x.label === "Snow")!.value).toBe("Excluded from base since Jan 2024");
  });
});

describe("retailTenant — the terms a centre recon will apply", () => {
  const base = t({ unitRef: "2300-1847", name: "Crafty Crab", sqft: 12759 });
  it("SF share, the admin fee and exclusions from the unit page", () => {
    const r = retailTenant(base, 2026, {
      code: "2300", gla: 61572,
      config: { unitRef: "2300-1847", grossLease: false, hasAdminFeeExclusions: false, hasExpenseExclusions: true, cam: { stipulatedPrs: null, adminFeePct: 15 }, ins: { stipulatedPrs: null, adminFeePct: null }, ret: { stipulatedPrs: null, adminFeePct: null }, camAdminExcludedLines: [], camExcludedLines: ["Snow Removal"], updatedAt: "" },
    });
    expect(r.terms.find((x) => x.label === "Admin fee")!.value).toBe("15%");
    expect(r.terms.find((x) => x.label === "Excluded lines")!.value).toBe("Snow Removal");
    expect(r.terms.find((x) => x.label === "RET share")!.value).toBe("20.72%");
  });
  it("a new tenant still carrying the last tenant's unit-page settings says so", () => {
    const r = retailTenant({ ...base, status: "new", priorTenant: "Old Shop" }, 2026, { code: "2300", gla: 61572, config: { unitRef: "2300-1847", grossLease: false, hasAdminFeeExclusions: false, hasExpenseExclusions: false, cam: { stipulatedPrs: null, adminFeePct: 10 }, ins: { stipulatedPrs: null, adminFeePct: null }, ret: { stipulatedPrs: null, adminFeePct: null }, camAdminExcludedLines: [], camExcludedLines: [], updatedAt: "" } });
    expect(r.todo.some((x) => /still carries Old Shop's settings/.test(x))).toBe(true);
  });
  it("a gross lease is listed, not reconciled", () => {
    const r = retailTenant(base, 2026, { code: "2300", gla: 61572, config: { unitRef: "2300-1847", grossLease: true, hasAdminFeeExclusions: false, hasExpenseExclusions: false, cam: { stipulatedPrs: null, adminFeePct: null }, ins: { stipulatedPrs: null, adminFeePct: null }, ret: { stipulatedPrs: null, adminFeePct: null }, camAdminExcludedLines: [], camExcludedLines: [], updatedAt: "" } });
    expect(r.notReconciled).toMatch(/Gross/);
  });
});

describe("the review sheet", () => {
  const a = officeTenant(t({}), 2026, { prior: { baseYear: 2022, grossUp: true, proRataPct: 2.2 } });
  const n = officeTenant(t({ unitRef: "4070-101", status: "new" }), 2026, {});
  const b = { code: "4070", name: "Building 7", kind: "office" as const, year: 2026, rollThrough: "2026-12", tenants: sortForReview([a, n]), gone: [{ unitRef: "4070-104", name: "Delta" }] };
  it("what needs work sorts first; a term change moves the fingerprint", () => {
    expect(b.tenants[0].unitRef).toBe("4070-101");
    const fp = reviewFingerprint(b);
    const b2 = { ...b, tenants: [b.tenants[0], { ...b.tenants[1], terms: b.tenants[1].terms.map((x) => x.label === "Share" ? { ...x, value: "2.30%" } : x) }] };
    expect(reviewFingerprint(b2)).not.toBe(fp);
  });
  it("renders a PDF", () => {
    const pdf = buildReviewPdf({ year: 2026, generatedAt: "2026-12-17T12:00:00Z", buildings: [{ ...b, fingerprint: reviewFingerprint(b), marks: { ticks: { "4070-103": { by: "Nancy", at: "2026-12-17T12:00:00Z" } }, signoff: null } }] });
    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
  });
});

import { OFFICE_LEASE_TERMS } from "./office/leaseTermsSeed";
describe("a new office tenant's terms read from its lease", () => {
  it("Salem Financial 4060-500: 18.02%, base 2026 — nothing to recover for 2026, the lease cited", () => {
    const r = officeTenant(t({ unitRef: "4060-500", name: "Salem Financial", sqft: 18474, status: "continuing" }), 2026, { lease: OFFICE_LEASE_TERMS["4060-500"] });
    expect(r.terms.find((x) => x.label === "Share")!.value).toBe("18.02%");
    expect(r.terms.find((x) => x.label === "Base year")!.value).toBe("2026");
    expect(r.terms.find((x) => x.label === "Gross-up")!.value).toBe("95%");
    expect(r.todo).toContain("Base year 2026 — nothing to recover for 2026");
    expect(r.todo).not.toContain("Pro-rata share not set");
    expect(r.terms.some((x) => x.label === "Lease" && /appeal/.test(x.value))).toBe(true);
  });
  it("CIMPLIFI 4080-221 carries its 4% management-fee cap", () => {
    const r = officeTenant(t({ unitRef: "4080-221", name: "CIMPLIFI", sqft: 3449, status: "new" }), 2026, { lease: OFFICE_LEASE_TERMS["4080-221"] });
    expect(r.terms.find((x) => x.label === "Share")!.value).toBe("2.84%");
    expect(r.terms.some((x) => /4% of gross Rent/.test(x.value))).toBe(true);
    expect(r.todo[0]).toMatch(/terms read from the lease/);
  });
});
