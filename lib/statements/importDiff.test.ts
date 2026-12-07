import { describe, it, expect } from "vitest";
import { combineStatementChanges, diffStatements, sameImport } from "./importDiff";
import type { StatementCharge, StatementRun, TenantStatement } from "./types";

// Synthetic tenants — real statements carry tenant contacts and stay out of the repo.
const ch = (dateISO: string | null, description: string, amount: number, category: StatementCharge["category"] = "rent", o: Partial<StatementCharge> = {}): StatementCharge =>
  ({ dateISO, description, amount, category, ...o });
const st = (unitRef: string, tenantName: string, charges: StatementCharge[], o: Partial<TenantStatement> = {}): TenantStatement => {
  const total = Math.round(charges.reduce((a, c) => a + c.amount, 0) * 100) / 100;
  const [propertyCode, suite] = unitRef.split("-");
  return { unitRef, skylineUnitRef: `${unitRef}-CU`, propertyCode, suite, tenantName, address: [], charges, reportedBalance: total, chargeTotal: total, tiesOut: true, ...o };
};
const run = (period: string, statements: TenantStatement[]): StatementRun =>
  ({ period, published: false, publishedAt: null, createdAt: "", updatedAt: "", sources: [], statements });
const roll = { properties: [{ propertyCode: "9510", units: [
  { unitRef: "9510-400", occupantName: "From The Boot", baseRent: 2000, opexMonth: 300, reTaxMonth: 100, otherMonth: 0 },
  { unitRef: "9510-402", occupantName: "Shear Sensation", baseRent: 1500, opexMonth: 0, reTaxMonth: 0, otherMonth: 0 },
  { unitRef: "9510-416", occupantName: "", isVacant: true },
] }] };
const meta = { at: "2026-12-07T17:00:00Z", by: "Tami", file: "12 9510.pdf" };

describe("a laser statement import, checked and compared", () => {
  it("flags rent keyed twice in one month", () => {
    const d = diffStatements({ incoming: [st("9510-400", "From The Boot", [
      ch("2026-12-01", "Monthly Rent", 2000), ch("2026-12-01", "Base Rent", 2000), ch("2026-12-01", "CAM Estimate", 300, "cam"),
    ])], runs: [], period: "2026-12", wholeProperties: [], roll, meta });
    const issues = d.tenants[0].issues;
    expect(issues.find((i) => i.kind === "duplicate")?.text).toMatch(/Monthly Rent \/ Base Rent \$2,000\.00 billed 2× in Dec 2026/);
    // …and so is over the roll's $2,400 a month.
    expect(issues.find((i) => i.kind === "over-roll")?.text).toMatch(/\$4,300 .* vs \$2,400\/mo/);
  });

  it("rent in two different months is not a duplicate", () => {
    const d = diffStatements({ incoming: [st("9510-400", "From The Boot", [ch("2026-11-01", "Rent", 2000), ch("2026-12-01", "Rent", 2000)])],
      runs: [], period: "2026-12", wholeProperties: [], roll, meta });
    expect(d.tenants[0].issues).toEqual([]);
  });

  it("flags a suite printed twice, a statement that doesn't tie, and billing on a vacant suite", () => {
    const a = st("9510-402", "Shear Sensation", [ch("2026-12-01", "Rent", 1500)]);
    const d = diffStatements({ incoming: [
      a, a,
      st("9510-416", "Old Tenant", [ch("2026-12-01", "Rent", 900)], { tiesOut: false, reportedBalance: 1000 }),
    ], runs: [], period: "2026-12", wholeProperties: [], roll, meta });
    const by = (u: string) => d.tenants.find((t) => t.unitRef === u)!;
    expect(by("9510-402").issues[0]).toMatchObject({ kind: "duplicate", text: expect.stringMatching(/Printed 2× in the file/) });
    expect(by("9510-416").issues.map((i) => i.kind)).toEqual(["untied", "off-roll"]);
    expect(d.checked).toBe(2);
  });

  it("a former occupant and a year-end adjustment are not checked against the roll", () => {
    const d = diffStatements({ incoming: [
      st("9510-416-FO", "Old Tenant", [ch("2026-12-01", "Rent", 900)], { skylineUnitRef: "9510-416-FO" }),
      st("9510-402", "Shear Sensation", [ch("2026-12-01", "Rent", 1500), ch("2026-12-01", "2025 CAM Reconciliation", 4000, "cam", { reconYear: 2025 })]),
    ], runs: [], period: "2026-12", wholeProperties: [], roll, meta });
    expect(d.tenants.every((t) => t.issues.length === 0)).toBe(true);
  });

  it("compares with this month's earlier import, lists what came on and went, and who paid in full", () => {
    const before = run("2026-12", [
      st("9510-400", "From The Boot", [ch("2026-11-01", "Rent", 2000), ch("2026-12-01", "Rent", 2000)]),
      st("9510-402", "Shear Sensation", [ch("2026-12-01", "Rent", 1500)]),
    ]);
    const d = diffStatements({ incoming: [
      st("9510-400", "From The Boot", [ch("2026-12-01", "Rent", 2000), ch("2026-12-05", "Late Fee", 100, "other")]),
      st("9510-410", "New Shop", [ch("2026-12-01", "Rent", 1200)]),
    ], runs: [run("2026-11", []), before, run("2027-01", [])], period: "2026-12", wholeProperties: ["9510"], roll, meta });
    const by = (u: string) => d.tenants.find((t) => t.unitRef === u)!;
    expect(by("9510-400")).toMatchObject({ kind: "changed", before: 4000, after: 2100, comparedWith: "2026-12",
      added: [{ description: "Late Fee", amount: 100 }], removed: [{ date: "2026-11-01", amount: 2000 }] });
    expect(by("9510-402")).toMatchObject({ kind: "cleared", before: 1500, after: 0 });
    expect(by("9510-410")).toMatchObject({ kind: "new", before: null });
  });

  it("a tenant reading as it did is not listed; the latest earlier month is the comparison", () => {
    const same = st("9510-400", "From The Boot", [ch("2026-12-01", "Rent", 2000)]);
    const d = diffStatements({ incoming: [same], runs: [run("2026-11", [same]), run("2026-10", [])], period: "2026-12", wholeProperties: [], roll, meta });
    expect(d.tenants).toEqual([]);
  });

  it("several files of one import combine", () => {
    const a = diffStatements({ incoming: [st("9510-400", "From The Boot", [ch("2026-12-01", "Rent", 2000)])], runs: [], period: "2026-12", wholeProperties: [], roll, meta });
    const b = diffStatements({ incoming: [st("9510-402", "Shear Sensation", [ch("2026-12-01", "Rent", 1500)])], runs: [], period: "2026-12", wholeProperties: [], roll,
      meta: { ...meta, at: "2026-12-07T17:03:00Z", file: "12 9510 b.pdf" } });
    expect(sameImport(a, b)).toBe(true);
    const c = combineStatementChanges(a, b);
    expect(c.files).toEqual(["12 9510.pdf", "12 9510 b.pdf"]);
    expect(c.tenants.map((t) => t.unitRef)).toEqual(["9510-400", "9510-402"]);
    expect(sameImport(a, { ...b, at: "2026-12-07T19:00:00Z" })).toBe(false);
  });
});
