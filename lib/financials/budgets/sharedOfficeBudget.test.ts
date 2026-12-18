import { describe, expect, it } from "vitest";
import { propertySharedOffice, withSharedOffice } from "./sharedOfficeBudget";
import { ALLOC_PCT } from "@/lib/properties/data";
import { SHARED_SPACES } from "@/lib/allocated-invoicer/sharedOffice";

describe("shared office in the budget", () => {
  it("every property's shares add to the 602 SF of the office rental", () => {
    const rental = 10000, sqft = 4000;
    const tot = Object.keys(ALLOC_PCT).reduce((a, c) => a + propertySharedOffice(c, rental, sqft), 0);
    // Each group's allocation sums to ~1, so the total ≈ 602/4000 of the rent.
    const expected = SHARED_SPACES.reduce((a, s) => a + rental * s.sqft / sqft, 0);
    expect(Math.abs(tot - expected)).toBeLessThan(expected * 0.02);
  });

  it("a business park takes the 9301 + 9303 spaces, a centre the 9302 + 9303", () => {
    const bp = propertySharedOffice("4080", 10000, 4000);
    expect(bp).toBeCloseTo(10000 * (116 / 4000) * 0.238 + 10000 * (306 / 4000) * 0.0595, 1);
    const sc = propertySharedOffice("2300", 10000, 4000);
    expect(sc).toBeCloseTo(10000 * (180 / 4000) * 0.2224 + 10000 * (306 / 4000) * 0.1668, 1);
  });

  it("the basis year's catch-up comes out; this year's share goes in", () => {
    const row = new Array(12).fill(1030); row[10] = 1030 + 1030 * 9; // Nov grew with a 9-month lump
    const billed = new Array(12).fill(0); billed[9] = 100; billed[10] = 1000;
    const share = new Array(12).fill(110);
    const out = withSharedOffice(row, billed, 1.03, share);
    expect(out[0]).toBe(1140);
    expect(out[9]).toBe(Math.round(1030 - 103 + 110));
    expect(out[10]).toBe(Math.round(10300 - 1030 + 110));
  });
});
