import { describe, expect, it } from "vitest";
import { computeMgmtFeeInterest, SEED_2026, emptyDoc } from "./compute";
import { feeDrafts, yearComplete } from "./checkRequests";
import { buildCheckRequestPdf } from "@/lib/checkRequests/pdf";

describe("mgmt fee check requests (Marie's eight)", () => {
  const full = computeMgmtFeeInterest(SEED_2026, {});
  const d = feeDrafts(full);
  it("a full year is complete; an empty one is not", () => {
    expect(yearComplete(full)).toBe(true);
    expect(yearComplete(computeMgmtFeeInterest(emptyDoc(2027), {}))).toBe(false);
  });
  it("eight requests: three transfers, five fee deposits, 4000 twice", () => {
    expect(d.map((x) => `${x.key}#${x.cashAccount}`)).toEqual([
      "x7216:transfer#3", "x7448:transfer#2", "x7448:fee#1", "x6888:fee#1",
      "x9436:fee#1", "x8276:transfer#4", "x8177:fee#1", "x8086:fee#1",
    ]);
  });
  it("fees add to the fee; transfers move the interest income", () => {
    const fees = d.filter((x) => x.kind === "fee");
    expect(Math.round(fees.reduce((s, x) => s + x.amount, 0) * 100) / 100).toBe(full.totals.fee);
    expect(fees.every((x) => x.lines[0].account === "6610" && x.lines[0].sub === "8501")).toBe(true);
    expect(d.find((x) => x.key === "x8276:transfer")?.amount).toBe(15308.09);
  });
  it("carries Marie's JE", () => {
    expect(d.find((x) => x.key === "x7448:transfer")?.journal.map((j) => `${j.side} ${j.account}`)).toEqual(["DR 4000-0110-0000", "CR 4000-0430-0000"]);
    expect(d.find((x) => x.key === "x6888:fee")?.journal.map((j) => `${j.side} ${j.account}`)).toEqual(["DR 2010-0110-0000", "CR 2010-4510-0000"]);
  });
  it("the PDF has the backup page", () => {
    const x = d.find((y) => y.key === "x9436:fee")!;
    const pdf = buildCheckRequestPdf({
      id: "t", number: "CR7010122601", entity: "7010", entityName: "Parkwood", vendorCode: "KORM1", vendorName: "LIK",
      vendorAddress: "", dueDate: "", poNumber: "", purpose: x.purpose, cashAccount: 1, lines: x.lines, total: x.amount,
      preparedBy: "Randy", journal: x.journal, interestBackup: x.backup, createdAt: "2026-12-08T12:00:00Z", updatedAt: "",
    });
    const txt = Buffer.from(pdf).toString("latin1");
    expect((txt.match(/\/Type \/Page\b/g) ?? []).length).toBe(2);
  });
});
