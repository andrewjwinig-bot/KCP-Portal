// Server-side processing of the Allocated Expense Invoicer, split into a
// review-before-send gate so nothing reaches AvidXchange without a person's
// okay:
//
//   prepareAllocation(buf)  — run the moment a 2000 G&A GL is imported. It
//     allocates + decorates carryover + computes the per-building summary, then
//     STAGES a pending send (with the source GL stashed as base64). It does NOT
//     finalize carryover and does NOT email — it just readies the invoices and
//     waits for Harry/Drew to review.
//
//   sendAllocation(period)  — run when the reviewer clicks "Send to
//     AvidXchange". It reloads the pending send, recomputes the exact invoices
//     from the stashed GL, builds the per-property invoice PDFs, records the
//     run(s), finalizes the month(s) (the carryover mutation), and emails AP
//     (Avid) cc the controller + Drew. Marks the pending send sent.
//
// MULTI-MONTH RANGE GLs: a Detailed GL exported for a date range (e.g. Jan–Jun)
// is decomposed into its calendar months by transaction date and processed
// month-by-month IN ORDER, so carryover chains correctly (a balance held in
// January rolls into February, etc.) and every month books its own invoices.
// A single-month GL is just the one-element case of the same machinery.
//
// IDEMPOTENT — the same month is never processed twice, even if the GL is
// re-imported: each month already in the carryover ledger's committedPeriods is
// skipped (prepare won't re-stage it, send won't re-finalize it), and a pending
// send that's already been sent stays sent.

import { takeLock, releaseLock } from "@/lib/lock";
import "server-only";
import { createHash } from "crypto";
import { parseGLExcel, type GLParseResult, type GLTransaction, type GLAccountTotal } from "./glParser";
import { ALLOC_PCT, PROPERTY_DEFS } from "@/lib/properties/data";
import {
  CARRYOVER_THRESHOLD,
  isYearEndMonth,
  baseAccountCode,
  finalizeMonth,
  emptyLedger,
  recognizedFor,
  isMonthBaselined,
  applyRecognized,
  applyCatchupToLedger,
  type MonthExpense,
  type CarryoverLedger,
  type RecognizedUpdate,
} from "./carryover";
import { getAllocLedger, saveAllocLedger } from "./carryoverStore";
import { reconcileAllocation } from "./tieOut";
import { recordAllocationRun } from "./runStore";
import { buildAllocExportXlsx, buildTransactionsXlsx, type AllocExportRow } from "./export";
import { ALLOC_VENDOR_CODE, buildAllocInvoicePdf, buildAllocBackupPdf, makeAllocInvoiceId, type AllocLineItem, type InvoiceSection, type InvoiceBackupLine } from "./invoice";
import JSZip from "jszip";
import { reportAlreadySent, markReportSent } from "@/lib/invoicing/reportSent";
import { markTaskComplete } from "@/lib/tracker/completionStore";
import {
  savePendingSend,
  getPendingSend,
  markPendingSent,
  markPendingFinalized,
  listPendingSends,
} from "./pendingSendStore";
import { sendOutliers, outlierSummary, type SendOutliers } from "./outliers";
import { saveInvoiceArchive, getInvoiceArchive, type RebuildCheck } from "./invoiceArchive";
import { listAllocationRuns } from "./runStore";
import { periodKey } from "@/lib/invoicing/unsent";
import { billedOf, shortMonth } from "./billedLabel";
export { billedOf };
import { getPendingGl } from "./pendingGlStore";
import { deliverInvoicesToAvid, type AvidInvoicePdf } from "@/lib/invoicing/avidDelivery";
import { sendApRegister, type RegisterRow, type HeldRow } from "@/lib/invoicing/apRegister";
import { totalsKey } from "./sharedOffice";
import { withSharedOfficeLoaded } from "./sharedOfficeLoad";
import { transactionRows, toSnap, priorPeriodSummary, priorWhy, flagRepeats, type TxRow } from "./transactions";
import { isSharedName } from "./sharedOffice";
import { getBilledSnapshots, saveBilledSnapshot } from "./billedTxStore";
import { loadNewEntries } from "./newEntriesLoad";
import { originLabel, type EntryChange } from "./newEntries";

// Invoices go to AP (Avid) for processing; the team summary ccs Drew + Harry
// (matching CC & Payroll for one consistent recipient set across all flows).
const AVID_TO = "kormancommercial@avidbill.com";
const REPORT_CC_DREW = "dwinig@kormancommercial.com";
const REPORT_CC_HARRY = "hfeldman@kormancommercial.com";

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
function propName(id: string): string {
  return PROPERTY_DEFS.find((p) => p.id === id)?.name ?? id;
}

// One base GL account's allocation to one property, decorated with its carried
// balance and hold decision for the statement month.
type DecAcct = { base: string; name: string; thisMonth: number; prior: number; accrued: number; billed: boolean; rows: AllocExportRow[] };

export type ComputedAllocation = {
  gl: GLParseResult;
  statementMonth: string;
  rows: AllocExportRow[];
  decByProp: Map<string, DecAcct[]>;
  byProperty: { code: string; name: string; amount: number }[];
  total: number;
  expenses: MonthExpense[];
  /** True for the supplemental catch-up batch (late charges to already-finalized
   *  months), so its invoices are labeled + filed distinctly from a normal month. */
  supplemental?: boolean;
  /** For a catch-up: the source months whose late charges it sweeps up. */
  sourceMonths?: string[];
};

// ── Month splitting (single-month GL → [gl]; range GL → per-month buckets) ─────

