import { describe, it, expect } from "vitest";
import { plainWhy, whyPlain } from "./estimateWhy";
import type { EstimateRow } from "./estimatesByTenant";

// THE STAFF BULLETS ADD UP TO THE CHANGE (owner, 12/2026: "please be clear and
// specific im catching too many errors and ambiguities"). Every bullet that
// names an amount is a signed part of the change against today's bill — the
// catch-up, each line, and "All other lines & rounding" — so they sum to it.
// Snow used to be counted twice: whole on its bullet AND inside the catch-up.

const line = (label: string, glAccount: string, actual: number, budget: number, extra: object = {}) =>
  ({ label, glAccount, actual, projected: null, budget, from: "account", billed: true, adminExcluded: false, ...extra });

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

const sumOf = (bullets: string[]) => bullets.reduce((a, b) => {
  const m = /\(([+−])\$([\d,]+)\/mo/.exec(b);
  return m ? a + (m[1] === "−" ? -1 : 1) * Number(m[2].replace(/,/g, "")) : a;
}, 0);

describe("the staff why adds up to the change", () => {
  it("snow stated whole, the catch-up net of it, every other line vs the recon actual", () => {
    // 2025: snow 12,000 + lot 20,000 + landscaping 60,000 = 92,000 → $767/mo share.
    // Today billed $700 (no snow). 2027: snow 12,000 + lot 56,000 + landscaping 60,000 → $1,067.
    const e = row(700, 767, 1067, [line("Snow Removal", "6370-8502", 12_000, 12_000), line("Parking Lot Maintenance", "6420-8502", 20_000, 56_000), line("Landscaping", "6380-8502", 60_000, 60_000)]);
    const w = plainWhy(e, 2025).map(whyPlain);
    expect(w[0]).toMatch(/^Snow Removal \(\+\$100\/mo, full share\) — left out of '26 estimate/);
    expect(w[1]).toMatch(/^Catch-up \(−\$33\/mo\) — apart from snow removal, the 2026 estimate is \$33 a month above what 2025 actually cost/);
    expect(w[2]).toMatch(/^Parking Lot Maintenance \(\+\$300\/mo vs '25 actual\)/);
    expect(Math.abs(sumOf(w) - e.change)).toBeLessThanOrEqual(1);
  });

  it("no snow: catch-up + lines + the rest = the change", () => {
    const e = row(600, 667, 967, [line("Parking Lot Maintenance", "6420-8502", 20_000, 56_000), line("Landscaping", "6380-8502", 60_000, 60_000)]);
    const w = plainWhy(e, 2025).map(whyPlain);
    expect(w[0]).toBe("Catch-up (+$67/mo) — the 2026 estimate is $67 a month below what 2025 actually cost; it was set too low.");
    expect(w[1]).toBe("Parking Lot Maintenance (+$300/mo vs '25 actual).");
    expect(Math.abs(sumOf(w) - e.change)).toBeLessThanOrEqual(1);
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
    expect(w[0]).toBe("Parking Lot Maintenance (+$300/mo vs '25 actual).");
  });
});
