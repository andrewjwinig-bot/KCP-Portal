import { describe, it, expect } from "vitest";
import { creditPlan, creditSchedule, monthlyReminderParts, oldestChargeMonths, openAfterCredit, renderCreditAppliedEmail, renderMonthlyReminder, splitCurrentMonth, tierOf } from "./monthlyReminder";
import { applicationClassOf, type Account } from "./receiptMatch";

let n = 0;
const ch = (dateISO: string, description: string, amount: number) => ({ idx: n++, dateISO, description, category: "other" as never, appClass: applicationClassOf({ description, category: "other" as never }), amount });
const acct = (charges: ReturnType<typeof ch>[], credits: { dateISO: string | null; description: string; amount: number }[] = []): Account => {
  const gross = charges.reduce((a, x) => a + x.amount, 0), credit = credits.reduce((a, x) => a + x.amount, 0);
  return { charges, creditLines: credits, gross, credit, net: Math.round((gross - credit) * 100) / 100 };
};
const base = { tenantName: "Sample Co", propertyName: "Parkwood Shopping Center", propertyCode: "7010", suite: "12321", asOfISO: "2026-11-15", nextYM: "2026-12", attached: true };

describe("which notice a tenant gets", () => {
  it("courtesy under 3 months, past due at 3+, credit when the credit wins, nothing under $5", () => {
    expect(tierOf(acct([ch("2026-10-01", "Base Rent", 100)]), "2026-11-15")).toBe("courtesy");
    expect(tierOf(acct([ch("2026-08-01", "Base Rent", 100)]), "2026-11-15")).toBe("past-due");
    expect(tierOf(acct([ch("2026-11-01", "Base Rent", 100)], [{ dateISO: null, description: "Open Credits", amount: 500 }]), "2026-11-15")).toBe("credit");
    expect(tierOf(acct([ch("2026-11-01", "Base Rent", 3)]), "2026-11-15")).toBeNull();
  });
  it("no courtesy reminder when everything open is this month's — the 5th's statement can't tell if they've paid since", () => {
    expect(tierOf(acct([ch("2026-11-01", "Base Rent", 3900), ch("2026-11-01", "CAM Estimate", 650)]), "2026-11-15")).toBeNull();
    expect(tierOf(acct([ch("2026-10-01", "Electric Reimbursement", 212.37), ch("2026-11-01", "Base Rent", 3900)]), "2026-11-15")).toBe("courtesy");
    expect(oldestChargeMonths(acct([ch("2026-07-31", "Year End CAM Adjustment", 1)]), "2026-11-15")).toBe(4);
  });
});

describe("the credit plan", () => {
  it("clears open charges in the master order, then the next statement, the rest carried", () => {
    const a = acct([ch("2026-11-01", "Base Rent", 2480)], [{ dateISO: "2026-04-30", description: "CAM credit", amount: 6912.5 }]);
    const p = creditPlan(a, 2480)!;
    expect(p.appliedToOpen).toBe(2480);
    expect(p.toNext).toBe(2480);
    expect(p.remaining).toBeCloseTo(1952.5, 2);
    expect(creditSchedule(-a.net, 2480, "2026-12")!.months.map((m) => m.pay)).toEqual([0, 527.5]);
  });
  it("a smaller credit settles the year-end CAM before rent, and what stays open is itemized", () => {
    const a = acct([ch("2026-08-01", "Base Rent", 5200), ch("2026-07-31", "Year End CAM Adjustment", 1842.16)], [{ dateISO: null, description: "Open Credits", amount: 400 }]);
    const p = creditPlan(a, 6125)!;
    expect(p.toOpen.map((l) => l.description)).toEqual(["Year End CAM Adjustment"]);
    expect(p.toNext).toBe(0);
    const left = openAfterCredit(a, p);
    expect(left.find((l) => l.description === "Year End CAM Adjustment")!.amount).toBeCloseTo(1442.16, 2);
    expect(left.reduce((s, l) => s + l.amount, 0)).toBeCloseTo(a.net, 2);
  });
});

