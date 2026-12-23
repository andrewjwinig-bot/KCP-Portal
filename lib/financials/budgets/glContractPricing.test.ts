import { describe, it, expect } from "vitest";
import { stablePricing, vendorPricing, matchVendor, pricedItem, ymOf, type ContractBill } from "./glContractPricing";
import { seedBuckets } from "./lineItems";
import type { BudgetLine } from "./types";

const through = ymOf(2026, 10); // Nov 25 – Oct 26
const monthly = (vendor: string, amt: (ym: number) => number): ContractBill[] =>
  Array.from({ length: 14 }, (_, i) => ymOf(2025, 9) + i).map((ym) => ({ ym, vendor, amount: amt(ym) }));
const bills: ContractBill[] = [
  // Verizon: $220 until a rate change in Aug 26, then $232.70 — the latest, held flat
  ...monthly("Verizon", (ym) => (ym >= ymOf(2026, 8) ? 232.7 : 220)),
  // Kastle: $677 every month, $695 one March
  ...monthly("Kastle Security Systems", (ym) => (ym === ymOf(2026, 3) ? 695 : 658.72)),
  // Elevator: quarterly, $1,800
  ...[ymOf(2026, 1), ymOf(2026, 4), ymOf(2026, 7), ymOf(2026, 10)].map((ym) => ({ ym, vendor: "Elevator Construction & Repair", amount: 1800 })),
  // HVAC: quarterly, amounts vary — $20,000 actually billed
  ...[[ymOf(2025, 12), 4000], [ymOf(2026, 3), 6500], [ymOf(2026, 6), 3500], [ymOf(2026, 9), 6000]].map(([ym, amount]) => ({ ym, vendor: "Comfort HVAC Mechanical", amount })),
  // Cintas: five small charges a month
  ...monthly("Cintas Corporation", () => 30).flatMap((b) => [b, b, b, b, b]),
  // a one-off
  { ym: ymOf(2026, 10), vendor: "Blom Demolition LLC", amount: 1245 },
];

describe("Window Cleaning is LWC Services", () => {
  it("matches the item by its service word and prices its spring and fall bills", () => {
    const lwc: ContractBill[] = [
      { ym: ymOf(2026, 4), vendor: "LWC Services Inc", amount: 1700 },
      { ym: ymOf(2026, 10), vendor: "LWC Services Inc", amount: 1700 },
    ];
    const hit = matchVendor("Window Cleaning", vendorPricing(lwc, through));
    expect(hit?.vendor).toBe("LWC Services Inc");
    const r = pricedItem([0, 0, 0, 1646, 0, 0, 0, 0, 0, 1646, 0, 0], hit!);
    expect(r.seed.reduce((a, b) => a + b, 0)).toBe(3400);
    expect(r.seed[3]).toBe(1700);
  });
});

