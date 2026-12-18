// The Prepaids page's view: each property's bills, the GL payments not yet
// recorded as bills, the calendar's bills not seen yet, and per kind the
// schedule against what the GL booked — the true-up owed to date.
import "server-only";
import { getJSON, listJSON, storeJSON } from "@/lib/storage";
import { monthlyStatements } from "@/lib/financials/operating-statements/mappingStore";
import { assembledGl, assembledTransactions, listFullGls, type StoredGl } from "@/lib/financials/operating-statements/statementStore";
import { postedThrough } from "@/lib/financials/operating-statements/glAssemble";
import { billCalendar, debitsFor, type CalendarBill } from "@/lib/financials/operating-statements/prepaidCheck";
import { TAXES_PAID_FROM_ESCROW } from "@/lib/financials/operating-statements/billCalendarLoad";
import { taxBillsFor } from "@/lib/financials/budgets/assessedTaxes";
import { INSURANCE_PREMIUMS } from "@/lib/financials/budgets/insuranceRenewal";
import { glKeysFor } from "@/lib/financials/cash-analysis/funds";
import { PROPERTY_DEFS } from "@/lib/properties/data";
import {
  amortizationOf, coverageLabel, defaultCoverage, detectPayments, glAmortization, labelFor, monthIndex, monthKey,
  pendingMonths, scheduleForYear, tieOut, DEFAULT_EXPENSE, PREPAID_ACCOUNT, type GlPayment, type PrepaidBill, type PrepaidKind,
} from "./schedule";
import { getPrepaidDoc, updatePrepaidDoc, withInvoices, type TrueUpRecord } from "./store";
import { dueOf, matchInvoices, type InvoiceMatch, type TaxInvoice } from "./billFiles";

const KINDS: PrepaidKind[] = ["ret", "ins"];
const PREFIX: Record<PrepaidKind, string> = { ins: "1910-", ret: "1920-" };
/** A true-up within this is rounding, not something to book. */
export const TRUE_UP_MIN = 100;
const r2 = (n: number) => Math.round(n * 100) / 100;

const premium = (code: string, year: number): number | null => {
  const p = INSURANCE_PREMIUMS[year]?.[code];
  return p ? p.gl + p.excess + p.property + p.terrorism : null;
};

export type ScheduledBill = PrepaidBill & { coverage: string; monthly: number; inYear: number; remaining: number;
  /** A tax bill the lender paid from escrow (read by Pull Bills): on the
   *  schedule so the months are judged against it, but not a saved bill — it
   *  is never edited, removed or sent in the schedule import. */
  escrow?: boolean };
export type UnrecordedPayment = GlPayment & { label: string; suggested: Pick<PrepaidBill, "description" | "coverFrom" | "months" | "expenseAccount" | "prepaidAccount"> };
export type ExpectedBill = CalendarBill & { escrow: boolean };
/** A tax bill read from the share drive, with what became of it: paid (at its
 *  discount, face or penalty), paid at none of them, paid by the lender from
 *  escrow, past due with no payment in the GL, or not due yet. */
export type InvoiceView = TaxInvoice & Omit<InvoiceMatch, "invoiceId"> & { status: "paid" | "paid-off" | "escrow" | "unpaid" | "due"; due: string };
export type KindView = {
  scheduled: number[];
  booked: number[];
  diff: number[];
  through: number;
  trueUp: number;
  opening: number | null;
  glBalance: number | null;
  expenseAccount: string;
  prepaidAccount: string;
  hasBills: boolean;
  hasActivity: boolean;
  /** A true-up already sent to Skyline that the GL does not show yet. */
  pendingTrueUp: TrueUpRecord | null;
  /** Months a known bill covers that the schedule does not have yet (a bill
   *  the lender paid from escrow, not in the prepaid) — not judged. */
  pending: boolean[];
  /** What those months wait on ("Bensalem Township SD"). */
  waitingOn: string[];
};
export type PrepaidProperty = {
  key: string;
  name: string;
  through: number;
  hasDetail: boolean;
  bills: ScheduledBill[];
  unrecorded: UnrecordedPayment[];
  expected: ExpectedBill[];
  /** Tax bills read from the share drive (Pull Bills). */
  invoices: InvoiceView[];
  kinds: Partial<Record<PrepaidKind, KindView>>;
  status: "on-schedule" | "true-up" | "to-record" | "to-check" | "not-scheduled" | "paid-off" | "unpaid";
  /** Bills past due with no payment in the GL / paid at none of their amounts. */
  unpaid: number;
  paidOff: number;
  toRecord: number;
  /** Bills the portal recorded itself that no one has checked yet. */
  toCheck: number;
  trueUpTotal: number;
};
export type PrepaidView = {
  year: number;
  properties: PrepaidProperty[];
  totals: { toRecord: number; toCheck: number; trueUps: number; trueUpTotal: number; onSchedule: number; notScheduled: number; unpaid: number; paidOff: number; bills: number };
  computedAt: string;
};

