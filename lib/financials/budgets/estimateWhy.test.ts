import { describe, it, expect } from "vitest";
import { budgetNoteIndex, plainWhy, whyPlain } from "./estimateWhy";
import type { EstimateRow } from "./estimatesByTenant";

const line = (label: string, glAccount: string, actual: number, budget: number) =>
  ({ label, glAccount, actual, projected: null, budget, from: "account", billed: true, adminExcluded: false });
const method = {
  kind: "retail",
  basis: { cam: { expense: 116_000, gla: 10_000, sf: 1_000, prs: 10, share: 11_600, admin: 0, adminPct: 0, discountPct: 0, year: 11_600,
    lines: [line("Parking Lot Maintenance", "6420-8502", 20_000, 56_000), line("Landscaping", "6380-8502", 60_000, 60_000)] } },
} as unknown as EstimateRow["method"];
const row = {
  unitRef: "1100-34", tenant: "Shear Sensation", sqft: 1_000, method, reason: "engine reason",
  now: { cam: 667, ins: 0, ret: 0, total: 667 }, recon: { cam: 667, ins: 0, ret: 0, total: 667 }, next: { cam: 967, ins: 0, ret: 0, total: 967 },
  change: 300, changePct: 45,
  why: [{ part: "cam", now: 667, recon: 667, next: 967, catchUp: 0, budgetChange: 300, poolPct: null, overridden: false, year: 11_600, months: 12 }],
} as unknown as EstimateRow;

