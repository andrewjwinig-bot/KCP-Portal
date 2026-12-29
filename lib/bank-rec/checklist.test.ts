import { describe, expect, it } from "vitest";
import { buildChecklist, checklistSummary, type ChecklistFile } from "./checklist";
import type { SkylineRec } from "./monthFiles";

const acct = (last4: string, bank = "JPM-Chase", key: string | null = "JPM X") => ({ last4, bank, accountName: `Acct ${last4}`, skylineKey: key });
const stmt = (last4: string, beginning: number, ending: number): ChecklistFile => ({ name: `${last4} Stmt.pdf`, kind: "stmt", last4, statement: { bank: "Chase", periodStart: null, periodEnd: null, beginning, ending } });
const rec = (o: Partial<SkylineRec> = {}): SkylineRec => ({
  checkingKey: "JPM X", runDateISO: "2026-12-05", user: "MJ", statementDateISO: "2026-11-30",
  statementBalance: 1000, adjustedStatementBalance: 900, reconciledBalance: 900, adjustedCheckBookBalance: 900,
  unreconciled: [], inBalance: true, ...o,
});
const recFile = (last4: string, kind: ChecklistFile["kind"], o: Partial<SkylineRec> = {}): ChecklistFile => ({ name: `${last4} ${kind}.pdf`, kind, last4, rec: rec(o) });

describe("bank rec checklist — Marie's steps", () => {
  it("statement + in-balance Rec1 + Rec2 is done", () => {
    const [r] = buildChecklist({ period: "2026-11", accounts: [acct("x1692")], files: [stmt("x1692", 500, 1000), recFile("x1692", "rec1"), recFile("x1692", "rec2")], priorFiles: [], manual: {} });
    expect(r.done).toBe(true);
    expect(r.status).toBe("Done");
    expect(r.checks).toEqual([]);
  });

  it("a quiet account's single Rec1&2 counts for both", () => {
    const [r] = buildChecklist({ period: "2026-11", accounts: [acct("x1692")], files: [stmt("x1692", 1000, 1000), recFile("x1692", "rec12")], priorFiles: [], manual: {} });
    expect(r.rec1.combined && r.rec2.combined).toBe(true);
    expect(r.done).toBe(true);
  });

  it("names the next step, and a Rec1 out of balance with its difference", () => {
    const rows = buildChecklist({
      period: "2026-11",
      accounts: [acct("x1"), acct("x2"), acct("x3")],
      files: [stmt("x1", 0, 1000), stmt("x2", 0, 1000), recFile("x2", "rec1"), stmt("x3", 0, 1000), recFile("x3", "rec1", { inBalance: false, adjustedStatementBalance: 950, adjustedCheckBookBalance: 900 })],
      priorFiles: [], manual: {},
    });
    const by = Object.fromEntries(rows.map((r) => [r.last4, r]));
    expect(by.x1.status).toBe("Rec1");
    expect(by.x2.status).toBe("Rec2");
    expect(by.x3.status).toBe("Out");
    expect(by.x3.rec1.difference).toBe(50);
    expect(by.x3.checks[0]).toMatch(/out of balance by \$50\.00/);
  });

  it("checks beginning = last month's ending and Skyline's statement balance = the bank's", () => {
    const [r] = buildChecklist({
      period: "2026-11", accounts: [acct("x1")],
      files: [stmt("x1", 480, 1000), recFile("x1", "rec1", { statementBalance: 1010 })],
      priorFiles: [stmt("x1", 0, 500)], manual: {},
    });
    expect(r.checks).toEqual([
      "Beginning $480.00 ≠ last month's ending $500.00",
      "Statement balance in Skyline $1,010.00 ≠ the bank's $1,000.00",
    ]);
  });

  it("flags items open 60+ days and a hand tick completes an account", () => {
    const [r] = buildChecklist({
      period: "2026-11", accounts: [acct("x1")],
      files: [recFile("x1", "rec1", { unreconciled: [{ dateISO: "2026-08-15", ref: "1001", description: "Check", amount: -40 }] })],
      priorFiles: [], manual: { x1: true },
    });
    expect(r.checks).toContain("1 item open 60+ days");
    expect(r.done).toBe(true);
    expect(r.manual).toBe(true);
  });

  it("puts tenant-deposit accounts first and leaves accounts not on Skyline out of the count", () => {
    const rows = buildChecklist({ period: "2026-11", accounts: [acct("x6055", "M&T"), acct("x5623", "JPM-Chase", null), acct("x1692")], files: [], priorFiles: [], manual: {} });
    expect(rows.map((r) => r.last4)).toEqual(["x1692", "x6055", "x5623"]);
    expect(rows[2].status).toBe("Not on Skyline");
    expect(checklistSummary(rows)).toEqual({ total: 2, done: 0, out: 0, allDone: false });
  });
});