describe("contractual items priced from the GL", () => {
  const v = vendorPricing(bills, through);
  it("prices a monthly vendor at its latest bill when the last three agree", () => {
    const vz = v.find((x) => x.vendor === "Verizon")!;
    expect(vz.monthly).toBe(true);
    expect(vz.flat).toBe(true);
    expect(vz.rate).toBe(232.7);
    expect(pricedItem(new Array(12).fill(206), vz).seed).toEqual(new Array(12).fill(233));
  });
  it("sums a vendor's charges in a month (Cintas, five a month = $150)", () => {
    expect(v.find((x) => x.vendor.startsWith("Cintas"))!.rate).toBe(150);
  });
  it("a one-off is not a contract", () => {
    expect(v.find((x) => x.vendor.startsWith("Blom"))).toBeUndefined();
  });
  it("matches the budget item by name (Kastle Security, Elevator Service, Rug Rental → Cintas)", () => {
    expect(matchVendor("Kastle Security", v)?.vendor).toBe("Kastle Security Systems");
    expect(matchVendor("Elevator Service", v)?.vendor).toBe("Elevator Construction & Repair");
    expect(matchVendor("Rug Rental", v)?.vendor).toBe("Cintas Corporation");
    for (const name of ["Rugs", "Mat Service", "Floor Mats", "Runners"]) expect(matchVendor(name, v)?.vendor).toBe("Cintas Corporation");
    expect(matchVendor("Window Cleaning", v)).toBeNull();
  });
  it("a vendor whose bills VARY is budgeted at what it actually billed, on the item's schedule", () => {
    const hv = matchVendor("HVAC Contracts", v)!;
    expect(hv.flat).toBe(false);
    const r = pricedItem([0, 0, 5616, 0, 0, 5616, 0, 0, 5616, 0, 0, 5616], hv);
    expect(r.seed).toEqual([0, 0, 5000, 0, 0, 5000, 0, 0, 5000, 0, 0, 5000]);
    expect(r.note).toMatch(/\$20,000 billed over the last 12 months \(4 bills, amounts vary\)/);
  });
  it("a quarterly vendor keeps the budget item's own months at the actual bill", () => {
    const el = matchVendor("Elevator Service", v)!;
    const prior = [1700, 0, 0, 1700, 0, 0, 1700, 0, 0, 1700, 0, 0];
    expect(pricedItem(prior, el).seed).toEqual([1800, 0, 0, 1800, 0, 0, 1800, 0, 0, 1800, 0, 0]);
  });
  it("seedBuckets keeps EVERY budgeted item — matched ones priced from the GL, the rest +3%", () => {
    const item = (label: string, m: number[]): BudgetLine => ({ label, months: m, total: m.reduce((a, b) => a + b, 0) } as BudgetLine);
    const prior = { label: "Building Maintenance", months: [], subLines: [
      { label: "Building Maint.-Contractual", months: [], subLines: [
        item("Verizon", new Array(12).fill(210)),
        item("HVAC Contracts", [0, 0, 5616, 0, 0, 5616, 0, 0, 5616, 0, 0, 5616]),
        item("Window Cleaning", [0, 0, 0, 1646, 0, 0, 0, 0, 0, 1646, 0, 0]),
      ] },
    ] } as unknown as BudgetLine;
    const seeds = seedBuckets({ base: "Recurring", buckets: ["Contractual", "Recurring", "Big Projects"] }, prior, v)!;
    const c = seeds.find((b) => b.name === "Contractual")!;
    // A GL contract no item names gets its own row (owner: "GL trends tell you whats a contract").
    expect(c.items.map((i) => i.name)).toEqual(["Verizon", "HVAC Contracts", "Window Cleaning", "Kastle Security Systems", "Cintas Corporation"]);
    expect(c.items[0].seed[0]).toBe(233);
    expect(c.items[0].note).toMatch(/From the GL: Verizon/);
    expect(c.items[1].seed[2]).toBe(5000); // the GL's actual
    expect(c.items[2].seed[3]).toBe(Math.round(1646 * 1.03)); // no vendor in the GL: +3%, kept
  });
});

