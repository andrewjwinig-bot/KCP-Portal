import { describe, it, expect } from "vitest";
import { combineChecks, termsPart, expensesPart, type ReviewIn } from "./checks";
import type { PoolBuilding } from "./poolTracker";

const review = (over: Partial<ReviewIn> = {}): ReviewIn => ({
  code: "4080", name: "Building 8", kind: "office", fingerprint: "fp1",
  tenants: [{ unitRef: "4080-221", name: "CIMPLIFI", todo: [] }, { unitRef: "4080-401", name: "Spectrum", todo: [] }],
  marks: { ticks: {}, signoff: null }, ...over,
});
const pool = (over: Partial<PoolBuilding> = {}): PoolBuilding => ({
  code: "4080", name: "Building 8", kind: "office", through: 11,
  pool: { ytdActual: 100_000 }, recoveries: { ytdBilled: 90_000 }, lines: [], checks: [], issues: [], status: "on-track", ...over,
});

describe("CAM checks — one status per building", () => {
  it("signed-off terms and an on-track pool read Ready", () => {
    const [b] = combineChecks([review({ marks: { ticks: {}, signoff: { by: "nancy", at: "", fp: "fp1" } } })], [pool()]);
    expect(b.state).toBe("ready");
    expect(b.terms.text).toBe("Signed off by Nancy");
    expect(b.expenses.text).toBe("On track through Nov");
    expect(b.next).toBe("Nothing");
  });
  it("a tenant with something to settle names the suite and the thing", () => {
    const t = termsPart(review({ tenants: [{ unitRef: "4080-221", name: "CIMPLIFI", todo: ["Base year not set"] }] }));
    expect(t.state).toBe("look");
    expect(t.text).toBe("1 tenant to settle");
    expect(t.detail).toEqual(["4080-221 CIMPLIFI: Base year not set"]);
  });
  it("a sign-off the terms have moved past reopens", () => {
    expect(termsPart(review({ marks: { ticks: {}, signoff: { by: "nancy", at: "", fp: "old" } } })).text).toBe("Changed since sign-off");
  });
  it("a failed schedule or a known error is named, specific", () => {
    const e = expensesPart(pool({ status: "check", checks: [{ what: "Management fee", ok: false, detail: "Mar -$6,600" }] }));
    expect(e.state).toBe("look");
    expect(e.detail[0]).toBe("Management fee: Mar -$6,600");
  });
  it("no GL or no review is Waiting, with what to do next", () => {
    const [b] = combineChecks([review()], []);
    expect(b.state).toBe("waiting");
    expect(b.next).toBe("Review the terms");
    expect(b.expenses.text).toBe("No GL yet");
  });
  it("a look on either side wins over waiting", () => {
    const [b] = combineChecks([review()], [pool({ status: "check", checks: [{ what: "Condo fee", ok: false, detail: "off $300" }] })]);
    expect(b.state).toBe("look");
    expect(b.next).toBe("Fix the expenses");
  });
});
