import { describe, expect, it } from "vitest";
import { cashNeeded, checkFunding, isoOfPayDate } from "./fundingCheck";

describe("payroll funding check", () => {
  const lines = [
    { account: "0110-0000", amount: -2460 }, { account: "0110-0000", amount: -630 },
    { account: "0110-0000", amount: -150 }, { account: "8000-3100", amount: -40 },
    { account: "8000-0000", amount: 3280 },
  ] as any;

  it("takes the cash out of 0110 only — net pay, taxes, 401(k)", () => {
    expect(cashNeeded({ lines })).toBe(3240);
  });

  it("flags a shortfall and says by how much", () => {
    const c = checkFunding(3240, 2000.5, "2026-08-24", "2026-08-28");
    expect(c).toMatchObject({ covered: false, shortfall: 1239.5, ageDays: 4, stale: false });
  });

  it("a covered payroll has no shortfall; an old balance reads stale", () => {
    const c = checkFunding(3240, 9000, "2026-08-10", "2026-08-28");
    expect(c).toMatchObject({ covered: true, shortfall: 0, ageDays: 18, stale: true });
  });

  it("reads the register's pay date", () => {
    expect(isoOfPayDate("8/28/2026")).toBe("2026-08-28");
  });
});

import { accountId } from "../financials/bank-balances/entities";
import { PAYROLL_ACCOUNT } from "./fundingCheck";
describe("the payroll account", () => {
  it("is keyed the way Bank Balances stores Chase x1622", () => {
    expect(accountId(PAYROLL_ACCOUNT.bank, PAYROLL_ACCOUNT.last4)).toBe("JPM-Chase|x1622");
  });
});
