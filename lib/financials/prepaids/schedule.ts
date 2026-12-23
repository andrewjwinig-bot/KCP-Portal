// PREPAIDS — every insurance and real estate tax bill, amortized over the
// months it COVERS (owner, 12/2026: "a prepaids page to track and calculate
// the RET and INS prepaids based on the invoices received … randy would need
// access"; earlier: "one entry that books all the prepaids for each period
// rather than … a recurring entry that only posts the prepaids when were in
// that period").
//
// How it has been done (the year-end "RE Tax Calc 6410&1920" workbooks): each
// bill is paid into Prepaid R.E. Taxes (1920) / Prepaid Insurance (1910) and
// expensed over its coverage — county / township / city for the calendar year,
// school July–June (half this year, half carried into next), insurance from
// the 11/1 renewal. Each month a RECURRING ESTIMATE (last year ÷ 12 + growth)
// was booked, then trued up in December — so the books drift all year (the
// 2025 true-up moved Building 6 −$26,042 and Building 7 +$23,125).
//
// Here the schedule is the BILLS themselves: each bill's amount over its own
// months. The GL's credits to the prepaid are compared with it every month,
// the difference to date is one true-up entry, and the months still to come
// are one Skyline import — no recurring estimate, no December surprise. Pure.

export type PrepaidKind = "ins" | "ret";

export type PrepaidBill = {
  id: string;
  kind: PrepaidKind;
  /** "Bensalem Township School District", "Insurance 26-27", … */
  description: string;
  amount: number;
  /** YYYY-MM-DD */
  paidOn: string;
  /** First month covered, YYYY-MM. */
  coverFrom: string;
  months: number;
  /** The expense the amortization debits (6410-8502, 6510-8502, 6410-8501 …). */
  expenseAccount: string;
  /** The prepaid it credits (1920-0000 / 1910-0000). */
  prepaidAccount: string;
  /** The GL payment this bill records, when it came from the ledger. */
  paymentId?: string | null;
  /** The tax bill (Pull Bills) it paid — its name and months come from it. */
  invoiceId?: string | null;
  /** Last month already sent to Skyline as part of an import (YYYY-MM). */
  exportedThrough?: string | null;
  note?: string;
  /** Recorded by the portal itself from a GL payment (owner: "auto-run once
   *  the bills … come in"). A person saving the bill confirms it. */
  auto?: boolean;
  createdBy?: string;
  createdAt?: string;
  updatedBy?: string;
  updatedAt?: string;
};

/** A payment INTO a prepaid account found in the GL — an invoice received. */
export type GlPayment = {
  id: string;
  kind: PrepaidKind;
  account: string;
  year: number;
  month: number;
  date: string | null;
  amount: number;
  description: string;
  ref: string;
};

export const PREPAID_ACCOUNT: Record<PrepaidKind, string> = { ins: "1910-0000", ret: "1920-0000" };
export const DEFAULT_EXPENSE: Record<PrepaidKind, string> = { ins: "6510-8502", ret: "6410-8502" };
export const KIND_LABEL: Record<PrepaidKind, string> = { ins: "Insurance", ret: "Real Estate Taxes" };
const PREFIX: Record<PrepaidKind, string> = { ins: "1910-", ret: "1920-" };
/** A payment smaller than this is an adjustment, not a bill. */
export const PAYMENT_MIN = 250;

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const r2 = (n: number) => Math.round(n * 100) / 100;
const pad = (n: number) => String(n).padStart(2, "0");

