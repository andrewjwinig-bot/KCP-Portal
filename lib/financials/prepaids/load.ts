// The Prepaids page's view: each property's bills, the GL payments not yet
// recorded as bills, the calendar's bills not seen yet, and per kind the
// schedule against what the GL booked — the true-up owed to date.
import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import { monthlyStatements } from "@/lib/financials/operating-statements/mappingStore";
import { assembledGl, assembledTransactions, listFullGls } from "@/lib/financials/operating-statements/statementStore";
import { postedThrough } from "@/lib/financials/operating-statements/glAssemble";
import { billCalendar, debitsFor, type CalendarBill } from "@/lib/financials/operating-statements/prepaidCheck";
import { TAXES_PAID_FROM_ESCROW } from "@/lib/financials/operating-statements/billCalendarLoad";
import { taxBillsFor } from "@/lib/financials/budgets/assessedTaxes";
import { INSURANCE_PREMIUMS } from "@/lib/financials/budgets/insuranceRenewal";
import { glKeysFor } from "@/lib/financials/cash-analysis/funds";
import { PROPERTY_DEFS } from "@/lib/properties/data";
import {
  amortizationOf, coverageLabel, defaultCoverage, detectPayments, glAmortization, labelFor, monthIndex, monthKey,
  scheduleForYear, tieOut, DEFAULT_EXPENSE, PREPAID_ACCOUNT, type GlPayment, type PrepaidBill, type PrepaidKind,
} from "./schedule";
import { getPrepaidDoc, updatePrepaidDoc, type TrueUpRecord } from "./store";

const KINDS: PrepaidKind[] = ["ret", "ins"];
const PREFIX: Record<PrepaidKind, string> = { ins: "1910-", ret: "1920-" };
/** A true-up within this is rounding, not something to book. */
export const TRUE_UP_MIN = 100;
const r2 = (n: number) => Math.round(n * 100) / 100;

const premium = (code: string, year: number): number | null => {
  const p = INSURANCE_PREMIUMS[year]?.[code];
  return p ? p.gl + p.excess + p.property + p.terrorism : null;
};