function monthKeyOf(date: string): string | null {
  const m = String(date || "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
  if (!m) return null;
  const yyyy = m[3].length === 2 ? "20" + m[3] : m[3];
  return `${yyyy}-${m[1].padStart(2, "0")}`;
}
function lastDayOfMonth(ym: string): string {
  const [y, mo] = ym.split("-").map(Number);
  const d = new Date(y, mo, 0).getDate();
  return `${ym}-${String(d).padStart(2, "0")}`;
}
function accountTotalsFor(txs: GLTransaction[]): Map<string, GLAccountTotal> {
  const m = new Map<string, GLAccountTotal>();
  for (const tx of txs) {
    const k = totalsKey(tx.accountCode, tx.accountName);
    const e = m.get(k);
    if (e) e.netTotal += tx.net;
    else m.set(k, { accountCode: tx.accountCode, accountName: tx.accountName, accountSuffix: tx.accountSuffix, netTotal: tx.net });
  }
  return m;
}

/** Split a GL into per-calendar-month buckets. A single-month GL (statement
 *  month "YYYY-MM") is returned as-is; a range GL ("YYYY-MM_to_YYYY-MM") is
 *  bucketed by transaction date and returned in ascending month order. */
export function splitIntoMonths(gl: GLParseResult): GLParseResult[] {
  if (/^\d{4}-\d{2}$/.test(gl.statementMonth)) return [gl];
  const byMonth = new Map<string, GLTransaction[]>();
  for (const tx of gl.transactions) {
    const k = monthKeyOf(tx.date);
    if (!k) continue;
    if (!byMonth.has(k)) byMonth.set(k, []);
    byMonth.get(k)!.push(tx);
  }
  return [...byMonth.keys()].sort().map((k) => ({
    statementMonth: k,
    periodText: new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" }),
    periodEndDate: lastDayOfMonth(k),
    transactions: byMonth.get(k)!,
    accountTotals: accountTotalsFor(byMonth.get(k)!),
  }));
}

/** One month's allocation grouped by (property → base account): the current
 *  allocated amount + its line-item rows. The raw allocation before any carryover
 *  decoration — shared by the fresh-month compute and the delta detection. */
type AllocEntry = { name: string; thisMonth: number; rows: AllocExportRow[] };
function allocateMonth(monthGl: GLParseResult): Map<string, Map<string, AllocEntry>> {
  const propIds = Object.keys(ALLOC_PCT);
  const byProp = new Map<string, Map<string, AllocEntry>>();
  for (const acc of monthGl.accountTotals.values()) {
    for (const id of propIds) {
      const pct = ALLOC_PCT[id]?.[acc.accountSuffix] ?? 0;
      if (pct === 0) continue;
      const row: AllocExportRow = {
        propertyId: id, propertyName: propName(id),
        accountCode: acc.accountCode, accountName: acc.accountName, accountSuffix: acc.accountSuffix,
        grossAmount: acc.netTotal, allocPct: pct, allocAmount: round2(acc.netTotal * pct),
      };
      const base = baseAccountCode(row.accountCode);
      if (!byProp.has(id)) byProp.set(id, new Map());
      const am = byProp.get(id)!;
      const cur = am.get(base) ?? { name: row.accountName, thisMonth: 0, rows: [] as AllocExportRow[] };
      cur.thisMonth = round2(cur.thisMonth + row.allocAmount);
      cur.rows.push(row);
      am.set(base, cur);
    }
  }
  return byProp;
}

/** RecognizedUpdate rows for one month (the current allocation per pid/base). */
function recognizedUpdatesFor(byProp: Map<string, Map<string, AllocEntry>>, statementMonth: string): RecognizedUpdate[] {
  const out: RecognizedUpdate[] = [];
  for (const [pid, am] of byProp) for (const [base, g] of am) out.push({ propertyId: pid, accountCode: base, statementMonth, amount: g.thisMonth });
  return out;
}

/**
 * Allocate one month against a given ledger snapshot — allocate each
 * 9301/9302/9303 account across its properties (ALLOC_PCT), decorate with
 * carryover, and roll up the per-building billing totals. No side effects.
 */
export function computeOneMonth(monthGl: GLParseResult, ledger: CarryoverLedger, threshold: number = CARRYOVER_THRESHOLD): ComputedAllocation | { error: string } {
  const statementMonth = monthGl.statementMonth;
  if (!/^\d{4}-\d{2}$/.test(statementMonth)) return { error: "no-statement-month" };
  const propIds = Object.keys(ALLOC_PCT);

  // 1) Allocation rows — each account × property share by suffix.
  const rows: AllocExportRow[] = [];
  for (const acc of monthGl.accountTotals.values()) {
    for (const id of propIds) {
      const pct = ALLOC_PCT[id]?.[acc.accountSuffix] ?? 0;
      if (pct === 0) continue;
      rows.push({
        propertyId: id, propertyName: propName(id),
        accountCode: acc.accountCode, accountName: acc.accountName, accountSuffix: acc.accountSuffix,
        grossAmount: acc.netTotal, allocPct: pct, allocAmount: round2(acc.netTotal * pct),
      });
    }
  }

  // 2) Carryover decoration.
  const yearEnd = isYearEndMonth(statementMonth) || !!ledger.billAllOnNextSend;
  const byProp = new Map<string, Map<string, { name: string; thisMonth: number; rows: AllocExportRow[] }>>();
  for (const r of rows) {
    const base = baseAccountCode(r.accountCode);
    if (!byProp.has(r.propertyId)) byProp.set(r.propertyId, new Map());
    const am = byProp.get(r.propertyId)!;
    const cur = am.get(base) ?? { name: r.accountName, thisMonth: 0, rows: [] as AllocExportRow[] };
    cur.thisMonth = round2(cur.thisMonth + r.allocAmount);
    cur.rows.push(r);
    am.set(base, cur);
  }

  const billingTotals = new Map<string, number>();
  const expenses: MonthExpense[] = [];
  const decByProp = new Map<string, DecAcct[]>();
  for (const id of propIds) {
    const am = byProp.get(id);
    const seen = new Set<string>();
    const decs: DecAcct[] = [];
    if (am) {
      for (const [base, g] of am) {
        seen.add(base);
        const prior = round2(ledger.balances[id]?.accounts?.[base]?.heldTotal ?? 0);
        const accrued = round2(g.thisMonth + prior);
        const billed = yearEnd || accrued >= threshold;
        decs.push({ base, name: g.name, thisMonth: g.thisMonth, prior, accrued, billed, rows: g.rows });
        if (billed) billingTotals.set(id, round2((billingTotals.get(id) ?? 0) + accrued));
        if (g.thisMonth !== 0) expenses.push({ propertyId: id, accountCode: base, accountName: g.name, amount: g.thisMonth });
      }
    }
    const pc = ledger.balances[id];
    if (pc) {
      for (const [base, carry] of Object.entries(pc.accounts)) {
        if (seen.has(base)) continue;
        const prior = round2(carry.heldTotal);
        const billed = yearEnd;
        decs.push({ base, name: carry.accountName, thisMonth: 0, prior, accrued: prior, billed, rows: [] });
        if (billed) billingTotals.set(id, round2((billingTotals.get(id) ?? 0) + prior));
      }
    }
    if (decs.length) decByProp.set(id, decs);
  }

  const byProperty = propIds
    .map((id) => ({ code: id, name: propName(id), amount: round2(billingTotals.get(id) ?? 0) }))
    .filter((x) => x.amount > 0)
    .sort((a, b) => b.amount - a.amount);
  const total = round2(byProperty.reduce((s, x) => s + x.amount, 0));

  return { gl: monthGl, statementMonth, rows, decByProp, byProperty, total, expenses };
}

export type MonthsResult = {
  /** Uncommitted months still to process, in chronological order. */
  months: ComputedAllocation[];
  /** Supplemental catch-up batch for late charges to already-finalized months
   *  (null when there are none) — the "loss of recovery" guard. */
  catchup: ComputedAllocation | null;
  /** Months skipped (already finalized with no new charges, or a legacy month
   *  whose baseline was just backfilled). */
  skipped: string[];
  /** Recognized-amount updates to apply on finalize (every month's current
   *  allocation), so a later re-import bills only the delta. */
  recognizedUpdates: RecognizedUpdate[];
  /** Combined per-building totals across `months` + `catchup`. */
  byProperty: { code: string; name: string; amount: number }[];
  total: number;
  /** Total invoices across all months + catch-up. */
  invoiceCount: number;
  /** Months already billed whose allocation changed → the base accounts that moved. */
  lateBases: Record<string, string[]>;
};

function monthLabel(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" });
}


/** Build the supplemental catch-up allocation from accumulated per-account deltas,
 *  billed against the held balance after the fresh months. Null when empty. */
type CatchupEntry = { name: string; delta: number; suffix: "9301" | "9302" | "9303"; pct?: number };
function buildCatchup(
  catchup: Map<string, Map<string, CatchupEntry>>,
  sourceMonths: string[],
  ledger: CarryoverLedger,
  threshold: number = CARRYOVER_THRESHOLD,
): ComputedAllocation | null {
  if (!catchup.size) return null;
  const months = [...sourceMonths].sort();
  const asOfMonth = months[months.length - 1];
  const yearEnd = isYearEndMonth(asOfMonth);

  const rows: AllocExportRow[] = [];
  const decByProp = new Map<string, DecAcct[]>();
  const billingTotals = new Map<string, number>();
  const expenses: MonthExpense[] = [];
  for (const [pid, cm] of catchup) {
    const decs: DecAcct[] = [];
    // NETTED PER PROPERTY (owner, 12/3/26): a charge reclassed from one 2000
    // account to another is a decrease on one and an increase on the other —
    // billing the increase alone bills it twice. The property's true-up is the
    // SUM of every account's change (plus what it holds on them), billed whole
    // or held whole.
    const net = round2([...cm].reduce((s, [base, c]) => s + c.delta + (ledger.balances[pid]?.accounts?.[base]?.heldTotal ?? 0), 0));
    const billProp = yearEnd ? net > 0 : net >= threshold;
    for (const [base, c] of cm) {
      const prior = round2(ledger.balances[pid]?.accounts?.[base]?.heldTotal ?? 0);
      const accrued = round2(c.delta + prior);
      const billed = billProp;
      const pct = c.pct && c.pct > 0 ? c.pct : 0;
      const row: AllocExportRow = { propertyId: pid, propertyName: propName(pid), accountCode: base, accountName: c.name, accountSuffix: c.suffix, grossAmount: pct ? round2(c.delta / pct) : c.delta, allocPct: pct || 1, allocAmount: c.delta };
      rows.push(row);
      decs.push({ base, name: c.name, thisMonth: c.delta, prior, accrued, billed, rows: [row] });
      if (billed) billingTotals.set(pid, round2((billingTotals.get(pid) ?? 0) + accrued));
      expenses.push({ propertyId: pid, accountCode: base, accountName: c.name, amount: c.delta });
    }
    if (decs.length) decByProp.set(pid, decs);
  }

  const byProperty = [...billingTotals.entries()].map(([code, amount]) => ({ code, name: propName(code), amount: round2(amount) })).filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount);
  const total = round2(byProperty.reduce((s, x) => s + x.amount, 0));
  const label = months.map(monthLabel).join(", ");
  const gl: GLParseResult = {
    statementMonth: asOfMonth,
    periodText: `Supplemental — late postings (${label})`,
    periodEndDate: lastDayOfMonth(asOfMonth),
    transactions: [],
    accountTotals: new Map(),
  };
  return { gl, statementMonth: asOfMonth, rows, decByProp, byProperty, total, expenses, supplemental: true, sourceMonths: months };
}

/**
 * Compute every month a GL covers, chaining carryover through a working copy of
 * the ledger so a range's later months see the earlier months' held balances.
 *   • A month never processed → a normal per-month invoice batch.
 *   • A month already finalized but with NEW charges since (posted late) → the
 *     delta is swept into the supplemental catch-up.
 *   • A legacy month committed before this feature (no baseline) → its baseline
 *     is backfilled from the current GL and it's skipped (no retro re-bill).
 * Pure — mutates nothing.
 */
