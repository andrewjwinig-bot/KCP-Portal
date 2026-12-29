import { describe, it, expect } from "vitest";
import { estimateSupportOf, estimateSupportPdf, explainedOnly, tenantWhy } from "./estimateSupportPdf";
import { budgetNoteIndex } from "./estimateWhy";
import type { EstimateRow } from "./estimatesByTenant";

// A synthetic retail tenant — the same shape the CAM Estimates card holds.
const line = (label: string, glAccount: string, actual: number, budget: number, from = "account") =>
  ({ label, glAccount, actual, projected: actual, budget, from, billed: true, adminExcluded: false });
const method = {
  kind: "retail",
  basis: { cam: { expense: 128_000, gla: 10_000, sf: 1_000, prs: 10, share: 12_800, admin: 0, adminPct: 0, discountPct: 0, year: 12_800,
    lines: [line("Parking Lot Maintenance", "6420-8502", 20_000, 56_000), line("Landscaping", "6380-8502", 60_000, 60_000),
      line("Snow Removal", "6370-8502", 12_000, 12_000, "snow-avg")] } },
} as unknown as EstimateRow["method"];
const row = {
  unitRef: "1100-34", tenant: "Shear Sensation", sqft: 1_000, method, reason: "engine reason",
  now: { cam: 667, ins: 0, ret: 0, total: 667 }, recon: { cam: 767, ins: 0, ret: 0, total: 767 }, next: { cam: 1_065, ins: 0, ret: 0, total: 1_065 },
  change: 398, changePct: 60,
  why: [{ part: "cam", now: 667, recon: 767, next: 1_065, catchUp: 100, budgetChange: 300, poolPct: null, overridden: false, year: 12_800, months: 12 }],
} as unknown as EstimateRow;
const sections = [{ name: "Reimbursable Expenses", lines: [
  { label: "Parking Lot Maintenance", mask: "6420-8502", glAccounts: ["6420-8502"] },
] }];
const snowAverage = { years: [{ year: 2024, total: 44_290 }, { year: 2025, total: 47_294 }, { year: 2026, from: "reprojection", total: 22_900 }], average: 38_161 };

describe("the Why, as a tenant reads it — increases downplayed", () => {
  it("drops the monthly increase and our budget's figures, keeps the note", () => {
    expect(tenantWhy("Parking Lot Maintenance (+$377/mo) — $25,000 Big Projects in Jul: new parking lot expansion."))
      .toBe("Parking Lot Maintenance — budgeted for new parking lot expansion.");
    expect(tenantWhy("Parking Lot Maintenance (+$377/mo) — includes $25,000 Big Projects in Jul.")).toBe("Parking Lot Maintenance.");
    expect(tenantWhy("Landscaping (+$40/mo) — new contract; includes $5,000 Big Projects in Apr.")).toBe("Landscaping — budgeted for new contract.");
    expect(tenantWhy("Cap Ex Amortization (2021 Project) (+$300/mo) — new capital amortization, billed '21–'31.")).toBe("Cap Ex Amortization (2021 Project) — new capital amortization, billed '21–'31.");
    expect(tenantWhy("Electric (Common) (+$14/mo).")).toBe("Electric (Common).");
    expect(tenantWhy("Snow Removal (+$179/mo) — left out of '26 estimate.")).toBe("Snow Removal — now included in the monthly estimate.");
    expect(tenantWhy("Snow Removal — not in the '26 estimate; now included at the 3-year average.")).toBe("Snow Removal — now included in the monthly estimate at the 3-year average.");
    expect(tenantWhy("Snow Removal (+$90/mo) — left out of '26 estimate; now included at half the 3-year average.")).toBe("Snow Removal — a portion now included in the monthly estimate.");
    expect(tenantWhy("Snow Removal (+$90/mo) — left out of '26 estimate; now included at half its budget."))
      .toBe("Snow Removal — a portion now included in the monthly estimate.");
    expect(tenantWhy("Snow Removal — a portion now included in the monthly estimate."))
      .toBe("Snow Removal — a portion now included in the monthly estimate.");
    expect(tenantWhy("Parking Lot Maint. (+$377/mo vs '26) — $25,000 for new parking lot expansion."))
      .toBe("Parking Lot Maintenance — budgeted for new parking lot expansion.");
    const once = tenantWhy("Parking Lot Maintenance (+$377/mo) — $25,000 Big Projects in Jul: new parking lot expansion.");
    expect(tenantWhy(once)).toBe(once);
  });
  it("leaves an explanation's own figures alone", () => {
    const wawa = "Your 2026 monthly estimates of $64 for real estate taxes and $116 for insurance were set in error at the balance due on the 2025 reconciliation, not your full share of the year's costs. Your actual 2025 share, per the 2025 reconciliation, came to $1,012 a month for real estate taxes and $272 a month for insurance.";
    expect(tenantWhy(wawa)).toBe(wawa);
  });
});

