import { describe, expect, it } from "vitest";
import { applyInvoicesToBills, bodyOf, matchInvoices, moneyIn, parcelIndex, parcelOf, pickBillAmounts, readBillFile, type TaxInvoice } from "./billFiles";

describe("placing a bill by its file name", () => {
  const idx = parcelIndex();
  it("finds a Montgomery parcel", () => {
    expect(parcelOf("54-00-01999-00-8 - 509 Bellaire Ave - School.pdf", idx)).toBe("540001999008");
  });
  it("never matches Building 8's parcel inside Building 1's", () => {
    expect(parcelOf("02-001-002-004-001 - 1 Interplex Dr.pdf", idx)).toBe("02001002004001");
    expect(parcelOf("02-001-002 - 8 Interplex.pdf", idx)).toBe("02001002");
  });
  it("a Philadelphia OPA number", () => {
    expect(parcelOf("882051606 Grays Ferry 2026.pdf", idx)).toBe("882051606");
  });
  it("a file naming no known parcel is not placed", () => {
    expect(parcelOf("Parkwood Shopping Center.pdf", idx)).toBeNull();
  });
  it("school vs county vs city", () => {
    expect(bodyOf("x/54-00-01999-00-8 - 509 Bellaire Ave - School.pdf", "540001999008")).toBe("school");
    expect(bodyOf("x/54-00-01999-00-8 - 509 Bellaire Ave.pdf", "540001999008")).toBe("county");
    expect(bodyOf("x/882051606.pdf", "882051606")).toBe("city");
  });
});

describe("reading the amounts", () => {
  it("money, OCR-tolerant", () => {
    expect(moneyIn("FACE 12,345.67 DISC 12.098,76 $ 1,234.50")).toEqual([12345.67, 12098.76, 1234.5]);
    // Plain amounts with no thousands separator, as the Bensalem bills print them;
    // the millage (188.9474) is not money.
    expect(moneyIn("MILLAGE 188.9474 ASSESSMENT 178730 33095.16 33770.57 37147.63")).toEqual([33095.16, 33770.57, 37147.63]);
  });
  it("the discount / face / penalty that agree ARE the bill, whatever else is on the page", () => {
    // Assessed 168,000.00, mills 181.3315 (as money-ish), last year's 31,000.00.
    const text = "ASSESSMENT 168,000.00 MILLAGE 181.33 PRIOR 31,000.00\nIF PAID BY 8/31 29,857.81 FACE 30,467.15 AFTER 11/30 33,513.87";
    const r = pickBillAmounts(text, { discountPct: 2, expected: 29_000 });
    expect(r).toMatchObject({ face: 30467.15, discount: 29857.81, penalty: 33513.87, read: "bill" });
  });
  it("Philadelphia: 1% discount and face", () => {
    const sch = pickBillAmounts("2026 SCHOOL REAL ESTATE TAXES ASSESSMENT 178730 MILLAGE 188.9474 DISCOUNT 08/31/26 33095.16 FACE 10/31/26 33770.57 PENALTY 37147.63 INSTALLMENT 11256.85 11256.86 12382.54", { discountPct: 2 });
    expect(sch).toMatchObject({ face: 33770.57, discount: 33095.16, penalty: 37147.63, read: "bill" });
    const r = pickBillAmounts("PAY BY FEB 28 187,342.61 PAY BY MAR 31 189,235.00", { discountPct: 1 });
    expect(r).toMatchObject({ face: 189235, discount: 187342.61, read: "bill" });
  });
  it("Bensalem county + township bills: cents after a rule, the TOTAL is the bill, OCR misreads fixed by agreement", () => {
    // OCR of the scanned county bill: each body's column, then the total's
    // lines. The total's face lost its rule ("34169185") and its discount is
    // fine; its penalty's rule read as "(".
    const t1 = [
      "COUNTY 29.65 TOWNSHIP 23.00",
      "2% DISC 18857/99 14628146",
      "FACE 19242|85 44927|00",
      "10% PNLT| 2167/14 46419|70",
      "2% DISC 33486/45 | IF PAID BY 04/30/26",
      "FACE 34169185 | IF PAID BY 06/30/26",
      "10% PNLT 37586(84 | IF PAID AFTER 06/30/26",
    ].join("\n");
    expect(pickBillAmounts(t1, { discountPct: 2 })).toMatchObject({ face: 34169.85, discount: 33486.45, penalty: 37586.84, read: "bill" });
    // The total's discount misread (8 for 5) and its face's "1" read as "4":
    // the total (the two columns added) still wins over each column's set.
    const t2 = [
      "9663|19 7495|90", "9860/40 7648/88", "10846/44 8413177",
      "2% DISC 17189|09 | IF PAID BY 04/30/26",
      "FACE 47509128 | IF PAID BY 06/30/26",
      "10% PNLT 19260}21 IF PAID AFTER 06/30/26",
    ].join("\n");
    expect(pickBillAmounts(t2, { discountPct: 2 })).toMatchObject({ face: 17509.28, discount: 17159.09, penalty: 19260.21, read: "bill" });
    // A date is never money.
    expect(moneyIn("PAID BY 06/30/26")).toEqual([]);
  });
  it("falls back to the figure nearest the expected tax", () => {
    expect(pickBillAmounts("TOTAL 12,100.00 ACCT 500.00", { discountPct: 2, expected: 12_000 })).toMatchObject({ face: 12100, read: "expected" });
  });
  it("nothing usable reads as unread, never a guess", () => {
    expect(pickBillAmounts("TOTAL 99,999.00", { discountPct: 2, expected: 12_000 }).read).toBe("unread");
  });
});