export function computeMonths(gl: GLParseResult, ledger: CarryoverLedger, threshold: number = CARRYOVER_THRESHOLD): MonthsResult | { error: string } {
  const parts = splitIntoMonths(gl);
  if (!parts.length) return { error: "no-statement-month" };

  let working = ledger;
  const months: ComputedAllocation[] = [];
  const skipped: string[] = [];
  const recognizedUpdates: RecognizedUpdate[] = [];
  const catchup = new Map<string, Map<string, CatchupEntry>>();
  const catchupMonths = new Set<string>();
  const lateBases: Record<string, string[]> = {};
  const nowISO = new Date().toISOString();

  // NEVER BILL A MONTH OLDER THAN THE NEWEST ONE ALREADY BILLED (owner,
  // 10/19/26: a trailing-twelve GL, Oct 2025 – Sep 2026, re-billed Oct–Dec
  // 2025 — months billed before the portal kept a record — and December's
  // year-end sweep billed the held carryover with them; "once an expense has
  // been allocated already it shouldnt double allocate it"). A month earlier
  // than the latest committed one that the ledger never saw is history, not
  // new: it is baselined (so later late charges still catch up) and skipped.
  const latestCommitted = [...ledger.committedPeriods].sort().pop() ?? null;

  for (const part of parts) {
    const month = part.statementMonth;
    if (!/^\d{4}-\d{2}$/.test(month)) return { error: "no-statement-month" };
    const byProp = allocateMonth(part);
    recognizedUpdates.push(...recognizedUpdatesFor(byProp, month));

    if (!working.committedPeriods.includes(month) && latestCommitted && month < latestCommitted) {
      working = applyRecognized(working, recognizedUpdatesFor(byProp, month), nowISO);
      skipped.push(month);
    } else if (!working.committedPeriods.includes(month)) {
      // Fresh month → normal per-month invoice batch.
      const c = computeOneMonth(part, working, threshold);
      if ("error" in c) return { error: c.error };
      months.push(c);
      working = finalizeMonth(working, month, c.expenses, nowISO, threshold).ledger;
    } else if (!isMonthBaselined(working, month)) {
      // Legacy committed month (no per-account baseline) → establish the baseline
      // from the current GL, don't re-bill it. Future late charges will be caught.
      working = applyRecognized(working, recognizedUpdatesFor(byProp, month), nowISO);
      skipped.push(month);
    } else {
      // Committed + baselined → catch up any NEW charges since it was finalized.
      let hasDelta = false;
      for (const [pid, am] of byProp) {
        for (const [base, g] of am) {
          const delta = round2(g.thisMonth - recognizedFor(working, pid, base, month));
          if (Math.abs(delta) < 0.005) continue;
          hasDelta = true;
          if (!catchup.has(pid)) catchup.set(pid, new Map());
          const cm = catchup.get(pid)!;
          const cur: CatchupEntry = cm.get(base) ?? { name: g.name, delta: 0, suffix: (g.rows[0]?.accountSuffix ?? "9301"), pct: g.rows.length === 1 ? g.rows[0].allocPct : 0 };
          if (cur.pct && !(g.rows.length === 1 && g.rows[0].allocPct === cur.pct)) cur.pct = 0;
          cur.delta = round2(cur.delta + delta);
          (lateBases[month] ??= []).includes(base) || lateBases[month].push(base);
          cur.name = g.name;
          cm.set(base, cur);
          catchupMonths.add(month);
        }
      }
      if (!hasDelta) skipped.push(month);
    }
  }

  const catchupResult = buildCatchup(catchup, [...catchupMonths], working, threshold);

  const map = new Map<string, { code: string; name: string; amount: number }>();
  let invoiceCount = 0;
  const allBatches = [...months, ...(catchupResult ? [catchupResult] : [])];
  for (const m of allBatches) {
    invoiceCount += m.byProperty.length;
    for (const b of m.byProperty) {
      const cur = map.get(b.code) ?? { code: b.code, name: b.name, amount: 0 };
      cur.amount = round2(cur.amount + b.amount);
      map.set(b.code, cur);
    }
  }
  const byProperty = [...map.values()].filter((x) => x.amount > 0).sort((a, b) => b.amount - a.amount);
  const total = round2(byProperty.reduce((s, x) => s + x.amount, 0));
  // One invoice per property per send (the month and any new / reclassed
  // charges together — `buildPropertyInvoices`).
  invoiceCount = byProperty.length;
  return { months, catchup: catchupResult, skipped, recognizedUpdates, byProperty, total, invoiceCount, lateBases };
}

// Build one month's per-property invoice PDFs as individual buffers (one per
// billing property). `prefix` names a per-month folder for a range batch (used
// only for the team's zip archive; each PDF is sent to Avid on its own email).
/** Properties with charges held under the hold threshold in this batch — no
 *  invoice for them (or only part), so AP's register says why. */
/** Across a range send, a property's held amount is what is held after its
 *  LAST month (each later month carries the earlier hold forward). */
function heldRowsFor(batches: ComputedAllocation[]): HeldRow[] {
  const fresh = batches.filter((b) => !b.supplemental);
  return fresh.length ? heldRows(fresh[fresh.length - 1]) : [];
}

function heldRows(c: ComputedAllocation): HeldRow[] {
  const out: HeldRow[] = [];
  for (const [id, decs] of c.decByProp) {
    const amount = round2(decs.filter((a) => !a.billed).reduce((s, a) => s + a.accrued, 0));
    if (amount <= 0) continue;
    out.push({ code: id, name: propName(id), amount, partial: decs.some((a) => a.billed && a.accrued > 0) });
  }
  return out.sort((a, b) => a.code.localeCompare(b.code));
}

async function buildMonthInvoices(c: ComputedAllocation, prefix: string, opts: { reconstructed?: boolean } = {}): Promise<(AvidInvoicePdf & { zipPath: string })[]> {
  const { gl, statementMonth, decByProp } = c;
  const invDate = gl.periodEndDate || new Date().toISOString().slice(0, 10);
  const out: (AvidInvoicePdf & { zipPath: string })[] = [];
  for (const [id, decs] of decByProp) {
    const billed = decs.filter((a) => a.billed);
    const grandTotal = round2(billed.reduce((s, a) => s + a.accrued, 0));
    if (!billed.length || grandTotal <= 0) continue;
    const lineItems: AllocLineItem[] = [];
    const carriedForward: Record<string, { amount: number; accountName: string }> = {};
    for (const a of billed) {
      for (const r of a.rows) {
        lineItems.push({ accountCode: r.accountCode, accountName: r.accountName, accountSuffix: r.accountSuffix, grossAmount: r.grossAmount, allocPct: r.allocPct, allocAmount: r.allocAmount });
      }
      if (a.prior > 0) carriedForward[a.base] = { amount: a.prior, accountName: a.name };
    }
    try {
      const pdf = buildAllocInvoicePdf({
        propertyId: id, propertyName: propName(id),
        periodText: gl.periodText, periodEndDate: gl.periodEndDate, statementMonth,
        invoiceDate: invDate, invoiceId: makeAllocInvoiceId(id, statementMonth, !!c.supplemental),
        lineItems, carriedForward, grandTotal, reconstructed: opts.reconstructed,
      });
      const suppTag = c.supplemental ? " - SUPPLEMENTAL" : "";
      const fileName = `${statementMonth}${suppTag} - ${id} - ${propName(id)}.pdf`;
      out.push({ propertyLabel: `${id} — ${propName(id)}${c.supplemental ? " (supplemental)" : ""}`, fileName, pdf: Buffer.from(await pdf.arrayBuffer()), zipPath: `${prefix}${fileName}` });
    } catch { /* skip a bad PDF, keep the rest */ }
  }
  return out;
}

/** The Transactions tab for a send: its new month(s) whole, and every
 *  prior-period entry the true-up bills (named exactly where a snapshot of
 *  the billed month exists, else by the accounts that changed). */
/** Every allocated entry the GL carries, all months — what `flagRepeats` checks against. */
function allocatedLedger(gl: GLParseResult) {
  return splitIntoMonths(gl).flatMap((p) => p.transactions.filter((t) => /-(9301|9302|9303)$/.test(t.accountCode)).map((t) => ({ ...toSnap(t), month: p.statementMonth })));
}

/** A send's own month(s) with almost nothing of its own in the 2000 GL (owner,
 *  12/3/26: "nothing from this batch was really november" — 3 entries, all the
 *  shared office): the month is probably not posted yet. Its charges would then
 *  arrive later as true-ups. Counted without the portal's shared-office lines. */
export const THIN_MONTH_ENTRIES = 10;
export function thinMonths(rows: TxRow[]): { month: string; entries: number }[] {
  const by = new Map<string, number>();
  for (const r of rows) if (r.status === "this-month") by.set(r.month, (by.get(r.month) ?? 0) + (isSharedName(r.accountName) || isSharedName(r.description) ? 0 : 1));
  return [...by].filter(([, n]) => n < THIN_MONTH_ENTRIES).map(([month, entries]) => ({ month, entries }));
}

export async function sendTransactionRows(gl: GLParseResult, res: MonthsResult): Promise<TxRow[]> {
  return flagRepeats(await sendTransactionRowsRaw(gl, res), allocatedLedger(gl));
}

async function sendTransactionRowsRaw(gl: GLParseResult, res: MonthsResult): Promise<TxRow[]> {
  const parts = new Map(splitIntoMonths(gl).map((p) => [p.statementMonth, p]));
  const lateMonths = Object.keys(res.lateBases ?? {});
  const snapshots = await getBilledSnapshots(lateMonths);
  const withSnap = lateMonths.filter((m) => snapshots[m]);
  const noSnap = lateMonths.filter((m) => !snapshots[m]);
  const rows = transactionRows({
    fresh: res.months.map((m) => ({ month: m.statementMonth, transactions: (parts.get(m.statementMonth)?.transactions ?? []).map(toSnap) })),
    late: withSnap.map((m) => ({ month: m, transactions: (parts.get(m)?.transactions ?? []).map(toSnap), changedBases: res.lateBases[m] })),
    snapshots,
  });
  // A month billed before snapshots were kept: the exact entries come from the
  // 2000 GL imports the portal holds — this import against every earlier one
  // (`newEntries.ts`). Only where that comparison cannot be read does the tab
  // fall back to every entry on the accounts that changed.
  const byYear = new Map<number, string[]>();
  for (const m of noSnap) byYear.set(Number(m.slice(0, 4)), [...(byYear.get(Number(m.slice(0, 4))) ?? []), m]);
  for (const [year, months] of byYear) {
    const nums = months.map((m) => Number(m.slice(5, 7)));
    const diff = await loadNewEntries(year, Math.min(...nums), Math.max(...nums)).catch(() => ({ error: "unreadable" }));
    if ("error" in diff) {
      rows.push(...transactionRows({ fresh: [], late: months.map((m) => ({ month: m, transactions: (parts.get(m)?.transactions ?? []).map(toSnap), changedBases: res.lateBases[m] })), snapshots: {} }));
      continue;
    }
    for (const c of diff.changes) {
      const ym = `${year}-${String(c.month).padStart(2, "0")}`;
      if (!months.includes(ym)) continue;
      rows.push(diffRow(c, ym));
    }
  }
  return rows;
}