describe("recurring items and the move to Contractual", () => {
  const v = vendorPricing([
    ...Array.from({ length: 12 }, (_, i) => ({ ym: ymOf(2025, 11) + i, vendor: "Orkin Pest Control", amount: 133.8 })),
    ...Array.from({ length: 12 }, (_, i) => ({ ym: ymOf(2025, 11) + i, vendor: "Elevator Construction & Repair", amount: 265 })),
  ], ymOf(2026, 10));
  const item = (label: string, m: number[]): BudgetLine => ({ label, months: m, total: 0 } as BudgetLine);
  const prior = { label: "Building Maintenance", months: [], subLines: [
    { label: "Building Maint.-Contractual", months: [], subLines: [item("Elevator Service", new Array(12).fill(250)), item("Elevator Phone", new Array(12).fill(40))] },
    { label: "Building Maint.-Recurring", months: [], subLines: [item("Pest Control", new Array(12).fill(125)), item("Misc Expenses", new Array(12).fill(500))] },
  ] } as unknown as BudgetLine;
  const set = { base: "Recurring", buckets: ["Contractual", "Recurring", "Big Projects"] };

  it("a Recurring item billed a flat amount monthly moves to Contractual, priced from the GL", () => {
    const seeds = seedBuckets(set, prior, v)!;
    const c = seeds.find((b) => b.name === "Contractual")!, r = seeds.find((b) => b.name === "Recurring")!;
    expect(c.items.map((i) => i.name)).toContain("Pest Control");
    expect(c.items.find((i) => i.name === "Pest Control")!.seed[0]).toBe(134);
    expect(r.items.map((i) => i.name)).toEqual(["Misc Expenses"]);
    expect(r.items[0].seed[0]).toBe(515); // Misc names no vendor: +3%
  });
  it("one vendor never prices two items", () => {
    const c = seedBuckets(set, prior, v)!.find((b) => b.name === "Contractual")!;
    expect(c.items.find((i) => i.name === "Elevator Service")!.seed[0]).toBe(265);
    expect(c.items.find((i) => i.name === "Elevator Phone")!.seed[0]).toBe(41);
  });
  it("an item someone typed on stays where it is", () => {
    const seeds = seedBuckets(set, prior, v, (b, it) => b === "Recurring" && it === "Pest Control")!;
    expect(seeds.find((b) => b.name === "Recurring")!.items.map((i) => i.name)).toContain("Pest Control");
  });
});

describe("vendor text carrying invoice numbers (live GL shape)", () => {
  it("groups VERIZON 1234 SEP and VERIZON 5678 OCT as one monthly vendor", async () => {
    const { vendorPricing, ymOf, vendorOfTx } = await import("./glContractPricing");
    const bills = Array.from({ length: 12 }, (_, i) => ({ ym: ymOf(2026, i + 1), vendor: `VERIZON ${100000 + i * 7} ${i + 1}/26`, amount: 232.7 }));
    const v = vendorPricing(bills, ymOf(2026, 12));
    expect(v).toHaveLength(1);
    expect(v[0].monthly && v[0].flat).toBe(true);
    expect(v[0].vendor).toBe("VERIZON");
    expect(vendorOfTx({ description: "Kastle Systems — Inv 4471" })).toBe("Kastle Systems");
    expect(vendorOfTx({ vendor: "Comcast", description: "x" })).toBe("Comcast");
  });
});

describe("items named for the service, not the vendor", () => {
  const bills = (vendor: string, amt: number, n = 12) => Array.from({ length: n }, (_, i) => ({ ym: ymOf(2026, i + 1), vendor, amount: amt }));
  it("Exterminator finds Orkin by the service word", () => {
    const v = vendorPricing(bills("ORKIN LLC", 134), ymOf(2026, 12));
    expect(matchVendor("Exterminator", v)?.vendor).toBe("ORKIN LLC");
  });
  it("an unnamed item finds the one vendor billing its amount", async () => {
    const { matchByAmount } = await import("./glContractPricing");
    const v = vendorPricing([...bills("Acme Shine Co", 410), ...bills("Big Other Co", 1500)], ymOf(2026, 12));
    expect(matchByAmount(new Array(12).fill(400), v)?.vendor).toBe("Acme Shine Co");
    // Two vendors near the amount: no guess.
    const two = vendorPricing([...bills("Acme Shine Co", 410), ...bills("Brite Co", 390)], ymOf(2026, 12));
    expect(matchByAmount(new Array(12).fill(400), two)).toBeNull();
  });
});

