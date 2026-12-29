import { describe, it, expect } from "vitest";
import { applyPrepaidCheck, prepaidFacts } from "./prepaidCheck";
import type { PropertyStatement, StatementLine } from "./types";

const m = (vals: Record<number, number>) => Array.from({ length: 12 }, (_, i) => vals[i + 1] ?? 0);
const t = { periodActual: 0, ytdActual: 0, periodBudget: null, ytdBudget: null, annualBudget: null, periodVariance: null, ytdVariance: null } as any;
const line = (label: string, accounts: string[], missing = true): StatementLine =>
  ({ label, mask: accounts.join(","), accounts, ...t, expectedMissing: missing ? { expected: 500, basis: "budget", scope: "period" } : null }) as any;
const stmt = (lines: StatementLine[]): PropertyStatement =>
  ({ sections: [{ name: "Reimbursable Expenses", role: "reimbursable-expense", lines, subtotal: t }] }) as any;

describe("prepaid insurance / RET", () => {
  it("amortized in the month but expensed to another account → a ? naming it, no not-posted", () => {
    const ins = line("Insurance", ["6510-8502"]);
    const st = stmt([ins, line("Building Maintenance", ["6220-8502"], false)]);
    const ledger = { monthly: { "1910-0000": m({ 3: 6000, 4: -500 }), "6220-8502": m({ 4: 500 }) }, beginning: { "1910-0000": 0 } };
    const f = applyPrepaidCheck(st, ledger, 4)["Reimbursable Expenses::Insurance"];
    expect(f.kind).toBe("elsewhere");
    expect(f.text).toContain("6220-8502 (Building Maintenance)");
    expect(ins.expectedMissing).toBeNull();
  });

  it("not amortized while the prepaid holds a balance → stays not posted, expecting 1/12 of what was paid in", () => {
    const ins = line("Insurance", ["6510-8502"]);
    const ledger = { monthly: { "1910-0000": m({ 3: 6000 }) }, beginning: { "1910-0000": 0 } };
    const f = applyPrepaidCheck(stmt([ins]), ledger, 5)["Reimbursable Expenses::Insurance"];
    expect(f.kind).toBe("not-amortized");
    expect(ins.expectedMissing?.expected).toBe(500);
    expect(f.text).toContain("1/12 of the $6,000 paid in");
  });

  it("with bills recorded on Prepaids, the schedule sets the month — and a month it leaves empty is not missing", () => {
    const ledger = { monthly: { "1910-0000": m({ 3: 6000 }) }, beginning: { "1910-0000": 0 } };
    const ins = line("Insurance", ["6510-8502"]);
    const f = applyPrepaidCheck(stmt([ins]), ledger, 5, { ins: m({ 5: 430 }) })["Reimbursable Expenses::Insurance"];
    expect(f.kind).toBe("not-amortized");
    expect(ins.expectedMissing?.expected).toBe(430);
    expect(f.text).toContain("schedule on Prepaids");
    const ins2 = line("Insurance", ["6510-8502"]);
    expect(applyPrepaidCheck(stmt([ins2]), ledger, 5, { ins: m({}) })["Reimbursable Expenses::Insurance"]).toBeUndefined();
    expect(ins2.expectedMissing).toBeNull();
  });

  it("the regular amortization credit sets the expected month", () => {
    const facts = prepaidFacts({ monthly: { "1920-0000": m({ 1: -1400, 2: -1400, 3: 16800, 4: -1400 }) } }, "ret", 5)!;
    expect(facts.expected).toBe(1400);
  });

  it("a prepaid in credit is its own finding — Building 8's -$6,210", () => {
    const ins = line("Insurance", ["6510-8502"], false);
    const ledger = { monthly: { "1910-0000": m({ 1: -1000 }) }, beginning: { "1910-0000": -5210 } };
    const f = applyPrepaidCheck(stmt([ins]), ledger, 11)["Reimbursable Expenses::Insurance"];
    expect(f.kind).toBe("negative");
    expect(f.amount).toBe(6210);
  });

  it("no prepaid account at all → the old rule stands", () => {
    const ins = line("Real Estate Taxes", ["6410-8502"]);
    const out = applyPrepaidCheck(stmt([ins]), { monthly: {} }, 4);
    expect(out).toEqual({});
    expect(ins.expectedMissing).not.toBeNull();
  });
});

