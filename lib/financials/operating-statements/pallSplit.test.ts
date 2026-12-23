import { describe, expect, it } from "vitest";
import { splitPall, headerCode, sectionAsFile, activityCodes, balancesThrough, balanceFingerprint, placeSections, paidForCodes, fundBy, type Row, type SectionEvidence } from "./pallSplit";
import { parseGeneralLedgerMonthly, isDetailedGl } from "./glParser";

// A synthetic PALL export laid out as Skyline prints it: the header ONCE, then
// one property's accounts after another (the real file carries vendor detail
// and stays out of the repo).
const preamble: Row[] = [
  [null, "11/11/2026", null, null, null, null, null, null, null, null, "Korman Commercial Properties, Inc"],
  [null, null, null, null, null, null, null, null, null, null, null, null, null, null, "Detailed General Ledger"],
  [null, null, null, null, null, null, null, null, null, null, "Property/Company : 0800 - Interstate Business Park"],
  [null, null, null, null, null, null, null, null, null, null, "10/1/2026 To 10/31/2026"],
  ["Trans Date", null, null, null, "\nVendor Name", null, null, null, null, "Check # / Jnl Ref", null, null, "Invoice Number / Journal", null, null, null, "Invoice Description / \nJnl Description", null, null, "\nAmount"],
];
const acct = (a: string, name: string, open: number): Row => [null, a, null, null, null, name, null, null, null, null, null, null, null, null, null, null, "Beginning Balance", null, null, open];
const tx = (amount: number, inv: string, desc: string): Row => [46300, null, null, null, "Vendor", null, null, null, null, "0001", null, null, inv, null, null, null, desc, null, null, amount];
const total = (label: string, v: number): Row => [null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, null, label, null, null, v];

const sectionA: Row[] = [
  acct("0110-0000", "Cash-Operating", 1000), tx(-50, "PR080010261", "payroll"), total("October Total", -50), total("YTD Total", 950),
  acct("6120-8501", "Electric", 300), tx(50, "AE08001026", "electric"), total("October Total", 50), total("YTD Total", 350),
];
const sectionB: Row[] = [
  acct("0110-0000", "Cash-Operating", 2500.5), tx(100, "123", "RNT to 3610-101"), tx(200, "124", "RNT to 3610-102"), tx(300, "125", "CAM to 3610-103"), total("October Total", 600), total("YTD Total", 3100.5),
  acct("4230-0000", "Rent", -9000), tx(-600, "126", "RNT to 3610-101"), total("October Total", -600), total("YTD Total", -9600),
];
const rows: Row[] = [...preamble, ...sectionA, ...sectionB];

const resolve = (c: string) => (["0800", "3610", "9800", "9820"].includes(c) ? c : null);