/** The expense an amortization has been debiting — read off the GL's own
 *  credits to the prepaid (the most common matching debit), else the default. */
function expenseAccountOf(ledger: { monthly: Record<string, number[]> }, kind: PrepaidKind, through: number): string {
  const counts = new Map<string, number>();
  const accts = Object.keys(ledger.monthly).filter((a) => a.startsWith(PREFIX[kind]));
  for (let m = 1; m <= through; m++) {
    const credit = -accts.reduce((s, a) => s + Math.min(0, ledger.monthly[a]?.[m - 1] ?? 0), 0);
    if (credit < 1) continue;
    for (const a of debitsFor(ledger, credit, m, new Set())) counts.set(a, (counts.get(a) ?? 0) + 1);
  }
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
  return best?.[0] ?? DEFAULT_EXPENSE[kind];
}

const coversInto = (coverFrom: string, months: number, year: number) =>
  monthIndex(coverFrom) + months - 1 >= year * 12 && monthIndex(coverFrom) <= year * 12 + 11;

export async function loadPrepaidProperty(key: string, name: string, propertyCode: string, year: number, uploads?: Map<string, string>, all?: StoredGl[]): Promise<PrepaidProperty | null> {
  const gls = all ?? await listFullGls();
  const [gl, doc, txThis, txPrev] = await Promise.all([
    assembledGl(key, year, gls).catch(() => null),
    getPrepaidDoc(key),
    assembledTransactions(key, year, gls).catch(() => ({})),
    assembledTransactions(key, year - 1, gls).catch(() => ({})),
  ]);
  const monthly: Record<string, number[]> = (gl?.monthly as Record<string, number[]>) ?? {};
  const beginning: Record<string, number> = (gl?.beginning as Record<string, number> | null) ?? {};
  const through = gl ? Math.min(12, postedThrough(gl as never) || 0) : 0;
  const hasDetail = Object.keys(txThis).length > 0;
  const code = [propertyCode, key].find((c) => c && taxBillsFor(c, year).length) ?? propertyCode ?? key;
  const calendar = billCalendar(code, year, taxBillsFor, premium);
  const escrow = TAXES_PAID_FROM_ESCROW.has(key) || TAXES_PAID_FROM_ESCROW.has(propertyCode);

  const recordedIds = new Set(doc.bills.map((b) => b.paymentId).filter(Boolean) as string[]);
  const dismissed = new Set(doc.dismissed);
  const expense: Record<PrepaidKind, string> = { ret: expenseAccountOf({ monthly }, "ret", through), ins: expenseAccountOf({ monthly }, "ins", through) };
  const payments = [...detectPayments(txPrev, year - 1), ...detectPayments(txThis, year)];
  const calPrev = billCalendar(code, year - 1, taxBillsFor, premium);
  const unrecorded: UnrecordedPayment[] = payments
    .filter((p) => !recordedIds.has(p.id) && !dismissed.has(p.id))
    .map((p) => {
      const label = labelFor(p, p.year === year ? calendar : calPrev);
      const cov = defaultCoverage(p.kind, label, p.date ?? `${p.year}-${String(p.month).padStart(2, "0")}-15`);
      return { ...p, label, suggested: { description: label, ...cov, expenseAccount: expense[p.kind], prepaidAccount: p.account } };
    })
    .filter((p) => coversInto(p.suggested.coverFrom, p.suggested.months, year));

  // The calendar's bills nobody has seen: no recorded bill and no GL payment of
  // that kind near its due month and amount.
  const seen = (c: CalendarBill) =>
    doc.bills.some((b) => b.kind === c.kind && Number(b.paidOn.slice(0, 4)) === year && Math.abs(Number(b.paidOn.slice(5, 7)) - c.dueMonth) <= 4 && Math.abs(b.amount - c.amount) <= c.amount * 0.4)
    || payments.some((p) => p.year === year && p.kind === c.kind && Math.abs(p.month - c.dueMonth) <= 4 && Math.abs(p.amount - c.amount) <= c.amount * 0.4);
  // The tax bills read from the share drive, and what each became.
  const throughIdx = year * 12 + through - 1;
  const invs: TaxInvoice[] = (doc.invoices ?? []).filter((i) => i.taxYear === year || coversInto(i.coverFrom, i.months, year));
  const matched = matchInvoices(invs, doc.bills);
  const invoices: InvoiceView[] = invs.map((inv) => {
    const m = matched.find((x) => x.invoiceId === inv.id)!;
    const due = dueOf(inv);
    const status: InvoiceView["status"] = m.paidAs === "off" ? "paid-off" : m.paidAs ? "paid"
      : inv.escrow || escrow ? "escrow" : monthIndex(due) < throughIdx ? "unpaid" : "due";
    return { ...inv, billId: m.billId, paidAs: m.paidAs, paidAmount: m.paidAmount, status, due };
  }).sort((a, b) => a.due.localeCompare(b.due) || a.label.localeCompare(b.label));
  const billed = new Set(invs.filter((i) => i.taxYear === year).map((i) => i.label));
  const expected: ExpectedBill[] = calendar.filter((c) => !seen(c) && !(c.kind === "ret" && billed.has(c.label))).map((c) => ({ ...c, escrow: escrow && c.kind === "ret" }));

  // A bill the lender paid from escrow is never paid into 1920 (Marie books
  // the escrow in December), so the GL cannot record it. Read from the share
  // drive it is the bill all the same: on the schedule at its discount
  // (the face where no discount reads).
  const escrowBills: PrepaidBill[] = invoices
    .filter((i) => i.status === "escrow" && (i.discount ?? i.face) != null && !i.billId)
    .map((i) => ({
      id: `escrow:${i.id}`, kind: "ret", description: i.label, amount: (i.discount ?? i.face) as number,
      paidOn: i.receivedOn ?? `${i.due}-15`, coverFrom: i.coverFrom, months: i.months,
      expenseAccount: expense.ret, prepaidAccount: PREPAID_ACCOUNT.ret, invoiceId: i.id, auto: true,
    }));
  const allBills = [...doc.bills, ...escrowBills];
  const scheduled = scheduleForYear(allBills, year);
  // The months still waiting on a bill: an escrow-paid property's calendar
  // bills (this year's and last year's school bill, which runs into this
  // year) and any escrow bill whose amount did not read — wherever no bill of
  // that body is on the schedule.
  const schoolOf = (coverFrom: string) => coverFrom.endsWith("-07");
  const waitingRet: { coverFrom: string; months: number; school: boolean; label: string }[] = [];
  if (escrow) {
    for (const [y, cal] of [[year - 1, calPrev], [year, calendar]] as const) {
      for (const c of cal) {
        if (c.kind !== "ret") continue;
        const cov = defaultCoverage("ret", c.label, `${y}-${String(c.dueMonth).padStart(2, "0")}-15`);
        waitingRet.push({ ...cov, school: schoolOf(cov.coverFrom), label: c.label });
      }
    }
  }
  for (const i of invoices) {
    if (i.status === "escrow" && (i.discount ?? i.face) == null) waitingRet.push({ coverFrom: i.coverFrom, months: i.months, school: schoolOf(i.coverFrom), label: i.label });
  }
  const newestUpload = uploads?.get(`${key}|${year}`) ?? "";
  const kinds: Partial<Record<PrepaidKind, KindView>> = {};
  for (const kind of KINDS) {
    const accts = Object.keys(monthly).filter((a) => a.startsWith(PREFIX[kind]));
    const begAccts = Object.keys(beginning).filter((a) => a.startsWith(PREFIX[kind]));
    const nets = new Array(12).fill(0);
    for (const a of accts) for (let i = 0; i < 12; i++) nets[i] += monthly[a]?.[i] ?? 0;
    const hasBills = allBills.some((b) => b.kind === kind && coversInto(b.coverFrom, b.months, year));
    const hasActivity = nets.some((n) => Math.abs(n) >= 1) || begAccts.some((a) => Math.abs(beginning[a] ?? 0) >= 1);
    if (!hasBills && !hasActivity) continue;
    const paidIn = new Array(12).fill(0);
    if (hasDetail) {
      for (const p of payments) if (p.year === year && p.kind === kind) paidIn[p.month - 1] += p.amount;
    } else {
      for (let i = 0; i < 12; i++) paidIn[i] = Math.max(0, nets[i]);
    }
    const booked = glAmortization(nets, paidIn).map((b, i) => (i < through ? b : 0));
    const onSchedule = allBills.filter((b) => b.kind === kind).map((b) => ({ coverFrom: b.coverFrom, months: b.months, school: kind === "ret" && schoolOf(b.coverFrom) }));
    const pending = kind === "ret" ? pendingMonths(year, waitingRet, onSchedule) : new Array(12).fill(false);
    const waitingOn = kind === "ret"
      ? [...new Set(waitingRet.filter((w) => pendingMonths(year, [w], onSchedule).some(Boolean)).map((w) => w.label))]
      : [];
    const t0 = tieOut(scheduled[kind], booked, through);
    // A month waiting on its bill is not judged, so it adds nothing to the true-up.
    const t = { ...t0, trueUp: r2(t0.diff.slice(0, through).reduce((s, d, i) => s + (pending[i] ? 0 : d), 0)) };
    const opening = begAccts.length ? r2(begAccts.reduce((s, a) => s + (beginning[a] ?? 0), 0)) : null;
    const glBalance = opening == null ? null : r2(opening + nets.slice(0, through).reduce((s, n) => s + n, 0));
    const pendingTrueUp = doc.trueUps
      .filter((x) => x.kind === kind && Number(x.through.slice(0, 4)) === year && x.at > newestUpload)
      .sort((a, b) => (a.at < b.at ? 1 : -1))[0] ?? null;
    kinds[kind] = {
      ...t, opening, glBalance, hasBills, hasActivity, pendingTrueUp, pending, waitingOn,
      expenseAccount: doc.bills.find((b) => b.kind === kind)?.expenseAccount ?? expense[kind],
      prepaidAccount: doc.bills.find((b) => b.kind === kind)?.prepaidAccount ?? accts[0] ?? PREPAID_ACCOUNT[kind],
    };
  }

  const bills: ScheduledBill[] = allBills
    .filter((b) => coversInto(b.coverFrom, b.months, year) || Number(b.paidOn.slice(0, 4)) === year)
    .sort((a, b) => a.paidOn.localeCompare(b.paidOn))
    .map((b) => {
      const a = amortizationOf(b);
      const inYear = r2(a.filter((x) => Number(x.month.slice(0, 4)) === year).reduce((s, x) => s + x.amount, 0));
      const after = year * 12 + through - 1;
      const remaining = r2(a.filter((x) => monthIndex(x.month) > after).reduce((s, x) => s + x.amount, 0));
      return { ...b, coverage: coverageLabel(b), monthly: a[0]?.amount ?? 0, inYear, remaining, ...(b.id.startsWith("escrow:") ? { escrow: true } : {}) };
    });

  if (!bills.length && !unrecorded.length && !expected.length && !invoices.length && !Object.keys(kinds).length) return null;
  const owed = Object.values(kinds).filter((k) => k!.hasBills && !k!.pendingTrueUp && Math.abs(k!.trueUp) >= TRUE_UP_MIN);
  const trueUpTotal = r2(owed.reduce((s, k) => s + k!.trueUp, 0));
  const notScheduled = Object.values(kinds).some((k) => k!.hasActivity && !k!.hasBills);
  // A bill recorded from the GL is the payment itself — nobody checks it
  // (owner: "cant you tell from the GL if it ties?"). The months tie or not.
  const toCheck = 0;
  const unpaid = invoices.filter((i) => i.status === "unpaid").length;
  const paidOff = invoices.filter((i) => i.status === "paid-off").length;
  const status: PrepaidProperty["status"] = unrecorded.length ? "to-record" : owed.length ? "true-up" : paidOff ? "paid-off" : unpaid ? "unpaid" : notScheduled ? "not-scheduled" : "on-schedule";
  return { key, name, through, hasDetail, bills, unrecorded, expected, invoices, kinds, status, unpaid, paidOff, toRecord: unrecorded.length, toCheck, trueUpTotal };
}

