import { describe, it, expect } from "vitest";
import { vacantSfByMonth, vacantSfToday, defaultRate, monthsAt, resolveRate, rateKey, isVacancyUtilitiesLine, sharedRateFor } from "./vacancyUtilities";
import type { RentRow } from "./leaseRevenue";

const row = (unitRef: string, sqft: number, rentFrom: number | null, status: RentRow["status"]): RentRow => ({
  unitRef, tenant: unitRef, sqft, status,
  months: Array.from({ length: 12 }, (_, i) => (rentFrom != null && i >= rentFrom ? 1000 : 0)),
  assumed: new Array(12).fill(false),
});

const rows = [
  row("A", 2000, 0, "contracted"),      // leased all year
  row("B", 1000, null, "vacant"),       // vacant all year
  row("C", 3000, 5, "lease-up"),        // leased up from June
];

describe("utilities on vacant space", () => {
  it("is the non-reimbursable Utilities line only", () => {
    expect(isVacancyUtilitiesLine("non-reimbursable-expense", "Utilities")).toBe(true);
    expect(isVacancyUtilitiesLine("reimbursable-expense", "Electric")).toBe(false);
  });
  it("counts a suite vacant in the months it pays no rent — a lease-up leaves from its start", () => {
    const sf = vacantSfByMonth(rows);
    expect(sf[0]).toBe(4000);
    expect(sf[4]).toBe(4000);
    expect(sf[5]).toBe(1000);
    expect(vacantSfToday(rows)).toBe(4000);
  });
  it("defaults the rate to this year over today's vacant SF", () => {
    expect(defaultRate(4000, 4000)).toBe(1);
    expect(defaultRate(4000, 0)).toBeNull();
  });
  it("months are vacant SF × rate ÷ 12", () => {
    const m = monthsAt(1.2, vacantSfByMonth(rows));
    expect(m[0]).toBe(400);
    expect(m[5]).toBe(100);
  });
  it("a typed rate (stored in cents) replaces the default", () => {
    const doc = { [rateKey("Non-Reimbursable Expenses", "Utilities")]: { months: [85, null, null, null, null, null, null, null, null, null, null, null] } };
    const v = resolveRate(doc, "Non-Reimbursable Expenses", "Utilities", 4000, rows)!;
    expect(v.rate).toBe(0.85);
    expect(v.rateTyped).toBe(true);
    expect(resolveRate({}, "Non-Reimbursable Expenses", "Utilities", 4000, rows)!.rate).toBe(1);
  });
});

describe("shopping centres share one rate", () => {
  const key = rateKey("Non-Reimbursable Expenses", "Utilities");
  it("a rate typed for the book applies at every centre, over the property's own", () => {
    const bookDoc = { [key]: { months: [120, null, null, null, null, null, null, null, null, null, null, null] } };
    const own = { [key]: { months: [50, null, null, null, null, null, null, null, null, null, null, null] } };
    const v = resolveRate(own, "Non-Reimbursable Expenses", "Utilities", 4000, rows, { bookDoc, scope: "book:shopping-centers", always: true })!;
    expect(v.rate).toBe(1.2);
    expect(v.scope).toBe("book:shopping-centers");
  });
  it("a fully leased centre with nothing typed is still on the rate, at $0", () => {
    const leased = [row("A", 2000, 0, "contracted")];
    const v = resolveRate({}, "Non-Reimbursable Expenses", "Utilities", 5000, leased, { bookDoc: {}, always: true })!;
    expect(v.rate).toBe(0);
    expect(resolveRate({}, "Non-Reimbursable Expenses", "Utilities", 5000, leased)).toBeNull();
  });
  it("the centres default to a fixed $1.00/SF when nothing is typed, even fully leased today", () => {
    const v = resolveRate({}, "Non-Reimbursable Expenses", "Utilities", 25000, rows, { bookDoc: {}, scope: "book:shopping-centers", always: true, fixedDefault: 1 })!;
    expect(v.rate).toBe(1);
    expect(v.rateTyped).toBe(false);
    expect(v.fixedDefault).toBe(true);
    const leased = [row("A", 2000, 0, "contracted")];
    expect(resolveRate({}, "Non-Reimbursable Expenses", "Utilities", 5000, leased, { bookDoc: {}, always: true, fixedDefault: 1 })!.rate).toBe(1);
  });
  it("the business parks share their own rate, at the same $1.00 default; other properties share none", () => {
    expect(sharedRateFor("SC")).toMatchObject({ scope: "book:shopping-centers", fixedDefault: 1, fromActuals: true });
    expect(sharedRateFor("BP")).toMatchObject({ scope: "book:business-parks", fixedDefault: 1 });
    expect(sharedRateFor(undefined)).toBeNull();
  });
});

describe("the business parks' rate is the building's actual $/SF of vacant space", () => {
  const rows: any[] = [
    { unitRef: "4080-100", sqft: 2000, months: new Array(12).fill(0), status: "vacant" },
    { unitRef: "4080-200", sqft: 3000, months: new Array(12).fill(1000), status: "leased" },
  ];
  it("divides 2026's line by the year's average vacant SF", () => {
    const v = resolveRate({}, "Non-Reimbursable Expenses", "Utilities", 1200, rows,
      { bookDoc: {}, always: true, fixedDefault: 1, fromActuals: true, avgVacantSf: 4000 })!;
    expect(v.rate).toBe(0.3);              // $1,200 ÷ 4,000 SF
    expect(v.fixedDefault).toBe(false);
    expect(monthsAt(v.rate, v.sf)[0]).toBe(50); // 2,000 SF vacant in 2027 × $0.30 ÷ 12
  });
  it("falls back to the fixed rate with no charges", () => {
    const v = resolveRate({}, "Non-Reimbursable Expenses", "Utilities", 0, rows,
      { bookDoc: {}, always: true, fixedDefault: 1, fromActuals: true, avgVacantSf: 4000 })!;
    expect(v.rate).toBe(1);
  });
  it("averages the monthly rolls, never back-filling a month before the first", async () => {
    const { averageVacantSf } = await import("./vacancyUtilities");
    const snap = (m: string, vac: number) => ({ reportTo: `${m}-28`, properties: [{ propertyCode: "4080", units: [{ sqft: vac, isVacant: true }, { sqft: 500, isVacant: true, amenity: true }] }] });
    expect(averageVacantSf([snap("2026-03", 3000), snap("2026-07", 1000)], "4080", 2026, 8)).toBe((3000 * 4 + 1000 * 2) / 6);
  });
});

describe("a free month inside a lease in place is not vacant space (7300, January 2027)", () => {
  it("contracted and resuming is occupied; backed out for good is vacant", async () => {
    const { vacantSfByMonth } = await import("./vacancyUtilities");
    const r = (status: string, months: number[]) => ({ unitRef: `U-${status}`, tenant: "K & G", sqft: 22_500, status, months, assumed: [] }) as any;
    expect(vacantSfByMonth([r("contracted", [0, ...new Array(11).fill(34_688)])])[0]).toBe(0);
    expect(vacantSfByMonth([r("contracted", new Array(12).fill(0))])[0]).toBe(22_500);
    expect(vacantSfByMonth([r("lease-up", [0, ...new Array(11).fill(100)])])[0]).toBe(22_500);
  });
});
