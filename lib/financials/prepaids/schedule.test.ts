import { describe, expect, it } from "vitest";
import { pendingMonths,
  amortizationOf, coverageLabel, defaultCoverage, detectPayments, glAmortization, jeRows, labelFor,
  scheduleForYear, scheduleJe, tieOut, trueUpJe, type PrepaidBill,
} from "./schedule";

const bill = (p: Partial<PrepaidBill>): PrepaidBill => ({
  id: p.id ?? "b", kind: "ret", description: "", amount: 0, paidOn: "2025-01-01", coverFrom: "2025-01", months: 12,
  expenseAccount: "6410-8502", prepaidAccount: "1920-0000", ...p,
});

describe("defaultCoverage", () => {
  it("county / township and Philadelphia cover the calendar year", () => {
    expect(defaultCoverage("ret", "County + Bensalem Township", "2025-03-15")).toEqual({ coverFrom: "2025-01", months: 12 });
    expect(defaultCoverage("ret", "City + School District", "2026-02-27")).toEqual({ coverFrom: "2026-01", months: 12 });
  });
  it("a school bill covers July to June", () => {
    expect(defaultCoverage("ret", "Bensalem Township School District", "2025-07-21")).toEqual({ coverFrom: "2025-07", months: 12 });
  });
  it("insurance from the November renewal", () => {
    expect(defaultCoverage("ins", "Insurance", "2026-11-04").coverFrom).toBe("2026-11");
    expect(defaultCoverage("ins", "Flood", "2026-09-15").coverFrom).toBe("2026-09");
  });
});

describe("the schedule", () => {
  it("adds back to the bill to the cent", () => {
    const a = amortizationOf({ amount: 1000, coverFrom: "2026-07", months: 12 });
    expect(a).toHaveLength(12);
    expect(a.reduce((s, x) => s + x.amount, 0)).toBeCloseTo(1000, 2);
    expect(a[11].month).toBe("2027-06");
    expect(coverageLabel({ coverFrom: "2026-07", months: 12 })).toBe("Jul 26 – Jun 27");
  });

  // Building 8's 2025 year-end calc (4000 RE Tax Calc 6410&1920 12.31.25):
  // county + township $50,528.70 + $2,228.80 paid 3/15, school $181,614.37 +
  // $8,010.93 paid 7/21, and the prior school year's half still in prepaid
  // ($88,678.87 + $3,911.59). Expense for 2025: $240,160.61.
  it("reproduces Building 8's 2025 expense", () => {
    const bills = [
      bill({ id: "c1", amount: 50528.70, paidOn: "2025-03-15", coverFrom: "2025-01" }),
      bill({ id: "c2", amount: 2228.80, paidOn: "2025-03-15", coverFrom: "2025-01" }),
      bill({ id: "s1", amount: 181614.37, paidOn: "2025-07-21", coverFrom: "2025-07", description: "School" }),
      bill({ id: "s2", amount: 8010.93, paidOn: "2025-07-21", coverFrom: "2025-07", description: "School" }),
      bill({ id: "p1", amount: 88678.87 * 2, paidOn: "2024-07-20", coverFrom: "2024-07", description: "School" }),
      bill({ id: "p2", amount: 3911.59 * 2, paidOn: "2024-07-20", coverFrom: "2024-07", description: "School" }),
    ];
    const s = scheduleForYear(bills, 2025).ret;
    expect(s.reduce((t, x) => t + x, 0)).toBeCloseTo(240160.61, 0);
    expect(s[0]).toBeGreaterThan(s[6] - 1000); // Jan carries last year's school half
  });
});

describe("the GL", () => {
  it("finds the invoices paid into the prepaid", () => {
    const pays = detectPayments({
      "1920-0000": [
        { month: 3, date: "2025-03-15", description: "Bucks County", ref: "123", amount: 50528.7 },
        { month: 3, date: "2025-03-31", description: "RET amort", ref: "", amount: -19400 },
        { month: 4, date: "2025-04-02", description: "adj", ref: "", amount: 12 },
      ],
      "6410-8502": [{ month: 3, date: "2025-03-31", description: "RET amort", ref: "", amount: 19400 }],
    }, 2025);
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ kind: "ret", amount: 50528.7, month: 3 });
    expect(labelFor(pays[0], [{ kind: "ret", label: "County + Bensalem Township", dueMonth: 4, amount: 48000 }])).toBe("County + Bensalem Township");
  });

  it("reads the amortization booked and the true-up owed", () => {
    // Paid 1,200 in March; the GL nets: +1,200 − 100 in March, −100 Jan/Feb, nothing in April.
    const nets = [-100, -100, 1100, 0, ...new Array(8).fill(0)];
    const paid = [0, 0, 1200, ...new Array(9).fill(0)];
    const booked = glAmortization(nets, paid);
    expect(booked.slice(0, 4)).toEqual([100, 100, 100, 0]);
    const t = tieOut([100, 100, 100, 100, ...new Array(8).fill(100)], booked, 4);
    expect(t.trueUp).toBe(100);
    expect(trueUpJe("4080", "ret", t.trueUp, "2025-04", "6410-8502", "1920-0000").map((l) => l.amount)).toEqual([100, -100]);
  });
});

describe("the Skyline import", () => {
  it("books the months still to come, once", () => {
    const b = bill({ id: "s", amount: 1200, coverFrom: "2026-07", description: "School" });
    const { lines, through } = scheduleJe("4080", [b], 2026 * 12 + 10); // after Nov 26
    expect(lines).toHaveLength(14); // Dec 26 – Jun 27, two lines each
    expect(lines[0]).toMatchObject({ account: "6410-8502", date: "12/31/2026", amount: 100 });
    expect(lines[1]).toMatchObject({ account: "1920-0000", amount: -100 });
    expect(through.s).toBe("2027-06");
    expect(scheduleJe("4080", [{ ...b, exportedThrough: "2027-06" }], 0).lines).toHaveLength(0);
    expect(jeRows(lines.slice(0, 1), "RL")[0]).toEqual(["JRNL", "4080", "6410-8502", "RL", "12/31/2026", "School tax amort 12/26", "PPD1226", 100]);
  });
});

describe("pendingMonths — a month waiting on its bill is not judged", () => {
  const school25 = { coverFrom: "2025-07", months: 12, school: true };
  const school26 = { coverFrom: "2026-07", months: 12, school: true };
  const county26 = { coverFrom: "2026-01", months: 12, school: false };
  it("the 2026–27 school bill not on the schedule leaves Jul–Dec waiting", () => {
    const p = pendingMonths(2026, [school25, school26, county26], [school25, county26]);
    expect(p).toEqual([false, false, false, false, false, false, true, true, true, true, true, true]);
  });
  it("nothing waits once every bill is on the schedule", () => {
    expect(pendingMonths(2026, [school25, school26, county26], [school25, school26, county26]).some(Boolean)).toBe(false);
  });
  it("a county bill on the schedule never stands in for a missing school bill", () => {
    expect(pendingMonths(2026, [school26], [county26]).filter(Boolean).length).toBe(6);
  });
});
