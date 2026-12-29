import { describe, expect, it } from "vitest";
import { mergeVendors, nextRequestNumber, cleanRequestNumber, freeVariant, requestTotal, searchVendors, vendorsFromRows, type Vendor } from "./types";

const V = (code: string, name: string, address = ""): Vendor => ({ code, name, address, source: "skyline" });

describe("check requests", () => {
  it("numbers by entity and month", () => {
    expect(nextRequestNumber("7010", "2026-12-02", [])).toBe("CR7010122601");
    expect(nextRequestNumber("7010", "2026-12-02", ["CR7010122601", "CR7010122602", "CR4500122607", "CR7010-1226-09"])).toBe("CR7010122603");
  });

  it("totals to the cent", () => {
    expect(requestTotal([{ invoice: "", entity: "", account: "", sub: "", amount: 16.5 }, { invoice: "", entity: "", account: "", sub: "", amount: 0.1 }])).toBe(16.6);
  });

  it("finds a vendor by name or #, best first", () => {
    const list = [V("SH003", "Shake 4 U"), V("PGW01", "Philadelphia Gas Works"), V("SHE01", "Sherwin Williams"), V("AB1", "Shaker Supply")];
    expect(searchVendors(list, "shake").map((v) => v.code)).toEqual(["SH003", "AB1"]);
    expect(searchVendors(list, "sh003")[0].code).toBe("SH003");
    expect(searchVendors(list, "gas")[0].code).toBe("PGW01");
    expect(searchVendors(list, "")).toEqual([]);
  });

  it("reads a vendor list by its headings", () => {
    const rows = [
      ["Vendor List"], [],
      ["Vendor", "Name", "Address 1", "Address 2", "City", "State", "Zip"],
      ["SH003", "Shake 4 U", "7010 Frankford Ave", "", "Philadelphia", "PA", "19135"],
      ["", "", "", "", "", "", ""],
      ["XX", "", "", "", "", "", ""],
    ];
    const { vendors, skipped } = vendorsFromRows(rows);
    expect(vendors).toEqual([{ code: "SH003", name: "Shake 4 U", address: "7010 Frankford Ave\nPhiladelphia, PA 19135", source: "skyline" }]);
    expect(skipped).toBe(1);
  });

  it("reads a list with no heading row by its first two columns", () => {
    const { vendors } = vendorsFromRows([["Report title here"], ["SH003", "Shake 4 U", "Philadelphia PA"], ["PGW01", "Philadelphia Gas Works"]]);
    expect(vendors.map((v) => v.code)).toEqual(["SH003", "PGW01"]);
  });

  it("a typed vendor fills an address but never renames a Skyline one", () => {
    const merged = mergeVendors([V("SH003", "Shake 4 U")], [{ code: "sh003", name: "Shake4U typo", address: "1 Main St", source: "typed" }, { code: "NEW1", name: "New Co", address: "", source: "typed" }]);
    expect(merged).toEqual([V("SH003", "Shake 4 U", "1 Main St"), { code: "NEW1", name: "New Co", address: "", source: "typed" }]);
  });
});

import { searchAccounts, splitAccount } from "./types";
describe("account search", () => {
  const chart = [
    { account: "6220-8502", name: "Building Maintenance", used: true },
    { account: "6220-8501", name: "Building Maintenance", used: false },
    { account: "6110-8501", name: "Utilities - Gas", used: true },
    { account: "6360-8502", name: "Parking Lot Maintenance", used: false },
  ];
  it("finds by number or by name, the entity's own first", () => {
    expect(searchAccounts(chart, "6220-8502")[0].account).toBe("6220-8502");
    expect(searchAccounts(chart, "6220").map((a) => a.account)).toEqual(["6220-8502", "6220-8501"]);
    expect(searchAccounts(chart, "building maint").map((a) => a.account)).toEqual(["6220-8502", "6220-8501"]);
    expect(searchAccounts(chart, "maint").map((a) => a.account)).toContain("6360-8502");
    expect(searchAccounts(chart, "gas")[0].account).toBe("6110-8501");
  });
  it("splits a typed code", () => {
    expect(splitAccount("6220-8502")).toEqual({ account: "6220", sub: "8502" });
    expect(splitAccount("62208502")).toEqual({ account: "6220", sub: "8502" });
    expect(splitAccount("6110")).toEqual({ account: "6110", sub: "" });
    expect(splitAccount("bldg")).toBeNull();
  });
});