/** "Trust Point HCM" + "Trust Point HCM — 14210410" reads once. */
function joinVendor(vendor: string, description: string): string {
  const v = vendor.trim(), d = description.trim();
  if (!v) return d;
  if (!d || d.toLowerCase().startsWith(v.toLowerCase())) return d || v;
  return `${v} — ${d}`;
}

function diffRow(c: EntryChange, ym: string): TxRow {
  const name = new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" });
  return {
    status: c.status === "new" ? "prior-new" : "prior-removed",
    note: c.status === "new" ? `PRIOR PERIOD — ${name}: posted after ${name} was billed` : `PRIOR PERIOD — ${name}: billed in ${name}, no longer in the GL — credit`,
    month: ym, date: c.date ?? "", accountCode: c.account, accountName: c.accountName, suffix: c.account.slice(-4),
    jrn: "", ref: c.ref, description: joinVendor(c.vendor, c.description), amount: c.amount,
    cameFrom: c.origin ? originLabel(c.origin) : undefined,
    cameFromKind: c.origin ? (c.origin.kind === "balance" && !/suspense|clearing|prepaid|accru/i.test(c.origin.accountName ?? "") ? "against" : "reclass") : undefined,
  };
}

/** ONE invoice per property per send (owner, 12/3/26: "combine them into one
 *  invoice per property … indicate on a supplemental page the list of
 *  individual transactions as backup so every invoice has the actual charges
 *  that its being billed"). Its sections: each new month billed, then the new /
 *  reclassed charges to months already billed. Every billed account carries
 *  its GL entries as backup — the entry × the property's allocation % — plus
 *  any carried-forward balance, and a line for whatever the entries do not
 *  explain, so the backup always adds to the invoice. Numbered AE + the month
 *  (TU only when the invoice has no new month). */
export type PropertyInvoicePlan = { id: string; sections: InvoiceSection[]; grandTotal: number; head: ComputedAllocation; trueUpOnly: boolean };

/** What each property's ONE invoice carries (pure — pinned by combinedInvoice.test.ts). */
export function propertyInvoicePlans(res: MonthsResult, txRows: TxRow[]): PropertyInvoicePlan[] {
  const fresh = res.months;
  const late = res.catchup;
  const pctOf = (id: string, suffix: string) => (ALLOC_PCT[id] as Record<string, number> | undefined)?.[suffix] ?? 0;
  const lateMonths = [...new Set(late?.sourceMonths ?? [])].sort();
  const lateTitle = `New / reclassed charges — ${lateMonths.length ? lateMonths.map(shortMonth).join(", ") + " " + lateMonths[lateMonths.length - 1].slice(0, 4) : ""}`;
  const props = new Set<string>();
  for (const b of [...fresh, ...(late ? [late] : [])]) for (const [id, decs] of b.decByProp) if (decs.some((d) => d.billed)) props.add(id);

  const backupFor = (id: string, decs: DecAcct[], entries: TxRow[]): InvoiceBackupLine[] => {
    const out: InvoiceBackupLine[] = [];
    for (const d of decs) {
      const mine = entries.filter((e) => baseAccountCode(e.accountCode) === d.base && pctOf(id, e.suffix) > 0);
      let explained = 0;
      for (const e of mine.sort((a, b) => a.date.localeCompare(b.date))) {
        const pct = pctOf(id, e.suffix);
        const share = round2(e.amount * pct);
        explained = round2(explained + share);
        out.push({ date: e.date, account: e.accountCode, accountName: e.accountName, description: e.description || e.accountName, ref: e.ref, gross: e.amount, pct, share, note: priorWhy(e) ?? undefined, alert: !!e.duplicate });
      }
      const rest = round2(d.thisMonth - explained);
      if (Math.abs(rest) >= 0.01) {
        out.push({ date: "", account: `${d.base}-8501`, accountName: d.name, gross: null, pct: null, share: rest,
          description: Math.abs(rest) < 1 ? "Rounding" : mine.length ? "Other change since billed (not matched to a single entry)" : `${d.name} — allocated, no single GL entry` });
      }
      if (d.prior) out.push({ date: "", account: `${d.base}-8501`, accountName: d.name, gross: null, pct: null, share: d.prior, description: "Carried forward from prior months" });
    }
    return out;
  };

  const sectionOf = (id: string, b: ComputedAllocation, title: string, entries: TxRow[]): InvoiceSection | null => {
    const billed = (b.decByProp.get(id) ?? []).filter((d) => d.billed);
    if (!billed.length) return null;
    const lineItems: AllocLineItem[] = [];
    const carriedForward: Record<string, { amount: number; accountName: string }> = {};
    for (const a of billed) {
      for (const r of a.rows) lineItems.push({ accountCode: r.accountCode, accountName: r.accountName, accountSuffix: r.accountSuffix, grossAmount: r.grossAmount, allocPct: r.allocPct, allocAmount: r.allocAmount });
      if (a.prior > 0) carriedForward[a.base] = { amount: a.prior, accountName: a.name };
    }
    return { title, lineItems, carriedForward, backup: backupFor(id, billed, entries) };
  };

  const plans: PropertyInvoicePlan[] = [];
  for (const id of [...props].sort()) {
    const sections: InvoiceSection[] = [];
    let total = 0;
    for (const m of fresh) {
      const sec = sectionOf(id, m, `${monthLabel(m.statementMonth)} charges`, txRows.filter((r) => r.status === "this-month" && r.month === m.statementMonth));
      if (sec) { sections.push(sec); total += (m.decByProp.get(id) ?? []).filter((d) => d.billed).reduce((t, d) => t + d.accrued, 0); }
    }
    if (late) {
      const sec = sectionOf(id, late, lateTitle, txRows.filter((r) => r.status !== "this-month"));
      if (sec) { sections.push(sec); total += (late.decByProp.get(id) ?? []).filter((d) => d.billed).reduce((t, d) => t + d.accrued, 0); }
    }
    const grandTotal = round2(total);
    if (!sections.length || grandTotal <= 0) continue;
    const lastFresh = fresh.filter((m) => (m.decByProp.get(id) ?? []).some((d) => d.billed)).pop();
    const head = lastFresh ?? late!;
    plans.push({ id, sections, grandTotal, head, trueUpOnly: !lastFresh });
  }
  return plans;
}

async function buildPropertyInvoices(res: MonthsResult, txRows: TxRow[], prefix = ""): Promise<(AvidInvoicePdf & { zipPath: string })[]> {
  const out: (AvidInvoicePdf & { zipPath: string })[] = [];
  for (const { id, sections, grandTotal, head, trueUpOnly } of propertyInvoicePlans(res, txRows)) {
    const statementMonth = head.statementMonth;
    try {
      const pdf = buildAllocInvoicePdf({
        propertyId: id, propertyName: propName(id),
        periodText: [trueUpOnly ? null : monthLabel(statementMonth), sections.some((x) => x.title.startsWith("New")) ? "New / Reclassed" : null].filter(Boolean).join(" + "),
        periodEndDate: head.gl.periodEndDate, statementMonth,
        invoiceDate: head.gl.periodEndDate || new Date().toISOString().slice(0, 10),
        invoiceId: makeAllocInvoiceId(id, statementMonth, trueUpOnly),
        lineItems: [], sections, grandTotal,
      });
      const fileName = `${statementMonth}${trueUpOnly ? " - SUPPLEMENTAL" : ""} - ${id} - ${propName(id)}.pdf`;
      out.push({ propertyLabel: `${id} — ${propName(id)}`, fileName, pdf: Buffer.from(await pdf.arrayBuffer()), zipPath: `${prefix}${fileName}` });
    } catch (e) { console.error(`[allocated] invoice for ${id} not built`, e); }
  }
  return out;
}

/** AP's register: one row per property invoice, numbered as the invoice is. */
function propertyRegisterRows(res: MonthsResult): RegisterRow[] {
  const out: RegisterRow[] = [];
  const ids = new Set<string>();
  for (const b of [...res.months, ...(res.catchup ? [res.catchup] : [])]) for (const id of b.decByProp.keys()) ids.add(id);
  for (const id of [...ids].sort()) {
    let amount = 0;
    let lastFresh: ComputedAllocation | undefined;
    for (const m of res.months) {
      const billed = (m.decByProp.get(id) ?? []).filter((d) => d.billed);
      if (billed.length) { amount += billed.reduce((t, d) => t + d.accrued, 0); lastFresh = m; }
    }
    if (res.catchup) amount += (res.catchup.decByProp.get(id) ?? []).filter((d) => d.billed).reduce((t, d) => t + d.accrued, 0);
    amount = round2(amount);
    if (amount <= 0) continue;
    const head = lastFresh ?? res.catchup!;
    out.push({ invoiceNumber: makeAllocInvoiceId(id, head.statementMonth, !lastFresh), code: id, name: propName(id), amount });
  }
  return out;
}

/** The Transactions workbook for a staged or SENT allocated period. A staged
 *  one is exactly what its send would bill. A sent one is rebuilt from its
 *  stashed GL: its new month(s) whole, and every entry dated in the months
 *  its late charges covered (read off the send's label), flagged. */
export async function transactionsWorkbook(period: string): Promise<{ buffer: Buffer; fileName: string } | { error: string }> {
  const r = await transactionsFor(period);
  if ("error" in r) return r;
  const blob = buildTransactionsXlsx(r.rows);
  return { buffer: Buffer.from(await blob.arrayBuffer()), fileName: `${period} - Allocated Transactions.xlsx` };
}