describe("a shared parcel", () => {
  it("one Kor Center bill is three — each property's share", () => {
    const text = "DISCOUNT 9,800.00 FACE 10,000.00 PENALTY 11,000.00";
    const r = readBillFile({ path: "2026 RE Taxes LIK/Sent to Liberty/02-001-002-005 Kor Center.pdf", text }, 2026, "Randy")!;
    expect(r.map((x) => [x.code, x.face, x.escrow])).toEqual([["40A0", 3300, true], ["40B0", 2800, true], ["40C0", 3900, true]]);
  });
  it("an assessment notice is not a bill", () => {
    expect(readBillFile({ path: "2026 Assessments/02-001-002-005.pdf", text: "" }, 2026, "x")).toBeNull();
  });
});

describe("bill ↔ GL payment", () => {
  const inv = (id: string, face: number, body: TaxInvoice["body"] = "county"): TaxInvoice => ({
    id, file: id, code: "9800", parcel: "p", share: 1, body, label: id, taxYear: 2026, face,
    discount: Math.round(face * 0.98 * 100) / 100, penalty: Math.round(face * 1.1 * 100) / 100,
    coverFrom: "2026-01", months: 12, escrow: false, read: "bill", readAt: "", readBy: "",
  });
  it("paid at the discount", () => {
    const m = matchInvoices([inv("a", 10_000)], [{ id: "b1", kind: "ret", amount: 9_800, paidOn: "2026-04-20" }]);
    expect(m[0]).toMatchObject({ billId: "b1", paidAs: "discount" });
  });
  it("two bills paid by one check", () => {
    const m = matchInvoices([inv("a", 10_000), inv("s", 20_000, "school")], [{ id: "b1", kind: "ret", amount: 29_400, paidOn: "2026-06-30" }]);
    expect(m.map((x) => x.billId)).toEqual(["b1", "b1"]);
  });
  it("paid, at the wrong amount", () => {
    const m = matchInvoices([inv("a", 10_000)], [{ id: "b1", kind: "ret", amount: 9_100, paidOn: "2026-04-20" }]);
    expect(m[0]).toMatchObject({ billId: "b1", paidAs: "off" });
  });
  it("not paid", () => {
    const m = matchInvoices([inv("a", 10_000)], [{ id: "b1", kind: "ins", amount: 9_800, paidOn: "2026-04-20" }]);
    expect(m[0]).toMatchObject({ billId: null, paidAs: null });
  });
});

