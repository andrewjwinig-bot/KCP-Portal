import { describe, it, expect } from "vitest";
import * as XLSX from "xlsx";
import { transactionRows, priorPeriodSummary, type SnapTx } from "./transactions";
import { computeMonths } from "./autoProcess";
import { emptyLedger, finalizeMonth, applyRecognized, applyCatchupToLedger } from "./carryover";
import { buildAllocExportXlsx } from "./export";
import type { GLParseResult } from "./glParser";

const tx = (accountCode: string, date: string, net: number, description = "Entry"): SnapTx => ({ accountCode, accountName: "Legal & Accounting", date, jrn: "GJ", ref: "R1", description, net });

describe("transactionRows — prior-period entries are called out", () => {
  it("names exactly the entries new to a billed month, and the ones taken out, from its snapshot", () => {
    const billed = [tx("8310-9301", "06/15/2026", 1000, "Audit fee"), tx("8310-9301", "06/20/2026", 200, "Courier")];
    const now = [tx("8310-9301", "06/15/2026", 1000, "Audit fee"), tx("8310-9301", "06/30/2026", 5000, "Reclass from 2010")];
    const rows = transactionRows({
      fresh: [{ month: "2026-11", transactions: [tx("8310-9301", "11/10/2026", 300)] }],
      late: [{ month: "2026-06", transactions: now, changedBases: ["8310"] }],
      snapshots: { "2026-06": { month: "2026-06", savedAt: "x", period: "2026-06", tx: billed } },
    });
    const prior = rows.filter((r) => r.status !== "this-month");
    expect(prior.map((r) => [r.status, r.amount])).toEqual([["prior-new", 5000], ["prior-removed", -200]]);
    expect(prior.every((r) => r.note.startsWith("PRIOR PERIOD — June 2026"))).toBe(true);
    expect(rows.filter((r) => r.status === "this-month")).toHaveLength(1);
    expect(priorPeriodSummary(rows)).toEqual([{ month: "2026-06", accountCode: "8310-9301", accountName: "Legal & Accounting", amount: 4800, count: 2 }]);
  });

  it("does not list a charge only re-keyed since billed (same account, date, amount)", () => {
    const billed = [{ ...tx("8120-9301", "09/30/2026", 139.55, "Canon"), ref: "" }];
    const now = [{ ...tx("8120-9301", "09/30/2026", 139.55, "Canon"), ref: "614334" }];
    const rows = transactionRows({ fresh: [], late: [{ month: "2026-09", transactions: now, changedBases: [] }], snapshots: { "2026-09": { month: "2026-09", savedAt: "x", period: "2026-09", tx: billed } } });
    expect(rows).toEqual([]);
  });
  it("without a snapshot, lists every entry on the accounts that changed — never silently", () => {
    const rows = transactionRows({
      fresh: [],
      late: [{ month: "2026-07", transactions: [tx("8310-9302", "07/31/2026", 900), tx("8940-9302", "07/31/2026", 50)], changedBases: ["8310"] }],
      snapshots: {},
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ status: "prior-account", accountCode: "8310-9302", amount: 900 });
    expect(rows[0].note).toMatch(/PRIOR PERIOD — July 2026/);
  });

  it("puts a Transactions tab in the team workbook, prior-period entries first", async () => {
    const rows = transactionRows({
      fresh: [{ month: "2026-11", transactions: [tx("8310-9301", "11/10/2026", 300)] }],
      late: [{ month: "2026-06", transactions: [tx("8310-9301", "06/30/2026", 5000)], changedBases: ["8310"] }],
      snapshots: {},
    });
    const blob = buildAllocExportXlsx({ periodText: "Nov", rows: [], propertyOrder: [], accountCodes: [], transactions: rows });
    const wb = XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: "array" });
    expect(wb.SheetNames).toContain("Transactions");
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets.Transactions, { header: 1 });
    expect(String(aoa[0][0])).toMatch(/PRIOR-PERIOD ENTRIES: 1 entries/);
    const flat = aoa.map((r) => r.join("|")).join("\n");
    expect(flat.indexOf("PRIOR-PERIOD ENTRIES (months already billed)")).toBeLessThan(flat.indexOf("THIS SEND'S MONTH"));
  });
});

