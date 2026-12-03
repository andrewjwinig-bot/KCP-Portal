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
