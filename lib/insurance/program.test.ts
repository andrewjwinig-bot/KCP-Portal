import { describe, expect, it } from "vitest";
import { PROGRAMS, programInForce, programPremium } from "./program";
import { INSURANCE_PREMIUMS } from "@/lib/financials/budgets/insuranceRenewal";

describe("insurance program", () => {
  const p = PROGRAMS[2026];

  it("adds to the binder transmittal's total premium", () => {
    expect(Math.round(programPremium(p))).toBe(522783);
  });

  it("is the program in force from 11/1 to 10/31", () => {
    expect(programInForce(new Date(2026, 11, 14))?.policyYear).toBe(2026);
    expect(programInForce(new Date(2027, 9, 31))?.policyYear).toBe(2026);
    expect(programInForce(new Date(2026, 9, 31))?.policyYear).not.toBe(2026);
  });

  it("has a per-property premium split for its policy year", () => {
    expect(INSURANCE_PREMIUMS[p.policyYear]).toBeTruthy();
  });

  it("names a policy number for every program line", () => {
    for (const x of p.policies) expect(x.policyNo.trim()).not.toBe("");
  });
});