describe("multi-property GL (PALL)", () => {
  it("splits where the account number goes back down", () => {
    expect(isDetailedGl(rows)).toBe(true);
    const sp = splitPall(rows);
    expect(sp.sections.map((s) => s.accounts)).toEqual([2, 2]);
    expect(headerCode(sp.preamble)).toBe("0800");
    // A one-property file is one section.
    expect(splitPall([...preamble, ...sectionA]).sections).toHaveLength(1);
  });

  it("lays a section out as its own file, naming its property", () => {
    const sp = splitPall(rows);
    const g = parseGeneralLedgerMonthly(sectionAsFile(sp.preamble, sp.sections[1], "3610", "Building 1"));
    expect(g.propertyCode).toBe("3610");
    expect(g.monthly["0110-0000"][9]).toBe(600);
    expect(g.beginning["0110-0000"]).toBe(2500.5);
  });

  it("reads codes from its own charges and invoices, never from an account number", () => {
    const sp = splitPall(rows);
    expect(Object.fromEntries(activityCodes(sp.sections[0].rows))).toEqual({ "0800": 10 });
    expect(activityCodes(sp.sections[1].rows).get("3610")).toBe(4);
    expect(activityCodes([["Trans to 0110-0000"]]).size).toBe(0);
  });

  it("places by opening balances to the cent, which win over the charges", () => {
    const sp = splitPall(rows);
    const ev = sp.sections.map((s) => ({ index: s.index, opening: parseGeneralLedgerMonthly([...sp.preamble, ...s.rows]).beginning, activity: activityCodes(s.rows) }));
    // 9820's September balances are exactly section B's openings.
    const stored9820 = balancesThrough({ beginning: { "0110-0000": 2000.5, "4230-0000": 0 }, monthly: { "0110-0000": [500, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], "4230-0000": [-9000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] } }, 9);
    const p = placeSections(ev, [{ key: "9820", balances: stored9820 }, { key: "0800", balances: null }], resolve, "0800");
    expect(p[0]).toMatchObject({ key: "0800", how: "header" });
    expect(p[1]).toMatchObject({ key: "9820", how: "balances" });
  });

  it("will not let the charges place a section whose balances contradict them", () => {
    const sp = splitPall(rows);
    const ev = sp.sections.map((s) => ({ index: s.index, opening: parseGeneralLedgerMonthly([...sp.preamble, ...s.rows]).beginning, activity: activityCodes(s.rows) }));
    const p = placeSections(ev, [{ key: "3610", balances: { "0110-0000": 7, "4230-0000": -1 } }], resolve, null);
    expect(p[1].key).toBeNull();
    expect(p[1].note).toMatch(/balances do not match 3610/);
    // With no balances on file the charges place it.
    expect(placeSections(ev, [], resolve, null)[1]).toMatchObject({ key: "3610", how: "activity" });
  });

  it("never places two sections on one property, and says why a header goes unused", () => {
    const sp = splitPall(rows);
    const ev = [0, 1].map((i) => ({ index: i, opening: {}, activity: new Map([["3610", 9]]) }));
    expect(placeSections(ev, [], resolve, null).every((p) => p.key === null && /two sections/.test(p.note))).toBe(true);
    const lone = placeSections([{ index: 0, opening: {}, activity: new Map() }], [], resolve, "0300");
    expect(lone[0].note).toMatch(/0300, which has no operating statement/);
    expect(sp.sections).toHaveLength(2);
  });

  it("compares only accounts carrying a balance", () => {
    expect(balanceFingerprint({ a: 0, b: 5, c: 9 }, { a: 0.4, b: 5, c: 8 })).toEqual({ compared: 2, matched: 1 });
  });

  it("places a quiet section (one balance) when only one property agrees", () => {
    const ev = [{ index: 0, opening: { "0110-0000": 1234.56 }, activity: new Map() }];
    const p = placeSections(ev, [{ key: "9860", balances: { "0110-0000": 1234.56 } }, { key: "9820", balances: { "0110-0000": 50 } }], resolve, null);
    expect(p[0]).toMatchObject({ key: "9860", how: "balances" });
    // Two properties agreeing is not an answer.
    const tie = placeSections(ev, [{ key: "9860", balances: { "0110-0000": 1234.56 } }, { key: "9820", balances: { "0110-0000": 1234.56 } }], resolve, null);
    expect(tie[0].key).toBeNull();
  });

  it("places a ledger with late prior-month postings when no other property comes close", () => {
    const opening: Record<string, number> = {}, stored: Record<string, number> = {};
    for (let a = 1; a <= 10; a++) { opening[`01${a}0-0000`] = a * 100; stored[`01${a}0-0000`] = a <= 6 ? a * 100 : a * 100 + 7; }
    const p = placeSections([{ index: 0, opening, activity: new Map([["4500", 25]]) }], [{ key: "2000", balances: stored }, { key: "4500", balances: { "0110-0000": 1 } }], resolve, null);
    expect(p[0]).toMatchObject({ key: "2000", how: "balances" });
  });

  it("a section placed by its balances keeps the property another only names in its charges", () => {
    const ev = [
      { index: 0, opening: { "0110-0000": 10, "0120-0000": 20 }, activity: new Map() },
      { index: 1, opening: {}, activity: new Map([["3610", 9]]) },
    ];
    const p = placeSections(ev, [{ key: "3610", balances: { "0110-0000": 10, "0120-0000": 20 } }], resolve, null);
    expect(p[0]).toMatchObject({ key: "3610", how: "balances" });
    expect(p[1].key).toBeNull();
  });
});

