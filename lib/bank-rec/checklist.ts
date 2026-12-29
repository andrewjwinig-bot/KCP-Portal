// BANK RECS — Marie's process, account by account (owner, 12/2026: "these are
// maries bank rec instructions … rework the bank rec page to match this").
//
// Her steps for each account, each month:
//   1. Download the bank statement into the month's folder (Chase / Liberty / M&T).
//   2. Skyline Bank Stmt Entry — the beginning balance must be last month's
//      ending, enter the new statement balance, clear the transactions.
//   3. Rec1 — the Statement Reconcile Report, saved ONLY when In Balance.
//   4. Rec2 — run only once Rec1 is in balance; a quiet account is ONE
//      "Rec1&2" file.
//   5. Every account done → tell Tanya she can do Management Fees.
//
// The portal does not redo the reconciliation (Skyline does it); it reads
// the files Marie saves and checks what it can on its own:
//   · the statement's beginning = last month's ending (her step 2),
//   · the statement balance she typed into Skyline = the bank's ending,
//   · a Rec1 saved out of balance, a Rec2 without an in-balance Rec1,
//   · items left unreconciled 60+ days.
//
// Pure: the files come from `filesFor` (lib/bank-rec/store.ts).

import type { RecFileKind, SkylineRec, BankStatement } from "./monthFiles";

export type ChecklistFile = {
  name: string;
  kind: RecFileKind;
  last4: string | null;
  statement?: BankStatement;
  rec?: SkylineRec;
};

export type ChecklistAccount = { last4: string; bank: string; accountName: string; skylineKey: string | null };

export type StepState = "done" | "missing" | "wrong";

export type ChecklistRow = {
  last4: string;
  bank: string;
  name: string;
  /** Takes tenant receipts — Marie does these first, so a missing deposit
   *  can be chased while there is time. */
  tenantDeposits: boolean;
  /** Not kept in Skyline (not managed by LIK) — no rec to do. */
  na: boolean;
  statement: { state: StepState; ending: number | null; beginning: number | null; file?: string };
  rec1: { state: StepState; inBalance: boolean | null; difference: number | null; file?: string; combined?: boolean };
  rec2: { state: StepState; file?: string; combined?: boolean };
  /** Ticked by hand on the page (the old Bank Acc Tracker), for a rec kept
   *  outside the folder. */
  manual: boolean;
  done: boolean;
  /** One word for the row. */
  status: "Done" | "Out" | "Rec2" | "Rec1" | "Statement" | "Not on Skyline";
  /** What the portal's own checks found, in words. */
  checks: string[];
  /** Items still unreconciled after the newest rec. */
  open: { dateISO: string; ref: string; description: string; amount: number; days: number }[];
};

/** Accounts that take tenant receipts — Marie's "start with statements with
 *  Tenant Deposits". The operating accounts of the properties with tenants. */
export const TENANT_DEPOSIT_ACCOUNTS = new Set([
  "x5631", "x2190",                    // JV III, NI LLC (the business parks)
  "x5615", "x5656", "x9879", "x1235", "x1896", "x0669", "x1692", "x0308", // shopping centres / retail
  "x4756", "x0598",                    // Revere, Grays Ferry (Liberty)
  "x3777",                             // The Office Works
  "x5303",                             // Eastwick
  "x7857", "x2296", "x9579", "x8563",  // Korman Homes
]);