/**
 * EVERY BILL PAID INTO A PREPAID RECORDS ITSELF (owner, 12/2026: "auto-run
 * once the bills that are being amortized come in so its seamlessly
 * calculating and amortizing"). Each GL payment into 1910 / 1920 not yet a
 * bill becomes one: named after the calendar bill it matches, its coverage
 * by kind (school July–June, county / township / city the calendar year,
 * insurance from the November renewal), expensed to the account the property
 * already amortizes to. Marked `auto` until a person checks it. Run on every
 * GL import of the property and whenever the page is read.
 */
export async function autoRecordPrepaids(key: string, propertyCode: string, year: number, by: string, all?: StoredGl[]): Promise<number> {
  const name = PROPERTY_DEFS.find((p) => p.id === key || p.id === propertyCode)?.name ?? key;
  const view = await loadPrepaidProperty(key, name, propertyCode, year, undefined, all);
  if (!view?.unrecorded.length) return 0;
  const at = new Date().toISOString();
  const adds: PrepaidBill[] = view.unrecorded.map((p) => ({
    id: `auto-${p.id}`.replace(/[^A-Za-z0-9|.-]/g, "_"),
    kind: p.kind,
    ...p.suggested,
    amount: p.amount,
    paidOn: p.date ?? `${p.year}-${String(p.month).padStart(2, "0")}-15`,
    paymentId: p.id,
    auto: true,
    note: p.description,
    createdBy: by,
    createdAt: at,
  }));
  await updatePrepaidDoc(key, (d) => {
    const have = new Set(d.bills.map((b) => b.paymentId));
    return withInvoices({ ...d, bills: [...d.bills, ...adds.filter((b) => !have.has(b.paymentId))] });
  });
  return adds.length;
}

