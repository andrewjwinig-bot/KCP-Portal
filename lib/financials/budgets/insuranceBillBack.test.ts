import { workCompSource } from "./insuranceBillBack";
import { describe, expect, it } from "vitest";
import { SEED_2026, spreadWorkComp, type PayrollBudgetDoc } from "./payrollBudget";
import { allocatedPoliciesRow, billBackSplit, CORPORATE_ACCOUNT, INSURANCE_BILL_SEED, insuranceInvoiceNumber } from "./insuranceBillBack";

const doc = (): PayrollBudgetDoc => ({ ...SEED_2026, year: 2027 } as PayrollBudgetDoc);

describe("the workers comp premium is split by wages", () => {
  it("adds to the premium to the cent, more pay carrying more", () => {
    const d = spreadWorkComp({ ...doc(), workCompPremium: 2549 });
    const sum = d.employees.reduce((a, e) => a + e.workComp, 0);
    expect(Math.round(sum * 100) / 100).toBe(2549);
    const alison = d.employees.find((e) => e.id === "korman-feldman-alison")!;
    const susan = d.employees.find((e) => e.id === "weissman-susan")!;
    expect(alison.workComp).toBeGreaterThan(susan.workComp * 20);
  });
  it("leaves the column as typed with no premium", () => {
    const d = spreadWorkComp(doc());
    expect(d.employees.find((e) => e.id === "winig-drew")!.workComp).toBe(363);
  });
});

describe("the insurance bill-back", () => {
  const s = billBackSplit(doc(), INSURANCE_BILL_SEED);
  it("bills plus what LIK keeps is the whole invoice", () => {
    expect(s.total).toBe(22374.96);
    expect(Math.round((s.billed + s.retainedTotal) * 100) / 100).toBe(22374.96);
    const sumProps = s.properties.reduce((a, p) => a + p.total, 0);
    expect(Math.round(sumProps * 100) / 100).toBe(s.billed);
    const sumKept = s.retained.reduce((a, r) => a + r.amount, 0);
    expect(Math.round(sumKept * 100) / 100).toBe(s.retainedTotal);
  });
  it("invoices LIK's own share and Eastwick (9200), and only Middletown is not invoiced", () => {
    expect(s.retained.map((r) => r.label)).toEqual(["Middletown (no property code)"]);
    const lik = s.properties.find((p) => p.code === "2010")!;
    expect(lik.total).toBeGreaterThan(0);
    expect(new Set(lik.lines.map((l) => l.account))).toEqual(new Set(["8000-9900", CORPORATE_ACCOUNT]));
    expect(s.properties.some((p) => p.code === "9200")).toBe(true);
    const d = doc();
    const all = billBackSplit({ ...d, employees: d.employees.map((e) => e.alloc.middletown ? { ...e, alloc: { ...e.alloc, middletown: 0, sc: (e.alloc.sc || 0) + e.alloc.middletown } } : e) }, INSURANCE_BILL_SEED);
    expect(all.retained).toEqual([]);
    expect(all.billed).toBe(22374.96);
    expect(s.properties.some((p) => p.code === "4080")).toBe(true);
  });
  it("puts workers comp on the pay accounts and the corporate policies on Other G&A", () => {
    const lines = s.properties.filter((p) => p.code !== "2010").flatMap((p) => p.lines);
    expect(lines.filter((l) => l.policyId !== "wc").every((l) => l.account === CORPORATE_ACCOUNT)).toBe(true);
    expect(new Set(lines.filter((l) => l.policyId === "wc").map((l) => l.account))).toEqual(new Set(["6010-8501", "6030-8502", "7110-8501"]));
  });
  it("numbers each invoice by property and policy year", () => {
    expect(insuranceInvoiceNumber("4050", INSURANCE_BILL_SEED)).toBe("IN40501126");
  });
});

describe("each property's budget carries its share of LIK's corporate policies", () => {
  const s = billBackSplit(doc(), INSURANCE_BILL_SEED);
  it("is the corporate policies only, +3%, once in November, on Insurance", () => {
    expect(CORPORATE_ACCOUNT).toBe("6510-8501");
    const p = s.properties.find((x) => x.code === "4080")!;
    const corporate = p.lines.filter((l) => l.policyId !== "wc").reduce((a, l) => a + l.amount, 0);
    const row = allocatedPoliciesRow(s, INSURANCE_BILL_SEED, "4080")!;
    expect(row.current).toBeCloseTo(corporate, 2);
    expect(row.months[10]).toBe(Math.round(corporate * 1.03));
    expect(row.months.filter((v) => v !== 0)).toHaveLength(1);
    expect(row.note).toMatch(/Out of every tenant pool/);
  });
  it("is nothing where the property is billed nothing", () => {
    expect(allocatedPoliciesRow(s, INSURANCE_BILL_SEED, "0900")).toBeNull();
  });
});

describe("the payroll budget says where workers comp comes from", () => {
  it("names the invoice only while the premium is the invoice's", () => {
    expect(workCompSource({ year: 2027, workCompPremium: 2549 })).toBe("Workers' comp: $2,549 premium from Howden invoice #16580 (12/2/26), Sompo America policy MWR30115899600, 11/1/26 to 11/1/27, split across employees by share of pay.");
    expect(workCompSource({ year: 2027, workCompPremium: 3000 })).toContain("typed in");
    expect(workCompSource({ year: 2026 })).toBeNull();
  });
});
