import { describe, it, expect } from "vitest";
import { assessedTaxInput, ASSESSED_TAXES, assessedTax, phlQueryUrl, billMills } from "./assessedTaxes";

const input = (code: string) => assessedTaxInput(2027, code)!;
const total = (code: string) => input(code).months!.reduce((a, b) => a + b, 0);
const month = (code: string, m: number) => input(code).months![m - 1];

describe("Philadelphia — the city's certified assessments", () => {
  // Less the 1% early-payment discount, so paid in February (due March 31).
  it("each notice the owner mailed in: value × 1.3998% less 1%, all in February", () => {
    expect(month("7200", 2)).toBe(32537);   // $2,347,900
    expect(month("7010", 2)).toBe(182566);  // $13,174,000
    expect(month("1100", 2)).toBe(17184);   // $1,240,000
    expect(month("5600", 2)).toBe(4254);    // $307,000
    expect(month("8200", 2)).toBe(23419);   // Four Seasons only; McDonald's pays its own
    expect(input("7010").months!.filter((v) => v).length).toBe(1);
    expect(input("7010").nonRecoverable).toBeUndefined();
  });
  it("the properties with no letter, off the city's open data", () => {
    expect(total("7300")).toBe(54064);
    expect(total("1500")).toBe(5953);
    expect(total("9200")).toBe(5455);
  });
  it("Gray's Ferry (4500): three bills, only the shopping centre in CAM", () => {
    expect(total("4500")).toBe(187329 + 14135 + 2192);
    expect(input("4500").nonRecoverable).toMatchObject({ budget: 14135 + 2192, label: "Rear Parcel, Clear Channel billboard" });
  });
  it("the rear parcel's 2027 reassessment: $14,277.96 before the 1% discount", () => {
    const rear = input("4500").source!.parcels!.find((p) => p.number === "874545940")!;
    expect(1_020_000 * 0.013998).toBeCloseTo(14_277.96, 2);
    expect(rear.tax).toBe(14135);
    expect(rear.from).toMatch(/Reassessed for 2027/);
  });
  it("the 2025 recon's RET pool IS the shopping-centre parcel's tax", () => {
    expect(Math.abs(11_387_700 * 0.013998 - 159_405.02)).toBeLessThan(1.5);
  });
});

describe("Bucks and Montgomery — assessment × each body's millage, on its own bill", () => {
  it("reproduces Montgomery County's own 2026 estimate for Lafayette Hill ($34,727)", () => {
    // county 5,308 + college 476 + Whitemarsh 2,296 + Colonial 26,647, off the county's record.
    const mills2026 = 5.462 + 0.49 + 2.3633 + 27.422;
    expect(Math.round(971_730 * mills2026 / 1000)).toBe(34727);
  });
  it("9510: county + township in May, Colonial SD in September, rates not yet adopted +3%, less 2%", () => {
    const i = input("9510");
    expect(i.months!.filter((v) => v).length).toBe(2);
    expect(month("9510", 5)).toBe(Math.round(971_730 * (5.462 + 0.49 + 2.3633) * 1.03 * 0.98 / 1000));
    expect(month("9510", 9)).toBe(Math.round(971_730 * 27.422 * 1.03 * 0.98 / 1000));
  });
  it("9000 Butler & Main: three Ambler parcels reproduce the county's 2026 estimates ($12,518 / $8,970 / $3,617)", () => {
    const mills2026 = 5.462 + 0.49 + 9.815 + 26.6;
    // within $1 — the county rounds each body's line before totalling
    [295_450, 211_720, 85_360].forEach((v, i) => expect(Math.abs(v * mills2026 / 1000 - [12_518, 8_970, 3_617][i])).toBeLessThan(1.5));
    const v = 295_450 + 211_720 + 85_360;
    // per-parcel rounding: within $2 of the whole
    expect(Math.abs(month("9000", 4) - v * (5.462 + 0.49 + 9.815) * 1.03 * 0.98 / 1000)).toBeLessThan(2);
    expect(Math.abs(month("9000", 9) - v * 26.6 * 1.03 * 0.98 / 1000)).toBeLessThan(2);
    expect(input("9000").nonRecoverable).toBeTruthy(); // gross tenants: nothing in a RET pool
  });
  it("Bensalem: county + township in April, school in August — the 2026 schedule's 231.7815 mills, flat, less the 2% discount", () => {
    const b = ASSESSED_TAXES.find((a) => a.code === "4060")!.jurisdiction.bills;
    expect(b.reduce((s, x) => s + x.levies.reduce((t, l) => t + l.mills, 0), 0)).toBeCloseTo(231.7815, 4);
    expect(month("4060", 4)).toBe(Math.round(462_000 * (27.45 + 23) * 0.98 / 1000));
    expect(month("4060", 8)).toBe(Math.round(462_000 * 181.3315 * 0.98 / 1000));
  });
  // 2026 schedule: $40,598 / $42,594 / $53,909. Buildings 1 and 2 were reduced
  // again on appeal for 2027 (168,000 / 179,200); Building 4 was not appealed.
  it("Buildings 1 / 2 / 4 budget $38,160 / $40,705 / $53,909 after the 2027 appeals", () => {
    expect([total("3610"), total("3620"), total("3640")]).toEqual([38_160, 40_705, 53_909]);
  });
  it("Kor Center A/B/C split their one parcel 33/28/39 — the whole bill, once", () => {
    const whole = Math.round(269_560 * 231.7815 * 0.98 / 1000);
    const sum = total("40A0") + total("40B0") + total("40C0");
    expect(Math.abs(sum - whole)).toBeLessThanOrEqual(3);
  });
  it("Building 8 carries both of its parcels", () => {
    expect(input("4080").source!.parcels!.length).toBe(2);
  });
  it("mills for the budget year: adopted as-is, the rest +3%", () => {
    const phl = ASSESSED_TAXES.find((a) => a.code === "7200")!.jurisdiction.bills[0];
    expect(billMills(phl)).toBeCloseTo(13.998, 6);
  });
});

