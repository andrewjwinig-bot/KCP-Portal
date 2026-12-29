import { describe, expect, it } from "vitest";
import { possibleDuplicates } from "./duplicates";
import type { CheckRequest } from "./types";

const req = (id: string, o: Partial<CheckRequest> & { inv?: string } = {}): CheckRequest => ({
  id, number: id, entity: "7010", entityName: "Parkwood", vendorCode: "ACME", vendorName: "Acme Paving",
  vendorAddress: "", dueDate: "", poNumber: "", purpose: "Lot patching",
  lines: [{ invoice: o.inv ?? "", entity: "7010", account: "6360", sub: "8502", amount: o.total ?? 1200 } as CheckRequest["lines"][number]],
  total: 1200, preparedBy: "MJ", createdAt: "2026-03-02T12:00:00Z", updatedAt: "", ...o,
});

describe("possibleDuplicates", () => {
  it("flags the same check keyed twice with a reworded description", () => {
    const g = possibleDuplicates([req("a", { inv: "INV-881" }), req("b", { inv: "INV-881", purpose: "Patch lot", createdAt: "2026-05-01T12:00:00Z" })]);
    expect(g).toEqual([{ ids: ["a", "b"], reason: "Same vendor, amount and invoice number" }]);
  });
  it("flags same vendor and amount within a week", () => {
    const g = possibleDuplicates([req("a"), req("b", { createdAt: "2026-03-05T12:00:00Z" })]);
    expect(g[0].reason).toBe("Same vendor and amount, 3 days apart");
  });
  it("leaves a monthly contract amount alone", () => {
    expect(possibleDuplicates([req("a", { inv: "1001" }), req("b", { inv: "1002", createdAt: "2026-04-02T12:00:00Z" })])).toEqual([]);
  });
  it("does not match different vendors or amounts", () => {
    expect(possibleDuplicates([req("a"), req("b", { vendorCode: "BOB" }), req("c", { total: 1300 })])).toEqual([]);
  });
});

describe("duplicatePlan", () => {
  it("keeps the portal request and removes only imported past copies", () => {
    const p = (id: string, at: string, o: Partial<CheckRequest> = {}) => req(id, { status: "past", importedFrom: { file: "x.xlsx", sheet: "s", at, by: null }, ...o });
    const plan = (list: CheckRequest[]) => import("./duplicates").then((m) => m.duplicatePlan(list));
    return Promise.all([
      plan([p("b", "2026-12-02"), req("a", { status: "sent" }), p("c", "2026-12-01")]).then((r) => expect(r).toEqual([{ keep: "a", remove: ["c", "b"], reason: expect.any(String) }])),
      plan([p("b", "2026-12-02"), p("c", "2026-12-01")]).then((r) => expect(r[0]).toMatchObject({ keep: "c", remove: ["b"] })),
      plan([req("a"), req("b", { createdAt: "2026-03-03T12:00:00Z" })]).then((r) => expect(r).toEqual([])),
    ]);
  });
});
