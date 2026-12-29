import { describe, it, expect } from "vitest";
import { isPending, withSavedCall, withSavedRent } from "./savedCalls";
import type { LeaseAssumption } from "./leasingAssumptions";

const z = () => new Array(12).fill(0);
const row = (over = {}) => ({ unitRef: "7010-12331", rent: z(), cam: new Array(12).fill(100), ins: z(), ret: z(), assumed: new Array(12).fill(false), ...over });
const call = (over: Record<string, unknown> = {}): { unitRef: string; mode: "inplace" | "vacant" | "contracted"; currentRent: number; leaseTo: string | null; assumption?: LeaseAssumption } => ({ unitRef: "7010-12331", mode: "inplace", currentRent: 3200, leaseTo: "12/31/2026", ...over });
const a = (over: Partial<LeaseAssumption>): LeaseAssumption => ({ unitRef: "7010-12331", kind: "renew", updatedAt: "2026-12-22T15:36:05Z", updatedBy: "DREW", ...over } as LeaseAssumption);

describe("a saved leasing call shows before the budget rebuilds", () => {
  it("a renewal past its term fills the year at the rent keyed", () => {
    const saved = { "7010-12331": a({ monthlyRent: 3500 }) };
    expect(withSavedCall(call(), saved).assumption?.monthlyRent).toBe(3500);
    const r = withSavedRent(row(), call(), saved, 2027);
    expect(r.rent).toEqual(new Array(12).fill(3500));
    expect(r.assumed.every(Boolean)).toBe(true);
  });
  it("a mid-year renewal leaves the lease's own months; at today's $/SF it holds today's rent", () => {
    const r = withSavedRent(row({ rent: [3200, 3200, 3200, 3200, 3200, 0, 0, 0, 0, 0, 0, 0] }), call({ leaseTo: "05/31/2027" }), { "7010-12331": a({}) }, 2027);
    expect(r.rent).toEqual(new Array(12).fill(3200));
    expect(r.assumed.slice(0, 6)).toEqual([false, false, false, false, false, true]);
    expect(withSavedRent(row({ rent: new Array(12).fill(3200) }), call({ leaseTo: "05/31/2027" }), { "7010-12331": a({ kind: "vacate" }) }, 2027).rent[5]).toBe(0);
  });
  it("a lease-up starts in its month; a back-out takes recoveries with it", () => {
    expect(withSavedRent(row(), call({ mode: "vacant", leaseTo: null }), { "7010-12331": a({ kind: "leaseup", startMonth: 8, monthlyRent: 1000 }) }, 2027).rent).toEqual([0, 0, 0, 0, 0, 0, 0, 1000, 1000, 1000, 1000, 1000]);
    const out = withSavedRent(row({ rent: new Array(12).fill(3200) }), call(), { "7010-12331": a({ kind: "stop", startMonth: 1, endMonth: 1 }) }, 2027);
    expect([out.rent[0], out.cam[0], out.rent[1], out.cam[1]]).toEqual([0, 0, 3200, 100]);
  });
  it("steps aside once the rebuilt draft carries it", () => {
    const saved = { "7010-12331": a({ monthlyRent: 3500 }) };
    const built = a({ monthlyRent: 3500 });
    expect(isPending(saved, "7010-12331", built)).toBe(false);
    expect(withSavedRent(row(), call({ assumption: built }), saved, 2027).rent[0]).toBe(0); // the draft's own row stands
    // An older build landing first does not hide the newer save.
    expect(isPending(saved, "7010-12331", a({ updatedAt: "2026-12-22T15:35:00Z" }))).toBe(true);
    // Undone: pending until the draft no longer has a decision.
    expect(isPending({ "7010-12331": null }, "7010-12331", built)).toBe(true);
    expect(isPending({ "7010-12331": null }, "7010-12331", undefined)).toBe(false);
  });
});