describe("every figure carries its trail", () => {
  it("parcels, their county records, and the rates", () => {
    const s = input("4500").source!;
    expect(s.parcels!.map((p) => p.number)).toEqual(["882051606", "874545940", "885969440"]);
    expect(s.links!.some((l) => l.href === "https://property.phila.gov/?p=885969440")).toBe(true);
    expect(decodeURIComponent(phlQueryUrl(["882051606"], [2026, 2027]))).toContain("'882051606'");
    expect(input("9510").source!.links!.some((l) => l.href.includes("propertyrecords.montcopa.org") && l.href.includes("650004654006"))).toBe(true);
    expect(input("4060").source!.links!.some((l) => l.href.includes("Bucks_County_Parcels"))).toBe(true);
    expect(input("4060").source!.links!.some((l) => l.href.includes("buckscounty.gov"))).toBe(true);
  });
  it("seeds nothing for another year or an unknown property", () => {
    expect(assessedTaxInput(2028, "7200")).toBeNull();
    expect(assessedTaxInput(2027, "ZZZZ")).toBeNull();
    expect(assessedTaxInput(2027, "PIIICO")).not.toBeNull(); // the condo's statement key, not 3610A
    expect(assessedTaxInput(2027, "7200")!.source!.formula!.thisYear).toBe(Math.round(2_250_000 * 0.013998 * 0.99));
    expect(ASSESSED_TAXES.every((a) => assessedTax(a) > 0)).toBe(true);
  });
});

import { isDeliberateOverride, withSeedComparison, COMPUTED_TAX_SINCE } from "./assessedTaxes";

describe("a stored tax against the computed one", () => {
  const seed = assessedTaxInput(2027, "1500")!;
  it("a figure stored before the computation shipped is superseded", () => {
    expect(isDeliberateOverride({ months: new Array(12).fill(0), at: "2026-09-20T12:00:00Z" })).toBe(false);
    expect(isDeliberateOverride({ annual: 8659, at: "2026-09-20T12:00:00Z" })).toBe(false);
    expect(isDeliberateOverride({ annual: 8659 })).toBe(false);
  });
  it("$0 is never a deliberate tax on a taxed property", () => {
    expect(isDeliberateOverride({ months: new Array(12).fill(0), at: "2026-10-01T00:00:00Z" })).toBe(false);
  });
  it("a figure typed after it stands, labelled against the computed one", () => {
    const typed = { annual: 7000, at: "2026-10-01T00:00:00Z" };
    expect(isDeliberateOverride(typed)).toBe(true);
    expect(COMPUTED_TAX_SINCE < typed.at).toBe(true);
    const out = withSeedComparison(typed, seed);
    expect(out.source!.pill).toBe("Entered");
    expect(out.source!.total.value).toBe("$1,047"); // $7,000 typed − $5,953 computed
  });
  it("accepting the computed figure keeps the computed source", () => {
    const out = withSeedComparison({ months: seed.months!.slice(), at: "2026-10-01T00:00:00Z" }, seed);
    expect(out.source!.pill).toBe("Per city");
  });
});

