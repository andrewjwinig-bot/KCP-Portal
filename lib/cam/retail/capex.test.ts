import { describe, it, expect } from "vitest";
import { capexByLabel, capexAmountIn, capexSchedule, capexTotal, sharesCapex, capexFor, excludedByLease } from "./capex";

describe("amortized capital projects", () => {
  const lh = capexByLabel("9510", "Parking Lot Cap Ex")!;
  const bw = capexFor("2300")[0];

  it("9510's schedule is the team's: $489,842.54 at the start of 2025, cleared in 2038", () => {
    const s = capexSchedule(lh);
    expect(s[0]).toEqual({ year: 2025, amount: 35571, remaining: 454271.54 });
    expect(s.find((r) => r.year === 2037)!.remaining).toBe(27419.54);
    expect(s.at(-1)).toEqual({ year: 2038, amount: 27419.54, remaining: 0 });
    expect(capexAmountIn(lh, 2023)).toBe(8152);
    expect(capexAmountIn(lh, 2039)).toBe(0);
    // The package: invoices less engineering & fence, less what 2023–24 billed.
    expect(Math.round((lh.cost!.invoices - lh.cost!.less!.amount) * 100) / 100).toBe(lh.cost!.amortized);
    expect(Math.round((lh.cost!.amortized - 8152 - 35571) * 100) / 100).toBe(lh.openingBalance);
    expect(sharesCapex(lh, "9510-406")).toBe(false); // Wawa's lease excludes it
  });

  it("2300's portal term runs 2026–2031 at $46,353.44, only for tenants there in 2021", () => {
    expect(capexAmountIn(bw, 2025)).toBe(0);
    expect(capexAmountIn(bw, 2027)).toBe(46353.44);
    expect(capexAmountIn(bw, 2032)).toBe(0);
    expect(capexTotal(bw)).toBe(463534.4); // billed since 2021, 2025 skipped, through 2031
    expect(sharesCapex(bw, "2300-1877", "10/20/20")).toBe(true);
    expect(sharesCapex(bw, "2300-1879", "03/01/27")).toBe(false);
    expect(sharesCapex(bw, "2300-1817", "01/01/66")).toBe(true);
    expect(sharesCapex(bw, "2300-1877", "12/10/21")).toBe(true); // in place the day it finished
    expect(sharesCapex(bw, "2300-1877", "12/15/21")).toBe(false);
  });
});

describe("Brookwood's schedule reads from 2021", () => {
  it("bills 2021–2024 and 2026–2031, 2025 not billed, ten years in all", () => {
    const bw = capexByLabel("2300", "Cap Ex Amortization (2021 Project)")!;
    const s = capexSchedule(bw);
    expect(s[0].year).toBe(2021);
    expect(s.at(-1)!.year).toBe(2031);
    expect(s.find((r) => r.year === 2025)!.missed).toBe(true);
    expect(s.filter((r) => !r.missed)).toHaveLength(10);
    expect(capexTotal(bw)).toBeCloseTo(463534.4, 1);
    expect(s.at(-1)!.remaining).toBe(0);
    expect(capexAmountIn(bw, 2026)).toBeCloseTo(46353.44, 2);
  });

  it("a tenant excluded from the line it was billed inside does not share it", () => {
    const bw = capexByLabel("2300", "Cap Ex Amortization (2021 Project)")!;
    expect(excludedByLease(bw, ["Parking Lot Maintenance"])).toBe(true);
    expect(excludedByLease(bw, ["Cap Ex Amortization (2021 Project)"])).toBe(true);
    expect(excludedByLease(bw, ["Building Maintenance", "Security"])).toBe(false);
    expect(sharesCapex(bw, "2300-1883")).toBe(false);
  });
});