// A charge reclassed from one 2000 account to another is a decrease on one and
// an increase on the other — the true-up must not bill the increase alone.
describe("the true-up nets within each property", () => {
  const T = 100;
  const gl = (month: string, entries: { code: string; net: number }[]): GLParseResult => {
    const accountTotals = new Map();
    for (const e of entries) accountTotals.set(`${e.code}-9301`, { accountCode: `${e.code}-9301`, accountName: `Acct ${e.code}`, accountSuffix: "9301", netTotal: e.net });
    return { statementMonth: month, periodText: month, periodEndDate: `${month}-28`, transactions: [], accountTotals };
  };
  it("bills nothing for a reclass between two allocated accounts", () => {
    const first = computeMonths(gl("2026-06", [{ code: "8310", net: 10000 }]), emptyLedger(), T) as any;
    let led = finalizeMonth(emptyLedger(), "2026-06", first.months[0].expenses, "NOW", T).ledger;
    led = applyRecognized(led, first.recognizedUpdates, "NOW");
    // $4,000 moved from 8310 to 8320 — same month, same suffix.
    const res = computeMonths(gl("2026-06", [{ code: "8310", net: 6000 }, { code: "8320", net: 4000 }]), led, T) as any;
    expect(res.catchup).not.toBeNull();
    expect(res.catchup.total).toBe(0);
    expect(res.lateBases["2026-06"].sort()).toEqual(["8310", "8320"]);
    const after = applyCatchupToLedger(led, res.catchup.expenses, res.catchup.statementMonth, "NOW", T);
    expect(after.decisions.every((d) => !d.billed)).toBe(true);
  });
});

import { priorWhy, flagRepeats, type TxRow } from "./transactions";
import { thinMonths } from "./autoProcess";
const row = (over: Partial<TxRow>): TxRow => ({ status: "prior-new", note: "", month: "2026-09", date: "09/23/2026", accountCode: "8310-9301", accountName: "Legal & Accounting", suffix: "9301", jrn: "", ref: "614335", description: "EisnerAmper LLP", amount: 7509.81, ...over });

describe("safeguards on charges billed after their month", () => {
  it("says when it is dated, that it was not in the GL when that month billed, and where it came from", () => {
    expect(priorWhy(row({}))).toBe("New posting — not in the GL when Sep 2026 was billed");
    expect(priorWhy(row({ cameFrom: "8000-9900" }))).toContain("Reclassed from 8000-9900");
    expect(priorWhy(row({ status: "prior-removed", amount: -50 }))).toContain("credited back");
    expect(priorWhy(row({ cameFrom: "1700-0000 Due to LIK", cameFromKind: "against" }))).toBe("New posting, booked against 1700-0000 Due to LIK — not in the GL when Sep 2026 was billed");
    expect(priorWhy(row({ status: "this-month", month: "2026-11" }))).toBeNull();
  });
  it("flags the same bill (ref + amount + account) on another date — possibly billed twice", () => {
    const ledger = [
      { accountCode: "8310-9301", accountName: "", date: "06/15/2026", jrn: "", ref: "614335", description: "", net: 7509.81, month: "2026-06" },
      { accountCode: "8310-9301", accountName: "", date: "09/23/2026", jrn: "", ref: "614335", description: "", net: 7509.81, month: "2026-09" },
    ];
    const [r] = flagRepeats([row({})], ledger);
    expect(r.duplicate).toContain("06/15/2026");
    expect(priorWhy(r)).toContain("CHECK:");
    // The entry alone in the ledger, or the 9301 / 9302 halves of one bill, are not repeats.
    expect(flagRepeats([row({})], [ledger[1]])[0].duplicate).toBeUndefined();
    expect(flagRepeats([row({ ref: "" })], ledger)[0].duplicate).toBeUndefined();
  });
  it("calls a send month with almost no 2000 entries of its own unposted, the shared office aside", () => {
    const shared = ["9301", "9302", "9303"].map((s) => row({ status: "this-month", month: "2026-11", accountCode: `8990-${s}`, accountName: "Shared Leasing & Maintenance Office (January – October 2026 true-up)", ref: "SHARED-OFFICE-YTD" }));
    expect(thinMonths(shared)).toEqual([{ month: "2026-11", entries: 0 }]);
    const full = [...shared, ...Array.from({ length: 12 }, (_, i) => row({ status: "this-month", month: "2026-11", ref: `R${i}` }))];
    expect(thinMonths(full)).toEqual([]);
  });
});