describe("a figure typed before GL pricing gives way to the GL", () => {
  it("an old typed Verizon month is replaced; one typed after stands", async () => {
    const { resolveBuckets, GL_PRICED_SINCE } = await import("./lineItems");
    const seeds = [{ name: "Contractual", prior: new Array(12).fill(210), items: [{ name: "Verizon", prior: new Array(12).fill(210), seed: new Array(12).fill(233), vendor: "VERIZON" }] }];
    const key = "Reimbursable Expenses::Building Maintenance#Contractual/Verizon";
    const old = resolveBuckets("Reimbursable Expenses", "Building Maintenance", seeds as never, { [key]: { months: new Array(12).fill(250), at: "2026-12-17T10:00:00Z" } });
    expect(old[0].items[0].months[0]).toBe(233);
    expect(old[0].items[0].typed).toBeUndefined();
    const later = new Date(Date.parse(GL_PRICED_SINCE) + 60_000).toISOString();
    const kept = resolveBuckets("Reimbursable Expenses", "Building Maintenance", seeds as never, { [key]: { months: new Array(12).fill(250), at: later } });
    expect(kept[0].items[0].months[0]).toBe(250);
  });
});

describe("landscaping contracts", () => {
  const land = (months: number[], amt: number): ContractBill[] => months.map((m) => ({ ym: ymOf(2026, m), vendor: "Sharp's Landscaping", amount: amt }));
  it("a contract billed April–November is budgeted in season only, at the latest bill", () => {
    const [v] = vendorPricing(land([4, 5, 6, 7, 8, 9, 10, 11], 1500), ymOf(2026, 11));
    const p = pricedItem(new Array(12).fill(1000), v);
    expect(p.seed).toEqual([0, 0, 0, 1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500, 0]);
    expect(p.note).toMatch(/Apr–Nov \(8 bills, in season\)/);
  });
  it("a nine-month season is not spread over twelve months", () => {
    const [v] = vendorPricing(land([3, 4, 5, 6, 7, 8, 9, 10, 11], 1200), ymOf(2026, 11));
    expect(pricedItem(new Array(12).fill(1000), v).seed.filter(Boolean)).toHaveLength(9);
  });
  it("a monthly bill skipped once mid-year still runs all year", () => {
    const bills = [1, 2, 3, 4, 5, 7, 8, 9, 10, 11].map((m) => ({ ym: ymOf(2026, m), vendor: "VERIZON", amount: 233 }));
    const [v] = vendorPricing(bills, ymOf(2026, 11));
    expect(pricedItem(new Array(12).fill(200), v).seed).toEqual(new Array(12).fill(233));
  });
  it("an item named for the work finds the landscaper", () => {
    const vendors = vendorPricing(land([4, 5, 6, 7, 8, 9, 10, 11], 1500), ymOf(2026, 11));
    expect(matchVendor("Landscape Contract", vendors)?.vendor).toMatch(/Sharp/);
    expect(matchVendor("Grounds Maintenance", vendors)?.vendor).toMatch(/Sharp/);
  });
});

