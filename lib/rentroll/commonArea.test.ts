import { describe, it, expect } from "vitest";
import { withCommonAreas, isCommonAreaUnit } from "./commonArea";
import { occupancyOf } from "@/lib/properties/portfolioGroups";

const u = (ref: string, name: string, sqft: number, extra: Record<string, unknown> = {}) =>
  ({ unitRef: ref, occupantName: name, isVacant: false, sqft, baseRent: 0, ...extra });

describe("The Office Works' common areas", () => {
  const prop = {
    propertyCode: "4900", totalSqft: 1000, occupiedSqft: 800, vacantSqft: 200,
    units: [
      u("4900-5001", "Courtesy Office", 100),
      u("4900-5002", "Small Conference Room", 150),
      u("4900-5204", "Break Area", 50, { isVacant: true }),
      u("4900-5007", "Moore Insurance Network, LLC", 300, { baseRent: 900 }),
      u("4900-5019", "Vacant", 150, { isVacant: true }),
      u("4900-5030", "Hall & Partners", 250, { baseRent: 800 }),
    ],
  };
  const out = withCommonAreas(prop);

  it("marks the shared rooms and takes them out of the SF", () => {
    expect(out.units.filter((x) => (x as { commonArea?: boolean }).commonArea).map((x) => x.unitRef)).toEqual(["4900-5001", "4900-5002", "4900-5204"]);
    expect(out.totalSqft).toBe(700);
    expect(out.occupiedSqft).toBe(550);
    expect(out.vacantSqft).toBe(150);
  });
  it("is idempotent", () => {
    expect(withCommonAreas(out)).toEqual(out);
  });
  it("never takes a tenant paying rent, whatever its name", () => {
    expect(isCommonAreaUnit(u("4900-5030", "Hall & Partners", 250, { baseRent: 800 }))).toBe(false);
  });
  it("leaves every other property alone", () => {
    const other = { ...prop, propertyCode: "4050", units: [u("4050-101", "Conference Room", 500)] };
    expect(withCommonAreas(other)).toBe(other);
  });
  it("occupancy leaves them out", () => {
    expect(occupancyOf(out.units)).toEqual({ total: 700, occupied: 550, vacant: 150 });
  });
});
