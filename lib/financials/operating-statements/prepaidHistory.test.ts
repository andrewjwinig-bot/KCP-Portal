import { describe, it, expect } from "vitest";
import { prepaidRow, patternOf } from "./prepaidHistory";

const m = (vals: Record<number, number>) => Array.from({ length: 12 }, (_, i) => vals[i + 1] ?? 0);

describe("prepaid history", () => {
  it("reads payments, credits, gaps and the pattern", () => {
    const nets = m({ 1: -100, 2: -100, 3: -100, 4: 1200 - 100, 5: 0, 6: -100 });
    const r = prepaidRow({ monthly: { "1920-0000": nets }, beginning: { "1920-0000": 300 } }, "ret", 6)!;
    expect(r.payments).toEqual([{ month: 4, amount: 1100 }]);
    expect(r.creditMonths).toEqual([1, 2, 3, 6]);
    expect(r.gaps).toEqual([5]);
    expect(r.typicalCredit).toBe(100);
    expect(r.pattern).toBe("Jan–Mar, Jun");
  });
  it("flags a credit balance", () => {
    const r = prepaidRow({ monthly: { "1910-0000": m({ 1: -500 }) }, beginning: { "1910-0000": 200 } }, "ins", 2)!;
    expect(r.negativeMonths).toEqual([1, 2]);
  });
  it("every month", () => expect(patternOf([1, 2, 3], 3)).toBe("Every month"));
});
