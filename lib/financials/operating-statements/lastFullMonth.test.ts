import { describe, it, expect } from "vitest";
import { lastFullMonth } from "./glAssemble";

const months = (through: number, extra: Record<number, number> = {}) => Array.from({ length: 12 }, (_, i) => extra[i + 1] ?? (i < through ? 100 : 0));
describe("a month holding only stray entries is not closed (1100, 12/2026: $6 of interest in November)", () => {
  const monthly = Object.fromEntries(["4230-8501", "6120-8502", "6350-8502", "6610-8501", "8310-8501"].map((a) => [a, months(10)]));
  it("steps back over the stub, a balance-sheet entry included", () => {
    expect(lastFullMonth({ monthly: { ...monthly, "9190-8501": months(10, { 11: 6 }) }, maxPeriodInFile: 11 })).toBe(10);
    expect(lastFullMonth({ monthly: { ...monthly, "0110-0000": months(12), "9190-8501": months(10, { 11: 6 }) }, maxPeriodInFile: 12 })).toBe(10);
  });
  it("keeps a full month, and never judges a dormant property", () => {
    expect(lastFullMonth({ monthly, maxPeriodInFile: 10 })).toBe(10);
    expect(lastFullMonth({ monthly: { "6410-8502": months(9, { 10: 0 }), "4230-0000": months(1) }, maxPeriodInFile: 9 })).toBe(9);
    expect(lastFullMonth(null)).toBe(0);
  });
});
