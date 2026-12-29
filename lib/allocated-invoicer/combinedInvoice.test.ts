import { describe, it, expect } from "vitest";
import { computeMonths, propertyInvoicePlans } from "./autoProcess";
import { emptyLedger, finalizeMonth, applyRecognized, type CarryoverLedger } from "./carryover";
import { transactionRows, toSnap } from "./transactions";
import type { GLParseResult, GLTransaction } from "./glParser";
import { ALLOC_PCT } from "@/lib/properties/data";

// One invoice per property per send, and its backup adds to the invoice
// (owner, 12/3/26: "combine them into one invoice per property … every
// invoice has the actual charges that its being billed").
const T = 100;
const tx = (date: string, code: string, net: number, description: string): GLTransaction => ({
  accountCode: code, accountSuffix: code.slice(-4) as "9301", accountName: code.startsWith("8310") ? "Legal & Accounting" : "Telephone",
  date, description, jrn: "AP", ref: "R", debit: Math.max(0, net), credit: Math.max(0, -net), net,
});
function gl(txs: GLTransaction[]): GLParseResult {
  const accountTotals = new Map();
  for (const t of txs) {
    const cur = accountTotals.get(t.accountCode) ?? { accountCode: t.accountCode, accountName: t.accountName, accountSuffix: t.accountSuffix, netTotal: 0 };
    cur.netTotal = Math.round((cur.netTotal + t.net) * 100) / 100;
    accountTotals.set(t.accountCode, cur);
  }
  return { statementMonth: "2026-01_to_2026-12", periodText: "YTD", periodEndDate: "2026-11-30", transactions: txs, accountTotals };
}

describe("one invoice per property, backed by its entries", () => {
  it("combines the new month and the late bills, and the backup ties to the total", () => {
    // September billed with one phone bill.
    const sep = [tx("09/10/2026", "8940-9301", 3000, "Verizon")];
    const first = computeMonths(gl(sep), emptyLedger(), T) as Exclude<ReturnType<typeof computeMonths>, { error: string }>;
    let led: CarryoverLedger = finalizeMonth(emptyLedger(), "2026-09", first.months[0].expenses, "NOW", T).ledger;
    led = applyRecognized(led, first.recognizedUpdates, "NOW");

    // Now: an EisnerAmper bill dated September (posted late) + November's phone.
    const late = tx("09/30/2026", "8310-9301", 13762.24, "EisnerAmper LLP");
    const nov = tx("11/12/2026", "8940-9301", 2800, "Verizon");
    const g = gl([...sep, late, nov]);
    const res = computeMonths(g, led, T) as Exclude<ReturnType<typeof computeMonths>, { error: string }>;
    expect(res.months.map((m) => m.statementMonth)).toEqual(["2026-11"]);
    expect(res.catchup?.sourceMonths).toEqual(["2026-09"]);

    const rows = [
      ...transactionRows({ fresh: [{ month: "2026-11", transactions: [toSnap(nov)] }], late: [], snapshots: {} }),
      { status: "prior-new" as const, note: "", month: "2026-09", date: "2026-09-30", accountCode: "8310-9301", accountName: "Legal & Accounting", suffix: "9301", jrn: "", ref: "614335", description: "EisnerAmper LLP", amount: 13762.24 },
    ];
    const plans = propertyInvoicePlans(res, rows);
    // One invoice per property billed — never a second for the late bill.
    expect(new Set(plans.map((p) => p.id)).size).toBe(plans.length);
    expect(res.invoiceCount).toBe(plans.length);

    const p4080 = plans.find((p) => p.id === "4080")!;
    expect(p4080.trueUpOnly).toBe(false);
    expect(p4080.sections.map((s) => s.title)).toEqual(["November 2026 charges", "New / reclassed charges — Sep 2026"]);
    const pct = (ALLOC_PCT["4080"] as Record<string, number>)["9301"];
    expect(p4080.grandTotal).toBeCloseTo(2800 * pct + 13762.24 * pct, 1);

    // Every invoice's backup adds to its total, and names the late bill.
    for (const p of plans) {
      const backup = p.sections.flatMap((s) => s.backup ?? []);
      expect(Math.round(backup.reduce((t, l) => t + l.share, 0) * 100) / 100).toBeCloseTo(p.grandTotal, 2);
    }
    const lateLines = p4080.sections[1].backup!;
    expect(lateLines[0]).toMatchObject({ description: "EisnerAmper LLP", ref: "614335", gross: 13762.24 });
  });
});

import { buildAllocBackupPdf } from "./invoice";
describe("buildAllocBackupPdf — a sent send's backup, per property", () => {
  it("draws the entries, their why, and the tie to what was billed", async () => {
    const pdf = buildAllocBackupPdf({
      propertyId: "4080", propertyName: "Building 8", sendLabel: "November 2026 + New / Reclassed (Sep)", sentDate: "Dec 3, 2026",
      sections: [{ title: "New / reclassed charges — Sep 2026", backup: [{ date: "09/23/2026", account: "8310-9301", description: "EisnerAmper LLP", ref: "614335", gross: 7509.81, pct: 0.1, share: 750.98, note: "Dated Sep 2026; not in the GL when Sep 2026 was billed · new posting" }] }],
      billed: 800,
    });
    const buf = Buffer.from(await pdf.arrayBuffer());
    expect(buf.slice(0, 4).toString()).toBe("%PDF");
  });
});