// ─── THE KEPT VIEW ───────────────────────────────────────────────────────
// Building a property's view reads its GL and two years of transactions, so
// the page never builds them all on a read (owner, 12/2026: "taking forever to
// load"). Each property's view is KEPT (`prepaid-view/<year>-<key>`) and
// rebuilt when its GL is imported, when a bill on it changes, or on Refresh;
// the page reads the kept views and builds only the ones never built, within a
// time budget, asking again until none are left.

const VIEW_PREFIX = "prepaid-view";
type KeptView = { key: string; year: number; property: PrepaidProperty | null; computedAt: string; version?: number };
const viewId = (year: number, key: string) => `${year}-${key}`;

/** Build one property's view — recording any new GL payment as a bill on the
 *  way — and keep it. */
export async function refreshPrepaidView(key: string, year: number, by = "portal", all?: StoredGl[]): Promise<PrepaidProperty | null> {
  const m = (await monthlyStatements()).find((x) => x.key === key);
  const code = m?.propertyCode ?? key;
  const name = PROPERTY_DEFS.find((p) => p.id === key || p.id === code)?.name ?? m?.entityName ?? key;
  const gls = all ?? await listFullGls();
  const uploads = new Map<string, string>();
  for (const g of gls) { const k = `${g.key}|${g.year}`; if ((uploads.get(k) ?? "") < g.uploadedAt) uploads.set(k, g.uploadedAt); }
  let p = await loadPrepaidProperty(key, name, code, year, uploads, gls);
  if (p?.unrecorded.length) {
    const added = await autoRecordPrepaids(key, code, year, by, gls).catch(() => 0);
    if (added) p = await loadPrepaidProperty(key, name, code, year, uploads, gls);
  }
  await storeJSON(VIEW_PREFIX, viewId(year, key), { key, year, property: p, computedAt: new Date().toISOString(), version: VIEW_VERSION } satisfies KeptView).catch(() => undefined);
  return p;
}

