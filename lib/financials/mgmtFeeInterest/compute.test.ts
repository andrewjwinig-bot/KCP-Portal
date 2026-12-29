import { describe, expect, it } from "vitest";
import { applyCredits, computeMgmtFeeInterest, emptyDoc, parseCreditInterest, SEED_2026 } from "./compute";

describe("management fees on interest income", () => {
  it("ties to the 2026 workbook", () => {
    const r = computeMgmtFeeInterest(SEED_2026, {});
    // The workbook sums unrounded fees ($6,430.14); each fee is rounded to the
    // cent here, so the lines add to the total.
    expect(r.totals.fee).toBe(6430.15);
    expect(r.accounts.find((a) => a.last4 === "x9436")!.fee).toBe(679.52);
    expect(r.accounts.find((a) => a.last4 === "x7448")!.fee).toBe(102.35);
    expect(r.accounts.find((a) => a.last4 === "x7216")!.fee).toBeNull();
    expect(r.missing).toEqual([]);
  });

  it("takes U&O from the GL unless typed over", () => {
    const doc = { ...emptyDoc(2027), interest: { x9436: Array(12).fill(100) } };
    const r = computeMgmtFeeInterest(doc, { x9436: 700 }, 3);
    const a = r.accounts.find((x) => x.last4 === "x9436")!;
    expect(a.income).toBe(1900);
    expect(a.fee).toBe(114);
    expect(r.missing.filter((m) => m.last4 === "x8086").map((m) => m.month)).toEqual([1, 2, 3]);
  });

  it("reads the Credit Interest report and lays credits on their month", () => {
    const text = [
      "Credit Interest Report",
      "Business Money Market xxxxxx8086",
      "12/05/2026 Credit Interest $2,029.57",
      "11/05/2026 CREDIT INTEREST 2,164.19",
      "Account ****9436",
      "Dec 05, 2026 Credit Interest 852.54 357,264.00",
    ].join("\n");
    const credits = parseCreditInterest(text, 2026);
    expect(credits).toEqual([
      { last4: "x8086", dateISO: "2026-12-05", amount: 2029.57 },
      { last4: "x8086", dateISO: "2026-11-05", amount: 2164.19 },
      { last4: "x9436", dateISO: "2026-12-05", amount: 852.54 },
    ]);
    const { doc, applied } = applyCredits(emptyDoc(2027), credits.map((c) => ({ ...c, dateISO: c.dateISO.replace("2026", "2027") })));
    expect(applied).toBe(3);
    expect(doc.interest.x8086[11]).toBe(2029.57);
  });
});
