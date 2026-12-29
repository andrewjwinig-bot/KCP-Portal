import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/storage", () => ({ getJSON: async () => null, storeJSON: async () => {} }));

import { withSeeds, releaseSeed } from "./lineOverrideStore";

const m = (n: number) => ({ months: new Array(12).fill(n) });
const seeds = { "Exp::Landscaping": m(100), "Exp::Landscaping#@line": m(100) };

describe("seeded typed months", () => {
  it("a seeded whole-line figure steps aside once a bucket of that line is typed", () => {
    const stored = { "Exp::Landscaping#Big Projects": { months: [20000, ...new Array(11).fill(null)] } };
    const doc = withSeeds(seeds, stored);
    expect(doc["Exp::Landscaping#@line"]).toBeUndefined();
    expect(doc["Exp::Landscaping"].months[0]).toBe(100);          // the base bucket seed stays
    expect(doc["Exp::Landscaping#Big Projects"].months[0]).toBe(20000);
  });
  it("with nothing typed under it, the seed holds", () => {
    expect(withSeeds(seeds, {})["Exp::Landscaping#@line"].months[0]).toBe(100);
  });
  it("↺ on a seeded key releases the seed (stored blank, read as not typed)", () => {
    const doc = releaseSeed({}, seeds, "Exp::Landscaping#@line", "all", null, "Greg");
    expect(doc["Exp::Landscaping#@line"].months.every((v) => v == null)).toBe(true);
    expect(withSeeds(seeds, doc)["Exp::Landscaping#@line"].months.every((v) => v == null)).toBe(true);
    expect(releaseSeed({}, seeds, "Exp::Water", "all", null, "Greg")).toEqual({});   // not a seed: deleted as before
  });
});