/** Bump when what a kept view holds changes — every property rebuilds once. */
const VIEW_VERSION = 2;

const totalsOf = (out: PrepaidProperty[]): PrepaidView["totals"] => ({
  toRecord: out.reduce((s, p) => s + p.toRecord, 0),
  toCheck: 0,
  trueUps: out.filter((p) => Math.abs(p.trueUpTotal) >= TRUE_UP_MIN).length,
  trueUpTotal: r2(out.reduce((s, p) => s + p.trueUpTotal, 0)),
  onSchedule: out.filter((p) => p.status === "on-schedule").length,
  notScheduled: out.filter((p) => p.status === "not-scheduled").length,
  unpaid: out.reduce((s, p) => s + (p.unpaid ?? 0), 0),
  paidOff: out.reduce((s, p) => s + (p.paidOff ?? 0), 0),
  bills: out.reduce((s, p) => s + (p.invoices?.length ?? 0), 0),
});

/** Every monthly statement that is a single ledger (a fund's buildings carry
 *  their own prepaids; the fund's consolidated view would count them twice),
 *  from the kept views — building the missing ones (and any kept before
 *  `staleBefore`, the page's Refresh)
 *  until `budgetMs` runs out; `remaining` says how many are still to build. */
export async function loadPrepaids(year: number, onlyKey?: string, opts: { staleBefore?: string; by?: string; budgetMs?: number; autoRecord?: boolean } = {}): Promise<PrepaidView & { remaining: number }> {
  const start = Date.now();
  const budget = opts.budgetMs ?? 200_000;
  const maps = (await monthlyStatements()).filter((m) => glKeysFor(m.key).length <= 1 && (!onlyKey || m.key === onlyKey));
  const kept = new Map<string, KeptView>();
  for (const v of (await listJSON(VIEW_PREFIX, { fresh: true }).catch(() => [])) as KeptView[]) {
    if (v?.year === year) kept.set(v.key, v);
  }
  const todo = maps.filter((m) => !kept.has(m.key) || (kept.get(m.key)!.version ?? 0) < VIEW_VERSION || (opts.staleBefore && kept.get(m.key)!.computedAt < opts.staleBefore));
  let gls: StoredGl[] | null = null;
  const queue = [...todo];
  let done = 0;
  const work = async () => {
    for (let m = queue.shift(); m; m = queue.shift()) {
      if (Date.now() - start > budget) { queue.unshift(m); return; }
      gls ??= await listFullGls();
      const p = await refreshPrepaidView(m.key, year, opts.by, gls).catch(() => null);
      kept.set(m.key, { key: m.key, year, property: p, computedAt: new Date().toISOString() });
      done++;
    }
  };
  if (todo.length) {
    gls = await listFullGls();
    await Promise.all([work(), work(), work(), work()]);
  }
  const out = maps.map((m) => kept.get(m.key)?.property).filter((p): p is PrepaidProperty => !!p)
    .sort((a, b) => a.key.localeCompare(b.key));
  const computedAt = maps.map((m) => kept.get(m.key)?.computedAt ?? "").filter(Boolean).sort()[0] ?? new Date().toISOString();
  const view = { year, properties: out, totals: totalsOf(out), computedAt, remaining: todo.length - done };
  if (!onlyKey && !view.remaining) await storeJSON("prepaid-summary", String(year), { year, totals: view.totals, computedAt }).catch(() => undefined);
  return view;
}

/** The kept summary of the last full read — for the action items and Data
 *  Health, which must not read every ledger. */
export async function prepaidSummary(year: number): Promise<{ year: number; totals: PrepaidView["totals"]; computedAt: string } | null> {
  return (await getJSON("prepaid-summary", String(year)).catch(() => null)) as never;
}

export { scheduledAmortization } from "./scheduled";
export { monthKey };
