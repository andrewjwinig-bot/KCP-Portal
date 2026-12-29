import { describe, it, expect } from "vitest";
import { withLeaseArea, leaseAreaFor } from "./leaseArea";

describe("the lease's own area", () => {
  const t = { unitRef: "7010-12347", sqft: 3845, camPrs: (3845 / 61036) * 100, insPrs: (3845 / 61036) * 100, retPrs: (3845 / 73215) * 100, camDue: 21423.59, insDue: 332.74, retDue: 5003.33 };
  it("re-bases North Inc's shares on 3,839 SF, per its lease", () => {
    const r = withLeaseArea(t);
    expect(r.sqft).toBe(3839);
    expect(r.camPrs).toBeCloseTo((3839 / 61036) * 100, 6);
    expect(r.retPrs).toBeCloseTo((3839 / 73215) * 100, 6);
    expect(r.camDue).toBeCloseTo(21423.59 * 3839 / 3845, 6);
    expect(leaseAreaFor("7010-12347")!.source).toMatch(/3,839/);
  });
  it("leaves everyone else, and a recon already on the lease's area, alone", () => {
    expect(withLeaseArea({ ...t, unitRef: "7010-12315" })).toEqual({ ...t, unitRef: "7010-12315" });
    expect(withLeaseArea({ ...t, sqft: 3839 }).camPrs).toBe(t.camPrs);
  });
});