describe("the 2027 appeal decisions (Bucks Board of Assessment Appeals, 12/2/26)", () => {
  const APPEALS: Record<string, [number, number]> = {
    "3610": [178_730, 168_000], "3620": [187_520, 179_200], "4060": [483_450, 462_000], "0900": [45_520, 27_700],
  };
  it("each reduced parcel carries its new value, the 2026 value as prior", () => {
    for (const [code, [was, now]] of Object.entries(APPEALS)) {
      const p = input(code).source!.parcels![0];
      expect([p.prior, p.assessed]).toEqual([was, now]);
      expect(p.from).toMatch(/^2027 reassessment — reduced on appeal/);
    }
  });
  it("cites the 2027 reassessments as the source", () => {
    for (const code of ["3610", "3620", "4060", "4080", "0900"]) {
      const src = input(code).source!;
      expect(src.pill).toBe("2027 reassessment");
      expect(src.title).toMatch(/2027 reassessments/);
    }
    expect(input("3640").source!.pill).toBe("Per county");
  });
  it("a tax stored before the reassessments gives way to them; one typed after stands", () => {
    const seed = input("3610");
    expect(isDeliberateOverride({ annual: 40_598, at: "2026-11-15T12:00:00Z" }, seed)).toBe(false);
    expect(isDeliberateOverride({ annual: 39_000, at: "2026-12-08T12:00:00Z" }, seed)).toBe(true);
    // A property they did not decide keeps the old cutoff.
    expect(isDeliberateOverride({ annual: 50_000, at: "2026-11-15T12:00:00Z" }, input("3640"))).toBe(true);
  });
  it("Building 8: the building reduced, its lot denied and unchanged", () => {
    const ps = input("4080").source!.parcels!;
    expect(ps.map((p) => [p.prior, p.assessed])).toEqual([[649_000, 616_000], [45_080, 45_080]]);
    expect(ps[1].from).toMatch(/^2027 reassessment — appeal denied/);
  });
});

describe("the business parks' 2026 reassessment schedule", () => {
  // The owner's schedule: New Assessment, effective 1/1/2026.
  // Buildings 1, 2, 6 and 8 were reduced again on appeal for 2027 (below).
  const SCHEDULE: Record<string, number> = { "3640": 237_330, "4050": 199_240, "4070": 332_560 };
  it("every building not appealed again carries the schedule's new assessment", () => {
    for (const [code, v] of Object.entries(SCHEDULE)) expect(input(code).source!.formula!.assessed).toBe(v);
    const kor = ["40A0", "40B0", "40C0"].reduce((s, c) => s + input(c).source!.formula!.assessed, 0);
    expect(Math.abs(kor - 269_560)).toBeLessThanOrEqual(1);
  });
  it("reproduces the schedule's tax at the schedule's rates with its 2% discount", () => {
    // Building 1: 178,730 × (27.45 + 23 + 181.3315) × 0.98 = $40,597.78 on the schedule.
    expect(Math.round(178_730 * (27.45 + 23 + 181.3315) * 0.98 / 10) / 100).toBeCloseTo(40597.78, 1);
  });
  it("every bill takes its early-payment discount: Bucks and Montgomery 2%, Philadelphia 1%", () => {
    expect(ASSESSED_TAXES.find((a) => a.code === "4060")!.jurisdiction.discountPct).toBe(2);
    expect(ASSESSED_TAXES.find((a) => a.code === "7200")!.jurisdiction.discountPct).toBe(1);
    expect(ASSESSED_TAXES.find((a) => a.code === "9510")!.jurisdiction.discountPct).toBe(2);
  });
});

import { reassessmentNote } from "./assessedTaxes";
describe("reassessmentNote — a big RET increase from a reassessment says so", () => {
  it("7010: the City's 2027 value, flat 2025–2026 at $11,292,000", () => {
    expect(reassessmentNote("7010", 2027)).toBe("reassessed for 2027: $11,292,000 → $13,174,000 (+16.7%)");
  });
  it("4500 reads only the parcel in the tenants' pool", () => {
    expect(reassessmentNote("4500", 2027)).toBe("reassessed for 2027: $11,387,700 → $13,517,700 (+18.7%)");
  });
  it("an appeal that LOWERED the value, or a small move, says nothing", () => {
    expect(reassessmentNote("3610", 2027)).toBeNull();
    expect(reassessmentNote("1500", 2027)).toBeNull();
    expect(reassessmentNote("8200", 2027)).toBeNull();
  });
});

describe("a single tenant reimbursing the building's own bills (12/22/26)", () => {
  it("is 100% of the tax expense, in the months it is paid", async () => {
    const { taxPassThrough } = await import("./assessedTaxes");
    for (const [code, tax] of [["5600", 4254], ["7200", 32537], ["7300", 54064]] as const) {
      const p = taxPassThrough(code, tax)!;
      expect(p.total).toBe(tax);
      expect(p.months[2]).toBe(tax);
    }
    // Four Seasons pays its parcel in two halves.
    const fs = taxPassThrough("8200", 23419)!;
    expect([fs.months[3], fs.months[8], fs.total]).toEqual([11710, 11709, 23419]);
    expect(taxPassThrough("4500", 187329)).toBeNull();
    expect(taxPassThrough("7300", 0)).toBeNull();
  });
  it("7200 pays the property premium too, in equal months; nobody else does", async () => {
    const { insurancePassThrough } = await import("./assessedTaxes");
    const ins = insurancePassThrough("7200", 2592)!;
    expect([ins.total, ins.months[0], ins.months.reduce((a, b) => a + b, 0)]).toEqual([2592, 216, 2592]);
    expect(insurancePassThrough("7300", 410)).toBeNull();
  });
});