/** The charges a staged or sent allocated period allocates (see `transactionsWorkbook`). */
export async function transactionsFor(period: string): Promise<{ rows: TxRow[] } | { error: string }> {
  const pending = await getPendingSend("allocated", period);
  const gl = await loadSendGl(period, pending);
  if (!gl) return { error: "not-prepared" };
  let rows: TxRow[];
  if (!pending?.sentAt) {
    const res = computeMonths(gl, await getAllocLedger());
    if ("error" in res) return { error: res.error };
    rows = await sendTransactionRows(gl, res);
  } else {
    // A send already made: its late charges are exactly the entries the
    // newest 2000 import added to (or took out of) the months it trued up,
    // against every earlier 2000 import (`newEntries.ts`) — never every entry
    // dated in those months (that listed $261K of long-billed charges, 12/3/26).
    const parts = splitIntoMonths(gl);
    const fresh = [...(pending.billedMonths ?? [])].sort();
    const lateText = (pending.billedLabel ?? "").match(/late charges \(([^)]*)\)/i)?.[1] ?? "";
    const lateShort = new Set(lateText.split(/,\s*/).map((x) => x.trim().split(" ")[0]).filter(Boolean));
    const year = Number((fresh[fresh.length - 1] ?? "").slice(0, 4)) || Number((pending.billedLabel ?? "").match(/(20\d\d)/)?.[1]) || new Date().getFullYear();
    const lateNums = [...Array(12)].map((_, i) => i + 1).filter((m) => lateShort.has(shortMonth(`${year}-${String(m).padStart(2, "0")}`)));
    rows = parts.filter((p) => fresh.includes(p.statementMonth)).flatMap((p) =>
      transactionRows({ fresh: [{ month: p.statementMonth, transactions: p.transactions.map(toSnap) }], late: [], snapshots: {} }));
    if (lateNums.length) {
      const diff = await loadNewEntries(year, Math.min(...lateNums), Math.max(...lateNums), pending.sentAt);
      if (!("error" in diff)) {
        for (const c of diff.changes) {
          if (!lateNums.includes(c.month)) continue;
          const ym = `${year}-${String(c.month).padStart(2, "0")}`;
          rows.unshift(diffRow(c, ym));
        }
        rows.sort((a, b) => (a.status === "this-month" ? 1 : 0) - (b.status === "this-month" ? 1 : 0) || a.month.localeCompare(b.month) || a.accountCode.localeCompare(b.accountCode));
      }
    }
    rows = flagRepeats(rows, allocatedLedger(gl));
  }
  return { rows };
}

/** One property's backup for a send (`buildAllocBackupPdf`): every entry the
 *  send allocated × the property's %, the send's own month(s) first, then the
 *  new / reclassed charges, against what its invoices billed. */
export async function propertyBackupPdf(period: string, id: string): Promise<{ buffer: Buffer; fileName: string } | { error: string }> {
  const pending = await getPendingSend("allocated", period);
  const r = await transactionsFor(period);
  if ("error" in r) return r;
  const pctOf = (suffix: string) => (ALLOC_PCT[id] as Record<string, number> | undefined)?.[suffix] ?? 0;
  const lines = (rows: TxRow[]): InvoiceBackupLine[] => rows
    .filter((e) => pctOf(e.suffix) > 0)
    .sort((a, b) => a.accountCode.localeCompare(b.accountCode) || a.date.localeCompare(b.date))
    .map((e) => ({ date: e.date, account: e.accountCode, accountName: e.accountName, description: e.description || e.accountName, ref: e.ref, gross: e.amount, pct: pctOf(e.suffix), share: round2(e.amount * pctOf(e.suffix)), note: priorWhy(e) ?? undefined, alert: !!e.duplicate }));
  const fresh = [...new Set(r.rows.filter((x) => x.status === "this-month").map((x) => x.month))].sort();
  const lateMonths = [...new Set(r.rows.filter((x) => x.status !== "this-month").map((x) => x.month))].sort();
  const sections = [
    ...fresh.map((m) => ({ title: `${monthLabel(m)} charges`, backup: lines(r.rows.filter((x) => x.status === "this-month" && x.month === m)) })),
    { title: `New / reclassed charges — ${lateMonths.map(shortMonth).join(", ")}${lateMonths.length ? " " + lateMonths[lateMonths.length - 1].slice(0, 4) : ""}`, backup: lines(r.rows.filter((x) => x.status !== "this-month")) },
  ].filter((s) => s.backup.length);
  if (!sections.length) return { error: "No allocated entries for that property on this send." };
  const billed = pending?.summary?.byProperty?.find((b) => b.code === id)?.amount ?? null;
  const label = (pending?.billedLabel ?? pending?.label ?? period).replace(/late charges/i, "New / Reclassed");
  const sentDate = pending?.sentAt ? new Date(pending.sentAt).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" }) : "not yet";
  const pdf = buildAllocBackupPdf({ propertyId: id, propertyName: propName(id), sendLabel: label, sentDate, sections, billed });
  return { buffer: Buffer.from(await pdf.arrayBuffer()), fileName: `${period} - ${id} - ${propName(id)} - Backup.pdf` };
}

async function saveSendSnapshots(gl: GLParseResult, res: MonthsResult, period: string): Promise<void> {
  const parts = new Map(splitIntoMonths(gl).map((p) => [p.statementMonth, p]));
  const months = [...res.months.map((m) => m.statementMonth), ...Object.keys(res.lateBases ?? {})];
  const savedAt = new Date().toISOString();
  for (const m of new Set(months)) {
    const part = parts.get(m);
    if (!part) continue;
    await saveBilledSnapshot({ month: m, savedAt, period, tx: part.transactions.map(toSnap) });
  }
}

/** Serialize a GLParseResult (its accountTotals Map → entries) for stashing a
 *  non-Excel source (a posting-report-derived GL) in the pending send. */
export function serializeGl(gl: GLParseResult): string {
  return JSON.stringify({ ...gl, accountTotals: [...gl.accountTotals.entries()] });
}
export function deserializeGl(json: string): GLParseResult {
  const o = JSON.parse(json);
  return { ...o, accountTotals: new Map(o.accountTotals) };
}

/** A content-stable key for a catch-up-only send (its month(s) are all already
 *  finalized, so it can't ride a normal period key). Derived from the deltas, so
 *  re-preparing the same file overwrites the same pending send; once sent, the
 *  recognized ledger updates and a re-import yields no catch-up. */
function catchupKeyFor(c: ComputedAllocation): string {
  const sig = [...c.decByProp.entries()]
    .flatMap(([pid, decs]) => decs.map((d) => `${pid}|${d.base}|${d.thisMonth}`))
    .sort()
    .join(";");
  const h = createHash("sha1").update(`${sig}|${(c.sourceMonths ?? []).join(",")}`).digest("hex").slice(0, 10);
  return `catchup-${h}`;
}

export type PrepareResult = {
  ok: boolean;
  reason?: string;
  statementMonth?: string;
  periodText?: string;
  total?: number;
  byProperty?: { code: string; name: string; amount: number }[];
  invoiceCount?: number;
  /** How many calendar months this run covers (1 for a normal monthly GL). */
  monthCount?: number;
  /** Staged for review — awaiting a "Send to AvidXchange" click. */
  staged?: boolean;
  /** This period was already sent to Avid (idempotent). */
  alreadySent?: boolean;
  /** Set on a GL import: sent to Avid automatically, or why it was held. */
  autoSent?: boolean;
  autoHeld?: string;
};

/**
 * Prepare a 2000 G&A GL (single month or a multi-month range): compute the
 * allocation + per-building summary and stash the GL for the send. Does NOT
 * finalize carryover and does NOT email. Never throws.
 */
/** Stage a computed allocation for review. `stash` carries the source to
 *  recompute at send time — an Excel `fileBase64` (a GL upload) or a serialized
 *  `glJson` (a posting-report-derived GL). Shared by both prepare entry points. */
async function prepareStaged(gl0: GLParseResult, stash: { fileBase64?: string; glJson?: string }, by?: string | null): Promise<PrepareResult> {
  // The Shared Leasing & Maintenance Office rides in with the 2000 accounts.
  const gl = await withSharedOfficeLoaded(gl0);
  const ledger = await getAllocLedger();
  const res = computeMonths(gl, ledger);
  if ("error" in res) return { ok: false, reason: res.error };

  const glPeriod = gl.statementMonth; // "YYYY-MM" or "YYYY-MM_to_YYYY-MM"
  if (!glPeriod) return { ok: false, reason: "no-statement-month" };

  // Nothing new at all (no fresh months, no late-charge deltas) → done.
  if (res.months.length === 0 && !res.catchup) {
    return { ok: false, reason: "already-finalized", statementMonth: glPeriod, alreadySent: true };
  }

  // Fresh months → the normal period key (catch-up rides along). Catch-up ONLY
  // (every month already finalized) → a content-stable key so it doesn't collide
  // with the already-sent month.
  const period = res.months.length > 0 ? glPeriod : catchupKeyFor(res.catchup!);
  const billed = billedOf(res);
  const label = billed.billedLabel || (res.months.length > 0 ? (gl.periodText || glPeriod) : (res.catchup!.gl.periodText || period));

  const existing = await getPendingSend("allocated", period);
  if (existing?.sentAt) return { ok: false, reason: "already-sent", statementMonth: period, alreadySent: true };

  await savePendingSend({
    source: "allocated",
    period,
    label,
    summary: { byProperty: res.byProperty, total: res.total, invoiceCount: res.invoiceCount, tieOut: reconcileAllocation(gl) },
    ...billed,
    ...stash,
    preparedAt: new Date().toISOString(),
    preparedBy: by ?? null,
  });

  return {
    ok: true, staged: true,
    statementMonth: period, periodText: label,
    total: res.total, byProperty: res.byProperty, invoiceCount: res.invoiceCount,
    monthCount: res.months.length + (res.catchup ? 1 : 0),
  };
}

