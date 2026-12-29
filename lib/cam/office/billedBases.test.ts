// The corrected base years reach 2026 on; a sent reconciliation keeps what it
// was billed on (owner, 12/22/26: "Correct for 2026 on").

import { describe, it, expect } from "vitest";
import { reconcileBuilding } from "./compute";
import { OFFICE_RECON_FIXTURES } from "./registry";
import { assembleTenantInputs } from "./assemble";
import { BILLED_BASES, BILLED_THROUGH, poolForYear } from "./billedBases";
import { SEED_EXPENSES } from "@/lib/rentroll/baseYearExpenses";
import { CLOSED_RECON_THROUGH } from "../reconYears";

const due = (code: string, books: boolean) => {
  const fx = OFFICE_RECON_FIXTURES[code], y = fx.byYear[2025];
  const pool = books ? fx.pool : poolForYear(fx.pool, 2025);
  const r = reconcileBuilding(pool, assembleTenantInputs(y.roster, 2025, y.leaseConfig, y.resets ?? {}, {}), 2025);
  return Object.fromEntries(r.tenants.map((t) => [t.unitRef, Math.round(t.opexAmountDue)]));
};

describe("base years as billed", () => {
  it("lays the old columns over a closed year only", () => {
    const pool = OFFICE_RECON_FIXTURES["4060"].pool;
    expect(poolForYear(pool, 2026)).toBe(pool);
    expect(pool.values["6250-8502"]["2022"]).toBe(155748);
    const sent = poolForYear(pool, 2025);
    expect(sent.values["6250-8502"]["2022"]).toBe(151037);
    expect(sent.values["6250-8502"]["2025"]).toBe(pool.values["6250-8502"]["2025"]);
    // A property never corrected is the same pool, and 4080's 2022 correction
    // reaches 2025 too.
    expect(poolForYear(OFFICE_RECON_FIXTURES["4070"].pool, 2025)).toBe(OFFICE_RECON_FIXTURES["4070"].pool);
    expect(BILLED_BASES["4080"]["2022"]).toBeUndefined();
    expect(BILLED_THROUGH).toBeLessThanOrEqual(CLOSED_RECON_THROUGH);
  });

  it("every overlaid account exists on the pool", () => {
    for (const [code, ys] of Object.entries(BILLED_BASES)) for (const [y, m] of Object.entries(ys)) for (const [a, v] of Object.entries(m)) {
      expect(OFFICE_RECON_FIXTURES[code].pool.values[a]?.[y], `${code} ${y} ${a}`).toBeDefined();
      expect(OFFICE_RECON_FIXTURES[code].pool.values[a][y]).not.toBe(v);
    }
  });

  it("moves the eleven base-2022 / 2023 tenants, all in our favour, and no one else", () => {
    const moved: Record<string, [number, number]> = {};
    for (const code of ["4060", "4080", "40A0"]) {
      const was = due(code, false), now = due(code, true);
      for (const u of Object.keys(was)) if (was[u] !== now[u]) moved[u] = [was[u], now[u]];
    }
    expect(moved).toEqual({
      "4060-205": [872, 1062], "4060-207": [880, 1072], "4060-210": [1376, 1960], "4060-211": [1022, 1455], "4060-401": [7784, 9478],
      "4080-100": [1445, 1515], "4080-107": [1098, 1151], "4080-111": [1126, 1181], "4080-117": [6700, 7026], "4080-305": [7601, 7971],
      "40A0-205": [348, 786],
    });
  });

  it("the totals are the sum of the property's own lines", () => {
    for (const code of ["4060", "4080", "40A0"]) for (const y of ["2022", "2023"]) {
      const p = SEED_EXPENSES[code], at = (f: (gl: string) => boolean) => p.lines.filter((l) => !l.separateCharge && f(l.glAccount)).reduce((a, l) => a + (l.values[y] ?? 0), 0);
      expect(p.opEx[y], `${code} ${y}`).toBe(at((g) => !g.endsWith("-95")));
      if (code === "40A0" && y === "2022") continue;
      expect(Math.abs(p.opExGrossedUp[y] - at((g) => g.endsWith("-95") || !/^(6610|6250)-/.test(g))), `${code} ${y} grossed up`).toBeLessThanOrEqual(1);
    }
  });
});