describe("the emails", () => {
  it("never tell a credit tenant they owe $0 before the credit is applied", () => {
    const x = { ...base, tier: "credit" as const, monthlyCharges: 2480, applyUrl: "https://x/credit-apply/T",
      acct: acct([ch("2026-11-01", "Base Rent", 2480)], [{ dateISO: "2026-04-30", description: "CAM credit", amount: 6912.5 }]) };
    const p = monthlyReminderParts(x);
    expect(p.opening).toContain("not applied yet");
    const { html, text } = renderMonthlyReminder(x, p.opening, p.closing);
    expect(html).toContain("Not yet applied");
    expect(html).toContain("https://x/credit-apply/T");
    expect(text).toContain("https://x/credit-apply/T");
  });
  it("carry the in-transit line, no refund offer and no phone number", () => {
    const x = { ...base, tier: "past-due" as const, monthlyCharges: 6125, acct: acct([ch("2026-08-01", "Base Rent", 5200)]) };
    const p = monthlyReminderParts(x);
    const { html } = renderMonthlyReminder(x, p.opening, p.closing);
    expect(html).toContain("If a payment was made or is already on its way to us");
    // It is READ FIRST: before the opening paragraph and the balance panel.
    expect(html.indexOf("If a payment was made")).toBeLessThan(html.indexOf("Balance due"));
    expect(html.toLowerCase()).not.toContain("refund");
    expect(html).not.toMatch(/\d{3}\.\d{3}\.\d{4}/);
  });
  it("the confirmation leads with the credit still on account", () => {
    const a = acct([ch("2026-11-01", "Base Rent", 2480)], [{ dateISO: "2026-04-30", description: "CAM credit", amount: 6912.5 }]);
    const plan = creditPlan(a, 2480)!;
    const e = renderCreditAppliedEmail({ ...base, plan, charges: 2480, balanceAfter: 0, stillOpen: [], requestedAtISO: "2026-11-17" });
    expect(e.html).toContain("Credit still on your account");
    expect(e.html).toContain("$1,952.50");
  });
});

describe("this month's charges are listed apart from the amount due (owner, 12/2026)", () => {
  const a = acct([ch("2026-11-01", "Base Rent", 1000), ch("2026-12-01", "Base Rent", 1000), ch("2026-12-01", "CAM Estimate", 200)]);
  it("the amount due is only what was open before this month", () => {
    const { due, current } = splitCurrentMonth(a, "2026-12-16");
    expect(due.net).toBe(1000);
    expect(current.map((c) => c.amount)).toEqual([1000, 200]);
  });
  it("a credit covering the older charges leaves no notice — only this month's is open", () => {
    const b = acct([ch("2026-11-01", "Base Rent", 300), ch("2026-12-01", "Base Rent", 1000)], [{ dateISO: null, description: "Open Credits", amount: 300 }]);
    expect(tierOf(b, "2026-12-16")).toBeNull();
  });
  it("the notice shows the past-due balance and lists December under it, to disregard if paid", () => {
    const { due, current } = splitCurrentMonth(a, "2026-12-16");
    const x = { ...base, asOfISO: "2026-12-16", nextYM: "2027-01", tier: "courtesy" as const, acct: due, current, monthlyCharges: 1200 };
    const parts = monthlyReminderParts(x);
    expect(parts.subject).toContain("$1,000.00");
    const r = renderMonthlyReminder(x, parts.opening, parts.closing);
    expect(r.html).toContain("This month&#39;s charges · December 2026".replace("&#39;", "'"));
    expect(r.text).toMatch(/THIS MONTH'S CHARGES \(December 2026\) — not part of the amount above; if already paid, please disregard/);
    expect(r.text).toContain("Balance due: $1,000.00");
  });
});