import { missingBills } from "./prepaidCheck";
import { taxBillsFor } from "@/lib/financials/budgets/assessedTaxes";
import { billsFor } from "./billCalendarLoad";

describe("the bill calendar", () => {
  const ret = (accts = ["6410-8502"]) => line("Real Estate Taxes", accts, false);
  const bill = { kind: "ret" as const, label: "County + Bensalem Township", dueMonth: 4, amount: 12_000 };

  it("a bill due with nothing paid into the prepaid or expensed → bill-missing, once the month after is in", () => {
    const st = stmt([ret()]);
    const led = { monthly: {}, beginning: { "1920-0000": 3_000 } };
    const out = missingBills(st, led, 5, [bill]);
    expect(out).toHaveLength(1);
    expect(out[0].finding.kind).toBe("bill-missing");
    expect(out[0].finding.text).toContain("due in April");
    expect(missingBills(st, led, 4, [bill])).toHaveLength(0); // April itself — not yet judged
  });

  it("nothing of the kind all year (a tenant pays its own taxes) is not ours to flag", () => {
    expect(missingBills(stmt([ret()]), { monthly: {} }, 5, [bill])).toHaveLength(0);
  });

  it("paid early in the discount window counts", () => {
    expect(missingBills(stmt([ret()]), { monthly: { "1920-0000": m({ 2: 11_800 }) } }, 6, [bill])).toHaveLength(0);
  });

  it("paid into the prepaid a month early or late counts", () => {
    expect(missingBills(stmt([ret()]), { monthly: { "1920-0000": m({ 3: 11_800 }) } }, 6, [bill])).toHaveLength(0);
    expect(missingBills(stmt([ret()]), { monthly: { "1920-0000": m({ 5: 11_800 }) } }, 6, [bill])).toHaveLength(0);
  });

  it("paid straight to expense counts", () => {
    expect(missingBills(stmt([ret()]), { monthly: { "6410-8502": m({ 4: 12_100 }) } }, 6, [bill])).toHaveLength(0);
  });

  it("a payment made late but still held in the prepaid was paid", () => {
    expect(missingBills(stmt([ret()]), { monthly: { "1920-0000": m({ 7: 12_000 }) } }, 8, [bill])).toHaveLength(0);
  });

  it("a line already recognizing its share of the year's bills was paid, wherever it posted", () => {
    const l = { ...ret(), ytdActual: 8_000 };
    expect(missingBills(stmt([l]), { monthly: {}, beginning: { "1920-0000": 3_000 } }, 8, [bill, { ...bill, dueMonth: 8 }])).toHaveLength(0);
  });

  it("the calendar: Building 1's 2026 bills are April + August at the 2026 values; insurance in November", () => {
    const bills = taxBillsFor("3610", 2026);
    expect(bills.map((b) => b.dueMonth)).toEqual([4, 8]);
    expect(bills.reduce((s, b) => s + b.amount, 0)).toBe(40598); // the reassessment schedule's 2026 tax
    expect(billsFor("3610", "3610", 2026).find((b) => b.kind === "ins")?.dueMonth).toBe(11);
  });
});

describe("two lines of one kind", () => {
  it("amortization on the sibling RET line clears the empty one with no finding", () => {
    const reimb = line("Real Estate Taxes", ["6410-8502"]);
    const nonReimb = line("Real Estate Taxes - Non Reimb", ["6410-8501"], false);
    const st = stmt([reimb, nonReimb]);
    const ledger = { monthly: { "1920-0000": m({ 4: -1400 }), "6410-8501": m({ 4: 1400 }) }, beginning: { "1920-0000": 10_000 } };
    expect(applyPrepaidCheck(st, ledger, 4)).toEqual({});
    expect(reimb.expectedMissing).toBeNull();
  });
});
