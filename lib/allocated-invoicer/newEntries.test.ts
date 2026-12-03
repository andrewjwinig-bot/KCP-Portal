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
});