export async function prepareAllocation(buf: ArrayBuffer | Buffer, by?: string | null): Promise<PrepareResult> {
  try {
    const gl = parseGLExcel(buf instanceof ArrayBuffer ? buf : buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const buffer = buf instanceof ArrayBuffer ? Buffer.from(buf) : buf;
    return await prepareStaged(gl, { fileBase64: buffer.toString("base64") }, by);
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "prepare failed" };
  }
}

/** Stage allocation from a posting-report-derived GL (no Excel file). */
export async function prepareAllocationFromGl(gl: GLParseResult, by?: string | null): Promise<PrepareResult> {
  try {
    return await prepareStaged(gl, { glJson: serializeGl(gl) }, by);
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "prepare failed" };
  }
}

export type SendResult = {
  ok: boolean;
  reason?: string;
  statementMonth?: string;
  periodText?: string;
  total?: number;
  byProperty?: { code: string; name: string; amount: number }[];
  finalized?: boolean;
  emailed?: boolean;
  invoiceCount?: number;
  monthCount?: number;
  sentAt?: string;
};

/** The GL a send recomputes from: a posting report's serialized GL, else the
 *  2000 G&A GL currently imported on Operating Statements (when it is this
 *  period's), else the staged Excel snapshot. Shared by the send and its
 *  preview, so the confirm shows exactly what the send will compute. */
export async function loadSendGl(period: string, pending: Awaited<ReturnType<typeof getPendingSend>>): Promise<GLParseResult | null> {
  let gl: GLParseResult | null = null;
  if (pending?.glJson) {
    try { gl = deserializeGl(pending.glJson); } catch { /* fall through */ }
  }
  if (gl) return withSharedOfficeLoaded(gl);
  let buf: Buffer | null = null;
  try {
    const stash = await getPendingGl();
    if (stash?.fileBase64) {
      const sbuf = Buffer.from(stash.fileBase64, "base64");
      const sgl = parseGLExcel(sbuf.buffer.slice(sbuf.byteOffset, sbuf.byteOffset + sbuf.byteLength));
      if (sgl.statementMonth === period) buf = sbuf;
    }
  } catch { /* fall back to the staged snapshot */ }
  if (!buf && pending?.fileBase64) buf = Buffer.from(pending.fileBase64, "base64");
  if (!buf) return null;
  return withSharedOfficeLoaded(parseGLExcel(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)));
}

export type SendPreview = {
  period: string;
  /** What the send would bill, by building — the same computation as the send. */
  byProperty: { code: string; name: string; amount: number }[];
  total: number;
  invoiceCount: number;
  /** The statement months it covers (plus "catch-up" for late charges). */
  months: { statementMonth: string; label: string; total: number; supplemental?: boolean }[];
  /** Nothing new to bill — every month already finalized. */
  nothingToSend: boolean;
  /** What it bills, as it reads — "July 2026 + late charges (Jun)". */
  label: string;
  /** Every prior-period entry the true-up bills, totalled by month + account
   *  (`transactions.ts`) — named on the confirm before anyone sends. */
  prior: { month: string; accountCode: string; accountName: string; amount: number; count: number }[];
  /** Entries whose ref + amount + account also sit in the GL on another date —
   *  possibly billed twice. Named on the confirm. */
  duplicates: { date: string; accountCode: string; description: string; ref: string; amount: number; note: string }[];
  /** The send's own month(s) with almost no entries of their own — probably
   *  not posted yet. */
  thin: { month: string; entries: number }[];
  /** Invoices far above their building's usual, and a send far bigger than
   *  usual (`outliers.ts`) — named on the confirm; they hold the auto-send. */
  outliers: SendOutliers;
};

/** Dry run of `sendAllocation`: no mail, no ledger write, no send record. The
 *  one write: a staged send with nothing left to bill is marked finalized. */
export async function previewAllocationSend(period: string): Promise<SendPreview | { error: string }> {
  const pending = await getPendingSend("allocated", period);
  if (pending?.sentAt) return { error: "already-sent" };
  const gl = await loadSendGl(period, pending);
  if (!gl) return { error: "not-prepared" };
  const ledger = await getAllocLedger();
  const res = computeMonths(gl, ledger);
  if ("error" in res) return { error: res.error };
  const batches = [...res.months, ...(res.catchup ? [res.catchup] : [])];
  const outliers = await outliersFor(period, res, ledger);
  const nothingToSend = res.months.length === 0 && !res.catchup;
  const txRows = nothingToSend ? [] : await sendTransactionRows(gl, res);
  const prior = res.catchup ? priorPeriodSummary(txRows) : [];
  const duplicates = txRows.filter((r) => r.duplicate).map((r) => ({ date: r.date, accountCode: r.accountCode, description: r.description, ref: r.ref, amount: r.amount, note: r.duplicate! }));
  const thin = thinMonths(txRows);
  // Nothing left to bill means the staged send is closed — record it as
  // FINALIZED (never sent) so the history stops offering a Send for it.
  if (nothingToSend && pending && !pending.finalizedAt) {
    try { await markPendingFinalized("allocated", period); } catch { /* best-effort */ }
  }
  return {
    period,
    byProperty: res.byProperty.filter((b) => Math.abs(b.amount) > 0.005).sort((a, b) => b.amount - a.amount),
    total: res.total,
    invoiceCount: res.invoiceCount,
    months: batches.map((m) => ({ statementMonth: m.statementMonth, label: m.supplemental ? `Late charges (${[...new Set(m.sourceMonths ?? [])].sort().map(shortMonth).join(", ")})` : monthLabel(m.statementMonth), total: m.total, supplemental: !!m.supplemental })),
    nothingToSend,
    prior,
    duplicates,
    thin,
    outliers,
    label: billedOf(res).billedLabel,
  };
}

/**
 * Send a prepared allocation to AvidXchange. Reloads the staged pending send,
 * recomputes every month from the stashed GL against the CURRENT ledger, builds
 * the invoice PDFs, records each month's run, finalizes each month (chaining
 * carryover), and emails AP (Avid) cc the controller + Drew with a per-building
 * summary + TOTAL in the body. Marks the pending send sent.
 */
