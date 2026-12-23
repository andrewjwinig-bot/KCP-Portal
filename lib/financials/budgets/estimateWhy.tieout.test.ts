import { describe, it, expect } from "vitest";
import { lowEstimate, plainWhy, whyPlain } from "./estimateWhy";
import type { EstimateRow } from "./estimatesByTenant";

// THE STAFF BULLETS ADD UP TO THE CHANGE (owner, 12/2026: "please be clear and
// specific im catching too many errors and ambiguities"). Every bullet that
// names an amount is a signed part of the change against today's bill — the
// catch-up, each line, and "All other lines & rounding" — so they sum to it.
// Snow used to be counted twice: whole on its bullet AND inside the catch-up.

const line = (label: string, glAccount: string, actual: number, budget: number, extra: object = {}) =>
  ({ label, glAccount, actual, projected: actual, budget, from: "account", billed: true, adminExcluded: false, ...extra });

function row(nowCam: number, reconCam: number, nextCam: number, lines: ReturnType<typeof line>[]): EstimateRow {
  const share = lines.reduce((a, l) => a + l.budget, 0) / 10;
  return {
    unitRef: "1100-34", tenant: "Test", sqft: 1_000, reason: "engine reason",
    method: { kind: "retail", basis: { cam: { expense: share * 10, gla: 10_000, sf: 1_000, prs: 10, share, admin: 0, adminPct: 0, discountPct: 0, year: share, lines } } },
    now: { cam: nowCam, ins: 0, ret: 0, total: nowCam }, recon: { cam: reconCam, ins: 0, ret: 0, total: reconCam },
    next: { cam: nextCam, ins: 0, ret: 0, total: nextCam },
    change: nextCam - nowCam, changePct: null,
    why: [{ part: "cam", now: nowCam, recon: reconCam, next: nextCam, catchUp: reconCam - nowCam, budgetChange: nextCam - reconCam, poolPct: null, overridden: false, year: nextCam * 12, months: 12 }],
  } as unknown as EstimateRow;
}

