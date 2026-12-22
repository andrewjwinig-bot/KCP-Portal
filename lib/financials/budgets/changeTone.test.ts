import { describe, expect, it } from "vitest";
import { changeTone } from "./changeTone";

describe("the Change column's colour", () => {
  it("is plain within 3% either way, as shown", () => {
    expect(changeTone(103, 100, false)).toBeNull();
    expect(changeTone(10304, 10000, false)).toBeNull(); // shows +3.0%
    expect(changeTone(97, 100, true)).toBeNull();
    expect(changeTone(100, 100, true)).toBeNull();
  });
  it("is green or red past it, by which way is better", () => {
    expect(changeTone(10310, 10000, false)).toBe(false); // +3.1% on an expense
    expect(changeTone(110, 100, true)).toBe(true);
    expect(changeTone(90, 100, false)).toBe(true);
    expect(changeTone(-90, -100, true)).toBe(true); // a smaller loss
  });
  it("keeps its colour from $0, and has none with nothing to compare", () => {
    expect(changeTone(649, 0, false)).toBe(false);
    expect(changeTone(649, null, false)).toBeNull();
  });
});