describe("plain lines with a steady vendor (stablePricing)", () => {
  const T = ymOf(2026, 11);
  const flat = (vendor: string, amt: number, months = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) =>
    months.map((m) => ({ ym: m === 12 ? ymOf(2025, 12) : ymOf(2026, m), vendor, amount: amt }));
  it("prices a monthly contract at its latest bill and carries other charges +3% in their month", () => {
    const p = stablePricing([...flat("Waste Management 4471", 412), { ym: ymOf(2026, 6), vendor: "Joe's Hauling", amount: 100 }], T)!;
    expect(p.months[0]).toBe(412);
    expect(p.months[5]).toBe(412 + 103);
    expect(p.note).toMatch(/Waste Management \$412\/mo \(latest bill\), held flat · other charges \(\$100/);
  });
  it("leaves a line alone where no contract carries most of it", () => {
    expect(stablePricing([...flat("Sharp Sweeping", 100), { ym: ymOf(2026, 4), vendor: "Paving Co", amount: 20_000 }], T)).toBeNull();
  });
  it("leaves a vendor whose bills vary alone", () => {
    const vary = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((m, i) => ({ ym: m === 12 ? ymOf(2025, 12) : ymOf(2026, m), vendor: "Otis", amount: 300 + i * 40 }));
    expect(stablePricing(vary, T)).toBeNull();
  });
});

describe("a vendor's regular bill beside extra charges", () => {
  const ym = (y: number, m: number) => y * 12 + (m - 1);
  it("prices Sharp's at its $668 regular bill, extras left out", async () => {
    const { vendorPricing, pricedItem } = await import("./glContractPricing");
    const bills = [];
    for (let m = 1; m <= 12; m++) bills.push({ ym: ym(2026, m), vendor: "Sharp's Landscaping", amount: 668 });
    bills.push({ ym: ym(2026, 10), vendor: "Sharp's Landscaping", amount: 1450 }); // a fall cleanup
    bills.push({ ym: ym(2026, 11), vendor: "Sharp's Landscaping", amount: 900 });
    const v = vendorPricing(bills, ym(2026, 12))[0];
    expect(v.flat).toBe(false);
    expect(v.base?.rate).toBe(668);
    const p = pricedItem(new Array(12).fill(700), v);
    expect(p.seed).toEqual(new Array(12).fill(668));
    expect(p.note).toMatch(/regular bill/);
    expect(p.note).toMatch(/2,350/);
  });

  it("prices a weekly patrol (Allied) at its usual month", async () => {
    const { vendorPricing, pricedItem, stablePricing } = await import("./glContractPricing");
    const bills = [];
    // 52 weekly charges of $528 over twelve months: 4 or 5 a month.
    for (let w = 0; w < 52; w++) {
      const m = Math.min(12, 1 + Math.floor((w * 7) / 30.4));
      bills.push({ ym: ym(2026, m), vendor: "Allied Universal Security", amount: 528 });
    }
    const v = vendorPricing(bills, ym(2026, 12))[0];
    expect(v.base?.count).toBe(12);
    const seed = pricedItem(new Array(12).fill(0), v).seed;
    expect(seed[0]).toBe(Math.round(528 * 52 / 12));
    const p = stablePricing(bills, ym(2026, 12));
    expect(p).not.toBeNull();
    expect(p!.months.every((x) => x === Math.round(528 * 52 / 12))).toBe(true);
  });

  it("a one-off vendor has no regular bill", async () => {
    const { vendorPricing } = await import("./glContractPricing");
    const v = vendorPricing([
      { ym: ym(2026, 3), vendor: "ABC Paving", amount: 5000 }, { ym: ym(2026, 7), vendor: "ABC Paving", amount: 9000 },
    ], ym(2026, 12))[0];
    expect(v.base).toBeUndefined();
  });
});

describe("a vendor billed every month at a steady level", () => {
  const ym = (m: number) => 2026 * 12 + (m - 1);
  it("prices a weekly patrol billed monthly (4 or 5 weeks) at its average month", async () => {
    const { vendorPricing, stablePricing } = await import("./glContractPricing");
    const weeks = [4, 4, 5, 4, 4, 5, 4, 5, 4, 4, 5, 4];
    const bills = weeks.map((w, i) => ({ ym: ym(i + 1), vendor: "Allied Universal", amount: w * 528 * 0.2380 }));
    const v = vendorPricing(bills, ym(12))[0];
    expect(v.base?.steady).toBe(true);
    const avg = bills.reduce((a, b) => a + b.amount, 0) / 12;
    const p = stablePricing(bills, ym(12));
    expect(p).not.toBeNull();
    expect(Math.abs(p!.months[0] - avg)).toBeLessThan(1);
    expect(p!.note).toMatch(/average month/);
  });
  it("a vendor that swings is not steady", async () => {
    const { vendorPricing } = await import("./glContractPricing");
    const bills = [100, 900, 150, 800, 120, 700, 90, 600, 300, 1000, 50, 400].map((a, i) => ({ ym: ym(i + 1), vendor: "Acme HVAC", amount: a }));
    expect(vendorPricing(bills, ym(12))[0].base).toBeUndefined();
  });
});

describe("a landscaper billing a steady but varying amount in season", () => {
  it("is a contract at its average month, April–November", async () => {
    const { vendorPricing, isContractVendor, pricedItem, ymOf } = await import("./glContractPricing");
    const amts = [900, 1010, 950, 980, 1040, 920, 1000, 960]; // Apr–Nov 2026
    const bills = amts.map((a, i) => ({ ym: ymOf(2026, 4) + i, vendor: "SHARP'S LANDSCAPING", amount: a }));
    const v = vendorPricing(bills, ymOf(2026, 11))[0];
    expect(isContractVendor(v)).toBe(true);
    const seed = pricedItem(new Array(12).fill(0), v).seed;
    expect(seed[0]).toBe(0);
    expect(seed[5]).toBeGreaterThan(900);
  });
});

describe("owner's corrections, 12/18/26", () => {
  const set = { base: "Recurring", buckets: ["Contractual", "Recurring", "Big Projects"] };
  const item = (label: string, m: number[]): BudgetLine => ({ label, months: m, total: 0 } as BudgetLine);
  it("Fluidics is all HVAC — one row carrying all its bills", async () => {
    const { isContractVendor } = await import("./glContractPricing");
    const v = vendorPricing(Array.from({ length: 12 }, (_, i) => ({ ym: ymOf(2025, 11) + i, vendor: "Fluidics, Inc", amount: i % 3 === 0 ? 3000 : 900 })), ymOf(2026, 10));
    expect(isContractVendor(v[0])).toBe(false); // amounts vary 900–3,000: not appended as its own contract row
    const prior = { label: "Building Maintenance", months: [], subLines: [
      { label: "Building Maint.-Contractual", months: [], subLines: [item("HVAC Maintenance", new Array(12).fill(800))] },
      { label: "Building Maint.-Recurring", months: [], subLines: [item("HVAC Repairs", new Array(12).fill(300)), item("Misc Expenses", new Array(12).fill(500))] },
    ] } as unknown as BudgetLine;
    const seeds = seedBuckets(set, prior, v)!;
    const all = seeds.flatMap((b) => b.items.map((i) => i.name));
    expect(all.filter((n) => /hvac|fluidics/i.test(n))).toEqual(["HVAC Maintenance"]);
    const hvac = seeds.find((b) => b.name === "Contractual")!.items[0];
    expect(hvac.seed.reduce((a, b) => a + b, 0)).toBeCloseTo(4 * 3000 + 8 * 900, -1);
    expect(hvac.note).toMatch(/includes HVAC Repairs/);
  });
  it("a trade billing often for repairs of every size is not a contract (Keller)", async () => {
    const { isContractVendor } = await import("./glContractPricing");
    const amts = [450, 2100, 300, 5200, 800, 1250, 640, 3900, 220, 1800];
    const v = vendorPricing(amts.map((amount, i) => ({ ym: ymOf(2025, 12) + i, vendor: "Charles G. Keller, Inc.", amount })), ymOf(2026, 10));
    expect(isContractVendor(v[0])).toBe(false);
  });
  it("a one-off repair is left out of the item it is matched to (Mechanical Resource)", () => {
    const v = vendorPricing([
      { ym: ymOf(2026, 3), vendor: "Mechanical Resource Contractor", amount: 850 },
      { ym: ymOf(2026, 6), vendor: "Mechanical Resource Contractor", amount: 6500 },
    ], ymOf(2026, 10));
    const prior = [0, 0, 825, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const p = pricedItem(prior, v[0]);
    expect(p.seed.reduce((a, b) => a + b, 0)).toBe(850);
    expect(p.note).toMatch(/one-off \$6,500 \(Jun 26\) not included/);
  });
});

describe("the base bucket is the rest of the line (4080 non-recoverable Building Maint.)", () => {
  it("Recurring follows the 2026 reprojection, not the 2026 budget", () => {
    const set = { base: "Recurring", buckets: ["Recurring", "Big Projects"] };
    const prior = { label: "Building Maintenance", months: [], subLines: [
      { label: "Building Maint.-Recurring", months: new Array(12).fill(1380) },
      { label: "Building Maint.-Big Projects", months: new Array(12).fill(0) },
    ] } as unknown as BudgetLine;
    const line = new Array(12).fill(Math.round((9096 * 1.03) / 12));
    const r = seedBuckets(set, prior, null, undefined, line, 9096)!.find((b) => b.name === "Recurring")!;
    expect(r.seed!.reduce((a, b) => a + b, 0)).toBe(line.reduce((a, b) => a + b, 0));
    expect(Math.abs(r.prior.reduce((a, b) => a + b, 0) - 9096)).toBeLessThanOrEqual(6);
    expect(r.note).toMatch(/reprojection \+3%/);
  });
});

describe("an item's vendor learned at the other buildings", () => {
  it("prices the same-named item with the vendor the other buildings matched, and records name matches", () => {
    const vs = vendorPricing([
      ...[ymOf(2026, 4), ymOf(2026, 10)].map((ym) => ({ ym, vendor: "Aqua Pros Inc", amount: 900 })),
      ...Array.from({ length: 12 }, (_, i) => ({ ym: ymOf(2025, 11) + i, vendor: "Verizon", amount: 210 })),
    ], through);
    const item = (label: string, m: number[]): BudgetLine => ({ label, months: m, total: m.reduce((a, b) => a + b, 0) } as BudgetLine);
    const prior = { label: "Building Maintenance", months: [], subLines: [
      { label: "Building Maint.-Contractual", months: [], subLines: [
        item("Fountain Service", [0, 0, 0, 800, 0, 0, 0, 0, 0, 800, 0, 0]),
        item("Verizon", new Array(12).fill(200)),
      ] },
    ] } as unknown as BudgetLine;
    const learn = { known: { "fountain service": "aqua" }, seen: {} as Record<string, string> };
    const seeds = seedBuckets({ base: "Recurring", buckets: ["Contractual", "Recurring", "Big Projects"] }, prior, vs, undefined, undefined, undefined, learn)!;
    const f = seeds.find((b) => b.name === "Contractual")!.items.find((i) => i.name === "Fountain Service")!;
    expect(f.vendor).toBe("Aqua Pros Inc");
    expect(f.note).toMatch(/this item's vendor at the other buildings/);
    expect(learn.seen).toEqual({ verizon: "verizon" });
  });
});

describe("the office buildings' contracts (audit, 12/22/26)", () => {
  const thru = ymOf(2026, 11);
  const b = (vendor: string, y: number, m: number, amount: number): ContractBill => ({ vendor, ym: ymOf(y, m), amount });
  it("a twice-a-year job is two bills though three posted inside twelve months", () => {
    const [v] = vendorPricing([b("LWC Services Inc", 2025, 12, 7_799), b("LWC Services Inc", 2026, 4, 7_812), b("LWC Services Inc", 2026, 11, 7_812)], thru);
    const seed = pricedItem([0, 0, 0, 5_000, 0, 0, 0, 0, 0, 5_000, 0, 0], v).seed;
    expect(seed.reduce((a, x) => a + x, 0)).toBe(15_624);
  });
  it("the new elevator company's contract runs all year, without the repairs or the old company", () => {
    const now = [5, 6, 7, 8, 9, 10, 11].map((m) => b("Elevator Construction & Repair Co", 2026, m, 318));
    const vs = vendorPricing([...now, b("Elevator Construction & Repair Co", 2026, 9, 11_000), b("TK Elevator Corporation", 2026, 1, 3_781), b("TK Elevator Corporation", 2026, 4, 3_781)], thru);
    const v = matchVendor("Elevator Service", vs)!;
    expect(v.vendor).toMatch(/^Elevator Construction/);
    expect(pricedItem(new Array(12).fill(1_000), v).seed).toEqual(new Array(12).fill(318));
  });
  it("Kastle Security is Kastle, not another security company", () => {
    const vs = vendorPricing([...Array.from({ length: 11 }, (_, i) => b("Kastle Security Systems", 2026, i + 1, 753)), b("Electronic Security Solutions", 2026, 5, 2_909), b("Electronic Security Solutions", 2026, 6, 18_141)], thru);
    expect(matchVendor("Kastle Security", vs)?.vendor).toMatch(/^Kastle/);
  });
});