describe("the staff why names the lines (owner, 12/2026: no Catch-up)", () => {
  it("snow stated whole, every other line vs the recon actual, no Catch-up", () => {
    // 2025: snow 12,000 + lot 20,000 + landscaping 60,000 = 92,000 → $767/mo share.
    // Today billed $700 (no snow). 2027: snow 12,000 + lot 56,000 + landscaping 60,000 → $1,067.
    const e = row(700, 767, 1067, [line("Snow Removal", "6370-8502", 12_000, 12_000), line("Parking Lot Maintenance", "6420-8502", 20_000, 56_000), line("Landscaping", "6380-8502", 60_000, 60_000)]);
    const w = plainWhy(e, 2025).map(whyPlain);
    // Biggest dollar impact first (owner, 12/2026).
    expect(w[0]).toMatch(/^Parking Lot Maint\. \(\+\$300\/mo vs '26\)/);
    expect(w[1]).toMatch(/^Snow \(\+\$100\/mo\) — new in '27/);
    expect(w.join(" ")).not.toMatch(/Catch-up|All other lines & rounding/);
  });

  it("no snow: only the named lines — no Catch-up, no remainder", () => {
    const e = row(600, 667, 967, [line("Parking Lot Maintenance", "6420-8502", 20_000, 56_000), line("Landscaping", "6380-8502", 60_000, 60_000)]);
    const w = plainWhy(e, 2025).map(whyPlain);
    expect(w).toEqual(["Parking Lot Maint. (+$300/mo vs '26)."]);
  });

  it("the tenant's version carries no catch-up figures and no rounding line", () => {
    const e = row(600, 667, 967, [line("Parking Lot Maintenance", "6420-8502", 20_000, 56_000), line("Landscaping", "6380-8502", 60_000, 60_000)]);
    const t = plainWhy(e, 2025, undefined, { tenant: true }).join(" ");
    expect(t).not.toMatch(/Catch-up|rounding/);
  });
});

describe("a mixed centre (7010) carries no catch-up", () => {
  it("no Catch-up and no rounding remainder — only the named lines", () => {
    const e = { ...row(600, 667, 967, [line("Parking Lot Maintenance", "6420-8502", 20_000, 56_000), line("Landscaping", "6380-8502", 60_000, 60_000)]), unitRef: "7010-12301", portion: "retail" } as EstimateRow;
    const w = plainWhy(e, 2025).map(whyPlain);
    expect(w.join(" ")).not.toMatch(/Catch-up|All other lines & rounding/);
    expect(w[0]).toBe("Parking Lot Maint. (+$300/mo vs '26).");
  });
});

describe("a charge settled at reconciliation is never read as a monthly change (McDonald's 4500-2851 RET, 12/22/26)", () => {
  const e = row(600, 667, 967, [line("Parking Lot Maintenance", "6420-8502", 20_000, 56_000), line("Landscaping", "6380-8502", 60_000, 60_000)]);
  // This year's bill at the tenant's 10%: $7,000.
  (e.method as any).basis.ret = { expense: 83_140, projected: 70_000, prs: 10, gla: 10_000, sf: 1_000, share: 8_314, admin: 0, adminPct: 0, discountPct: 0, year: 8_314 };
  // Booked as ONE May amount: months = 1.
  e.why.push({ part: "ret", now: 0, recon: 590, next: 0, catchUp: 590, budgetChange: -590, poolPct: null, overridden: false, annual: 8_314, year: 8_314, months: 1 } as never);

  it("staff: the monthly lines, then RET by the year", () => {
    expect(plainWhy(e, 2025).map(whyPlain)).toEqual([
      "Parking Lot Maint. (+$300/mo vs '26).",
      "RET settled at recon — $8,314/yr vs $7,000 in '26.",
    ]);
  });
  it("the tenant's PDF never carries it", () => {
    expect(plainWhy(e, 2025, undefined, { tenant: true }).join(" ")).not.toMatch(/recon —|Real Estate Taxes|RET/);
  });
});

describe("the why compares with THIS year, never 2025 (owner, 12/22/26)", () => {
  // Cleaning: 50,810 in 2025, 42,829 this year, 39,761 budgeted — it is DOWN.
  const e = row(500, 600, 900, [line("Parking Lot Cleaning", "6330-8502", 20_000, 39_761, { projected: 42_829 }), line("Security", "6350-8502", 50_000, 68_239, { projected: 50_000 })]);
  it("a line down on this year is not a reason for an increase", () => {
    const w = plainWhy(e, 2025).map(whyPlain);
    expect(w[0]).toMatch(/^Security \(\+\$152\/mo vs '26\)/);
    expect(w.join(" ")).not.toMatch(/Cleaning|'25/);
  });
  it("an estimate billed below cost is a LOW tag, not a line in the why", () => {
    expect(lowEstimate(e)).toEqual({ cost: 774, billed: 500 });
    expect(plainWhy(e, 2025).join(" ")).not.toMatch(/set low|costing/);
  });
  it("no tag under $50 a month or 10% of the bill", () => {
    const billed = (n: number) => ({ ...e, why: e.why.map((w) => ({ ...w, now: w.part === "cam" ? n : 0 })) });
    expect(lowEstimate(billed(740))).toBeNull();
    expect(lowEstimate(billed(715))).toBeNull();
    expect(lowEstimate(billed(690))).toEqual({ cost: 774, billed: 690 });
  });
});

describe("a tenant there part of the year (DKMNK, 9510-424, ten months)", () => {
  it("each line is cut to its months — a flat line is no reason", () => {
    const e = row(500, 600, 500, [line("Trash Removal", "6270-8502", 30_000, 30_000), line("Security", "6350-8502", 30_000, 30_000)]);
    e.why[0] = { ...e.why[0], year: 5_000, months: 10 };
    expect(plainWhy({ ...e, change: 40 }, 2025).join(" ")).not.toMatch(/Trash|Security/);
  });
});
