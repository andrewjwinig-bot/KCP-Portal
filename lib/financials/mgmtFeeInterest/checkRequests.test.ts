import { describe, expect, it } from "vitest";
import { computeMgmtFeeInterest, SEED_2026, emptyDoc } from "./compute";
import { feeDrafts, yearComplete } from "./checkRequests";

describe("mgmt fee check requests", () => {
  const full = computeMgmtFeeInterest(SEED_2026, {});
  it("a full year is complete; an empty one is not", () => {
    expect(yearComplete(full)).toBe(true);
    expect(yearComplete(computeMgmtFeeInterest(emptyDoc(2027), {}))).toBe(false);
  });
  it("one draft per fee-paying entity, 6610-8501, adding to the fee", () => {
    const d = feeDrafts(full);
    expect(d.map((x) => x.entity).sort()).toEqual(["2300", "4000", "4500", "7010", "7300"]);
    expect(d.every((x) => x.lines.every((l) => l.account === "6610" && l.sub === "8501"))).toBe(true);
    const total = Math.round(d.reduce((s, x) => s + x.amount, 0) * 100) / 100;
    expect(total).toBe(full.totals.fee);
    expect(d.find((x) => x.entity === "4000")?.purpose).toContain("4%");
  });
});
