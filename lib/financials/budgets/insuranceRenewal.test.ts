import { describe, it, expect } from "vitest";
import { INSURANCE_PREMIUMS, insuranceRenewalFor, renewalSpread } from "./insuranceRenewal";
import { bucketsFor } from "./lineBuckets";
import { itemizedLines, renewalBuckets } from "./lineItems";
import type { BudgetLine } from "./types";

const tot = (p: { gl: number; excess: number; property: number; terrorism: number }) => p.gl + p.excess + p.property + p.terrorism;

describe("the 26-27 renewal", () => {
  it("ties to the broker's allocation: $494,834 less what is not budgeted", () => {
    const all = Object.values(INSURANCE_PREMIUMS[2026]).reduce((a, p) => a + tot(p), 0);
    // The Korman Co's vacant land ($3,706.32) and Bellmawr ($256.39) are not budgeted.
    expect(Math.round(all + 3706.32 + 256.39)).toBe(494_834);
    expect(Math.round(tot(INSURANCE_PREMIUMS[2026]["4500"]) * 100) / 100).toBe(100_230.33);
  });

  it("covers 2027: Jan–Oct at the policy ÷ 12, Nov–Dec +3%", () => {
    const r = insuranceRenewalFor(2027, "4080")!;
    expect(r.policyYear).toBe(2026);
    expect(Math.round(r.liability)).toBe(21_330);
    const m = renewalSpread(12_000, null);
    expect(m.slice(0, 10).every((v) => v === 1000)).toBe(true);
    expect(m.slice(10)).toEqual([1030, 1030]);
    expect(insuranceRenewalFor(2027, "CONDO")).toBeNull();
    expect(insuranceRenewalFor(2026, "4080")).toBeNull();
  });
});

const L = (label: string, months: number[], subLines?: BudgetLine[]): BudgetLine =>
  ({ glAccount: null, subCategory: null, label, months, total: months.reduce((a, b) => a + b, 0), totalPsf: null, input: null, notes: null, isSubtotal: false, subLines } as BudgetLine);
const m = (v: number) => new Array(12).fill(v);

describe("the Insurance line is seeded from it", () => {
  const set = bucketsFor("reimbursable-expense", "Insurance")!;
  const r = insuranceRenewalFor(2027, "7010")!;
  const prior = L("Insurance", m(0), [L("General Liability", m(2000)), L("Umbrella", m(2300)), L("Property", m(1000)), L("D&O", m(10))]);

  it("Liability = GL + excess under last year's names; Property = property + terrorism; Other carries", () => {
    const b = renewalBuckets(set, prior, r);
    const liab = b.find((x) => x.name === "Liability")!;
    expect(liab.items.map((i) => i.name)).toEqual(["General Liability", "Umbrella"]);
    expect(liab.items[0].seed[0]).toBe(Math.round(25_715.18 / 12));
    expect(liab.items[0].prior[0]).toBe(2000);
    const prop = b.find((x) => x.name === "Property")!;
    expect(prop.seed![0]).toBe(Math.round((12_386.08 + 676.92) / 12));
    expect(b.find((x) => x.name === "Other")!.items[0].seed[0]).toBe(10);
  });

  it("works with no prior budget (9000) and never puts the premium on two lines", () => {
    const sections = [
      { name: "Reimbursable Expenses", role: "reimbursable-expense" as const, lines: [{ label: "Insurance" }] },
      { name: "Non-Reimbursable Expenses", role: "non-reimbursable-expense" as const, lines: [{ label: "Insurance" }] },
    ];
    const out = itemizedLines(null, sections, {}, insuranceRenewalFor(2027, "9000"));
    const sumOf = (k: string) => out.get(k)!.reduce((a, b) => a + b.months.reduce((x, y) => x + y, 0), 0);
    expect(Math.abs(sumOf("Reimbursable Expenses::Insurance") - 5_746.66)).toBeLessThan(40);
    expect(sumOf("Non-Reimbursable Expenses::Insurance")).toBe(0);
  });

  it("cites the allocation on every renewal row, and a seeded flood row by its policies", () => {
    const sections = [{ name: "Reimbursable Expenses", role: "reimbursable-expense" as const, lines: [{ label: "Insurance" }] }];
    const doc = { "Reimbursable Expenses::Insurance#Other": { months: [null, null, null, null, null, null, null, null, 6725, null, null, null], source: "Flood · policy 0006262172" } };
    const b = itemizedLines(null, sections, doc, insuranceRenewalFor(2027, "9000")).get("Reimbursable Expenses::Insurance")!;
    const cite = "26-27 LIK Management Allocation";
    expect(b.find((x) => x.name === "Liability")!.note).toContain(cite);
    expect(b.find((x) => x.name === "Property")!.note).toContain(cite);
    for (const it of b.find((x) => x.name === "Liability")!.items) expect(it.note).toContain(cite);
    expect(b.find((x) => x.name === "Other")!.note).toContain("0006262172");
  });
});