describe("the bill names the payment", () => {
  const inv = (id: string, face: number, body: TaxInvoice["body"]): TaxInvoice => ({
    id, file: id, code: "9800", parcel: "p", share: 1, body, label: body === "school" ? "Upper Dublin SD" : "County + Upper Dublin Twp", taxYear: 2026, face,
    discount: Math.round(face * 0.98 * 100) / 100, penalty: null,
    coverFrom: body === "school" ? "2026-07" : "2026-01", months: 12, escrow: false, read: "bill", readAt: "", readBy: "",
  });
  const auto = { kind: "ret", description: "Real estate taxes", coverFrom: "2026-01", months: 12, auto: true };
  it("an automatic bill takes the bill's name and months", () => {
    const { bills } = applyInvoicesToBills([{ ...auto, id: "b1", amount: 19_600, paidOn: "2026-08-20" }], [inv("s", 20_000, "school")]);
    expect(bills[0]).toMatchObject({ description: "Upper Dublin SD", coverFrom: "2026-07", invoiceId: "s" });
  });
  it("one payment for two bills splits, adding to the payment", () => {
    const { bills } = applyInvoicesToBills([{ ...auto, id: "b1", amount: 29_400, paidOn: "2026-06-30" }], [inv("c", 10_000, "county"), inv("s", 20_000, "school")]);
    expect(bills.map((b) => [b.description, b.amount, b.coverFrom])).toEqual([["County + Upper Dublin Twp", 9800, "2026-01"], ["Upper Dublin SD", 19600, "2026-07"]]);
  });
  it("a bill a person saved is left alone", () => {
    const { bills } = applyInvoicesToBills([{ ...auto, id: "b1", amount: 19_600, paidOn: "2026-08-20", updatedBy: "Randy" }], [inv("s", 20_000, "school")]);
    expect(bills[0].description).toBe("Real estate taxes");
  });
});

describe("the share drive's own file names (Sent to Liberty, 12/2026)", () => {
  const ix = parcelIndex();
  it("'SCL' is a school bill, read July–June", () => {
    const p = parcelOf("3610 P#02-001-002-004-001 - SCL.pdf", ix)!;
    expect(bodyOf("2026 Bensalem County Taxes/Sent to Liberty/3610 P#02-001-002-004-001 - SCL.pdf", p)).toBe("school");
    expect(bodyOf("2026 Bensalem County Taxes/Sent to Liberty/3610 P#02-001-002-004-001.pdf", p)).toBe("county");
  });
  it("the bill's own words say school too", () => {
    expect(bodyOf("x/3610 P# 02-001-002-004-001.pdf", "02001002004001", "2026 SCHOOL REAL ESTATE TAXES")).toBe("school");
  });
  it("a parcel typed with an extra zero is placed by the property the name starts with", () => {
    expect(ix.get(parcelOf("3620 P# 02001002-004-0002 - SCL.pdf", ix)!)!.map((o) => o.code)).toEqual(["3620"]);
  });
  it("a property with two parcels is never guessed", () => {
    expect(parcelOf("2300 P# 02-043-999 - SCL.pdf", ix)).toBeNull();
  });
});

describe("the date a bill was saved is when it was received", () => {
  it("is kept on the bill", () => {
    const r = readBillFile({ path: "Sent to Liberty/3610 P#02-001-002-004-001 - SCL.pdf", text: "", saved: "2026-07-08T14:00:00.000Z" }, 2026, "Drew")!;
    expect(r[0].receivedOn).toBe("2026-07-08");
    expect(r[0].body).toBe("school");
  });
});