const BANK_ORDER: Record<string, number> = { "JPM-Chase": 0, "Liberty Bank": 1, "M&T": 2 };
const cents = (n: number) => Math.round(n * 100);
const money = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function periodEnd(period: string): string {
  const [y, m] = period.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

const isRec1 = (k: RecFileKind) => k === "rec1" || k === "rec12";
const isRec2 = (k: RecFileKind) => k === "rec2" || k === "rec2b" || k === "rec12";

export function buildChecklist(args: {
  period: string;
  accounts: ChecklistAccount[];
  files: ChecklistFile[];
  /** Last month's files — for "beginning = last month's ending". */
  priorFiles: ChecklistFile[];
  /** Hand ticks: last4 → done. */
  manual: Record<string, boolean>;
}): ChecklistRow[] {
  const { period, accounts, files, priorFiles, manual } = args;
  const end = periodEnd(period);
  const rows = accounts.map((a): ChecklistRow => {
    const mine = files.filter((f) => f.last4 === a.last4);
    const stmt = mine.find((f) => f.kind === "stmt" && f.statement) ?? null;
    const priorStmt = priorFiles.find((f) => f.last4 === a.last4 && f.kind === "stmt" && f.statement?.ending != null) ?? null;
    // The Rec1 to judge: a combined Rec1&2 first, else the newest Rec1.
    const rec1File = mine.filter((f) => isRec1(f.kind) && f.rec).sort((x, y) => (y.kind === "rec12" ? 1 : 0) - (x.kind === "rec12" ? 1 : 0))[0] ?? null;
    const rec2File = mine.filter((f) => isRec2(f.kind)).sort((x, y) => rank2(y.kind) - rank2(x.kind))[0] ?? null;
    const na = !a.skylineKey;
    const checks: string[] = [];

    const ending = stmt?.statement?.ending ?? null;
    const beginning = stmt?.statement?.beginning ?? null;
    if (beginning != null && priorStmt?.statement?.ending != null && cents(beginning) !== cents(priorStmt.statement.ending)) {
      checks.push(`Beginning ${money(beginning)} ≠ last month's ending ${money(priorStmt.statement.ending)}`);
    }

    const rec = rec1File?.rec ?? null;
    const difference = rec?.adjustedStatementBalance != null && rec.adjustedCheckBookBalance != null
      ? Math.round((rec.adjustedStatementBalance - rec.adjustedCheckBookBalance) * 100) / 100 : null;
    const inBalance = rec ? rec.inBalance && (difference == null || cents(difference) === 0) : null;
    if (rec && ending != null && rec.statementBalance != null && cents(rec.statementBalance) !== cents(ending)) {
      checks.push(`Statement balance in Skyline ${money(rec.statementBalance)} ≠ the bank's ${money(ending)}`);
    }
    if (rec && inBalance === false) checks.push(`Rec1 is out of balance${difference != null ? ` by ${money(Math.abs(difference))}` : ""} — research before Rec2`);
    if (rec2File && rec2File.kind !== "rec12" && (!rec1File || inBalance === false)) checks.push("Rec2 saved without an in-balance Rec1");

    // What is still open after the newest rec (a Rec2 lists it; a Rec1 too).
    const latest = (rec2File?.rec ?? rec) ?? null;
    const open = (latest?.unreconciled ?? []).map((u) => ({ ...u, days: Math.round((Date.parse(end) - Date.parse(u.dateISO)) / 86400000) }));
    const stale = open.filter((o) => o.days >= 60);
    if (stale.length) checks.push(`${stale.length} item${stale.length === 1 ? "" : "s"} open 60+ days`);

    const rec1: ChecklistRow["rec1"] = rec1File
      ? { state: inBalance === false ? "wrong" : "done", inBalance, difference, file: rec1File.name, combined: rec1File.kind === "rec12" }
      : { state: "missing", inBalance: null, difference: null };
    const rec2: ChecklistRow["rec2"] = rec2File
      ? { state: "done", file: rec2File.name, combined: rec2File.kind === "rec12" }
      : { state: "missing" };
    const statement: ChecklistRow["statement"] = stmt
      ? { state: ending == null ? "wrong" : "done", ending, beginning, file: stmt.name }
      : { state: "missing", ending: null, beginning: null };

    const filesDone = rec1.state === "done" && rec2.state === "done";
    const isManual = !!manual[a.last4];
    const done = !na && (filesDone || isManual);
    const status: ChecklistRow["status"] = na ? "Not on Skyline"
      : done ? "Done"
      : rec1.state === "wrong" ? "Out"
      : rec1.state === "done" ? "Rec2"
      : statement.state === "done" ? "Rec1"
      : "Statement";
    return {
      last4: a.last4, bank: a.bank, name: a.accountName, tenantDeposits: TENANT_DEPOSIT_ACCOUNTS.has(a.last4),
      na, statement, rec1, rec2, manual: isManual && !filesDone, done, status, checks, open,
    };
  });
  // Marie's order: tenant-deposit accounts first, then the rest; Chase, Liberty, M&T within each.
  return rows.sort((x, y) =>
    Number(x.na) - Number(y.na) || Number(y.tenantDeposits) - Number(x.tenantDeposits) ||
    (BANK_ORDER[x.bank] ?? 9) - (BANK_ORDER[y.bank] ?? 9));
}

function rank2(k: RecFileKind): number {
  return k === "rec2b" ? 3 : k === "rec2" ? 2 : k === "rec12" ? 1 : 0;
}

export function checklistSummary(rows: ChecklistRow[]): { total: number; done: number; out: number; allDone: boolean } {
  const live = rows.filter((r) => !r.na);
  const done = live.filter((r) => r.done).length;
  return { total: live.length, done, out: live.filter((r) => r.status === "Out").length, allDone: live.length > 0 && done === live.length };
}