export async function sendAllocation(period: string, by?: string | null): Promise<SendResult> {
  try {
    const pending = await getPendingSend("allocated", period);
    if (pending?.sentAt) {
      return { ok: false, reason: "already-sent", statementMonth: period, sentAt: pending.sentAt, ...pendingBack(pending) };
    }

    const gl = await loadSendGl(period, pending);
    if (!gl) return { ok: false, reason: "not-prepared" };

    let ledger = await getAllocLedger();
    const res = computeMonths(gl, ledger);
    if ("error" in res) return { ok: false, reason: res.error };

    if (res.months.length === 0 && !res.catchup) {
      // Every month finalized out-of-band since prepare, nothing new. That is
      // NOT a send — record it as finalized so the history can't claim an
      // email went to AvidXchange that never did.
      await markPendingFinalized("allocated", period);
      return { ok: false, reason: "already-finalized", statementMonth: period, ...pendingBack(pending) };
    }

    // Fresh months + the supplemental catch-up (late charges to already-finalized
    // months) send together.
    const batches = [...res.months, ...(res.catchup ? [res.catchup] : [])];
    const txRows = await sendTransactionRows(gl, res);
    const multi = batches.length > 1;
    const nowISO = () => new Date().toISOString();
    // Build the invoice PDFs (no side effects yet — carryover is finalized only
    // AFTER a successful delivery, so a partial email failure can be retried).
    const invoices = await buildPropertyInvoices(res, txRows);
    const pdfCount = invoices.length;

    // Send each invoice PDF to Avid on its OWN email (no zip), and one summary to
    // the team. Retry-safe (per-invoice dedup): a retry re-sends only stragglers.
    let emailed = false;
    let delivered = false;
    let mailConfigured = true;
    try {
      const now = new Date();
      await markTaskComplete(now.getFullYear(), now.getMonth(), "m-alloc-exp", { at: now.toISOString(), source: "allocated" });
      if (pdfCount === 0) {
        // Every change held under the hold — NOTHING goes to AvidXchange. The
        // holds still commit to the ledger below, but this is not a send: no
        // email, and it is recorded as finalized, never "sent" (a $0 "Late
        // charges (Oct 2026) has been sent" headlined the page, 12/3/26).
        delivered = true;
      } else if (await reportAlreadySent("allocated", period)) {
        delivered = true; // already fully sent on a prior run
        // The register keeps its own record — sent now only if it never went.
        await sendApRegister({ source: "allocated", label: "Allocated Expenses", vendorCode: ALLOC_VENDOR_CODE, period, periodLabel: billedOf(res).billedLabel || period, rows: propertyRegisterRows(res), held: heldRowsFor(batches), by }).catch(() => {});
      } else {
        // Zip of all invoice PDFs — for the team's records only (never to Avid).
        let archiveZip: Buffer | null = null;
        try {
          const zip = new JSZip();
          for (const inv of invoices) zip.file(inv.zipPath, inv.pdf);
          archiveZip = pdfCount > 0 ? await zip.generateAsync({ type: "nodebuffer" }) : null;
        } catch { /* archive is best-effort */ }
        const allRows = batches.flatMap((m) => m.rows);
        const accountCodes = [...new Set(allRows.map((r) => r.accountCode))].sort();
        const summaryBlob = buildAllocExportXlsx({
          periodText: gl.periodText || period, rows: allRows,
          propertyOrder: res.byProperty.map((b) => ({ id: b.code, name: b.name })),
          accountCodes,
          transactions: txRows,
        });
        const summaryXlsx = Buffer.from(await summaryBlob.arrayBuffer());
        const result = await deliverInvoicesToAvid({
          source: "allocated",
          label: "Allocated Expenses",
          vendorCode: ALLOC_VENDOR_CODE,
          period,
          periodLabel: billedOf(res).billedLabel || undefined,
          invoices,
          byProperty: res.byProperty,
          total: res.total,
          teamCc: [REPORT_CC_DREW, REPORT_CC_HARRY],
          references: [{ name: `${period} - Allocated Expenses.xlsx`, content: summaryXlsx, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }],
          archiveZip,
          by,
        });
        emailed = result.emailed;
        mailConfigured = result.mailConfigured;
        delivered = result.allDelivered;
        if (result.allDelivered) {
          await markReportSent("allocated", period, AVID_TO);
          // AP's register — every invoice # and amount, to match against Avid.
          await sendApRegister({ source: "allocated", label: "Allocated Expenses", vendorCode: ALLOC_VENDOR_CODE, period, periodLabel: billedOf(res).billedLabel || period, rows: propertyRegisterRows(res), held: heldRowsFor(batches), by });
        }
      }
    } catch { /* best-effort */ }

    // Commit — record the run(s) + finalize carryover + mark sent — ONLY once
    // everything's delivered. A partial send, OR mail not being configured,
    // leaves the month OPEN so the invoice can actually reach Avid on a retry.
    // (Committing when nothing was emailed would advance the carryover baseline
    // and silently suppress re-billing on the next import — a lost invoice. This
    // matches every other Avid send path, which no-ops on mail-not-configured.)
    const commit = delivered;
    let finalized = false;
    // The ledger is committed under ONE lock for every period, re-read inside
    // it: two sends for different months (the cron and an import, or a 2010
    // re-run) each saved their stale copy, and the last one dropped the
    // other's finalize (bug audit 11/2026).
    let ledgerToken: string | null = null;
    if (commit) {
      for (let i = 0; i < 12 && !ledgerToken; i++) {
        ledgerToken = await takeLock("alloc-ledger-commit", 5 * 60_000);
        if (!ledgerToken) await new Promise((r) => setTimeout(r, 5_000));
      }
    }
    let committed = false;
    if (commit && ledgerToken) try {
      let led = await getAllocLedger();
      // Fresh months: record the run + finalize carryover (chaining holds).
      for (const m of res.months) {
        try {
          await recordAllocationRun({
            periodText: m.gl.periodText, periodEndDate: m.gl.periodEndDate, statementMonth: m.statementMonth,
            ranAt: nowISO(), ranBy: by ?? "Sent to Avid", byProperty: m.byProperty, total: m.total,
          });
        } catch { /* best-effort */ }
        try { led = finalizeMonth(led, m.statementMonth, m.expenses, nowISO()).ledger; finalized = true; } catch { /* best-effort */ }
      }
      // Supplemental catch-up: record it + apply its held effect (no re-commit of
      // the source month).
      if (res.catchup) {
        try {
          await recordAllocationRun({
            periodText: res.catchup.gl.periodText, periodEndDate: res.catchup.gl.periodEndDate, statementMonth: res.catchup.statementMonth,
            ranAt: nowISO(), ranBy: by ? `${by} (catch-up)` : "Sent to Avid (catch-up)", byProperty: res.catchup.byProperty, total: res.catchup.total,
          });
        } catch { /* best-effort */ }
        try { led = applyCatchupToLedger(led, res.catchup.expenses, res.catchup.statementMonth, nowISO()).ledger; finalized = true; } catch { /* best-effort */ }
      }
      // What each month billed, entry by entry, so the next true-up names the
      // exact entries new to it (`transactions.ts`).
      try { await saveSendSnapshots(gl, res, period); } catch (e) { console.error(`[allocated] ${period}: billed-entry snapshot not saved`, e); }
      // Persist the recognized baselines for EVERY month this GL touched (fresh,
      // legacy-backfilled, and catch-up), so a later re-import bills only new deltas.
      try { led = applyRecognized(led, res.recognizedUpdates, nowISO()); } catch { /* best-effort */ }
      // A ledger that did not save is NOT committed: the month stays open and
      // is NOT marked sent, so the retry (Avid's per-invoice ledger keeps it
      // from mailing anything twice) commits it — marking it sent here let the
      // next import bill it again as a fresh month.
      for (let i = 0; i < 3 && !committed; i++) {
        try { await saveAllocLedger(led); committed = true; } catch (e) { if (i === 2) console.error(`[allocated] ${period}: the ledger did not save — month left open`, e); }
      }
      if (!committed) throw new Error("ledger not saved");
      try {
        if (pdfCount === 0) await markPendingFinalized("allocated", period);
        else await markPendingSent("allocated", period, by, billedOf(res));
      } catch { /* best-effort */ }
      // Keep the PDFs exactly as sent — a finalized month can't be regenerated.
      try {
        await saveInvoiceArchive({
          period, sentAt: new Date().toISOString(), sentBy: by ?? null,
          invoices: invoices.map((i) => ({ fileName: i.zipPath || i.fileName, propertyLabel: i.propertyLabel, pdfBase64: i.pdf.toString("base64") })),
        });
      } catch { /* best-effort */ }
    } catch (e) {
      console.error(`[allocated] ${period}: not committed`, e);
    } finally {
      if (ledgerToken) await releaseLock("alloc-ledger-commit", ledgerToken);
    }

    const sentAt = new Date().toISOString();
    if (commit && !committed) {
      return {
        ok: false, reason: "ledger-not-committed",
        statementMonth: period, periodText: gl.periodText,
        total: res.total, byProperty: res.byProperty, emailed,
        invoiceCount: pdfCount, monthCount: batches.length,
      };
    }
    if (!commit) {
      return {
        ok: false, reason: mailConfigured ? "partial-send" : "mail-not-configured",
        statementMonth: period, periodText: gl.periodText,
        total: res.total, byProperty: res.byProperty, emailed,
        invoiceCount: pdfCount, monthCount: batches.length,
      };
    }
    return {
      ok: true, statementMonth: period, periodText: gl.periodText,
      total: res.total, byProperty: res.byProperty, finalized, emailed,
      invoiceCount: pdfCount, monthCount: batches.length, sentAt,
    };
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : "send failed" };
  }
}

function pendingBack(p: { summary: { byProperty: { code: string; name: string; amount: number }[]; total: number; invoiceCount: number } }) {
  return { total: p.summary.total, byProperty: p.summary.byProperty, invoiceCount: p.summary.invoiceCount };
}


// ─── AUTOMATIC SEND (owner: "when the 2000 GL is imported the allocated
// expense invoicer can automatically send to avidxchange without review … to
// save the step and ensure it got sent") ──────────────────────────────────────
//
// The review gate above stays for the cases a person should look at; the
// ordinary month goes out on its own:
//   • only a send staged from a FULL 2000 G&A GL upload (`fileBase64`) — one
//     staged from a mid-month posting report (`glJson`) is an interim figure
//     and waits for review;
//   • only when the allocation TIES to the GL (`summary.tieOut.ties`) — a split
//     that does not add back to the source is held, never sent;
//   • never twice (`sendAllocation` refuses a sent period; carryover is
//     idempotent per month).
// Import-time runs it for the period just staged; the daily cron
// (`/api/cron/allocated-send`) retries anything still staged, oldest first, so
// a send that failed (mail down, a timeout) is finished the next morning.

export type AutoSendResult = { period: string; sent: boolean; held?: string; result?: SendResult };

/** How this send compares with what each building is usually billed
 *  (`outliers.ts`) — the sends already made are the record of normal. */
async function outliersFor(
  period: string,
  res: { byProperty: { code: string; name: string; amount: number }[]; months: { statementMonth: string }[] },
  ledger: { billAllOnNextSend?: boolean },
): Promise<SendOutliers> {
  const history = (await listPendingSends().catch(() => []))
    .filter((p) => p.source === "allocated" && p.sentAt && p.period !== period && p.summary?.byProperty?.length)
    .map((p) => ({ period: p.period, sentAt: p.sentAt as string, byProperty: p.summary.byProperty ?? [] }));
  const december = !!ledger.billAllOnNextSend || res.months.some((m) => isYearEndMonth(m.statementMonth));
  return sendOutliers(res.byProperty, history, { december });
}

