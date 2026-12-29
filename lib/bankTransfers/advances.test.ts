import { describe, expect, it } from "vitest";
import { entityOfLabel, isAdvanceText, isReturnText, netAdvancesByEntity, openAdvances } from "./advances";
import type { BankTransfer } from "./storage";

const OP = "JPM 2010 Operating (x9629)";
const CLR = "JPM 2000 CLEAR (x1622)";
let n = 0;
const t = (date: string, from: string, to: string, amount: number, description = "", extra: Partial<BankTransfer> = {}): BankTransfer => ({
  id: `t${++n}`, date, bankName: "JPM-Chase", fromLabel: from, toLabel: to, amount, pdfSaved: false,
  description, createdAt: `${date}T12:00:${String(n).padStart(2, "0")}Z`, updatedAt: "", ...extra,
});

describe("advances", () => {
  it("reads the word", () => {
    expect(["Payroll Advance", "ADV payroll", "adv.", "Advanced funds"].map(isAdvanceText)).toEqual([true, true, true, true]);
    expect(["Payroll", "Advantage Insurance", "Monthly sweep"].map(isAdvanceText)).toEqual([false, false, false]);
  });

  it("an advance is open until money comes back the other way, due a week out", () => {
    const adv = t("2026-12-02", OP, CLR, 10000, "Payroll Advance");
    const open = openAdvances([adv], "2026-12-08");
    expect(open).toMatchObject([{ outstanding: 10000, due: "2026-12-09", overdue: false, daysOut: 6 }]);
    expect(openAdvances([adv], "2026-12-09")[0].overdue).toBe(true);
    // Repaid Friday, whatever it is called.
    expect(openAdvances([adv, t("2026-12-04", CLR, OP, 10000, "Payroll")], "2026-12-20")).toEqual([]);
  });

  it("a part repayment leaves the rest open; a same-direction transfer does not repay", () => {
    const list = [t("2026-12-02", OP, CLR, 10000, "ADV"), t("2026-12-03", OP, CLR, 5000, "sweep"), t("2026-12-05", CLR, OP, 4000, "")];
    expect(openAdvances(list, "2026-12-10")).toMatchObject([{ repaid: 4000, outstanding: 6000 }]);
  });

  it("repays the oldest first", () => {
    const list = [t("2026-12-02", OP, CLR, 3000, "advance"), t("2026-12-03", OP, CLR, 2000, "advance"), t("2026-12-04", CLR, OP, 3000, "")];
    expect(openAdvances(list, "2026-12-20").map((a) => [a.date, a.outstanding])).toEqual([["2026-12-03", 2000]]);
  });

  it("only from ADVANCE_FROM on, and a hand-marked repayment closes it", () => {
    expect(openAdvances([t("2026-11-18", OP, CLR, 1000, "advance")], "2026-12-20")).toEqual([]);
    expect(openAdvances([t("2026-12-02", OP, CLR, 1000, "advance", { advanceSettled: { at: "x", by: "Drew" } })], "2026-12-20")).toEqual([]);
  });
});

describe("net due to / due from by entity", () => {
  it("reads each account as its entity — the clearing accounts are 2000's", () => {
    expect(entityOfLabel(CLR).code).toBe("2000");
    expect(entityOfLabel("M&T 2000 Clear (x6055)").code).toBe("2000");
    expect(entityOfLabel(OP)).toEqual({ code: "2010", name: "LIK Management" });
    expect(entityOfLabel("LB 2010 (0250-0000) MM (x8276)").code).toBe("2010");
  });

  it("nets the open advances per pair, across each entity's accounts", () => {
    const LB = "LB 2010 (0250-0000) MM (x8276)";
    const open = openAdvances([
      t("2026-12-02", CLR, OP, 40000, "Payroll Advance"),
      t("2026-12-03", LB, CLR, 10000, "ADV"),
      t("2026-12-04", OP, OP.replace("x9629", "x0613"), 5000, "advance"), // inside 2010
    ], "2026-12-10");
    expect(netAdvancesByEntity(open)).toMatchObject([
      { debtor: { code: "2010" }, creditor: { code: "2000" }, net: 30000, out: 40000, back: 10000, count: 2 },
    ]);
  });

  it("a pair that nets to nothing is left out", () => {
    const open = openAdvances([t("2026-12-02", CLR, OP, 5000, "advance"), t("2026-12-03", "LB 2010 (0250-0000) MM (x8276)", CLR, 5000, "advance")], "2026-12-10");
    expect(netAdvancesByEntity(open)).toEqual([]);
  });
});

describe("a return repays", () => {
  const LB = "LB 2010 (0250-0000) MM (x8276)";
  it("reads the word, and \"ADV return\" is a repayment, not a new advance", () => {
    expect(["ADV return", "Return", "repaid advance", "Reimburse"].map(isReturnText)).toEqual([true, true, true, true]);
    expect(isReturnText("Payroll Advance")).toBe(false);
    expect(openAdvances([t("2026-12-02", CLR, OP, 1000, "ADV return")], "2026-12-20")).toEqual([]);
  });
  it("a return between the same entities repays from any of their accounts", () => {
    const adv = t("2026-12-02", CLR, OP, 40000, "Payroll Advance");
    expect(openAdvances([adv, t("2026-12-05", LB, CLR, 25000, "ADV return")], "2026-12-20")).toMatchObject([{ outstanding: 15000 }]);
    // Without the word, a different account is not read as paying it back.
    expect(openAdvances([adv, t("2026-12-05", LB, CLR, 25000, "sweep")], "2026-12-20")).toMatchObject([{ outstanding: 40000 }]);
  });
});

describe("payroll funding from 2010 is an advance", () => {
  it("counts out of a 2010 account, whatever else the description says", () => {
    expect(openAdvances([t("2026-12-03", OP, CLR, 40000, "Payroll funding")], "2026-12-20"))
      .toMatchObject([{ outstanding: 40000, overdue: true }]);
    expect(openAdvances([t("2026-12-03", OP, CLR, 40000, "12/4 payroll funding")], "2026-12-05")).toHaveLength(1);
  });
  it("not from another entity, and a transfer back still repays it", () => {
    expect(openAdvances([t("2026-12-03", CLR, OP, 40000, "Payroll funding")], "2026-12-20")).toEqual([]);
    expect(openAdvances([t("2026-12-03", OP, CLR, 40000, "Payroll funding"), t("2026-12-10", CLR, OP, 40000, "Return")], "2026-12-20")).toEqual([]);
  });
});
