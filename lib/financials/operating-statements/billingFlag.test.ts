import { describe, it, expect } from "vitest";
import { billingFlagReason } from "./rentCheckRun";
import { rentCheck, type RentCheckUnit } from "./rentCheck";
import { FLAG_MIN_DOLLARS } from "./flagRules";

const unit = (over: Partial<RentCheckUnit> & { unitRef: string }): RentCheckUnit => ({
  tenant: "Tenant", isVacant: false, sqft: 1000, baseRent: 0,
  opexMonth: 0, reTaxMonth: 0, otherMonth: 0,
  leaseFrom: "01/01/2020", leaseTo: "12/31/2030", ...over,
});

const run = (units: RentCheckUnit[], billedByUnit: Record<string, number>) =>
  rentCheck({ year: 2026, period: 7, scope: "month", units, billedByUnit, basis: "cam" });

describe("the billing '?' on a statement line", () => {
  it("SAYS NOTHING when every suite ties", () => {
    // The whole point. A line that reconciles perfectly must not carry a mark.
    const res = run(
      [unit({ unitRef: "4500-2851", opexMonth: 1550 }), unit({ unitRef: "4500-3021", opexMonth: 23100 })],
      { "4500-2851": 1550, "4500-3021": 23100 },
    );
    expect(billingFlagReason(res, "cam", FLAG_MIN_DOLLARS)).toBeNull();
  });

  it("says nothing when a suite owes nothing and was billed nothing", () => {
    const res = run([unit({ unitRef: "4500-3007", tenant: "Pennsylvania LCB", opexMonth: 0 })], {});
    expect(billingFlagReason(res, "cam", FLAG_MIN_DOLLARS)).toBeNull();
  });

  it("does NOT flag a tenant billed short or not at all — that is noted, not flagged", () => {
    const res = run(
      [
        unit({ unitRef: "9510-408", tenant: "Anchor Grocer", opexMonth: 7917 }),
        unit({ unitRef: "9510-412", tenant: "Touch of Class", opexMonth: 2739 }),
      ],
      { "9510-412": 854 },
    );
    expect(billingFlagReason(res, "cam", FLAG_MIN_DOLLARS)).toBeNull();
  });

  it("flags money billed on a vacant suite", () => {
    const res = run(
      [unit({ unitRef: "9510-500C", tenant: null, isVacant: true })],
      { "9510-500C": 3000 },
    );
    const reason = billingFlagReason(res, "cam", FLAG_MIN_DOLLARS)!;
    expect(reason).toContain("rent roll shows vacant");
    expect(reason).toContain("9510-500C (vacant) $3,000");
  });

  it("does not flag a suite the NEXT month's roll shows leased (the roll caught up late)", () => {
    const res = run(
      [unit({ unitRef: "9510-428", tenant: null, isVacant: true })],
      { "9510-428": 900 },
    );
    expect(billingFlagReason({ ...res, leasedNext: ["9510-428"] }, "cam", FLAG_MIN_DOLLARS)).toBeNull();
    expect(billingFlagReason(res, "cam", FLAG_MIN_DOLLARS)).not.toBeNull();
  });

  it("does not flag a lease that starts mid-window — that charge is prorated", () => {
    const res = rentCheck({
      year: 2026, period: 7, scope: "month", basis: "cam",
      units: [unit({ unitRef: "9510-414", tenant: "New Tenant", opexMonth: 4000, leaseFrom: "07/15/2026" })],
      billedByUnit: { "9510-414": 2000 },
    });
    expect(billingFlagReason(res, "cam", FLAG_MIN_DOLLARS)).toBeNull();
  });
});

describe("recoveries off the tenants' estimates are a known error at $100", () => {
  it("leaves under $100 alone", () => {
    const res = run([unit({ unitRef: "1100-30", tenant: "Ferry Good", opexMonth: 400 })], { "1100-30": 350 });
    expect(billingFlagReason(res, "cam", FLAG_MIN_DOLLARS)).toBeNull();
  });
});