describe("a tenant's CAM estimate backup", () => {
  const d = estimateSupportOf(row, {
    year: 2027, reconYear: 2025, propertyName: "Parkwood Commons", propertyCode: "1100",
    notes: budgetNoteIndex(sections, { "Reimbursable Expenses::Parking Lot Maintenance": { text: "New parking lot expansion." } }),
    snowAverage,
  });

  it("carries the three years, a month, with a total", () => {
    expect(d.history.map((h) => [h.label, h.recon, h.now, h.next])).toEqual([
      ["Common Area Maintenance", 767, 667, 1_065],
      ["Total a month", 767, 667, 1_065],
    ]);
  });

  it("says why, in the card's own words — and gives away no budget line by line", () => {
    expect(d.why).toContain("Snow Removal — now included in the monthly estimate at the 3-year average.");
    expect(d.why).toContain("Parking Lot Maintenance — budgeted for new parking lot expansion.");
    expect(Object.keys(d)).not.toContain("lines");
    expect(JSON.stringify(d)).not.toContain("56000");
  });

  it("explains snow once, with the years behind the average", () => {
    // 2027 eases snow in at half the average (`SNOW_ESTIMATE_SHARE`).
    expect(d.snow).toBe("Snow removal has always been part of CAM and settled at reconciliation. Starting in 2027, a portion of the expected cost is included in your monthly estimate, based on the property's three-year average (2024 $44,290 · 2025 $47,294 · 2026 $22,900 projected), to reduce the balance due at year-end.");
  });

  it("renders, one tenant or several", async () => {
    const one = await estimateSupportPdf([d], "December 7, 2026");
    const two = await estimateSupportPdf([d, { ...d, tenant: "Second Tenant", snow: undefined }], "December 7, 2026");
    expect(one.size).toBeGreaterThan(2_000);
    expect(two.size).toBeGreaterThan(one.size);
  });
});

describe("one page per tenant, always", () => {
  it("fits a long why on one page, shrinking or dropping the chart", async () => {
    const d = estimateSupportOf(row, { year: 2027, reconYear: 2025, propertyName: "Parkwood Commons", propertyCode: "1100", snowAverage });
    const many = { ...d, why: [...d.why, ...Array.from({ length: 6 }, (_, i) =>
      `Line ${i} — budgeted for a complete mill and overlay of the rear lot, re-striping and new ADA ramps at both entrances, with sealing to follow.`)] };
    for (const s of [d, many]) {
      const blob = await estimateSupportPdf([s], "December 7, 2026");
      const text = Buffer.from(await blob.arrayBuffer()).toString("latin1");
      expect((text.match(/\/Type \/Page\b/g) ?? []).length).toBe(1);
    }
  });
});

describe("only explained changes reach the tenant", () => {
  it("drops a bare line name, keeps a reason", () => {
    expect(explainedOnly(["Snow Removal — a portion now included in the monthly estimate.", "Parking Lot Cleaning.", "Parking Lot Maintenance — budgeted for new parking lot expansion."]))
      .toEqual(["Snow Removal — a portion now included in the monthly estimate.", "Parking Lot Maintenance — budgeted for new parking lot expansion."]);
  });
});

import { tenantWhy as tw } from "./estimateSupportPdf";
describe("tenantWhy reads the tightened snow line", () => {
  it("never says new / avg to a tenant", () => {
    expect(tw("Snow Removal (+$90/mo) — new in '27, half the 3-yr avg.")).toBe("Snow Removal — a portion now included in the monthly estimate.");
    expect(tw("Snow Removal (+$90/mo) — new in '27, 3-yr avg.")).toBe("Snow Removal — now included in the monthly estimate at the 3-year average.");
    expect(tw("Snow Removal (+$90/mo) — new in '27.")).toBe("Snow Removal — now included in the monthly estimate.");
  });
});

describe("tenantWhy spells snow out", () => {
  it("the staff 'Snow' reads 'Snow Removal' to a tenant", () => {
    expect(tw("Snow (+$90/mo) — new in '27, half the 3-yr avg.")).toBe("Snow Removal — a portion now included in the monthly estimate.");
  });
});

describe("tenantWhy — RET reads in full for a tenant", () => {
  it("RET → Real Estate Taxes", () => {
    expect(tw("RET (+$60/mo vs '26) — budgeted for the 2027 reassessment.")).toMatch(/^Real Estate Taxes/);
    expect(tw("INS (+$12/mo vs '26).")).toMatch(/^Insurance/);
  });
});
