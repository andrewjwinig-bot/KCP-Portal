// The base-year expense history, checked against itself. A base year that is
// wrong bills a tenant wrong every year of the lease, and nothing downstream can
// see it (owner, 12/22/26: Building 8's 2022 was a budget copied from 2023).

import { describe, it, expect } from "vitest";
import { SEED_EXPENSES } from "./baseYearExpenses";

const plain = (code: string) => SEED_EXPENSES[code].lines.filter((l) => !l.glAccount.endsWith("-95"));

describe("base-year expense history", () => {
  for (const [code, p] of Object.entries(SEED_EXPENSES)) {
    const years = [...new Set(p.lines.flatMap((l) => Object.keys(l.values)))].sort();

    it(`${code}: no year repeats the one before it`, () => {
      for (let i = 1; i < years.length; i++) {
        const both = plain(code).filter((l) => l.values[years[i - 1]] && l.values[years[i]]);
        const same = both.filter((l) => l.values[years[i - 1]] === l.values[years[i]]);
        if (both.length >= 4) expect(same.length, `${code} ${years[i - 1]} and ${years[i]}`).toBeLessThan(both.length / 2);
      }
    });

    it(`${code}: the 95% lines are 95% over the year's average occupancy`, () => {
      for (const [y, months] of Object.entries(p.occupancyMonthly ?? {})) {
        const occ = months.reduce((a, b) => a + b, 0) / months.length / p.rentableSqft;
        for (const g of p.lines.filter((l) => l.glAccount.endsWith("-95") && l.values[y])) {
          const base = p.lines.find((l) => l.glAccount === g.glAccount.slice(0, -3))?.values[y];
          if (!base || g.values[y] === base) continue; // a year billed without a gross-up
          expect(Math.abs(g.values[y] - (base * 0.95) / occ), `${code} ${g.glAccount} ${y}`).toBeLessThan(10);
        }
      }
    });
  }

  it("Building 8's 2022 is the year-end trial balance", () => {
    const at = (gl: string) => SEED_EXPENSES["4080"].lines.find((l) => l.glAccount === gl)!.values["2022"];
    const books: Record<string, number> = {
      "6130-8502": 24948, "6220-8502": 182900, "6030-8502": 22668, "6270-8502": 17810, "6360-8502": 52481, "6350-8502": 16995,
      "6370-8502": 15314, "6380-8502": 43963, "6510-8502": 54933, "6610-8502": 79939, "6250-8502": 122307,
    };
    for (const [gl, v] of Object.entries(books)) expect(at(gl), gl).toBe(v);
    expect(SEED_EXPENSES["4080"].opEx["2022"]).toBe(Object.values(books).reduce((a, b) => a + b, 0));
  });
});
