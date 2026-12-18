import { describe, expect, it } from "vitest";
import { seedBuckets, resolveBuckets, priorLineFor } from "./lineItems";
import { bucketsFor } from "./lineBuckets";

const m = (v: number) => new Array(12).fill(v);
const L = (label: string, months: number[], subLines?: any[], extra: any = {}) =>
  ({ glAccount: null, subCategory: null, label, months, total: months.reduce((a, b) => a + b, 0), totalPsf: null, input: null, notes: null, isSubtotal: false, subLines, ...extra });

// 2300's 2026 Building Maintenance, as the workbook carries it.
const bm = L("Building Maintenance", m(0), [
  L("Building Maint.-Contractual", m(0), [L("Sprinkler Inspection", [750, 0, 0, 750, 0, 0, 750, 0, 0, 750, 0, 0]), L("Backflow Inspections", [0, 0, 0, 0, 0, 0, 0, 0, 2000, 0, 0, 0])]),
  L("Building Maint.-Recurring", m(0), [L("Fire Extinguisher Service", [0, 0, 0, 0, 0, 0, 0, 0, 400, 0, 0, 0]), L("Misc Expenses", m(200), undefined, { notes: "Includes biweekly Drain Cleaning" })]),
  L("Building Maint.-Big Projects", [0, 0, 0, 25000, 0, 0, 0, 0, 0, 0, 0, 0]),
]);

describe("seedBuckets", () => {
  const set = bucketsFor("reimbursable-expense", "Building Maintenance")!;
  const seeds = seedBuckets(set, bm)!;
  it("carries contracts and recurring items forward +3%, month by month", () => {
    const c = seeds.find((b) => b.name === "Contractual")!;
    expect(c.items.map((i) => i.name)).toEqual(["Sprinkler Inspection", "Backflow Inspections"]);
    expect(c.items[0].seed[0]).toBe(773);          // 750 × 1.03
    expect(c.items[1].seed[8]).toBe(2060);
    expect(seeds.find((b) => b.name === "Recurring")!.items[1].note).toBe("Includes biweekly Drain Cleaning");
  });
  it("starts Big Projects at $0 but keeps last year's figure for reference", () => {
    const big = seeds.find((b) => b.name === "Big Projects")!;
    expect(big.seed!.every((v) => v === 0)).toBe(true);
    expect(big.prior[3]).toBe(25000);
  });
  it("rolls items up to buckets and lays typed months over the seed", () => {
    const r = resolveBuckets("Reimbursable Expenses", "Building Maintenance", seeds, {
      "Reimbursable Expenses::Building Maintenance#Contractual/Sprinkler Inspection": { months: [900, null, null, null, null, null, null, null, null, null, null, null] },
      "Reimbursable Expenses::Building Maintenance#Big Projects": { months: [null, null, null, null, null, 40000, null, null, null, null, null, null] },
    });
    const c = r.find((b) => b.name === "Contractual")!;
    expect(c.items[0].months[0]).toBe(900);
    expect(c.months[0]).toBe(900);
    expect(c.typed?.[0]).toBe(true);
    expect(r.find((b) => b.name === "Big Projects")!.months[5]).toBe(40000);
  });
  it("returns null when last year's line has no breakdown", () => {
    expect(seedBuckets(set, L("Building Maintenance", m(100)))).toBeNull();
  });
});