export const monthIndex = (ym: string): number => {
  const [y, m] = ym.split("-").map(Number);
  return y * 12 + (m - 1);
};
export const monthKey = (idx: number): string => `${Math.floor(idx / 12)}-${pad((idx % 12) + 1)}`;
export const monthLabel = (ym: string): string => `${MON[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;

/** "Jul 26 – Jun 27" */
export function coverageLabel(b: Pick<PrepaidBill, "coverFrom" | "months">): string {
  return `${monthLabel(b.coverFrom)} – ${monthLabel(monthKey(monthIndex(b.coverFrom) + b.months - 1))}`;
}

export const isSchoolBill = (text: string) => /school/i.test(text) && !/city/i.test(text);

/**
 * The months a bill covers, when nobody has said: a SCHOOL bill July–June of
 * the school year it was paid in; any other tax bill (county / township,
 * Philadelphia's city + school) the calendar year it was paid in; insurance
 * from the November 1st renewal when paid October–December, else from the
 * month paid (a mid-term policy, 9000's flood). Twelve months each.
 */
export function defaultCoverage(kind: PrepaidKind, text: string, paidOn: string): { coverFrom: string; months: number } {
  const y = Number(paidOn.slice(0, 4));
  const m = Number(paidOn.slice(5, 7)) || 1;
  if (kind === "ins") return { coverFrom: m >= 10 ? `${y}-11` : `${y}-${pad(m)}`, months: 12 };
  if (isSchoolBill(text)) return { coverFrom: m >= 6 ? `${y}-07` : `${y - 1}-07`, months: 12 };
  return { coverFrom: `${y}-01`, months: 12 };
}

/** Each covered month and its amortization — the amount ÷ months to the cent,
 *  the pennies left over on the last month, so the months add to the bill. */
export function amortizationOf(b: Pick<PrepaidBill, "amount" | "coverFrom" | "months">): { month: string; amount: number }[] {
  const n = Math.max(1, Math.round(b.months));
  const each = r2(b.amount / n);
  const start = monthIndex(b.coverFrom);
  return Array.from({ length: n }, (_, i) => ({
    month: monthKey(start + i),
    amount: i === n - 1 ? r2(b.amount - each * (n - 1)) : each,
  }));
}

/** The year's scheduled amortization by month, per kind. */
export function scheduleForYear(bills: PrepaidBill[], year: number): Record<PrepaidKind, number[]> {
  const out: Record<PrepaidKind, number[]> = { ins: new Array(12).fill(0), ret: new Array(12).fill(0) };
  for (const b of bills) {
    for (const a of amortizationOf(b)) {
      if (Number(a.month.slice(0, 4)) !== year) continue;
      const i = Number(a.month.slice(5, 7)) - 1;
      out[b.kind][i] = r2(out[b.kind][i] + a.amount);
    }
  }
  return out;
}

/** Payments INTO the prepaid accounts — each invoice paid, from the GL. */
export function detectPayments(transactions: Record<string, { month: number; date: string | null; description: string; ref: string; amount: number; vendor?: string }[]>, year: number): GlPayment[] {
  const out: GlPayment[] = [];
  for (const [account, rows] of Object.entries(transactions)) {
    const kind: PrepaidKind | null = account.startsWith(PREFIX.ret) ? "ret" : account.startsWith(PREFIX.ins) ? "ins" : null;
    if (!kind) continue;
    for (const t of rows) {
      if (t.amount < PAYMENT_MIN) continue;
      const description = [t.vendor, t.description].filter(Boolean).join(" · ").trim() || "Payment";
      out.push({
        id: `${year}|${account}|${t.date ?? `m${t.month}`}|${t.amount.toFixed(2)}|${t.ref ?? ""}`,
        kind, account, year, month: t.month, date: t.date, amount: r2(t.amount), description, ref: t.ref ?? "",
      });
    }
  }
  return out.sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.amount - b.amount);
}

/** Name a GL payment after the calendar bill it matches (same kind, within a
 *  quarter of its due month, within 25% of its amount) — else its own words. */
export function labelFor(p: GlPayment, calendar: { kind: PrepaidKind; label: string; dueMonth: number; amount: number }[]): string {
  const hit = calendar
    .filter((c) => c.kind === p.kind && Math.abs(c.dueMonth - p.month) <= 4 && Math.abs(c.amount - p.amount) <= c.amount * 0.25)
    .sort((a, b) => Math.abs(a.amount - p.amount) - Math.abs(b.amount - p.amount))[0];
  return hit ? (p.kind === "ins" ? `Insurance ${p.year}-${String(p.year + 1).slice(2)}` : hit.label) : p.description;
}

/**
 * The GL's amortization each month: what was paid in less the month's net
 * (a prepaid's credits are the amortization). Payments are the detected
 * invoices; with no transactions stored, a positive month is read as paid in.
 */
export function glAmortization(nets: number[], paidIn: number[]): number[] {
  return nets.map((n, i) => r2((paidIn[i] ?? 0) - n));
}

export type TieOut = {
  scheduled: number[];
  booked: number[];
  /** Scheduled less booked, month by month (positive = under-booked). */
  diff: number[];
  through: number;
  /** The entry that brings the books to the schedule through `through`. */
  trueUp: number;
};

export function tieOut(scheduled: number[], booked: number[], through: number): TieOut {
  const diff = scheduled.map((s, i) => r2(s - (booked[i] ?? 0)));
  const trueUp = r2(diff.slice(0, through).reduce((s, d) => s + d, 0));
  return { scheduled, booked, diff, through, trueUp };
}

// ── The Skyline import — a machine import, bare and positional (never themed),
// the U&O payment JE's layout: JRNL | property | account | initials | date |
// description | reference | amount. Debits positive, credits negative.
export type JeLine = { property: string; account: string; date: string; description: string; reference: string; amount: number };

const monthEnd = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return `${m}/${new Date(Date.UTC(y, m, 0)).getUTCDate()}/${y}`;
};
const shortDesc = (b: PrepaidBill) => {
  const base = b.kind === "ins" ? "Insurance" : isSchoolBill(b.description) ? "School tax" : /city/i.test(b.description) ? "City tax" : "Cty/Twp tax";
  return base;
};

/** The months of these bills after `afterIdx` (and after each bill's own
 *  exported month) — DR the expense, CR the prepaid, each dated month end. */
export function scheduleJe(property: string, bills: PrepaidBill[], afterIdx: number): { lines: JeLine[]; through: Record<string, string> } {
  const lines: JeLine[] = [];
  const through: Record<string, string> = {};
  for (const b of bills) {
    const done = b.exportedThrough ? monthIndex(b.exportedThrough) : -1;
    for (const a of amortizationOf(b)) {
      const idx = monthIndex(a.month);
      if (idx <= afterIdx || idx <= done || Math.abs(a.amount) < 0.005) continue;
      const desc = `${shortDesc(b)} amort ${a.month.slice(5, 7)}/${a.month.slice(2, 4)}`;
      const ref = `PPD${a.month.slice(5, 7)}${a.month.slice(2, 4)}`;
      lines.push({ property, account: b.expenseAccount, date: monthEnd(a.month), description: desc, reference: ref, amount: a.amount });
      lines.push({ property, account: b.prepaidAccount, date: monthEnd(a.month), description: desc, reference: ref, amount: -a.amount });
      through[b.id] = a.month;
    }
  }
  return { lines, through };
}

/** The catch-up entry: the schedule less what was booked, through `through`. */
export function trueUpJe(property: string, kind: PrepaidKind, amount: number, throughYm: string, expenseAccount: string, prepaidAccount: string): JeLine[] {
  if (Math.abs(amount) < 0.005) return [];
  const desc = `${kind === "ins" ? "Ins" : "RET"} prepaid true-up ${throughYm.slice(5, 7)}/${throughYm.slice(2, 4)}`;
  const ref = `PPT${throughYm.slice(5, 7)}${throughYm.slice(2, 4)}`;
  const date = monthEnd(throughYm);
  return [
    { property, account: expenseAccount, date, description: desc, reference: ref, amount: r2(amount) },
    { property, account: prepaidAccount, date, description: desc, reference: ref, amount: r2(-amount) },
  ];
}

export function jeRows(lines: JeLine[], initials: string): (string | number)[][] {
  return lines.map((l) => ["JRNL", l.property, l.account, initials || "RL", l.date, l.description, l.reference, l.amount]);
}

/** The months of `year` a known bill covers that nothing on the schedule
 *  does (owner, 12/2026: the Bensalem buildings read over-booked from July —
 *  the 2026–27 school bill was paid by Liberty from escrow, so it is not in
 *  1920 and the schedule ran out with last year's in June). Such a month is
 *  WAITING ON ITS BILL: it is not judged, so it can never read as a true-up.
 *  A bill counts for the months it covers by its BODY — a school bill does
 *  not stand in for the county bill, nor the reverse. Pure. */
export function pendingMonths(
  year: number,
  waiting: { coverFrom: string; months: number; school: boolean }[],
  onSchedule: { coverFrom: string; months: number; school: boolean }[],
): boolean[] {
  const covers = (b: { coverFrom: string; months: number }, i: number) => {
    const m = year * 12 + i, s = monthIndex(b.coverFrom);
    return m >= s && m < s + Math.max(1, Math.round(b.months));
  };
  return Array.from({ length: 12 }, (_, i) =>
    waiting.some((w) => covers(w, i) && !onSchedule.some((b) => b.school === w.school && covers(b, i))));
}
