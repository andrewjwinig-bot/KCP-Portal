import { describe, it, expect } from "vitest";
import { diffRentRoll } from "./importDiff";

const u = (unitRef: string, occupantName: string, o: Partial<{ baseRent: number; opexMonth: number; reTaxMonth: number; otherMonth: number; sqft: number; leaseFrom: string | null; leaseTo: string | null; isVacant: boolean; amenity: unknown }> = {}) => ({
  unitRef, occupantName, isVacant: !occupantName, sqft: 1000, leaseFrom: "2024-01-01", leaseTo: "2026-12-31",
  baseRent: occupantName ? 2000 : 0, opexMonth: 0, reTaxMonth: 0, otherMonth: 0, ...o,
});
const roll = (...props: [string, ReturnType<typeof u>[]][]) => ({ properties: props.map(([propertyCode, units]) => ({ propertyCode, units })) });
const meta = { at: "2026-12-07T17:00:00Z", by: "Drew", month: "2026-12" };

describe("a rent roll import, compared with what was current", () => {
  it("the same roll again → nothing", () => {
    const r = roll(["9510", [u("9510-400", "From The Boot"), u("9510-416", "")]]);
    const d = diffRentRoll(r, r, meta);
    expect(d.suites).toEqual([]);
    expect(d.properties).toEqual([]);
  });

  it("names a rent change, a renewal, a move-in, a move-out and a swap", () => {
    const before = roll(["9510", [
      u("9510-400", "From The Boot"),
      u("9510-402", "Shear Sensation"),
      u("9510-416", ""),
      u("9510-420", "Old Cleaners"),
      u("9510-422", "Pizza Place"),
    ]]);
    const after = roll(["9510", [
      u("9510-400", "From The Boot", { baseRent: 2100 }),
      u("9510-402", "Shear Sensation", { leaseTo: "2029-12-31" }),
      u("9510-416", "New Shop", { leaseFrom: "2027-01-01", baseRent: 1500 }),
      u("9510-420", ""),
      u("9510-422", "Taco Spot", { baseRent: 2500 }),
    ]]);
    const d = diffRentRoll(before, after, meta);
    const by = (ref: string) => d.suites.find((s) => s.unitRef === ref)!;
    expect(by("9510-400")).toMatchObject({ kind: "changed", changes: ["Base rent $2,000 → $2,100/mo"] });
    expect(by("9510-402")).toMatchObject({ kind: "renewed", changes: ["Renewed — lease to 12/31/26 → 12/31/29"] });
    expect(by("9510-416")).toMatchObject({ kind: "new-tenant", tenant: "New Shop", changes: ["New tenant — lease from 1/1/27, $1,500/mo base rent"] });
    expect(by("9510-420")).toMatchObject({ kind: "vacated", priorTenant: "Old Cleaners" });
    expect(by("9510-422")).toMatchObject({ kind: "replaced", priorTenant: "Pizza Place", tenant: "Taco Spot" });
    expect(d.grossAfter - d.grossBefore).toBe(100 + 1500 - 2000 + 500);
  });

  it("name drift is not a new tenant, and a tenant who moved suites is said so", () => {
    const before = roll(["3640", [u("3640-105", "Regional Cardiology Consultant"), u("3640-200", "Gilson Group"), u("3640-300", "")]]);
    const after = roll(["3640", [u("3640-105", "Regional Cardiology Consultants"), u("3640-200", ""), u("3640-300", "Gilson Group")]]);
    const d = diffRentRoll(before, after, meta);
    expect(d.suites.find((s) => s.unitRef === "3640-105")).toBeUndefined();
    expect(d.suites.find((s) => s.unitRef === "3640-200")!.changes[0]).toMatch(/moved to another suite/);
    expect(d.suites.find((s) => s.unitRef === "3640-300")!.changes[0]).toMatch(/^Moved in from another suite/);
  });

  it("only the properties in the file are compared", () => {
    const before = roll(["9510", [u("9510-400", "From The Boot")]], ["4050", [u("4050-101", "Office Co")]]);
    const after = roll(["4050", [u("4050-101", "Office Co", { opexMonth: 300 })]]);
    const d = diffRentRoll(before, after, meta);
    expect(d.properties.map((p) => p.propertyCode)).toEqual(["4050"]);
    expect(d.suites[0].changes).toEqual(["CAM $0 → $300/mo"]);
  });

  it("a property no earlier roll carried is new", () => {
    const d = diffRentRoll(roll(), roll(["9000", [u("9000-1", "Shop")]]), meta);
    expect(d.properties[0]).toMatchObject({ propertyCode: "9000", isNew: true, grossAfter: 2000 });
    expect(d.suites).toEqual([]);
  });
});