export type ScheduledBill = PrepaidBill & { coverage: string; monthly: number; inYear: number; remaining: number };
export type UnrecordedPayment = GlPayment & { label: string; suggested: Pick<PrepaidBill, "description" | "coverFrom" | "months" | "expenseAccount" | "prepaidAccount"> };
export type ExpectedBill = CalendarBill & { escrow: boolean };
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
};
export type PrepaidProperty = {
  key: string;
  name: string;
  through: number;
  hasDetail: boolean;
  bills: ScheduledBill[];
  unrecorded: UnrecordedPayment[];
  expected: ExpectedBill[];
  kinds: Partial<Record<PrepaidKind, KindView>>;
  status: "on-schedule" | "true-up" | "to-record" | "to-check" | "not-scheduled";
  toRecord: number;
  /** Bills the portal recorded itself that no one has checked yet. */
  toCheck: number;
  trueUpTotal: number;
};
export type PrepaidView = {
  year: number;
  properties: PrepaidProperty[];
  totals: { toRecord: number; toCheck: number; trueUps: number; trueUpTotal: number; onSchedule: number; notScheduled: number };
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

export async function loadPrepaidProperty(key: string, name: string, propertyCode: string, year: number, uploads?: Map<string, string>): Promise<PrepaidProperty | null> {
  const [gl, doc, txThis, txPrev] = await Promise.all([
    assembledGl(key, year).catch(() => null),
    getPrepaidDoc(key),
    assembledTransactions(key, year).catch(() => ({})),
    assembledTransactions(key, year - 1).catch(() => ({})),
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
  const expected: ExpectedBill[] = calendar.filter((c) => !seen(c)).map((c) => ({ ...c, escrow: escrow && c.kind === "ret" }));

  const scheduled = scheduleForYear(doc.bills, year);
  const newestUpload = uploads?.get(`${key}|${year}`) ?? "";
  const kinds: Partial<Record<PrepaidKind, KindView>> = {};
  for (const kind of KINDS) {
    const accts = Object.keys(monthly).filter((a) => a.startsWith(PREFIX[kind]));
    const begAccts = Object.keys(beginning).filter((a) => a.startsWith(PREFIX[kind]));
    const nets = new Array(12).fill(0);
    for (const a of accts) for (let i = 0; i < 12; i++) nets[i] += monthly[a]?.[i] ?? 0;
    const hasBills = doc.bills.some((b) => b.kind === kind && coversInto(b.coverFrom, b.months, year));
    const hasActivity = nets.some((n) => Math.abs(n) >= 1) || begAccts.some((a) => Math.abs(beginning[a] ?? 0) >= 1);
    if (!hasBills && !hasActivity) continue;
    const paidIn = new Array(12).fill(0);
    if (hasDetail) {
      for (const p of payments) if (p.year === year && p.kind === kind) paidIn[p.month - 1] += p.amount;
    } else {
      for (let i = 0; i < 12; i++) paidIn[i] = Math.max(0, nets[i]);
    }
    const booked = glAmortization(nets, paidIn).map((b, i) => (i < through ? b : 0));
    const t = tieOut(scheduled[kind], booked, through);
    const opening = begAccts.length ? r2(begAccts.reduce((s, a) => s + (beginning[a] ?? 0), 0)) : null;
    const glBalance = opening == null ? null : r2(opening + nets.slice(0, through).reduce((s, n) => s + n, 0));
    const pendingTrueUp = doc.trueUps
      .filter((x) => x.kind === kind && Number(x.through.slice(0, 4)) === year && x.at > newestUpload)
      .sort((a, b) => (a.at < b.at ? 1 : -1))[0] ?? null;
    kinds[kind] = {
      ...t, opening, glBalance, hasBills, hasActivity, pendingTrueUp,
      expenseAccount: doc.bills.find((b) => b.kind === kind)?.expenseAccount ?? expense[kind],
      prepaidAccount: doc.bills.find((b) => b.kind === kind)?.prepaidAccount ?? accts[0] ?? PREPAID_ACCOUNT[kind],
    };
  }

  const bills: ScheduledBill[] = doc.bills
    .filter((b) => coversInto(b.coverFrom, b.months, year) || Number(b.paidOn.slice(0, 4)) === year)
    .sort((a, b) => a.paidOn.localeCompare(b.paidOn))
    .map((b) => {
      const a = amortizationOf(b);
      const inYear = r2(a.filter((x) => Number(x.month.slice(0, 4)) === year).reduce((s, x) => s + x.amount, 0));
      const after = year * 12 + through - 1;
      const remaining = r2(a.filter((x) => monthIndex(x.month) > after).reduce((s, x) => s + x.amount, 0));
      return { ...b, coverage: coverageLabel(b), monthly: a[0]?.amount ?? 0, inYear, remaining };
    });

  if (!bills.length && !unrecorded.length && !expected.length && !Object.keys(kinds).length) return null;
  const owed = Object.values(kinds).filter((k) => k!.hasBills && !k!.pendingTrueUp && Math.abs(k!.trueUp) >= TRUE_UP_MIN);
  const trueUpTotal = r2(owed.reduce((s, k) => s + k!.trueUp, 0));
  const notScheduled = Object.values(kinds).some((k) => k!.hasActivity && !k!.hasBills);
  const toCheck = bills.filter((b) => b.auto).length;
  const status: PrepaidProperty["status"] = unrecorded.length ? "to-record" : toCheck ? "to-check" : owed.length ? "true-up" : notScheduled ? "not-scheduled" : "on-schedule";
  return { key, name, through, hasDetail, bills, unrecorded, expected, kinds, status, toRecord: unrecorded.length, toCheck, trueUpTotal };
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
export async function autoRecordPrepaids(key: string, propertyCode: string, year: number, by: string): Promise<number> {
  const name = PROPERTY_DEFS.find((p) => p.id === key || p.id === propertyCode)?.name ?? key;
  const view = await loadPrepaidProperty(key, name, propertyCode, year);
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
    return { ...d, bills: [...d.bills, ...adds.filter((b) => !have.has(b.paymentId))] };
  });
  return adds.length;
}

/** Every monthly statement that is a single ledger (a fund's buildings carry
 *  their own prepaids; the fund's consolidated view would count them twice). */
export async function loadPrepaids(year: number, onlyKey?: string, opts: { autoRecord?: boolean; by?: string } = {}): Promise<PrepaidView> {
  const maps = (await monthlyStatements()).filter((m) => glKeysFor(m.key).length <= 1 && (!onlyKey || m.key === onlyKey));
  const uploads = new Map<string, string>();
  for (const g of await listFullGls().catch(() => [])) {
    const k = `${g.key}|${g.year}`;
    if ((uploads.get(k) ?? "") < g.uploadedAt) uploads.set(k, g.uploadedAt);
  }
  const out: PrepaidProperty[] = [];
  const queue = [...maps];
  const work = async () => {
    for (let m = queue.shift(); m; m = queue.shift()) {
      const name = PROPERTY_DEFS.find((p) => p.id === m.key || p.id === m.propertyCode)?.name ?? m.entityName;
      let p = await loadPrepaidProperty(m.key, name, m.propertyCode, year, uploads).catch(() => null);
      if (p?.unrecorded.length && opts.autoRecord) {
        const added = await autoRecordPrepaids(m.key, m.propertyCode, year, opts.by ?? "portal").catch(() => 0);
        if (added) p = await loadPrepaidProperty(m.key, name, m.propertyCode, year, uploads).catch(() => p);
      }
      if (p) out.push(p);
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  out.sort((a, b) => a.key.localeCompare(b.key));
  const view: PrepaidView = {
    year,
    properties: out,
    totals: {
      toRecord: out.reduce((s, p) => s + p.toRecord, 0),
      toCheck: out.reduce((s, p) => s + p.toCheck, 0),
      trueUps: out.filter((p) => Math.abs(p.trueUpTotal) >= TRUE_UP_MIN).length,
      trueUpTotal: r2(out.reduce((s, p) => s + p.trueUpTotal, 0)),
      onSchedule: out.filter((p) => p.status === "on-schedule").length,
      notScheduled: out.filter((p) => p.status === "not-scheduled").length,
    },
    computedAt: new Date().toISOString(),
  };
  if (!onlyKey) await storeJSON("prepaid-summary", String(year), { year, totals: view.totals, computedAt: view.computedAt }).catch(() => undefined);
  return view;
}

/** The kept summary of the last full read — for the action items and Data
 *  Health, which must not read every ledger. */
export async function prepaidSummary(year: number): Promise<{ year: number; totals: PrepaidView["totals"]; computedAt: string } | null> {
  return (await getJSON("prepaid-summary", String(year)).catch(() => null)) as never;
}

export { scheduledAmortization } from "./scheduled";
export { monthKey };
