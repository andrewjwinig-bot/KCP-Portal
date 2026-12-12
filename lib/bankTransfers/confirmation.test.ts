import { describe, expect, it } from "vitest";
import { parseTransferConfirmation, confirmationTextReadable } from "./confirmation";

// The text of a Chase "Schedule transfer" confirmation (12/2/26), as read.
const CHASE = `You've scheduled a transfer of $10,000.00 to
your 2000 LIK CLEARING (...1622) account.
Transfer from 2010 LIK Mgmt OP (...9629)
Transfer to 2000 LIK CLEARING (...1622)
Amount $10,000.00
Transfer date Dec 2, 2026
Note to self Payroll Advance
Transaction number 31855855760
2010 LIK Mgmt OP (...9629) Transfer Activity
We update your account activity with each payment on the "Send on" date.
Transfer date Status Transfer to Amount
Dec 2, 2026 Completed 2000 LIK CLEARING (...1622) $10,000.00
Nov 19, 2026 Completed CLEARING (...1622) $40,000.00`;

describe("transfer confirmation", () => {
  it("reads Chase's confirmation into the form's fields", () => {
    const p = parseTransferConfirmation(CHASE);
    expect(p).toMatchObject({
      date: "2026-12-02", bankName: "JPM-Chase", amount: 10000,
      fromLabel: "JPM 2010 Operating (x9629)", toLabel: "JPM 2000 CLEAR (x1622)",
      description: "Payroll Advance", reference: "31855855760", problems: [],
    });
  });

  it("tolerates OCR: an ellipsis, S for $, a misread digit", () => {
    const ocr = CHASE.replace("Amount $10,000.00", "Amount S10,000.00").replace("(...9629)", "(…96Z9)");
    const p = parseTransferConfirmation(ocr);
    expect(p.amount).toBe(10000);
    expect(p.fromLabel).toBe("JPM 2010 Operating (x9629)");
  });

  it("flags an amount that reads two ways rather than guess", () => {
    const p = parseTransferConfirmation(CHASE.replace("Amount $10,000.00", "Amount $16,000.00"));
    expect(p.problems.join(" ")).toMatch(/two ways/);
  });

  it("never reads the activity table as the transfer", () => {
    const p = parseTransferConfirmation(CHASE.replace(/Transfer from[^\n]*\n/, ""));
    expect(p.fromLabel).toBeNull();
    expect(p.problems.join(" ")).toMatch(/Transfer from/);
  });

  it("knows readable text from scrambled", () => {
    expect(confirmationTextReadable(CHASE)).toBe(true);
    expect(confirmationTextReadable("$%&'()*% )%,- ")).toBe(false);
  });
});