import { vendorsFromApListing } from "./types";
describe("Skyline AP Vendor Listing", () => {
  const blank = Array(33).fill("");
  const row = (cells: Record<number, string>) => blank.map((_, i) => cells[i] ?? "");
  const rows = [
    row({ 0: "12/2/2026", 6: "Korman Commercial Properties, Inc" }),
    row({ 0: "User:", 2: "DREW" }),
    row({ 9: "AP Vendor Listing Report" }),
    row({ 0: "Vendor\nKey", 3: "Vendor\nName", 8: "Phone\nNumber", 11: "YTD\nPayments", 14: "Default\nAccount", 23: "Got\nW-9" }),
    row({ 12: "Type", 19: "Tax ID", 32: "Class" }),
    row({}),
    row({ 11: "0.00", 23: "No", 32: "Perm." }),
    row({}),
    row({ 0: ",F001", 3: "Sample CPA", 11: "0.00", 23: "No", 32: "1Time" }),
    row({ 3: "1 Main Street" }),
    row({ 3: "Trevose, PA 19053" }),
    row({}),
    row({ 0: "ACME1", 3: "Acme Construction Inc", 8: "(215) 555-0100", 14: "6990-8502", 18: "99-9999999", 23: "Yes", 32: "Perm." }),
    row({ 3: "PO Box 1" }),
    row({ 3: "Media, PA 19063" }),
  ];
  it("reads each vendor block, never the Tax ID itself", () => {
    const { vendors } = vendorsFromApListing(rows)!;
    expect(vendors).toEqual([
      { code: "F001", name: "Sample CPA", address: "1 Main Street\nTrevose, PA 19053", source: "skyline", phone: undefined, defaultAccount: undefined, w9: false, tinOnFile: false, oneTime: true },
      { code: "ACME1", name: "Acme Construction Inc", address: "PO Box 1\nMedia, PA 19063", source: "skyline", phone: "(215) 555-0100", defaultAccount: "6990-8502", w9: true, tinOnFile: true, oneTime: false },
    ]);
    expect(JSON.stringify(vendors)).not.toContain("99-9999999");
  });
  it("is not fooled by other files", () => {
    expect(vendorsFromApListing([["Vendor", "Name"], ["A1", "B"]])).toBeNull();
  });
});

import { legacyInvoiceNumber, withKnownNumber } from "./types";
describe("an imported request keeps its old invoice number", () => {
  const line = (invoice: string) => ({ invoice, entity: "7010", account: "6220", sub: "8502", amount: 10 });
  it("reads the lines' invoice numbers, distinct, in order", () => {
    expect(legacyInvoiceNumber({ lines: [line("INV-881"), line("INV-881"), line("-"), line("INV-902")] })).toBe("INV-881 · INV-902");
  });
  it("replaces the CR number only on a past request that has one", () => {
    const base = { id: "x", number: "CR7010122601", lines: [line("INV-881")] } as never as import("./types").CheckRequest;
    expect(withKnownNumber({ ...base, status: "past" }).number).toBe("INV-881");
    expect(withKnownNumber({ ...base, status: "sent" }).number).toBe("CR7010122601");
    expect(withKnownNumber({ ...base, status: "past", lines: [line("")] }).number).toBe("CR7010122601");
  });
});

describe("request numbers are never issued twice (a voided request resubmitted)", () => {
  it("a voided (deleted) number comes back with an A, never reissued bare", () => {
    // CR7010122601 was voided and deleted; it is still in the used list.
    expect(nextRequestNumber("7010", "2026-12-08", ["CR7010122601"], [])).toBe("CR7010122601A");
    expect(nextRequestNumber("7010", "2026-12-08", ["CR7010122601", "CR7010122601A"], [])).toBe("CR7010122601B");
    expect(nextRequestNumber("7010", "2026-12-08", ["CR7010122601", "CR7010122602"], ["CR7010122601"])).toBe("CR7010122602A");
    expect(nextRequestNumber("7010", "2026-12-08", ["CR7010122601"], ["CR7010122601"])).toBe("CR7010122602");
  });
  it("a typed number is cleaned, and a used one is offered with A, B …", () => {
    expect(cleanRequestNumber(" cr7010122601a ")).toBe("CR7010122601A");
    expect(cleanRequestNumber("bad number!")).toBeNull();
    expect(cleanRequestNumber("X".repeat(21))).toBeNull();
    expect(freeVariant("CR7010122601", ["CR7010122601"])).toBe("CR7010122601A");
    expect(freeVariant("CR7010122601", ["CR7010122601", "CR7010122601A"])).toBe("CR7010122601B");
    expect(freeVariant("CR7010122609", ["CR7010122601"])).toBe("CR7010122609");
  });
});
