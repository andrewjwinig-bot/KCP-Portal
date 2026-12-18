import { describe, it, expect } from "vitest";
import { rollIssues, type ReviewContext } from "./rollReview";
import { rollReviewEmail } from "./rollReviewEmail";

// Synthetic suites shaped like the owner's December 2026 email to Harry.
const u = (unitRef: string, occupantName: string, o: Partial<{ sqft: number; from: string | null; to: string | null; rent: number; cam: number; vacant: boolean }> = {}) => ({
  unitRef, occupantName, isVacant: o.vacant ?? /^vacant/i.test(occupantName), sqft: o.sqft ?? 1000,
  leaseFrom: o.from ?? null, leaseTo: o.to ?? null, baseRent: o.rent ?? 0, opexMonth: o.cam ?? 0, reTaxMonth: 0, otherMonth: 0,
});
const props = [
  { propertyCode: "1100", units: [u("1100-30", "Ferry Good Treats", { rent: 2000 }), u("1100-12", "Fine Tenant", { from: "2024-01-01", to: "2029-12-31", rent: 1500 })] },
  { propertyCode: "2300", units: [u("2300-1801", "Tropical Smoothie Cafe")] },
  { propertyCode: "7010", units: [
    u("7010-210", "Petroski", { from: "2020-01-01", rent: 400 }),
    u("7010-218", "Parkwood Medical", { from: "2024-10-01", to: "2029-09-30" }),
    u("7010-12331", "Petroski", { from: "2016-01-01", to: "2026-12-31", rent: 3000 }),
    u("7010-12341", "VACANT", { sqft: 1200, rent: 1700 }),
    u("7010-12350", "Starts Later", { from: "2027-03-01", to: "2032-02-28" }),
    u("7010-12360", "Moved Out", { from: "2020-01-01", to: "2026-10-31" }),
  ] },
  { propertyCode: "9200", units: [u("9200-1", "Tesla", { rent: 500 })] },
  { propertyCode: "9510", units: [u("9510-404", "From The Boot", { rent: 8000, sqft: 4471 }), u("9510-400", "Vacant", { sqft: 529 })] },
  { propertyCode: "3610", units: [u("3610-100", "Office Tenant", { rent: 900 })] },
];
const ctx: ReviewContext = {
  month: "2026-12", group: "sc",
  groupOf: (c) => (c === "3610" ? "office" : "sc"),
  nameOf: (c) => `Property ${c}`,
  noDateChecks: () => false,
  isCommon: () => false,
  storefronts: { "9510": [["400", "404"]] },
};
const found = rollIssues(props, ctx);
const at = (ref: string) => found.flatMap((p) => p.issues).filter((i) => i.unitRef === ref);

describe("the monthly rent roll check", () => {
  it("finds each kind the owner's email named", () => {
    expect(at("1100-30")[0].kind).toBe("no-dates-billing");
    expect(at("2300-1801")[0].kind).toBe("no-dates-no-rent");
    expect(at("7010-210")[0].kind).toBe("no-expiration");
    expect(at("7010-218")[0].kind).toBe("no-rent");
    expect(at("7010-12331")[0].kind).toBe("expires-this-month");
    expect(at("7010-12341")[0].text).toBe("Vacant but billing $1,700/mo rent ($17.00/SF)");
    expect(at("9200-1")[0].kind).toBe("not-a-tenant");
    expect(at("9510-404")[0].kind).toBe("no-dates-billing"); // From The Boot: no lease dates
    expect(at("9510-400")[0].text).toMatch(/part of From The Boot's space \(400 \+ 404\)/);
  });
  it("leaves alone what is right, not started, moved out, or someone else's", () => {
    expect(at("1100-12")).toEqual([]);
    expect(at("7010-12350")).toEqual([]); // lease not started: no rent yet is right
    expect(at("7010-12360")).toEqual([]); // past term, no rent: a close-out, not a fix
    expect(at("3610-100")).toEqual([]);   // Nancy's
  });
  it("only month-to-month money checks where dates aren't expected", () => {
    const mtm = rollIssues(props, { ...ctx, noDateChecks: (c) => c === "1100" || c === "7010" });
    expect(mtm.find((p) => p.code === "1100")).toBeUndefined();
    expect(mtm.find((p) => p.code === "7010")!.issues.map((i) => i.kind)).toEqual(["vacant-billing"]);
  });
  it("Korman Homes: a vacant home billing rent, by the month", () => {
    const kh = [{ propertyCode: "9820", units: [
      u("9820-120A", "VACANT", { rent: 1850, sqft: 950 }),
      u("9820-120B", "Jane Renter", { rent: 1700 }), // month to month: no dates needed
      u("9820-122A", "", { rent: 1600, vacant: true }),
    ] }];
    const r = rollIssues(kh, { ...ctx, noDateChecks: (c) => c === "9820" });
    expect(r[0].issues.map((i) => [i.unitRef, i.text])).toEqual([
      ["9820-120A", "Vacant but billing $1,850/mo rent"],
      ["9820-122A", "Vacant but billing $1,600/mo rent"],
    ]);
  });
  it("writes one email, a section per property", () => {
    const e = rollReviewEmail("sc", "2026-12", found);
    expect(e.subject).toMatch(/^December 2026 Rent Roll — \d+ items to fix in Skyline$/);
    expect(e.text).toContain("Hi Harry");
    expect(e.text).toContain("7010 · PROPERTY 7010");
  });
});

// 12/17/26: the rent roll carries Skyline's M/D/YYYY dates, which were read as
// ISO text — every live lease read "ended", and Nancy and Harry were emailed
// 182 leases that had not expired.
describe("dates as the rent roll carries them (M/D/YYYY)", () => {
  const live = rollIssues([{ propertyCode: "3610", units: [
    u("3610-101", "Altruistic Home Care Agency", { from: "3/1/2022", to: "2/28/2027", rent: 1796 }),
    u("3610-104", "All American Hospice, LLC", { from: "2/1/2024", to: "1/31/2029", rent: 4203 }),
  ] }], { ...ctx, group: "office" });
  it("never calls a lease that runs past this month ended", () => {
    expect(live).toEqual([]);
  });
  it("still reads one that did end, and one ending this month", () => {
    const r = rollIssues([{ propertyCode: "3610", units: [
      u("3610-103", "Paragon Exterior LLC", { from: "1/1/2022", to: "12/31/2026", rent: 2728 }),
      u("3610-110", "Gone", { from: "1/1/2020", to: "10/31/2026", rent: 900 }),
    ] }], { ...ctx, group: "office" }).flatMap((p) => p.issues);
    expect(r.find((i) => i.unitRef === "3610-103")?.kind).toBe("expires-this-month");
    expect(r.find((i) => i.unitRef === "3610-110")?.kind).toBe("past-term-billing");
    expect(r.find((i) => i.unitRef === "3610-110")?.text).toContain("10/31/26");
  });
});
