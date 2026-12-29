// Snow billed straight to the tenant (owner, 12/28/26: the direct invoices are
// going out): from the lease's effective month none of it is reconciled — not
// this year's cost, not the base year's. Every other line keeps its base year.

import { describe, it, expect } from "vitest";
import { reconcileBuilding, reconcileTenant, snowExclusionFraction } from "./compute";
import { isDirectSnowBill, snowDirectNote, snowInOpex } from "./snowDirect";
import { reconcileInterimTenant } from "./interim";
import { officeLineRecoveries, OFFICE_PARTS } from "./lineRecovery";
import type { ReconScheduleLine } from "./types";
import { POOL_4070_WORKBOOK, TENANTS_4070_2025 } from "./seed/4070";

const YEAR = 2025;
const r2 = (n: number) => Math.round(n * 100) / 100;
// A normal base-year tenant (base 2022) at 4070.
const base = () => ({ ...TENANTS_4070_2025.find((t) => t.unitRef === "4070-103")! });
const snowOf = (lines: ReconScheduleLine[]) => lines.find((l) => /^6370/.test(l.glAccount))!;
const plain = reconcileTenant(POOL_4070_WORKBOOK, base(), YEAR);
const snowPlain = snowOf(plain.opexLines);
// The year's snow as it fell: three quarters in January–February, the rest in December.
const months = [0.5, 0.25, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0.25].map((x) => x * snowPlain.actual);
const byMonth = { ...POOL_4070_WORKBOOK, snowMonths: { year: YEAR, nets: months } };

describe("the calendar fraction a budget year reads", () => {
  it("is 0 before, prorates in-year by month, and is 1 after", () => {
    const ex = { effectiveMonth: 5, effectiveYear: 2026 };
    expect(snowExclusionFraction(ex, 2025)).toBe(0);
    expect(snowExclusionFraction(ex, 2026)).toBe((13 - 5) / 12);
    expect(snowExclusionFraction(ex, 2027)).toBe(1);
    expect(snowExclusionFraction(null, 2027)).toBe(0);
    expect(snowExclusionFraction({ effectiveMonth: 1, effectiveYear: 2026 }, 2026)).toBe(1);
  });
});

describe("snow billed direct in the reconciliation", () => {
  it("after the effective year, no snow is billed and nothing else moves", () => {
    const r = reconcileTenant(POOL_4070_WORKBOOK, { ...base(), snowExclusion: { effectiveMonth: 3, effectiveYear: 2024 } }, YEAR);
    expect(snowOf(r.opexLines)).toMatchObject({ baseCost: 0, actual: 0, netIncrease: 0 });
    expect(r2(plain.opexNetIncrease - r.opexNetIncrease)).toBe(r2(snowPlain.netIncrease));
    expect(snowPlain.netIncrease).toBeGreaterThan(0); // this tenant did pay for snow
    expect(r.snowDirect?.kept).toBe(0);
    for (const l of r.opexLines) {
      if (/^6370/.test(l.glAccount)) continue;
      expect(l).toEqual(plain.opexLines.find((x) => x.glAccount === l.glAccount));
    }
  });

  it("in the effective year, only snow from the effective month on comes out", () => {
    const r = reconcileTenant(byMonth, { ...base(), snowExclusion: { effectiveMonth: 10, effectiveYear: YEAR } }, YEAR);
    const snow = snowOf(r.opexLines);
    expect(r2(snow.actual)).toBe(r2(snowPlain.actual * 0.75)); // January–February stay
    expect(snow.baseCost).toBe(snowPlain.baseCost);            // over the whole base year
    expect(r.snowDirect?.kept).toBeCloseTo(0.75, 6);
  });

  it("a lease changed after the year's snow fell bills exactly what it did before", () => {
    const early = { ...POOL_4070_WORKBOOK, snowMonths: { year: YEAR, nets: [snowPlain.actual, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] } };
    const r = reconcileTenant(early, { ...base(), snowExclusion: { effectiveMonth: 10, effectiveYear: YEAR } }, YEAR);
    expect(r2(r.opexAmountDue)).toBe(r2(plain.opexAmountDue));
  });

  it("does nothing before the effective year", () => {
    const r = reconcileTenant(POOL_4070_WORKBOOK, { ...base(), snowExclusion: { effectiveMonth: 1, effectiveYear: 2030 } }, YEAR);
    expect(r.snowDirect).toBeUndefined();
    expect(r2(r.opexAmountDue)).toBe(r2(plain.opexAmountDue));
  });

  it("a FINAL typed on the recon page does not put the snow back", () => {
    const r = reconcileTenant(POOL_4070_WORKBOOK, { ...base(), snowExclusion: { effectiveMonth: 1, effectiveYear: YEAR } }, YEAR, { [snowPlain.glAccount]: 90_000 });
    expect(snowOf(r.opexLines).netIncrease).toBe(0);
  });

  it("a stop on the total, and a full-NNN lease, leave it out too", () => {
    const snowExclusion = { effectiveMonth: 1, effectiveYear: YEAR };
    const total = { ...base(), aggregateBaseYear: true };
    const a0 = reconcileTenant(POOL_4070_WORKBOOK, total, YEAR), a1 = reconcileTenant(POOL_4070_WORKBOOK, { ...total, snowExclusion }, YEAR);
    expect(r2(a0.opexActualTotal - a1.opexActualTotal)).toBe(r2(snowPlain.actual));
    expect(r2(a0.opexBaseTotal - a1.opexBaseTotal)).toBe(r2(snowPlain.baseCost));
    const nnn = { ...base(), noBaseStop: true };
    const n0 = reconcileTenant(POOL_4070_WORKBOOK, nnn, YEAR), n1 = reconcileTenant(POOL_4070_WORKBOOK, { ...nnn, snowExclusion }, YEAR);
    expect(r2(n0.opexNetIncrease - n1.opexNetIncrease)).toBe(r2(snowPlain.actual));
  });

  it("with no months to read, both sides go by the calendar", () => {
    expect(snowInOpex({ effectiveMonth: 7, effectiveYear: 2025 }, 2025, null)).toEqual({ actual: 0.5, base: 0.5 });
  });
});

