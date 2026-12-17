import { describe, it, expect } from "vitest";
import { compareLines, compareTenants, ties, workbookFactor } from "./backtest";
import { reconcileBuilding } from "./compute";
import { OFFICE_RECON_FIXTURES } from "./registry";
import { assembleTenantInputs } from "./assemble";
import { poolWithGlYear } from "./glYear";

const fx = OFFICE_RECON_FIXTURES["4070"];
const y = fx.byYear[2025];
const tenants = assembleTenantInputs(y.roster, 2025, y.leaseConfig, y.resets);
const sent = reconcileBuilding(fx.pool, tenants, 2025);

describe("the back-test", () => {
  it("reads the workbook's gross-up factor (4070 2025: x1.417)", () => {
    expect(workbookFactor(fx.pool, 2025)).toBe(1.417);
  });
  it("a GL equal to the workbook ties, tenant by tenant", () => {
    const byAccount: Record<string, number> = {};
    for (const l of fx.pool.opexLines) byAccount[l.glAccount] = fx.pool.values[l.glAccount]?.["2025"] ?? 0;
    byAccount[fx.pool.retAccount] = fx.pool.values[fx.pool.retAccount]?.["2025"] ?? 0;
    const auto = reconcileBuilding(poolWithGlYear(fx.pool, { year: 2025, byAccount, through: 12, factor: 1.417, avgOccupancy: 0.67 }, { replace: true }), tenants, 2025);
    const lines = compareLines(fx.pool, 2025, byAccount);
    const ts = compareTenants(sent, auto);
    expect(lines.every((l) => Math.abs(l.diff) <= 1)).toBe(true);
    expect(ts.every((t) => Math.abs(t.diff) <= 5)).toBe(true);
    expect(ties({ gl: "ok", lines, tenants: ts })).toBe(true);
  });
  it("a GL that differs names the line, and the tenants it moved say why", () => {
    const byAccount: Record<string, number> = {};
    for (const l of fx.pool.opexLines) byAccount[l.glAccount] = fx.pool.values[l.glAccount]?.["2025"] ?? 0;
    byAccount[fx.pool.retAccount] = (fx.pool.values[fx.pool.retAccount]?.["2025"] ?? 0) + 20_000;
    const auto = reconcileBuilding(poolWithGlYear(fx.pool, { year: 2025, byAccount, through: 12, factor: 1.417, avgOccupancy: 0.67 }, { replace: true }), tenants, 2025);
    const lines = compareLines(fx.pool, 2025, byAccount);
    expect(lines.find((l) => l.account === fx.pool.retAccount)!.diff).toBe(20_000);
    const ts = compareTenants(sent, auto);
    const moved = ts.filter((t) => Math.abs(t.diff) > 5);
    expect(moved.length).toBeGreaterThan(0);
    expect(moved[0].causes[0]).toMatch(/^RET due \+\$/);
    expect(ties({ gl: "ok", lines, tenants: ts })).toBe(false);
  });
  it("no full-year GL never 'ties'", () => {
    expect(ties({ gl: "partial", lines: [], tenants: [] })).toBe(false);
  });
});