describe("why an estimate moved, for the tenant", () => {
  const sections = [{ name: "Reimbursable Expenses", lines: [
    { label: "Parking Lot Maintenance", mask: "6420-8502", glAccounts: ["6420-8502"] },
    { label: "Landscaping", mask: "6380-8502" },
  ] }];

  it("quotes the budget line's note on the expense driving it", () => {
    const notes = budgetNoteIndex(sections, { "Reimbursable Expenses::Parking Lot Maintenance": { text: "New parking lot expansion." } });
    expect(plainWhy(row, 2025, notes).map(whyPlain)).toEqual(["Parking Lot Maintenance (+$300/mo vs '25 actual) — New parking lot expansion."]);
  });

  it("reads a note left on the line's Big Projects row, with its size and month", () => {
    const months = new Array(12).fill(0); months[6] = 25_000;
    const withRows = [{ name: "Reimbursable Expenses", lines: [
      { label: "Parking Lot Maintenance", mask: "6420-8502", glAccounts: ["6420-8502"],
        subLines: [{ account: "Recurring", total: 5_152 }, { account: "Big Projects", total: 25_000, months }] },
    ] }];
    const notes = budgetNoteIndex(withRows, { "Reimbursable Expenses::Parking Lot Maintenance#Big Projects": { text: "new parking lot expansion" } });
    expect(plainWhy(row, 2025, notes).map(whyPlain)).toEqual(["Parking Lot Maintenance (+$300/mo vs '25 actual) — $25,000 Big Projects in Jul: new parking lot expansion."]);
    // No note: a Big Project that large is still named.
    expect(plainWhy(row, 2025, budgetNoteIndex(withRows, {})).map(whyPlain)).toEqual(["Parking Lot Maintenance (+$300/mo vs '25 actual) — includes $25,000 Big Projects in Jul."]);
  });

  it("reads plainly without a note", () => {
    expect(plainWhy(row, 2025, budgetNoteIndex(sections, {})).map(whyPlain)).toEqual(["Parking Lot Maintenance (+$300/mo vs '25 actual)."]);
  });

  it("new snow leads, with its dollars", () => {
    const withSnow = { ...row, method: { ...row.method, basis: { cam: { ...(row.method as any).basis.cam,
      lines: [...(row.method as any).basis.cam.lines, line("Snow Removal", "6370-8502", 12_000, 12_000)] } } } } as unknown as EstimateRow;
    const w = plainWhy(withSnow, 2025, budgetNoteIndex(sections, {})).map(whyPlain);
    expect(w[0]).toBe("Snow Removal (+$91/mo, full share) — left out of '26 estimate.");
    expect(w[1]).toMatch(/^Catch-up \(−\$\d+\/mo\) — apart from snow removal/);
    expect(w[2]).toMatch(/^Parking Lot Maintenance \(\+\$\d+\/mo vs '25 actual\)/);
  });

  it("new snow budgeted on the 3-year average says so", () => {
    const snowLine = { ...line("Snow Removal", "6370-8502", 12_000, 12_000), from: "snow-avg" };
    const withSnow = { ...row, method: { ...row.method, basis: { cam: { ...(row.method as any).basis.cam,
      lines: [...(row.method as any).basis.cam.lines, snowLine] } } } } as unknown as EstimateRow;
    expect(plainWhy(withSnow, 2025, budgetNoteIndex(sections, {})).map(whyPlain)[0])
      .toBe("Snow Removal (+$91/mo, full share) — left out of '26 estimate; now included at the 3-year average.");
  });

  it("snow eased in at half the average says so", () => {
    const snowLine = { ...line("Snow Removal", "6370-8502", 12_000, 6_000), from: "snow-avg", fullBudget: 12_000 };
    const withSnow = { ...row, method: { ...row.method, basis: { cam: { ...(row.method as any).basis.cam,
      lines: [...(row.method as any).basis.cam.lines, snowLine] } } } } as unknown as EstimateRow;
    expect(plainWhy(withSnow, 2025, budgetNoteIndex(sections, {})).map(whyPlain).find((s) => /Snow/.test(s)))
      .toMatch(/now included at half the 3-year average\.$/);
  });

  it("snow not on the average, eased, says half its budget", () => {
    const snowLine = { ...line("Snow Removal", "6370-8502", 12_000, 6_000), fullBudget: 12_000 };
    const withSnow = { ...row, method: { ...row.method, basis: { cam: { ...(row.method as any).basis.cam,
      lines: [...(row.method as any).basis.cam.lines, snowLine] } } } } as unknown as EstimateRow;
    expect(plainWhy(withSnow, 2025, budgetNoteIndex(sections, {})).map(whyPlain).find((s) => /Snow/.test(s)))
      .toMatch(/now included at half its budget\.$/);
  });

  it("a hand-set estimate gives its reason", () => {
    expect(plainWhy({ ...row, overridden: true, overrideNote: "Phased in" } as EstimateRow, 2025)).toEqual(["Set by hand: Phased in"]);
  });
});

describe("estimate error notes", () => {
  it("leads Wawa at Brookwood's why with the 2026 correction, only against the 2025 recon", async () => {
    const { plainWhy } = await import("./estimateWhy");
    const w = (part: string, now: number, recon: number, next: number) => ({ part, now, recon, next });
    const e = { unitRef: "2300-1883", tenant: "Wawa", overridden: true, overrideNote: "x",
      why: [w("cam", 0, 0, 0), w("ins", 116, 272, 240), w("ret", 64, 1012, 1020)] } as never;
    expect(plainWhy(e, 2025)[0]).toBe(
      "Your 2026 monthly estimates of $64 for real estate taxes and $116 for insurance were set in error at the balance due on the 2025 reconciliation, not your full share of the year's costs. "
      + "Your actual 2025 share, per the 2025 reconciliation, came to $1,012 a month for real estate taxes and $272 a month for insurance. "
      + "The 2027 estimates of $1,020 a month for real estate taxes and $240 a month for insurance are your full share of the 2027 budget. "
      + "Because 2026 was billed at the lower amounts, the 2026 reconciliation will bill the difference between what was billed and your actual 2026 share.");
    expect(plainWhy(e, 2026)[0]).not.toMatch(/in error/);
  });
});

describe("a tenant on no reconciliation says which case it is", async () => {
  const { plainWhy, reconStanding } = await import("./estimateWhy");
  const base = { unitRef: "4500-3011", tenant: "Grays Eye Care", overridden: false, recon: null, reason: "Not on a reconciliation — held at what it is billed today, no new charges",
    now: { cam: 100, ins: 0, ret: 50, total: 150 }, next: { cam: 100, ins: 0, ret: 50, total: 150 }, change: 0, changePct: 0, why: [] };
  it("a lease begun after the recon year is NEW, and the tenant's PDF gets the neutral line", () => {
    const e = { ...base, method: { kind: "new", sqft: 1200, assumption: "held", leaseFrom: "03/01/2026" } } as never;
    expect(reconStanding(e, 2025)).toMatchObject({ kind: "new", label: "New tenant · lease 03/2026" });
    expect(plainWhy(e, 2025)[0]).toMatch(/^New tenant — lease began 03\/2026, after the 2025 reconciliation/);
    expect(plainWhy(e, 2025, undefined, { tenant: true })[0]).toBe("Your lease began 03/2026, after the 2025 reconciliation, so your 2027 estimate stays at what you are billed today.");
    expect(plainWhy(e, 2025)).not.toContain(base.reason);
  });
  it("a lease begun in or before the recon year is MISSING from it — staff only", () => {
    const e = { ...base, method: { kind: "new", sqft: 1200, assumption: "held", leaseFrom: "06/01/2019" } } as never;
    expect(reconStanding(e, 2025)).toMatchObject({ kind: "missing", label: "Not on 2025 recon" });
    expect(plainWhy(e, 2025)[0]).toMatch(/check the recon roster before billing/);
    expect(plainWhy(e, 2025, undefined, { tenant: true }).join(" ")).not.toMatch(/recon roster/);
  });
  it("a tenant on the reconciliation says nothing", () => {
    expect(reconStanding({ ...base, recon: { cam: 1, ins: 0, ret: 0, total: 1 }, method: { kind: "retail" } } as never, 2025)).toBeNull();
  });
});

describe("today's estimate below the recon year's actual is said first", async () => {
  const { catchUpNote } = await import("./estimateWhy");
  // Dunkin Donuts 7010-12375: billed $1,962 today, 2025 cost $2,311, 2027 $2,280.
  const e = { unitRef: "7010-12375", overridden: false, now: { cam: 1467, ins: 0, ret: 495, total: 1962 },
    recon: { cam: 1794, ins: 0, ret: 517, total: 2311 }, next: { cam: 1705, ins: 0, ret: 575, total: 2280 }, change: 318, why: [] } as never;
  it("names the gap in dollars for staff, without figures for the tenant", () => {
    expect(catchUpNote(e, 2025)).toBe("**Catch-up** (+$349/mo) — the 2026 estimate is $349 a month below what 2025 actually cost; it was set too low.");
    expect(catchUpNote(e, 2025, { tenant: true })).toBe("Your 2026 estimate was below your actual 2025 costs, so most of the change in 2027 brings the estimate in line with actual costs.");
  });
  it("a small gap: the tenant is not told, staff still see it as a part of the change", () => {
    const small = { ...(e as object), recon: { cam: 1467, ins: 0, ret: 515, total: 1982 } } as never;
    expect(catchUpNote(small, 2025, { tenant: true })).toBeNull();
    expect(catchUpNote(small, 2025)).toBe("**Catch-up** (+$20/mo) — the 2026 estimate is $20 a month below what 2025 actually cost; it was set too low.");
  });
});
