import { describe, it, expect } from "vitest";
import { isPendingCloseOut, markPendingCloseOuts } from "./pendingCloseOuts";

const today = new Date(2026, 11, 3);
const glt = { unitRef: "4070-115", occupantName: "GLT Transportation, LLC", leaseTo: "11/30/2026", sqft: 1693, baseRent: 0, grossRentTotal: 0 };

describe("pending close-outs", () => {
  it("an expired lease billing nothing is a close-out", () => {
    expect(isPendingCloseOut("4070", glt, today)).toBe(true);
  });
  it("a holdover still paying stays occupied", () => {
    expect(isPendingCloseOut("4070", { ...glt, baseRent: 2500, grossRentTotal: 2800 }, today)).toBe(false);
  });
  it("a live lease, an amenity and The Office Works are left alone", () => {
    expect(isPendingCloseOut("4070", { ...glt, leaseTo: "12/31/2026" }, today)).toBe(false);
    expect(isPendingCloseOut("4060", { ...glt, unitRef: "4060-217", leaseTo: "01/01/2008" }, today)).toBe(false);
    expect(isPendingCloseOut("4900", { ...glt, unitRef: "4900-5009" }, today)).toBe(false);
  });
  it("counts the space vacant and keeps who it was", () => {
    const [p] = markPendingCloseOuts([{ propertyCode: "4070", occupiedSqft: 45815, vacantSqft: 15693, units: [glt] }], today) as any[];
    expect(p.occupiedSqft).toBe(44122);
    expect(p.vacantSqft).toBe(17386);
    expect(p.units[0]).toMatchObject({ isVacant: true, occupantName: null, leaseTo: null, closeOutTenant: "GLT Transportation, LLC", closeOutLeaseTo: "11/30/2026" });
  });
});
