import { describe, it, expect } from "vitest";
import { tenantsForYear, carryForward } from "./draftYear";

const unit = (unitRef: string, name: string | null, extra: Record<string, unknown> = {}) => ({
  unitRef, occupantName: name, isVacant: !name, sqft: 1000, leaseFrom: "1/1/2020", leaseTo: "12/31/2030", baseRent: 1000, grossRentTotal: 1200, ...extra,
});
const snap = (month: string, units: ReturnType<typeof unit>[]) => ({ reportTo: `${Number(month)}/28/2026`, properties: [{ propertyCode: "4070", units }] });

describe("tenantsForYear — every tenant who occupied space during the year", () => {
  const snaps = [
    snap("01", [unit("4070-101", "Alpha LLC"), unit("4070-102", "Beta Inc", { leaseTo: "6/30/2026" }), unit("4070-103", null)]),
    snap("06", [unit("4070-101", "Alpha LLC"), unit("4070-102", "Beta Inc", { leaseTo: "6/30/2026" }), unit("4070-103", null)]),
    snap("07", [unit("4070-101", "Alpha LLC"), unit("4070-102", null), unit("4070-103", "Gamma Co", { leaseFrom: "7/15/2026", sqft: 1500 })]),
    snap("12", [unit("4070-101", "Alpha L.L.C.", { sqft: 1010 }), unit("4070-102", null), unit("4070-103", "Gamma Co", { leaseFrom: "7/15/2026", sqft: 1500 })]),
  ];
  const t = tenantsForYear(snaps, ["4070"], 2026);

  it("keeps a tenant who left mid-year, out at their lease end", () => {
    const beta = t.find((x) => x.unitRef === "4070-102")!;
    expect(beta.atYearEnd).toBe(false);
    expect(beta.movedOutISO).toBe("2026-06-30");
    expect(beta.months).toEqual([1, 2, 3, 4, 5, 6]);
    expect(beta.occPct).toBeCloseTo(181 / 365, 3);
  });

  it("a mid-year move-in is prorated from its lease start", () => {
    const g = t.find((x) => x.unitRef === "4070-103")!;
    expect(g.movedInUS).toBe("7/15/2026");
    expect(g.occPct).toBeCloseTo(170 / 365, 3);
    expect(g.sqft).toBe(1500);
  });

  it("name drift is one tenant, with the latest roll's SF", () => {
    const a = t.filter((x) => x.unitRef === "4070-101");
    expect(a).toHaveLength(1);
    expect(a[0].sqft).toBe(1010);
    expect(a[0].occPct).toBe(1);
  });

  it("a tenant moved out at lease end but still on the roll billing nothing is gone", () => {
    const s = [
      snap("01", [unit("4070-115", "GLT Transportation", { leaseTo: "11/30/2026" })]),
      snap("12", [unit("4070-115", "GLT Transportation", { leaseTo: "11/30/2026", baseRent: 0, grossRentTotal: 0 })]),
    ];
    const glt = tenantsForYear(s, ["4070"], 2026)[0];
    expect(glt.atYearEnd).toBe(false);
    expect(glt.movedOutISO).toBe("2026-11-30");
  });

  it("a year in progress stops at the last month with a roll", () => {
    const x = tenantsForYear([snap("01", [unit("4070-101", "Alpha LLC")])], ["4070"], 2026, { throughMonth: 1 })[0];
    expect(x.atYearEnd).toBe(true);
    expect(x.occPct).toBe(1);
  });
});

describe("carryForward — last year's reconciliation decides who is new", () => {
  const t = tenantsForYear([snap("12", [unit("4070-101", "Alpha LLC", { sqft: 1010 }), unit("4070-103", "Gamma Co")])], ["4070"], 2026);
  const r = carryForward(t, [
    { unitRef: "4070-101", name: "Alpha LLC", sqft: 1000 },
    { unitRef: "4070-103", name: "Old Tenant Inc", sqft: 1000 },
    { unitRef: "4070-104", name: "Delta Corp", sqft: 900 },
  ]);
  it("same suite, same tenant carries; an SF change is named", () => {
    const a = r.tenants.find((x) => x.unitRef === "4070-101")!;
    expect(a.status).toBe("continuing");
    expect(a.priorSqft).toBe(1000);
  });
  it("a suite that changed hands is NEW, naming who was there", () => {
    const g = r.tenants.find((x) => x.unitRef === "4070-103")!;
    expect(g.status).toBe("new");
    expect(g.priorTenant).toBe("Old Tenant Inc");
  });
  it("last year's tenants not seen this year are listed as gone", () => {
    expect(r.gone.map((x) => x.unitRef)).toEqual(["4070-103", "4070-104"]);
  });
});

import { vi } from "vitest";
vi.mock("server-only", () => ({}));
describe("carriedExclusion — only a lease-level exclusion carries into the next year", async () => {
  const { carriedExclusion } = await import("./reviewYearLoad");
  it("a gross lease and an amenity carry; a year-only note does not", () => {
    expect(carriedExclusion("Gross lease — does not reconcile")).toBeTruthy();
    expect(carriedExclusion("Gym fees — not a CAM tenant")).toBeTruthy();
    expect(carriedExclusion("Salem Financial — lease commences 1/1/2026 (no 2025 occupancy)")).toBeUndefined();
    expect(carriedExclusion("University MRO — zero-day 2025 occupancy ($0)")).toBeUndefined();
  });
});
