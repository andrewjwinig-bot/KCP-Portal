import { describe, it, expect } from "vitest";
import { rollShowsImport } from "./estimateImportCheck";

const ch = (unit: string, cam: number, ret: number) => [
  { unit: `${unit}-CU`, seq: 2, chargeCode: "CAM", chargeDescription: "2027 CAM Estimate", freq: "M" as const, effectiveDate: "2027-01-01", endDate: "", amount: cam },
  { unit: `${unit}-CU`, seq: 4, chargeCode: "RET", chargeDescription: "2027 CAM Estimate", freq: "M" as const, effectiveDate: "2027-01-01", endDate: "", amount: ret },
];
const exported = [
  { unitRef: "1100-34", charges: ch("1100-34", 700, 210), now: { cam: 600, ret: 200 } },
  { unitRef: "1100-36", charges: ch("1100-36", 400, 120), now: { cam: 400, ret: 120 } },
  { unitRef: "1100-40", charges: ch("1100-40", 500, 150), now: { cam: 450, ret: 150 } },
];

describe("the rent roll shows the master import loaded into Skyline", () => {
  it("matches when the roll bills the exported CAM and RET", () => {
    expect(rollShowsImport(exported, [
      { unitRef: "1100-34", opexMonth: 700, reTaxMonth: 210 },
      { unitRef: "1100-36", opexMonth: 400, reTaxMonth: 120 },
      { unitRef: "1100-40", opexMonth: 500, reTaxMonth: 150 },
    ])).toBe(true);
  });

  it("a roll still billing last year's estimates is not the import", () => {
    expect(rollShowsImport(exported, [
      { unitRef: "1100-34", opexMonth: 600, reTaxMonth: 200 },
      { unitRef: "1100-36", opexMonth: 400, reTaxMonth: 120 },
      { unitRef: "1100-40", opexMonth: 450, reTaxMonth: 150 },
    ])).toBe(false);
  });

  it("judges only the tenants whose estimate moved, and allows a few to differ", () => {
    const many = Array.from({ length: 10 }, (_, i) => ({ unitRef: `1100-${i}`, charges: ch(`1100-${i}`, 100 + i, 50), now: { cam: 90, ret: 50 } }));
    const roll = many.map((t, i) => ({ unitRef: t.unitRef, opexMonth: i === 0 ? 90 : 100 + i, reTaxMonth: 50 }));
    expect(rollShowsImport(many, roll)).toBe(true);
  });

  it("nothing exported, nothing matched", () => {
    expect(rollShowsImport([], [{ unitRef: "1100-34", opexMonth: 700 }])).toBe(false);
  });
});