describe("the move-out final bill", () => {
  const raw: Record<string, number> = {};
  for (const l of POOL_4070_WORKBOOK.opexLines) raw[l.glAccount] = POOL_4070_WORKBOOK.values[l.glAccount]?.["2025"] ?? 0;
  const run = (snowExclusion: { effectiveMonth: number; effectiveYear: number } | null) => reconcileInterimTenant({
    pool: POOL_4070_WORKBOOK, tenant: { ...base(), occPct: 1, recoveryPct: 1, snowExclusion }, reconYear: YEAR,
    ytdRawByAccount: raw, occupiedMonths: 12, asOfMonth: 12, snowMonths: months,
  });
  it("leaves the direct snow out of it", () => {
    expect(snowOf(run(null).opexLines).actual).toBe(snowPlain.actual);
    expect(snowOf(run({ effectiveMonth: 1, effectiveYear: YEAR }).opexLines).actual).toBe(0);
    expect(r2(snowOf(run({ effectiveMonth: 6, effectiveYear: YEAR }).opexLines).actual)).toBe(r2(snowPlain.actual * 0.75));
  });
});

describe("a direct snow bill is never escrow", () => {
  const ex = { effectiveMonth: 10, effectiveYear: 2026 };
  it("from the effective month, by its wording or its SN code", () => {
    expect(isDirectSnowBill(ex, 2026, 12, "SNO to 4060-207")).toBe(true);
    expect(isDirectSnowBill(ex, 2027, 1, "Snow Removal Dec 2026")).toBe(true);
    expect(isDirectSnowBill(ex, 2026, 12, "CAM to 4060-207")).toBe(false); // the monthly estimate
    expect(isDirectSnowBill(ex, 2026, 9, "SNO to 4060-207")).toBe(false);  // before the lease changed
    expect(isDirectSnowBill(null, 2026, 12, "SNO to 4060-207")).toBe(false);
  });
});

describe("what the statement says, and where the snow went", () => {
  it("one sentence, by whether any snow is still in the year", () => {
    expect(snowDirectNote({ effectiveMonth: 10, effectiveYear: 2026 }, 2027)).toBe("Snow Removal is billed separately under the lease and is not part of this reconciliation.");
    expect(snowDirectNote({ effectiveMonth: 10, effectiveYear: 2026 }, 2026)).toBe("Snow Removal is billed separately under the lease from October 2026; only snow costs before then are in this reconciliation.");
  });
  it("Recoveries by line names it, never as gross-up", () => {
    const t = { ...base(), snowExclusion: { effectiveMonth: 1, effectiveYear: YEAR } };
    const g = officeLineRecoveries(POOL_4070_WORKBOOK, reconcileBuilding(POOL_4070_WORKBOOK, [t], YEAR), undefined, "Building 7");
    const row = g.lines.find((r) => /snow/i.test(r.label))!;
    expect(row.recovered).toBe(0);
    expect(row.parts.find((p) => p.label === OFFICE_PARTS.direct)!.amount).toBeCloseTo(snowPlain.actual * (t.proRataPct / 100) * t.recoveryPct, 0);
    expect(row.parts.some((p) => p.label === OFFICE_PARTS.grossUp)).toBe(false);
    expect(r2(row.parts.reduce((a, p) => a + p.amount, 0))).toBeCloseTo(row.expense, 0);
  });
});
