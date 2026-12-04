import { describe, expect, it } from "vitest";
import { daysBetween, nextPayDay, payDayLabel } from "./payDays";

describe("pay days", () => {
  it("are every other Friday from 5/8/2026", () => {
    expect(nextPayDay("2026-12-04")).toBe("2026-12-04");
    expect(nextPayDay("2026-12-05")).toBe("2026-12-18");
    expect(nextPayDay("2026-11-18")).toBe("2026-11-20");
    expect(nextPayDay("2026-05-01")).toBe("2026-05-08");
    expect(daysBetween("2026-12-16", nextPayDay("2026-12-16"))).toBe(2);
  });
  it("reads as the day it is", () => {
    expect(payDayLabel("2026-12-04")).toMatchObject({ label: "Pay day today", today: true });
    expect(payDayLabel("2026-12-17").label).toBe("Pay day tomorrow");
    expect(payDayLabel("2026-12-14").label).toBe("Pay day Friday");
    expect(payDayLabel("2026-12-07").label).toBe("Next pay day Dec 18");
  });
});
