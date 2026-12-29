import { describe, it, expect, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/financials/operating-statements/mappingStore", () => ({
  availableStatements: async () => [{ key: "CONDO", propertyCode: "PIIICO" }, { key: "2300", propertyCode: "2300" }, { key: "7010", propertyCode: "7010" }],
}));
vi.mock("./draft", () => ({
  buildBudgetDraft: async (key: string) => {
    if (key === "7010") throw new Error("reprojection read failed");
    return { propertyCode: key === "CONDO" ? "PIIICO" : key };
  },
}));

import { buildBookDraftsChecked } from "./bookDrafts";

describe("buildBookDraftsChecked", () => {
  it("finds the condo by its STATEMENT code (3610A in the books, PIIICO in the GL)", async () => {
    const r = await buildBookDraftsChecked({ id: "condo", name: "Condo", properties: ["3610A"] } as any, 2027, 3);
    expect(r.drafts.map((d) => d.propertyCode)).toEqual(["PIIICO"]);
    expect(r.failed).toEqual([]);
  });
  it("names a property whose draft failed, so publish can refuse", async () => {
    const r = await buildBookDraftsChecked({ id: "sc", name: "Shopping Centers", properties: ["2300", "7010"] } as any, 2027, 3);
    expect(r.drafts.map((d) => d.propertyCode)).toEqual(["2300"]);
    expect(r.failed).toEqual(["7010"]);
  });
});
