import { describe, it, expect } from "vitest";
import { diffInPlace, describeSuiteChange } from "./inPlaceDiff";
import type { InPlaceCharge } from "./inPlaceRevenue";

const ch = (propertyCode: string, unitRef: string, tenant: string, months: number[], amount: number | ((m: number) => number), code = "RNT"): InPlaceCharge[] =>
  months.map((m) => ({ propertyCode, unitRef, tenant, month: m, chargeCode: code, glAccount: "4230-0000", amount: typeof amount === "number" ? amount : amount(m), chargeDate: null }));
const all = Array.from({ length: 12 }, (_, i) => i + 1);
const prev = (charges: InPlaceCharge[]) => ({ charges, importedAt: "2026-12-01T15:00:00Z", importedBy: "Drew", fileName: "old.xls" });

describe("a rent schedule re-import, compared", () => {
  it("nothing moved → nothing listed", () => {
    const c = [...ch("9510", "9510-400", "From The Boot", all, 2000)];
    const d = diffInPlace(prev(c), { charges: c });
    expect(d.suites).toEqual([]);
    expect(d.change).toBe(0);
  });

  it("names an escalation, a new suite, a gone suite and an early end", () => {
    const before = [
      ...ch("9510", "9510-400", "From The Boot", all, 2000),
      ...ch("9510", "9510-404", "Old Tenant", all, 1000),
      ...ch("4500", "4500-3021", "Wakefern", all, 50000),
    ];
    const after = [
      ...ch("9510", "9510-400", "From The Boot", all, (m) => (m >= 6 ? 2100 : 2000)),
      ...ch("9510", "9510-416", "New Shop", [7, 8, 9, 10, 11, 12], 1500),
      ...ch("4500", "4500-3021", "Wakefern", [1, 2, 3, 4, 5, 6, 7, 8, 9], 50000),
    ];
    const d = diffInPlace(prev(before), { charges: after });
    const by = (u: string) => d.suites.find((s) => s.unitRef === u)!;
    expect(by("9510-400").what).toBe("Jun–Dec $2,000 → $2,100/mo");
    expect(by("9510-400").change).toBe(700);
    expect(by("9510-416")).toMatchObject({ kind: "added", what: "New — $1,500/mo Jul–Dec", change: 9000 });
    expect(by("9510-404")).toMatchObject({ kind: "removed", change: -12000 });
    expect(by("4500-3021").what).toBe("Now ends after Sep (was through Dec)");
    expect(d.change).toBe(700 + 9000 - 12000 - 150000);
    expect(d.properties.map((p) => p.propertyCode)).toEqual(["4500", "9510"]);
  });

  it("sums charge codes, so a re-coded charge of the same amount is not a change", () => {
    const before = ch("1100", "1100-30", "Ferry Good Treats", all, 2000, "RNT");
    const after = [...ch("1100", "1100-30", "Ferry Good Treats", all, 1500, "RNT"), ...ch("1100", "1100-30", "Ferry Good Treats", all, 500, "RNS")];
    expect(diffInPlace(prev(before), { charges: after }).suites).toEqual([]);
  });

  it("a renamed tenant is listed even when the rent is the same", () => {
    const d = diffInPlace(prev(ch("7010", "7010-12311", "Rite Aid", all, 9000)), { charges: ch("7010", "7010-12311", "Walgreens", all, 9000) });
    expect(d.suites[0]).toMatchObject({ what: "Tenant name changed", priorTenant: "Rite Aid", tenant: "Walgreens" });
  });

  it("a property the new run dropped is called out", () => {
    const d = diffInPlace(prev([...ch("1100", "1100-30", "A", all, 100), ...ch("1500", "1500-1", "B", all, 100)]), { charges: ch("1100", "1100-30", "A", all, 100) });
    expect(d.propertiesRemoved).toEqual(["1500"]);
  });

  it("describes a later start", () => {
    const b = [0, 0, 0, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000];
    const a = [0, 0, 0, 0, 0, 1000, 1000, 1000, 1000, 1000, 1000, 1000];
    expect(describeSuiteChange(b, a)).toBe("Now starts Jun (was Apr)");
  });
});
