import { describe, it, expect } from "vitest";
import { amountAnomaly, countAnomaly, yoyAnomaly, trendFlags } from "./trends";

describe("operating-statement trend signals", () => {
  it("flags an amount that departs from the recent run", () => {
    expect(amountAnomaly([1000, 1050, 980, 3000])).toBe(true);   // spike
    expect(amountAnomaly([1000, 1050, 980, 1020])).toBe(false);  // steady
    expect(amountAnomaly([1000, 1100])).toBe(false);             // not enough history
    expect(amountAnomaly([1000, 1000, 1000, 1100])).toBe(false); // <$500 / <40% move
  });

  it("flags a transaction-count change vs a steady prior pattern", () => {
    expect(countAnomaly([2, 2, 2, 1])).toBe(true);  // a utility bill went missing
    expect(countAnomaly([2, 2, 2, 3])).toBe(true);  // an extra payment (possible double-pay)
    expect(countAnomaly([2, 2, 2, 2])).toBe(false); // consistent
    expect(countAnomaly([2, 3, 2, 2])).toBe(false); // prior wasn't consistent
    expect(countAnomaly([2, 2])).toBe(false);       // not enough history
  });

  it("flags a year-over-year same-month swing", () => {
    expect(yoyAnomaly(3000, 1000)).toBe(true);
    expect(yoyAnomaly(1020, 1000)).toBe(false);
    expect(yoyAnomaly(1000, null)).toBe(false);
  });

  it("collects human-readable reasons", () => {
    expect(trendFlags([1000, 1050, 980, 3000], [2, 2, 2, 1], 3000, 1000)).toEqual([
      "Jumped: $3,000 vs ~$1,010 a month before",
      "1 charge this month vs 2 every month before — a bill missing?",
      "$3,000 vs $1,000 the same month last year",
    ]);
    expect(trendFlags([1000, 1020], [2, 2])).toEqual([]);
  });
});

import { establishedLevel } from "./trends";
describe("an established new level is not flagged against last year", () => {
  it("drops the year-over-year reason once the new amount has run three months", () => {
    // Aug–Nov at the new contract (~$2,400) vs $1,500 last November.
    const amounts = [1500, 1500, 1500, 1500, 1500, 1500, 1500, 2400, 2400, 2450, 2400];
    expect(establishedLevel(amounts)).toBe(true);
    expect(trendFlags(amounts, [], 2400, 1500)).toEqual([]);
  });
  it("still flags the months the change first lands", () => {
    const sep = [1500, 1500, 1500, 1500, 1500, 1500, 1500, 2400, 2400];
    expect(trendFlags(sep, [], 2400, 1500)).toContain("$2,400 vs $1,500 the same month last year");
  });
  it("a one-off against a steady run still flags", () => {
    const amounts = [1500, 1500, 1500, 1500, 1500, 4200];
    expect(trendFlags(amounts, [], 4200, 1500).length).toBeGreaterThan(0);
  });
});
