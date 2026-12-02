import { describe, expect, it } from "vitest";
import { mergeVendors, nextRequestNumber, requestTotal, searchVendors, vendorsFromRows, type Vendor } from "./types";

const V = (code: string, name: string, address = ""): Vendor => ({ code, name, address, source: "skyline" });

describe("check requests", () => {
  it("numbers by entity and month", () => {
    expect(nextRequestNumber("7010", "2026-12-02", [])).toBe("CR7010-1226-01");
    expect(nextRequestNumber("7010", "2026-12-02", ["CR7010-1226-01", "CR7010-1226-02", "CR4500-1226-07"])).toBe("CR7010-1226-03");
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
