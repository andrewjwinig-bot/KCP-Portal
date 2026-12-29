import { describe, expect, it } from "vitest";
import { DEFAULT_FITOUT_RATES as R, cleanFitoutRates, estimateFitout } from "./fitoutCost";

describe("estimateFitout", () => {
  it("prices one 40 ft wall at Nancy's ~$20,000, a short one at far less", () => {
    const wall = (ft: number) => estimateFitout({ newWallFt: ft, removedWallFt: 0, doorsAdded: 0, doorsRemoved: 0, newWallRuns: [ft] }, [], { ...R, contingencyPct: 0 }).total;
    expect(wall(40)).toBe(20500);
    expect(wall(10)).toBe(10000);
  });

  it("pays the project cost once however many walls, finishes on usable SF, and a setup per added suite", () => {
    const e = estimateFitout(
      { newWallFt: 30, removedWallFt: 8, doorsAdded: 2, doorsRemoved: 1, newWallRuns: [20, 10], removedWallRuns: [8] },
      [{ usable: 2000, rsf: 2200 }, { usable: 1000, rsf: 1100 }],
      R,
      { suiteRsf: 3300, rentPsf: 24 },
    );
    const sub = 5000 + 2 * 1500 + 30 * 350 + 500 + 8 * 40 + 2 * 3500 + 1500 + 3000 * 1 + 3000 * 6 + 10000;
    expect(e.subtotal).toBe(sub);
    expect(e.contingency).toBe(Math.round(sub * 0.1));
    expect(e.total).toBe(sub + Math.round(sub * 0.1));
    expect(e.perRsf).toBeCloseTo(e.total / 3300, 2);
    expect(e.annualRent).toBe(3300 * 24);
    expect(e.months).toBeCloseTo(e.total / (3300 * 24 / 12), 1);
  });

  it("charges nothing for construction when the walls are as built", () => {
    const e = estimateFitout({ newWallFt: 0, removedWallFt: 0, doorsAdded: 0, doorsRemoved: 0 }, [{ usable: 1000, rsf: 1100 }], R);
    expect(e.lines.map((l) => l.label)).toEqual(["Paint", "Carpet"]);
    expect(e.months).toBeNull();
  });

  it("reads a total with no runs as one wall", () => {
    const e = estimateFitout({ newWallFt: 12, removedWallFt: 0, doorsAdded: 0, doorsRemoved: 0 }, [], { ...R, contingencyPct: 0 });
    expect(e.total).toBe(5000 + 1500 + 12 * 350);
  });
});

describe("cleanFitoutRates", () => {
  it("keeps good numbers and falls back to the defaults", () => {
    const r = cleanFitoutRates({ paintPsf: "1.25", wallPerFt: -5, contingencyPct: 250, door: "abc" });
    expect(r.paintPsf).toBe(1.25);
    expect(r.wallPerFt).toBe(R.wallPerFt);
    expect(r.door).toBe(R.door);
    expect(r.contingencyPct).toBe(100);
  });
});
