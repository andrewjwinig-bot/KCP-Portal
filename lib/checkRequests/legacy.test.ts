import { describe, expect, it } from "vitest";
import { dateOf, isCheckRequestSheet, moneyOf, parseLegacyRequest, requestFingerprint } from "./legacy";

// Synthetic sheets in the "REQUEST FOR CHECK" template's two layouts (made-up
// vendors — never a real file).
const E = "";
const templateA: unknown[][] = [
  ["REQUEST FOR CHECK", E, E, E, E, E, E, E, E, E],
  [], [], [],
  ["ENTITY #:", "7010", E, E, "ENTITY NAME:", E, "Sample JV", E, E, E],
  [], [],
  [E, "VENDOR # :", "ACME1", E, E, E, E, E, E, E],
  [],
  [E, "VENDOR NAME:", "Acme Clearing", E, E, E, E, E, E, E],
  [E, "ADDRESS:", "1 Main Street", E, E, E, E, E, E, E],
  [E, E, "Suite 100", E, E, E, E, E, E, E],
  [E, E, "Anytown, PA 19000", E, E, E, E, E, E, E],
  [], [], [],
  [E, E, E, E, E, E, E, "DUE DATE", E, E],
  [E, E, E, E, E, E, E, "PI", E, E],
  [], [],
  [E, "INVOICE#", E, "ENTITY", E, "ACCT NO.", E, "SUB-ACCT.", E, "AMOUNT"],
  [E, "7010-100 Nov 25", E, E, "-", 1940, E, 8501, "$", 7484],
  [E, "7010-101 Nov 25", E, "7010", "-", 1940, E, 8501, "$", 16],
  [], [],
  [E, E, E, E, "-", E, "-", E, "$", E],
  [],
  [E, "PO # :", E, E, E, E, E, "TOTAL", "$", 7500, "√√"],
  [], [],
  ["PURPOSE OF PAYMENT:", E, E, "Commission for a sample tenant", E, E, E, E, E, E],
  [], [],
  [E, E, E, E, E, "PREPARED BY:", E, "MJ", E, E],
  [E, E, E, E, E, "APPROVED BY:", E, E, E, E],
  [E, E, E, E, E, E, "DATE:", new Date(Date.UTC(2025, 10, 19)), E, E],
];
const templateB: unknown[][] = [
  ["ENTITY #:", "7010", "ENTITY NAME:", "Sample", "VENDOR # :", "SH003", "VENDOR NAME:", "Sample Tenant", "ADDRESS:", E, "DUE DATE", "01/05/2026"],
  [E, "INVOICE#", "ENTITY", "ACCT NO.", "SUB-ACCT.", "AMOUNT"],
  [E, "Remb PGW -11/30/25", "7010", "6110", "8501", "16.50"],
  [E, "PO # :", E, "TOTAL", "$", "16.50"],
  ["PURPOSE OF PAYMENT:", "Reimburse half the gas bill"],
  ["PREPARED BY:", "MJ", "APPROVED BY:", E, "DATE:", "01/05/2026"],
  ["REQUEST FOR CHECK"],
];

describe("Marie's past check requests", () => {
  it("reads the template by its labels", () => {
    const r = parseLegacyRequest(templateA)!;
    expect(r).toMatchObject({
      entity: "7010", entityName: "Sample JV", vendorCode: "ACME1", vendorName: "Acme Clearing",
      vendorAddress: "1 Main Street\nSuite 100\nAnytown, PA 19000",
      dueDate: "", date: "2025-11-19", purpose: "Commission for a sample tenant", preparedBy: "MJ", approvedBy: "", total: 7500,
    });
    expect(r.lines).toEqual([
      { invoice: "7010-100 Nov 25", entity: "7010", account: "1940", sub: "8501", amount: 7484 },
      { invoice: "7010-101 Nov 25", entity: "7010", account: "1940", sub: "8501", amount: 16 },
    ]);
  });

  it("reads the compact layout, dates as text and money as text", () => {
    const r = parseLegacyRequest(templateB)!;
    expect(r).toMatchObject({ vendorCode: "SH003", vendorName: "Sample Tenant", vendorAddress: "", dueDate: "2026-01-05", date: "2026-01-05", total: 16.5, purpose: "Reimburse half the gas bill" });
    expect(r.lines).toEqual([{ invoice: "Remb PGW -11/30/25", entity: "7010", account: "6110", sub: "8501", amount: 16.5 }]);
  });

  it("is not fooled by other workbooks or a blank template", () => {
    expect(isCheckRequestSheet([["Vendor Master"], ["SH003", "Shake"]])).toBe(false);
    const blank = templateA.map((r) => r.map((c) => (["ACME1", "Acme Clearing", "7010-100 Nov 25", "7010-101 Nov 25", 7484, 16, 7500].includes(c as never) ? "" : c)));
    expect(parseLegacyRequest(blank)).toBeNull();
  });

  it("reads dates and money as Excel leaves them", () => {
    expect(dateOf(45980)).toBe("2025-11-19");
    expect(dateOf("1/5/26")).toBe("2026-01-05");
    expect(moneyOf("$ 7,484.00")).toBe(7484);
    expect(moneyOf("(12.00)")).toBe(-12);
    expect(moneyOf("-")).toBeNull();
  });
});

describe("requestFingerprint", () => {
  const base = { entity: "7010", vendorCode: "", vendorName: "Acme Paving, LLC", day: "2025-03-04", total: 1200, purpose: "Lot patching — March", lines: [{ account: "6360", sub: "8502", amount: 800 }, { account: "6220", sub: "8502", amount: 400 }] };
  it("is the same for the same request from another file, however it is spaced or ordered", () => {
    expect(requestFingerprint({ ...base, vendorName: "ACME PAVING LLC", purpose: "lot patching - march", lines: [...base.lines].reverse() })).toBe(requestFingerprint(base));
  });
  it("differs when the amount, day or vendor differs", () => {
    expect(requestFingerprint({ ...base, total: 1200.01 })).not.toBe(requestFingerprint(base));
    expect(requestFingerprint({ ...base, day: "2025-04-04" })).not.toBe(requestFingerprint(base));
    expect(requestFingerprint({ ...base, vendorCode: "ACME01" })).not.toBe(requestFingerprint(base));
  });
});

import { withPortalEntityName } from "./entityName";
describe("a blank ENTITY #", () => {
  it("does not take the next label as the code, and a stored one reads as the property", () => {
    const grid = [["REQUEST FOR CHECK"], ["ENTITY #:", "", "ENTITY NAME:", "The Korman Co"], ["VENDOR NAME:", "Sample Vendor"]];
    expect(parseLegacyRequest(grid as any)?.entity ?? "").toBe("");
    const r = withPortalEntityName({ entity: "ENTITY NAME:", entityName: "The Korman Co" } as any);
    expect(r.entity).toBe("TKCO");
    expect(r.entityName).toBe("The Korman Co");
  });
});
