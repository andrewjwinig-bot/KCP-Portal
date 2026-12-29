import { describe, it, expect } from "vitest";
import { MISCODED_METERS, officeElectricRate, oneOffWork, withMetersMoved, withoutSnowOnLot, withoutUnusedLines } from "./basisFixes";

const flat = (v: number, through = 12) => Array.from({ length: 12 }, (_, i) => (i < through ? v : 0));
const acct = (account: string, actual: number[], budget: number[], through = 10) =>
  ({ account, actual, budget, blended: actual.map((v, i) => (i < through ? v : budget[i])) });
const line = (label: string, accounts: ReturnType<typeof acct>[]) => {
  const add = (k: "actual" | "budget" | "blended") => accounts.reduce((m, a) => m.map((v, i) => v + a[k][i]), flat(0));
  const blended = add("blended");
  return { label, mask: "", actual: add("actual"), budget: add("budget"), blended, reprojTotal: blended.reduce((a, b) => a + b, 0), accounts };
};
const rep = (sections: unknown[]) => ({ actualThroughMonth: 10, sections }) as any;
const tx = (month: number, amount: number, acctNo: string) => ({ month, amount, date: null, ref: "", description: acctNo, vendor: "Peco" });

describe("a meter coded to the wrong account (7010's office PECO, 12/22/26)", () => {
  const r = rep([
    { name: "R", role: "reimbursable-expense", lines: [line("Electric", [acct("6120-8502", flat(600, 10), flat(700)), acct("6120-8503", flat(100, 10), flat(0))])] },
    { name: "N", role: "non-reimbursable-expense", lines: [line("Utilities", [acct("6120-8501", flat(1700, 10), flat(300))])] },
    { name: "I", role: "reimbursement", lines: [line("Electric - Office Tenants", [acct("4710-8502", flat(1200, 10), flat(1300))])] },
  ]);
  const cur = { "6120-8501": Array.from({ length: 10 }, (_, i) => tx(i + 1, 1500, "1873484000")).concat(tx(1, 200, "9073327000")) } as any;
  const prev = { "6120-8503": [tx(11, 1400, "1873484000"), tx(12, 1900, "1873484000")] } as any;
  const out = withMetersMoved(r, MISCODED_METERS, cur, prev);
  const get = (s: number) => out.sections[s].lines[0];

  it("reads its bills on 6120-8503, last year's for the months to come", () => {
    const office = get(0).accounts!.find((a) => a.account === "6120-8503")!;
    expect(office.blended).toEqual([...new Array(10).fill(1600), 1400, 1900]);
    expect(get(1).blended).toEqual([...new Array(10).fill(200), 300, 300]);
    expect(get(0).reprojTotal).toBe(10 * 2200 + 700 + 700 + 3300);
  });
  it("the office tenants' share is what they pay back of it", () => {
    expect(officeElectricRate(out, "6120-8503", (l) => /office/i.test(l))).toBeCloseTo(0.75);
  });
  it("moves nothing once the GL is reclassed", () => {
    expect(withMetersMoved(r, MISCODED_METERS, { "6120-8503": cur["6120-8501"] }, prev)).toBe(r);
  });
});

describe("this year's budget nobody spent is not this year's cost", () => {
  it("a line with nothing posted all year is $0 (7010 Cleaning & Supplies)", () => {
    const out = withoutUnusedLines(rep([{ name: "R", role: "reimbursable-expense", lines: [line("Cleaning", [acct("6150-8502", flat(0), flat(2163))])] }]));
    expect(out.sections[0].lines[0].reprojTotal).toBe(0);
  });
  it("an account whose bills post to its sibling is folded into it (7010 Trash)", () => {
    const l = withoutUnusedLines(rep([{ name: "R", role: "reimbursable-expense", lines: [line("Trash", [acct("6270-8502", flat(0), flat(752)), acct("6270-8503", flat(780, 10), flat(0))])] }])).sections[0].lines[0];
    expect(l.accounts!.map((a) => a.account)).toEqual(["6270-8503"]);
    expect(l.accounts![0].blended[11]).toBe(752);
    expect(l.reprojTotal).toBe(7800 + 1504);
  });
  it("leaves an annual item still to come, and revenue, alone", () => {
    const dec = [...new Array(11).fill(0), 5000];
    const annual = rep([{ name: "R", role: "reimbursable-expense", lines: [line("Audit", [acct("8310-8501", flat(0), dec)])] }, { name: "V", role: "revenue", lines: [line("Rent", [acct("4230-8501", flat(0), flat(100))])] }]);
    const out = withoutUnusedLines(annual);
    expect(out.sections[0].lines[0].reprojTotal).toBe(5000);
    expect(out.sections[1].lines[0].reprojTotal).toBe(200);
  });
});

describe("snow posted to Parking Lot Maintenance (7010, Feb 2026)", () => {
  it("leaves the lot line; a spring paving job by the same vendor stays", () => {
    const r = rep([{ name: "R", role: "reimbursable-expense", lines: [line("Parking Lot Maintenance", [acct("6360-8502", [0, 21_000, 0, 11_760, 0, 0, 0, 0, 0, 0, 0, 0], flat(0))])] }]);
    const t = (month: number, amount: number) => ({ month, amount, date: null, ref: "", description: "", vendor: "Associated Paving Contractors, Inc." });
    const out = withoutSnowOnLot(r, "7010", { "6360-8502": [t(2, 20_535), t(4, 11_760)] } as any);
    expect(out.sections[0].lines[0].blended.slice(0, 4)).toEqual([0, 465, 0, 11_760]);
    expect(withoutSnowOnLot(r, "2300", { "6360-8502": [t(2, 20_535)] } as any)).toBe(r);
  });
});

describe("a project the next budget does not repeat (4500's September 2026 paving)", () => {
  const t = (month: number, amount: number, vendor: string) => ({ month, amount, date: null, ref: "", description: "", vendor });
  const gl = { "6360-8502": [t(9, 60_000, "Al Horgan General Contractor, Inc."), t(9, 20_000, "Al Horgan General Contractor, Inc."), t(9, 975, "J.W. Electrical")] } as any;
  it("takes only that vendor's bills, that year, and says so", () => {
    const { off, notes } = oneOffWork("4500", 2026, 10, gl);
    expect(off["6360-8502"][8]).toBe(80_000);
    expect(notes["6360-8502"]).toContain("$80,000");
    expect(oneOffWork("4500", 2027, 10, gl).off).toEqual({});
    expect(oneOffWork("2300", 2026, 10, gl).off).toEqual({});
  });
  it("LIK's June bill goes; its other months and the clearing charges stay", () => {
    const lik = { "8400-8501": [t(5, 1_000, "LIK Management"), t(6, 12_000, "LIK Management"), t(6, 700, "LIK Management-Clearing")] } as any;
    expect(oneOffWork("2300", 2026, 10, lik).off["8400-8501"]).toEqual([0, 0, 0, 0, 0, 12_000, 0, 0, 0, 0, 0, 0]);
  });
  it("a capitalized job's reclass nets out, leaving only what stayed expensed (9510)", () => {
    const lot = { "6360-8502": [t(7, 21_750, "Associated Paving"), t(7, -21_750, "Recl from 6360-8502 to 1430"), t(7, 6_600, "Associated Paving"), t(3, 1_275, "Associated Paving")] } as any;
    expect(oneOffWork("9510", 2026, 10, lot).off["6360-8502"][6]).toBe(6_600);
    expect(oneOffWork("9510", 2026, 10, lot).off["6360-8502"][2]).toBe(0);
  });
});