describe("insurance", () => {
  const ins = L("Insurance", m(0), [L("General Liability", m(1700)), L("Umbrella", m(1500)), L("Insurance - Liability", m(3200), undefined, { isSubtotal: true }), L("Property", m(800))]);
  it("files policies under Liability / Property / Other", () => {
    const seeds = seedBuckets(bucketsFor("reimbursable-expense", "Insurance")!, ins)!;
    expect(seeds.find((b) => b.name === "Liability")!.items.map((i) => i.name)).toEqual(["General Liability", "Umbrella"]);
    const p = seeds.find((b) => b.name === "Property")!;
    expect(p.items).toEqual([]);
    expect(p.seed![0]).toBe(800);
    expect(p.seed![10]).toBe(824);
  });

  // 4500's 2026 plan: the November 2026 renewal is +2% on General Liability.
  it("renews in November: Jan–Oct at last year's Nov/Dec rate, Nov–Dec +3%", () => {
    const gl = [...m(2930).slice(0, 10), 2988.6, 2988.6];
    const seeds = seedBuckets(bucketsFor("reimbursable-expense", "Insurance")!, L("Insurance", m(0), [L("General Liability", gl), L("Property", m(0))]))!;
    const item = seeds.find((b) => b.name === "Liability")!.items[0];
    expect(item.seed.slice(0, 10)).toEqual(m(2989).slice(0, 10));
    expect(item.seed.slice(10)).toEqual([3078, 3078]);
  });

  it("a policy with nothing in Nov/Dec grows month by month instead", () => {
    const lump = [0, 0, 1200, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const seeds = seedBuckets(bucketsFor("reimbursable-expense", "Insurance")!, L("Insurance", m(0), [L("Umbrella", lump), L("Property", m(0))]))!;
    expect(seeds.find((b) => b.name === "Liability")!.items[0].seed[2]).toBe(1236);
  });
});

describe("priorLineFor", () => {
  it("matches section + label", () => {
    const prior: any = { sections: [{ name: "Non-Reimbursable Expenses", lines: [L("Building Maintenance", m(1))] }, { name: "Reimbursable Expenses", lines: [bm] }] };
    expect(priorLineFor(prior, "Reimbursable Expenses", "Building Maintenance")).toBe(bm);
  });
});

describe("GL contract vendors become Contractual items", () => {
  const ym = (m: number) => 2026 * 12 + (m - 1);
  const sharps = () => {
    const bills = [];
    for (let m = 1; m <= 12; m++) bills.push({ ym: ym(m), vendor: "Sharp's Landscaping", amount: 668 });
    bills.push({ ym: ym(10), vendor: "Sharp's Landscaping", amount: 1450 });
    return bills;
  };
  it("a line last year never split: Sharp's is Contractual, Recurring the rest", async () => {
    const { seedBuckets } = await import("./lineItems");
    const { vendorPricing } = await import("./glContractPricing");
    const { bucketsFor } = await import("./lineBuckets");
    const set = bucketsFor("reimbursable-expense", "Landscaping")!;
    const line = new Array(12).fill(1000);
    const seeds = seedBuckets(set, { label: "Landscaping", months: new Array(12).fill(900), total: 10800 } as any, vendorPricing(sharps(), ym(12)), undefined, line)!;
    const c = seeds.find((b) => b.name === "Contractual")!;
    expect(c.items[0].name).toMatch(/Sharp/);
    expect(c.items[0].seed).toEqual(new Array(12).fill(668));
    expect(seeds.find((b) => b.name === "Recurring")!.seed).toEqual(new Array(12).fill(332));
    expect(seeds.find((b) => b.name === "Big Projects")!.seed).toEqual(new Array(12).fill(0));
  });
  it("no contract in the GL: the line stays as it was", async () => {
    const { seedBuckets } = await import("./lineItems");
    const { bucketsFor } = await import("./lineBuckets");
    expect(seedBuckets(bucketsFor("reimbursable-expense", "Landscaping")!, null, [], undefined, new Array(12).fill(1000))).toBeNull();
  });
});

describe("the last GL contract prices the last unpriced Contractual item", () => {
  it("pairs Sharp's with a landscaping item it shares no word or amount with", async () => {
    const { seedBuckets } = await import("./lineItems");
    const { bucketsFor } = await import("./lineBuckets");
    const { vendorPricing, ymOf } = await import("./glContractPricing");
    const set = bucketsFor("reimbursable-expense", "Landscaping")!;
    const m = (v: number) => new Array(12).fill(v);
    const prior: any = { label: "Landscaping", months: m(300), subLines: [
      { label: "Landscaping-Contractual", months: m(300), subLines: [{ label: "Grass Cutting", months: m(300) }] },
    ] };
    const bills = Array.from({ length: 12 }, (_, i) => ({ ym: ymOf(2025, 12) + i, vendor: "SHARP'S LANDSCAPING", amount: 668 }));
    const seeds = seedBuckets(set, prior, vendorPricing(bills, ymOf(2026, 11)))!;
    const item = seeds.find((b) => b.name === "Contractual")!.items[0];
    expect(item.vendor).toMatch(/sharp/i);
    expect(item.seed[5]).toBe(668);
    expect(item.note).toMatch(/GL's contract for this item/);
  });
});
