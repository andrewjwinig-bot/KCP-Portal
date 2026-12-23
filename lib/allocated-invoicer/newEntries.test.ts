import { describe, it, expect } from "vitest";
import { diffEntries } from "./newEntries";
import type { GlTransaction } from "@/lib/financials/operating-statements/glParser";

const t = (month: number, amount: number, description: string, ref = "R"): GlTransaction => ({ month, date: `2026-${String(month).padStart(2, "0")}-15`, description, ref, amount });

describe("diffEntries — what an import added to the allocated bucket", () => {
  it("names the new entries and the ones taken out, on the allocated accounts only", () => {
    const before = { "8310-9301": [t(6, 1000, "Audit"), t(6, 200, "Courier")], "6220-8502": [t(6, 50, "Not allocated")] };
    const now = { "8310-9301": [t(6, 1000, "Audit"), t(6, 5000, "Reclass from 2010")], "6220-8502": [t(6, 999, "Not allocated")] };
    const d = diffEntries(before, now, new Set([6]));
    expect(d.map((x) => [x.status, x.account, x.amount])).toEqual([["new", "8310-9301", 5000], ["removed", "8310-9301", -200]]);
  });
  it("matches identical lines one for one and ignores months outside the range", () => {
    const before = { "8990-9303": [t(7, 10, "Gas"), t(9, 1, "x")] };
    const now = { "8990-9303": [t(7, 10, "Gas"), t(7, 10, "Gas"), t(9, 2, "x")] };
    const d = diffEntries(before, now, new Set([7]));
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ status: "new", month: 7, amount: 10 });
  });
  it("drops a charge only re-keyed between imports (same account, date, amount) — it nets to $0", () => {
    const before = { "8120-9301": [t(9, 139.55, "Canon Business Solutions, Inc.", "")] };
    const now = { "8120-9301": [t(9, 139.55, "Canon Business Solutions, Inc.", "614334"), t(10, 139.55, "Canon Business Solutions, Inc.", "614367")] };
    const d = diffEntries(before, now, new Set([9, 10]));
    expect(d.map((x) => [x.status, x.month, x.ref, x.amount])).toEqual([["new", 10, "614367", 139.55]]);
  });
});

import { originOf } from "./newEntries";
describe("originOf — where a new allocated entry came from", () => {
  it("finds the account an earlier import carried it on (moved)", () => {
    const before = { "8000-9900": [t(5, 3068.08, "Marketing Salaries", "EA")] };
    const now = { "7110-9301": [t(5, 3068.08, "Marketing Salaries", "EA")] };
    const [c] = diffEntries(before, now, new Set([5]));
    expect(originOf(c, before, now)).toMatchObject({ account: "8000-9900", how: "moved" });
  });
  it("finds the other side of a reclass entry in the new file (offset)", () => {
    const now = { "8310-9301": [t(6, 14390.84, "Reclass audit fees", "RJ1")], "8310-9800": [t(6, -14390.84, "Reclass audit fees", "RJ1")] };
    const [c] = diffEntries({}, now, new Set([6]));
    expect(originOf(c, {}, now)).toMatchObject({ account: "8310-9800", how: "offset" });
  });
  it("is null for an entry new to the ledger outright", () => {
    const now = { "8940-9301": [t(7, 300, "Phone")] };
    const [c] = diffEntries({}, now, new Set([7]));
    expect(originOf(c, {}, now)).toBeNull();
  });
});

describe("originOf ignores the payable / cash side of an ordinary bill", () => {
  it("a late invoice credited to 2110 is new, not a reclass", () => {
    const now = { "8310-9301": [t(9, 7509.81, "EisnerAmper LLP", "614335")], "2110-0000": [t(9, -7509.81, "EisnerAmper LLP", "614335")] };
    const [c] = diffEntries({}, now, new Set([9]));
    expect(originOf(c, {}, now)).toBeNull();
  });
});

import { groupOrigins, originLabel } from "./newEntries";
describe("originOf — 2010's books and 2000's balance sheet", () => {
  it("finds a charge reclassed out of 2010 (credited back on a 2010 expense account, same date)", () => {
    const now = { "7110-9301": [t(5, 2629.67, "Marketing Salaries", "PR051")] };
    const ten = { "8000-9900": [t(5, -2629.67, "Reclass marketing to 2000", "PR051")] };
    const [c] = diffEntries({}, now, new Set([5]));
    const o = originOf(c, {}, now, { others: [{ entity: "2010", before: {}, now: ten }] })!;
    expect(o).toMatchObject({ entity: "2010", account: "8000-9900", kind: "reclass" });
    expect(originLabel(o)).toBe("2010 8000-9900");
  });
  it("never matches 2010 on the amount alone", () => {
    const now = { "7110-9301": [t(5, 2629.67, "Marketing Salaries", "PR051")] };
    const ten = { "8000-9900": [{ month: 5, date: "2026-05-30", description: "Something else", ref: "X", amount: -2629.67 }] };
    const [c] = diffEntries({}, now, new Set([5]));
    expect(originOf(c, {}, now, { others: [{ entity: "2010", before: {}, now: ten }] })).toBeNull();
  });
  it("finds a charge moved out of a 2000 balance-sheet account (suspense), never payables or cash", () => {
    const before = { "1999-0000": [t(6, 500, "Unknown vendor", "S1")] };
    const now = { "8930-9301": [t(6, 500, "Unknown vendor", "S1")], "2110-0000": [t(6, -500, "AP", "S1")], "0110-0000": [t(6, -500, "Cash", "S1")] };
    const [c] = diffEntries(before, now, new Set([6]));
    expect(originOf(c, before, now, { names: { "1999-0000": "Suspense" } })).toMatchObject({ account: "1999-0000", how: "moved", kind: "balance" });
    const [c2] = diffEntries({}, now, new Set([6]));
    expect(originOf(c2, {}, now)).toBeNull();
  });
  it("matches several entries to ONE reclass line for their total", () => {
    const now = { "7110-9301": [t(5, 2629.67, "Marketing Salaries", "PR051"), t(6, 2629.67, "Marketing Salaries", "PR061")] };
    const ten = { "8000-9900": [{ month: 11, date: "2026-11-30", description: "Reclass marketing May–Jun", ref: "RJ9", amount: -5259.34 }] };
    const others = [{ entity: "2010", before: {}, now: ten }];
    const ch = diffEntries({}, now, new Set([5, 6])).map((c) => ({ ...c, origin: originOf(c, {}, now, { others }) }));
    const out = groupOrigins(ch, now, { others });
    expect(out.every((c) => c.origin?.entity === "2010" && c.origin.account === "8000-9900")).toBe(true);
  });
});
