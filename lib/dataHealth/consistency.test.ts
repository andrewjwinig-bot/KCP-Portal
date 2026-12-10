import { describe, it, expect } from "vitest";
import { reprojYtd, disagreements, occupancyDisagreement, inPool } from "./consistency";
import { occupancyOf } from "@/lib/properties/portfolioGroups";

describe("consistency", () => {
  it("sums the reprojection's actual months through the period", () => {
    expect(reprojYtd([1, 2, 3, 4, 5, 0, 0, 0, 0, 0, 0, 0], 3)).toBe(6);
  });
  it("flags only differences past the tolerance", () => {
    const d = disagreements([{ label: "NOI", a: 100.4, b: 100 }, { label: "Revenue", a: 500, b: 480 }]);
    expect(d.map((x) => x.label)).toEqual(["Revenue"]);
    expect(d[0].diff).toBe(20);
  });
  it("a common room counted differently is a disagreement", () => {
    const units = [{ sqft: 1000 }, { sqft: 500, isVacant: true }, { sqft: 200, isVacant: true, amenity: true }];
    expect(occupancyDisagreement({ propertyCode: "X", totalSqft: 1700, occupiedSqft: 1200, units }, occupancyOf)).toBeNull();
    expect(occupancyDisagreement({ propertyCode: "X", totalSqft: 1700, occupiedSqft: 1000, units }, occupancyOf)).toEqual({ total: 0, occupied: -200 });
  });
  it("runs a pool in order", async () => {
    expect(await inPool([1, 2, 3, 4, 5], 2, async (x) => x * 2)).toEqual([2, 4, 6, 8, 10]);
  });
});
