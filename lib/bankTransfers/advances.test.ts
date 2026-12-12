import { describe, expect, it } from "vitest";
import { isAdvanceText, openAdvances } from "./advances";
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
