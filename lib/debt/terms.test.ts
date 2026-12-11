import { describe, expect, it } from "vitest";
import { LOAN_TERMS, nextPrepayChange, prepayOn, upcomingDates } from "./terms";
import { MANAGED_LOANS } from "./amortization";

describe("loan terms", () => {
  it("every managed loan carries its documents' terms", () => {
    for (const l of MANAGED_LOANS) expect(LOAN_TERMS[l.id], l.id).toBeTruthy();
  });

  it("each prepayment schedule runs in order with no gaps or overlaps", () => {
    for (const [id, t] of Object.entries(LOAN_TERMS)) {
      for (let i = 1; i < t.prepayment.length; i++) {
        const prev = new Date(t.prepayment[i - 1].to + "T12:00:00");
        prev.setDate(prev.getDate() + 1);
        expect(t.prepayment[i].from, id).toBe(prev.toISOString().slice(0, 10));
      }
    }
  });

  it("reads the fee for a date off the note's loan years", () => {
    expect(prepayOn(LOAN_TERMS.loan_graysferry, "2026-12-11")?.feePct).toBe(1);
    expect(nextPrepayChange(LOAN_TERMS.loan_graysferry, "2026-12-11")?.from).toBe("2028-06-03");
    expect(prepayOn(LOAN_TERMS.loan_brookwood, "2026-12-11")).toBeNull();
    expect(prepayOn(LOAN_TERMS.loan_brookwood, "2024-01-15")?.feePct).toBe(1);
    expect(prepayOn(LOAN_TERMS.loan_jv3, "2026-12-11")).toBeNull();
  });

  it("lists maturities, fee steps and covenant dates, soonest first", () => {
    const dates = upcomingDates(MANAGED_LOANS, "2026-12-11", "2028-12-31");
    expect(dates.map((d) => d.date)).toEqual([...dates.map((d) => d.date)].sort());
    expect(dates.some((d) => d.loanId === "loan_jv3" && d.date === "2028-04-01" && d.kind === "maturity")).toBe(true);
    expect(dates.some((d) => d.loanId === "loan_graysferry" && d.label === "Prepayment becomes free")).toBe(true);
    expect(dates.some((d) => d.date < "2026-12-11")).toBe(false);
  });
});