export async function autoSendAllocation(period: string, by?: string | null): Promise<AutoSendResult> {
  const pending = await getPendingSend("allocated", period);
  if (!pending) return { period, sent: false, held: "nothing staged" };
  if (pending.sentAt) return { period, sent: false, held: "already sent" };
  if (pending.finalizedAt) return { period, sent: false, held: "already finalized" };
  if (!pending.fileBase64) return { period, sent: false, held: "staged from a posting report — review and send" };
  if (pending.summary?.tieOut && pending.summary.tieOut.ties === false) {
    return { period, sent: false, held: "allocation doesn't tie to the GL — review and send" };
  }
  // A send is ONE new month (plus late charges). More than one fresh month is
  // not the routine import — hold it for a person (owner, 10/19/26).
  {
    const gl = await loadSendGl(period, pending);
    const ledger = await getAllocLedger();
    const c = gl ? computeMonths(gl, ledger) : null;
    if (c && !("error" in c) && c.months.length > 1) {
      return { period, sent: false, held: `bills ${c.months.length} new months (${c.months.map((m) => m.statementMonth).join(", ")}) — review and send` };
    }
    // PRIOR-PERIOD CHARGES ARE NEVER SENT ON THEIR OWN (owner, 12/3/26: a YTD
    // re-import after reclasses auto-billed $49K of May–Oct "late charges").
    // A send carrying any is held; the confirm and the Transactions tab name
    // every prior-period entry before a person sends it.
    if (gl && c && !("error" in c) && (c.months.length || c.catchup)) {
      const rows = await sendTransactionRows(gl, c);
      const dup = rows.filter((r) => r.duplicate);
      if (dup.length) return { period, sent: false, held: `${dup.length} ${dup.length === 1 ? "entry is" : "entries are"} also in the GL on another date (same ref and amount) — possibly billed twice; review and send` };
      const thin = thinMonths(rows);
      if (thin.length) return { period, sent: false, held: `${thin.map((t) => monthLabel(t.month)).join(", ")} has only ${thin.map((t) => t.entries).join(", ")} 2000 ${thin.length === 1 && thin[0].entries === 1 ? "entry" : "entries"} of its own — probably not posted yet; review and send` };
    }
    if (c && !("error" in c) && c.catchup) {
      const months = [...new Set(c.catchup.sourceMonths ?? [])].sort().map(shortMonth).join(", ");
      return { period, sent: false, held: `includes $${Math.round(c.catchup.total).toLocaleString()} of prior-period charges (${months}) — review and send` };
    }
    // AN INVOICE WAY OFF ITS BUILDING'S NORMAL (owner, 12/3/26: "flag specific
    // ones that look way way way off") — whatever the cause.
    if (c && !("error" in c)) {
      const off = outlierSummary(await outliersFor(period, c, ledger));
      if (off) return { period, sent: false, held: `${off} — review and send` };
    }
  }
  const result = await sendAllocation(period, by ? `${by} (auto)` : "Auto-sent on GL import");
  return { period, sent: !!result.ok && !!result.emailed, result };
}

/** Every allocated send still staged, oldest first (carryover chains month to month). */
export async function autoSendStagedAllocations(by?: string | null): Promise<AutoSendResult[]> {
  const staged = (await listPendingSends())
    .filter((p) => p.source === "allocated" && !p.sentAt && !p.finalizedAt)
    .sort((a, b) => a.period.localeCompare(b.period));
  const out: AutoSendResult[] = [];
  for (const p of staged) out.push(await autoSendAllocation(p.period, by));
  return out;
}

// ── Rebuilding a month sent before the archive (owner: "something better than
// nothing") ──────────────────────────────────────────────────────────────────
// A sent month's PDFs can't be regenerated from the live ledger (sending
// consumed its held balances). But December bills every held balance, so each
// year starts from an EMPTY carryover — replaying the full-year GL from
// January, month by month through the same allocation and $100 hold rule,
// rebuilds what each month billed. It is a reconstruction, not the original:
//   • a charge posted late now sits in its own month, where the original
//     billed it later as a catch-up;
//   • the original invoice numbers were random and cannot be recovered;
//   • anything done by hand in the old flow is not reproduced.
// So the PDFs are stamped, the archive is flagged `reconstructed`, and every
// building is checked against the figure the original run recorded.

/** Replay a year's months, Jan → `month`, from an EMPTY carryover — the same
 *  per-month compute and finalize a send runs — and return `month`'s
 *  allocation. Pure (pinned by reconstruct.test.ts). */
export function replayThrough(parts: GLParseResult[], month: string): ComputedAllocation | { error: string } {
  let ledger = emptyLedger();
  let target: ComputedAllocation | null = null;
  for (const part of [...parts].sort((a, b) => a.statementMonth.localeCompare(b.statementMonth))) {
    if (part.statementMonth > month) break;
    const c = computeOneMonth(part, ledger);
    if ("error" in c) return { error: c.error };
    ledger = finalizeMonth(ledger, part.statementMonth, c.expenses, "replay").ledger;
    if (part.statementMonth === month) target = c;
  }
  return target ?? { error: `No ${month} activity to rebuild from.` };
}

/** The hold threshold as a what-if: replay a year's months from an EMPTY
 *  carryover at each threshold and count the invoices each month would send.
 *  Pure — nothing sent, nothing saved (owner: "would $250 cut a big chunk of
 *  invoices?"; each invoice costs a fee at AvidXchange). */
export type ThresholdWhatIf = {
  thresholds: number[];
  months: { month: string; invoices: number[]; billed: number[] }[];
  totals: { invoices: number[]; billed: number[]; heldAtEnd: number[] };
};

export function thresholdWhatIf(parts: GLParseResult[], thresholds: number[]): ThresholdWhatIf | { error: string } {
  const sorted = [...parts].sort((a, b) => a.statementMonth.localeCompare(b.statementMonth));
  const months = sorted.map((p) => ({ month: p.statementMonth, invoices: [] as number[], billed: [] as number[] }));
  const heldAtEnd: number[] = [];
  for (const t of thresholds) {
    let ledger = emptyLedger();
    for (let i = 0; i < sorted.length; i++) {
      const c = computeOneMonth(sorted[i], ledger, t);
      if ("error" in c) return { error: c.error };
      let n = 0, dollars = 0;
      for (const decs of c.decByProp.values()) {
        const amt = round2(decs.filter((a) => a.billed).reduce((s, a) => s + a.accrued, 0));
        if (amt > 0) { n++; dollars += amt; }
      }
      months[i].invoices.push(n);
      months[i].billed.push(round2(dollars));
      ledger = finalizeMonth(ledger, sorted[i].statementMonth, c.expenses, "what-if", t).ledger;
    }
    heldAtEnd.push(round2(Object.values(ledger.balances).reduce((s, pc) => s + Object.values(pc.accounts).reduce((x, a) => x + (Number(a.heldTotal) || 0), 0), 0)));
  }
  const sum = (k: "invoices" | "billed") => thresholds.map((_, j) => round2(months.reduce((s, m) => s + m[k][j], 0)));
  return { thresholds, months, totals: { invoices: sum("invoices"), billed: sum("billed"), heldAtEnd } };
}

/** The what-if on the imported full-year 2000 GL (the same stash a rebuild reads). */
export async function loadThresholdWhatIf(thresholds: number[]): Promise<ThresholdWhatIf | { error: string }> {
  const stash = await getPendingGl();
  if (!stash?.fileBase64) return { error: "No 2000 G&A GL is imported. Import the full-year GL on Operating Statements first." };
  const buf = Buffer.from(stash.fileBase64, "base64");
  const gl = parseGLExcel(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const all = splitIntoMonths(gl);
  if (!all.length) return { error: "The imported GL has no months." };
  const year = all[all.length - 1].statementMonth.slice(0, 4);
  const parts = all.filter((p) => p.statementMonth.slice(0, 4) === year);
  if (parts[0].statementMonth !== `${year}-01`) return { error: "The imported GL doesn't start in January, so the carry-forward can't be replayed." };
  return thresholdWhatIf(parts, thresholds);
}

export type RebuildResult = { ok: true; month: string; invoiceCount: number; checks: RebuildCheck[] } | { ok: false; error: string };

export async function reconstructMonth(month: string, by?: string | null): Promise<RebuildResult> {
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, error: "A month (YYYY-MM) is required." };
  const existing = await getInvoiceArchive(month);
  if (existing && !existing.reconstructed) return { ok: false, error: "This month's original invoices are on file — nothing to rebuild." };
  const stash = await getPendingGl();
  if (!stash?.fileBase64) return { ok: false, error: "No 2000 G&A GL is imported. Import the full-year GL on Operating Statements first." };
  const buf = Buffer.from(stash.fileBase64, "base64");
  const gl = parseGLExcel(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const parts = splitIntoMonths(gl).filter((p) => p.statementMonth.slice(0, 4) === month.slice(0, 4) && p.statementMonth <= month);
  if (!parts.some((p) => p.statementMonth === month)) return { ok: false, error: `The imported GL has no ${month} activity to rebuild from.` };
  if (parts[0].statementMonth !== `${month.slice(0, 4)}-01`) {
    return { ok: false, error: "The imported GL doesn't start in January, so the carry-forward can't be replayed. Import the full-year GL." };
  }
  const target = replayThrough(parts, month);
  if ("error" in target) return { ok: false, error: target.error };
  const nowISO = new Date().toISOString();
  const invoices = await buildMonthInvoices(target, "", { reconstructed: true });

  // The original's own record of what it billed, per building.
  const runs = (await listAllocationRuns().catch(() => [])).filter((r) => periodKey(r.statementMonth || r.periodText) === month && r.byProperty?.length && !/catch-up/i.test(r.ranBy ?? ""));
  const original = runs[0]?.byProperty ?? null; // newest first
  const codes = new Set([...target.byProperty.map((b) => b.code), ...(original ?? []).map((b) => b.code)]);
  const checks: RebuildCheck[] = [...codes].map((code) => {
    const rb = target!.byProperty.find((b) => b.code === code);
    const og = original?.find((b) => b.code === code);
    return { code, name: rb?.name ?? og?.name ?? propName(code), rebuilt: round2(rb?.amount ?? 0), original: original ? round2(og?.amount ?? 0) : null };
  }).filter((c) => Math.abs(c.rebuilt) > 0.005 || (c.original ?? 0) !== 0).sort((a, b) => b.rebuilt - a.rebuilt);

  await saveInvoiceArchive({
    period: month, sentAt: existing?.sentAt ?? "", sentBy: existing?.sentBy ?? null,
    invoices: invoices.map((i) => ({ fileName: i.fileName, propertyLabel: i.propertyLabel, pdfBase64: i.pdf.toString("base64") })),
    reconstructed: true, reconstructedAt: nowISO, reconstructedBy: by ?? null, checks,
  });
  return { ok: true, month, invoiceCount: invoices.length, checks };
}
