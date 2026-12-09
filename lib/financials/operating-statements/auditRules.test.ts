// The 12/9/26 audit of the Flags rules — each a class of wrong flag.
import { describe, it, expect } from "vitest";
import { checkableProperties, YEAR_END_ADJUSTMENT } from "./rentCheckRun";
import { codingChecks } from "./codingChecks";

const snap = (month: string, codes: string[]) => ({ reportTo: `${month}-28`, reportMonth: month, uploadedAt: `${month}-28T00:00:00Z`, properties: codes.map((c) => ({ propertyCode: c, units: [] })) }) as any;

describe("billing check — a roll only judges a month it is close to", () => {
  it("a month before any roll, or two months older, is not judged", () => {
    const snaps = [snap("2026-09", ["4080"]), snap("2026-10", ["4080", "2300"])];
    expect([...checkableProperties(snaps, "2026-03")]).toEqual([]);
    expect(checkableProperties(snaps, "2026-10").has("4080")).toBe(true);
    expect(checkableProperties(snaps, "2026-11").has("2300")).toBe(true); // October's roll judges November
    expect(checkableProperties(snaps, "2026-12").has("2300")).toBe(false);
  });
  it("January needs a roll of that January", () => {
    expect(checkableProperties([snap("2026-12", ["4080"])], "2027-01").size).toBe(0);
  });
  it("year-end recon true-ups are not monthly billing", () => {
    expect(YEAR_END_ADJUSTMENT.test("Year End CAM Adjustment 2025")).toBe(true);
    expect(YEAR_END_ADJUSTMENT.test("YEC")).toBe(true);
    expect(YEAR_END_ADJUSTMENT.test("Base Rent")).toBe(false);
  });
});

describe("paid twice — two bills that say different things are two bills", () => {
  const line = { key: "R::Electric", section: "R", label: "Electric", role: "reimbursable-expense" as const, mask: "6110-*", accounts: ["6110-8502"], ytdActual: 1000 };
  const tx = (date: string, description: string) => ({ month: 3, date, vendor: "PECO", description: `PECO — ${description}`, ref: "CK1234", amount: 500 });
  it("same check, different bills → not flagged", () => {
    const f = codingChecks({ period: 4, lines: [line], cy: { "6110-8502": [tx("2026-03-02", "Jan service"), tx("2026-03-02", "Feb service")] } as any });
    expect(f.filter((x) => x.kind === "duplicate")).toHaveLength(0);
  });
  it("same bill twice → flagged", () => {
    const f = codingChecks({ period: 4, lines: [line], cy: { "6110-8502": [tx("2026-03-02", "Feb service"), tx("2026-03-03", "Feb service")] } as any });
    expect(f.filter((x) => x.kind === "duplicate")).toHaveLength(1);
  });
});

import { seasonalTrendFlags } from "./flagRules";
import { trendFlags } from "./trends";

describe("trend '?' — lines that move for a reason", () => {
  it("the management fee follows revenue — no trend '?'", () => {
    expect(seasonalTrendFlags("non-reimbursable-expense", { label: "Management Fee", mask: "6610-*" }, 5, 9_000, ["Jumped: $9,000 vs ~$4,000 a month before"], 5_000)).toEqual([]);
  });
  it("a three-payroll month is not a jump", () => {
    const h = [4_000, 4_000, 4_000, 4_000, 6_000];
    expect(seasonalTrendFlags("non-reimbursable-expense", { label: "Salaries & Wages", mask: "6010-*" }, 5, 6_000, ["Jumped: $6,000 vs ~$4,000 a month before"], 2_000, h)).toEqual([]);
  });
  it("insurance at a new premium is the prepaid check's, a double expense is still flagged", () => {
    const L = { label: "Insurance", mask: "6510-*" };
    expect(seasonalTrendFlags("non-reimbursable-expense", L, 11, 1_400, ["Jumped: $1,400 vs ~$1,000 a month before"], 400, [1_000, 1_000, 1_000, 1_000, 1_000, 1_000, 1_000, 1_000, 1_000, 1_000, 1_400])).toEqual([]);
    expect(seasonalTrendFlags("non-reimbursable-expense", L, 5, 13_000, [], 12_000, [1_000, 1_000, 1_000, 1_000, 13_000])).toHaveLength(1);
  });
  it("a new level, once settled, is not 'jumped' every month after", () => {
    expect(trendFlags([500, 500, 500, 900, 900, 900, 920], [])).toEqual([]);
  });
});

import { billingFlagReason as _bfr } from "./rentCheckRun";
describe("quarterly-billed tenants", () => {
  it("Wawa's quarterly CAM charge is not a rent-roll billing error", () => {
    const row = (unitRef: string, tenant: string, status: string, variance: number) =>
      ({ unitRef, suite: unitRef.split("-")[1], tenant, status, variance, billed: variance, expected: 0 }) as never;
    const res = { rows: [row("9510-406", "Wawa #97", "unexpected", 16567)] } as never;
    expect(_bfr(res, "cam", 500)).toBeNull();
    const other = { rows: [row("9510-410", "Other Tenant", "not-billed", -2000)] } as never;
    expect(_bfr(other, "cam", 500)).not.toBeNull();
  });
});
