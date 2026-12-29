import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
const mem = new Map<string, unknown>();
vi.mock("@/lib/storage", () => ({
  getJSON: async (p: string, k: string) => mem.get(`${p}/${k}`) ?? null,
  storeJSON: async (p: string, k: string, v: unknown) => { await new Promise((r) => setTimeout(r, Math.random() * 5)); mem.set(`${p}/${k}`, v); },
  listJSON: async (p: string) => [...mem.entries()].filter(([k]) => k.startsWith(`${p}/`)).map(([, v]) => v),
}));

import { getFeeRows, upsertFeeRow } from "./feeRollupStore";

const row = (code: string, total: number) => ({ code, name: code, months: new Array(12).fill(total / 12), total });

describe("fee rollup rows", () => {
  it("buildings written AT ONCE all keep their row (one document per building)", async () => {
    await Promise.all(["4050", "4060", "4070", "4080", "2300", "9510"].map((c, i) => upsertFeeRow(2027, row(c, 1200 * (i + 1)))));
    const rows = await getFeeRows(2027);
    expect([...rows.keys()].sort()).toEqual(["2300", "4050", "4060", "4070", "4080", "9510"]);
  });
  it("reads the old shared document beneath, the building's own row on top", async () => {
    mem.set("budget-fee-rollup/2028", { rows: { "1100": { ...row("1100", 600), at: "" }, "2300": { ...row("2300", 100), at: "" } } });
    await upsertFeeRow(2028, row("2300", 2400));
    const rows = await getFeeRows(2028);
    expect(rows.get("1100")!.total).toBe(600);
    expect(rows.get("2300")!.total).toBe(2400);
    expect((await getFeeRows(2027)).has("1100")).toBe(false);
  });
});