describe("a year-to-date PALL after reclasses (12/3/26)", () => {
  it("reads an opening the portal cannot know as unknown, never as a mismatch", () => {
    // The portal's earliest file for this property began in October.
    expect(balancesThrough({ beginning: { "0110-0000": 5 }, monthly: {}, coverageStartMonth: 10 }, 0)).toBeNull();
    expect(balancesThrough({ beginning: { "0110-0000": 5 }, monthly: { "0110-0000": [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 0] }, coverageStartMonth: 10 }, 11)).toEqual({ "0110-0000": 8 });
  });

  it("places a section by its monthly activity when its opening balances moved", () => {
    const monthly: Record<string, number[]> = {};
    for (let a = 1; a <= 4; a++) monthly[`6${a}00-0000`] = [100 * a, 200 * a, 300 * a, 0, 0, 0, 0, 0, 0, 0, 0, 0];
    const reclassed = { ...monthly, "6100-0000": [100, 999, 300, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
    const p = placeSections(
      [{ index: 1, opening: { "0110-0000": 1 }, activity: new Map([["4050", 9]]), monthly: reclassed }],
      [{ key: "4050", balances: { "0110-0000": 777 }, monthly, months: [1, 2, 3] }, { key: "4060", balances: { "0110-0000": 3 }, monthly: {}, months: [1, 2, 3] }],
      (c) => c, null,
    );
    expect(p[0]).toMatchObject({ key: "4050" });
    expect(p[0].note).toMatch(/monthly activity matches 11 of 12/);
  });
});

describe("a fund's own ledger in a funds export (12/3/26: JV III unplaced)", () => {
  // A payment row as the funds export prints it: … offset account, then the
  // building the payment was made FOR.
  const pay = (code: string | number): Row => [46300, null, null, null, "Vendor", null, null, null, null, "PMT.", "GT", "SK", "0110-0000", code, null, null, "pmt", null, null, -10];
  const funds = { PJV3: ["3610", "3620", "3640"], PNIPLX: ["4050", "4060", "4070", "4080"] };
  const jv3 = [...Array(6).fill(pay("3610")), ...Array(5).fill(pay(3620)), ...Array(4).fill(pay("3640"))];

  it("reads the building each payment was made for", () => {
    const m = paidForCodes(jv3);
    expect([m.get("3610"), m.get("3620"), m.get("3640")]).toEqual([6, 5, 4]);
  });
  it("reads it whatever the cell layout — one cell, or blank columns between", () => {
    const oneCell: Row = [46300, null, null, null, "Vendor", null, "PMT.   GT   SK 0110-0000 3640", null, -10];
    const gaps: Row = [46300, null, "PMT.", null, "GT", null, "SK", null, "0110-0000", null, null, 3620, null, -10];
    const m = paidForCodes([oneCell, gaps, gaps]);
    expect([m.get("3640"), m.get("3620")]).toEqual([1, 2]);
    // A word after the account ("Cash") or an amount is not a property.
    expect(paidForCodes([[null, null, "0110-0000", "CASH", 25.5], [null, null, "0110-0000", -1020]]).size).toBe(0);
  });
  it("names the fund whose buildings it pays — two or more of them, nearly all its payments", () => {
    expect(fundBy(paidForCodes(jv3), funds)).toEqual({ fund: "PJV3", members: ["3610", "3620", "3640"] });
    // One building alone is that building's own ledger, never the fund's.
    expect(fundBy(paidForCodes(Array(15).fill(pay("3610"))), funds)).toBeNull();
    // A ledger paying every property's bills (2000) is no fund's.
    const mixed = [...jv3, ...Array(8).fill(pay("4050")), ...Array(8).fill(pay("4060"))];
    expect(fundBy(paidForCodes(mixed), funds)).toBeNull();
  });
  it("places it only on a funds export, and only one section per fund", () => {
    const ev = (i: number): SectionEvidence => ({ index: i, opening: {}, activity: new Map(), paidFor: paidForCodes(jv3) });
    const none = (c: string) => (c === "FIIICO" ? "CONDO" : null);
    const one = placeSections([{ index: 0, opening: {}, activity: new Map() }, ev(1)], [], none, "FIIICO", funds);
    expect(one[1]).toMatchObject({ key: "PJV3", how: "activity" });
    // Not on PALL (header 0300) — a holding company there pays the same bills.
    expect(placeSections([ev(0), ev(1)], [], none, "0300", funds)[1].key).toBeNull();
    // Two sections claiming one fund: neither.
    expect(placeSections([{ index: 0, opening: {}, activity: new Map() }, ev(1), ev(2)], [], none, "FIIICO", funds).slice(1).map((p) => p.key)).toEqual([null, null]);
  });
});
