import { describe, it, expect } from "vitest";
import { dropDoubledSteps } from "./inPlaceDerive";

const c = (month: number, amount: number, chargeCode = "RNT") => ({ propertyCode: "8200", unitRef: "8200-1", chargeCode, glAccount: "4230-8501", month, amount });

describe("a mid-month rent step exported twice (McDonald's 8200, Oct 2027: $37,440)", () => {
  it("counts the month once, at the old rent", () => {
    const out = dropDoubledSteps([c(9, 18000), c(10, 18000), c(10, 19440), c(11, 19440)]);
    expect(out.filter((x) => x.month === 10).map((x) => x.amount)).toEqual([18000]);
    expect(out).toHaveLength(3);
  });
  it("leaves two real charges alone", () => {
    const rows = [c(9, 18000), c(10, 18000), c(10, 500), c(11, 18000), c(10, 900, "OTH")];
    expect(dropDoubledSteps(rows)).toHaveLength(5);
  });
});
