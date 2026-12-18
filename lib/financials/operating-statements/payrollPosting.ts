// IS EVERY PAYROLL IN THE GL? (owner, 12/2026: "4500 maintenance salaries
// looks like its missing the second pay period but i wish you could tell me for
// sure … since you already have the payroll info").
//
// The Payroll Invoicer saves every payroll with each property's invoice — its
// number (PR + property + MMYY + which payroll of the month, `invoiceNumber.ts`),
// its total and its lines by account. So "did a pay period post?" is not a
// trend guess: look for that invoice in the property's GL. Found by its number
// (the ref or description carries it), else by its largest line's amount on
// that line's account within a month of the pay date. Not found → that payroll
// is missing, named by date, invoice and dollars.
//
// Pure; the loader (`codingChecksLoad.ts`) reads the saved payrolls.

import type { GlTransaction } from "./glParser";
import { accountMatchesMask } from "./mask";
import type { CodingFinding, CodingLine } from "./codingChecks";

export type PropertyPayroll = {
  /** Pay date, ISO YYYY-MM-DD. */
  payDate: string;
  /** The property's invoice number for this payroll. */
  invoiceNumber: string;
  total: number;
  lines: { accCode: string; amount: number }[];
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const norm = (s: string | null | undefined) => (s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const monthOf = (iso: string) => Number(iso.slice(5, 7));
const dayLabel = (iso: string) => `${MON[monthOf(iso) - 1]} ${Number(iso.slice(8, 10))}`;

/** Normalize the saved pay date ("11/20/2026" or ISO) to ISO. */
export function isoPayDate(s: string | null | undefined): string | null {
  if (!s) return null;
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (m) return `${m[3]}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export function payrollFindings(input: {
  year: number;
  period: number;
  lines: CodingLine[];
  cy: Record<string, GlTransaction[]>;
  payrolls: PropertyPayroll[];
}): CodingFinding[] {
  const { year, period, lines, cy, payrolls } = input;
  const inYear = payrolls.filter((p) => p.payDate.startsWith(`${year}-`) && monthOf(p.payDate) <= period && p.total >= 1);
  if (!inYear.length) return [];
  const all: (GlTransaction & { account: string })[] = [];
  for (const [account, rows] of Object.entries(cy)) for (const t of rows) all.push({ ...t, account });
  const used = new Set<GlTransaction>();

  // By NUMBER first, for every payroll, claiming the charges that carry it —
  // so the amount match below can never hand one payroll's posting to another
  // (two payrolls of a month are often the same amount).
  const nums = new Map(inYear.map((p) => [p, norm(p.invoiceNumber)] as const));
  const byNumber = new Set<PropertyPayroll>();
  for (const p of inYear) {
    const num = nums.get(p)!;
    if (num.length < 6) continue;
    const hits = all.filter((t) => norm(t.ref).includes(num) || norm(t.description).includes(num));
    if (hits.length) { byNumber.add(p); hits.forEach((t) => used.add(t)); }
  }
  const carriesANumber = (t: GlTransaction) =>
    [...nums.values()].some((n) => n.length >= 6 && (norm(t.ref).includes(n) || norm(t.description).includes(n)));

  const isPosted = (p: PropertyPayroll): boolean => {
    if (byNumber.has(p)) return true;
    // By amount: the invoice's largest line, on its account, within a month of
    // the pay date — each GL charge counted for one payroll only, and never a
    // charge that names another payroll's invoice.
    const big = [...p.lines].sort((a, b) => b.amount - a.amount)[0];
    if (!big || big.amount < 1) return false;
    const m = monthOf(p.payDate);
    const hit = all.find((t) => !used.has(t) && !carriesANumber(t) && t.account === big.accCode
      && Math.abs(t.month - m) <= 1 && Math.abs(t.amount - big.amount) <= 1);
    if (hit) { used.add(hit); return true; }
    // The invoice posted as ONE charge for its total (12/9/26 audit).
    const whole = all.find((t) => !used.has(t) && !carriesANumber(t)
      && Math.abs(t.month - m) <= 1 && Math.abs(t.amount - p.total) <= 1);
    if (whole) { used.add(whole); return true; }
    return false;
  };

  // The line a payroll lands on: the line owning its largest account.
  const lineFor = (p: PropertyPayroll): CodingLine | undefined => {
    const acct = [...p.lines].sort((a, b) => b.amount - a.amount)[0]?.accCode;
    if (!acct) return undefined;
    return lines.find((l) => l.accounts.includes(acct)) ?? lines.find((l) => accountMatchesMask(l.mask, acct));
  };

  const byMonth = new Map<number, { p: PropertyPayroll; posted: boolean }[]>();
  for (const p of [...inYear].sort((a, b) => a.payDate.localeCompare(b.payDate))) {
    const m = monthOf(p.payDate);
    (byMonth.get(m) ?? byMonth.set(m, []).get(m)!).push({ p, posted: isPosted(p) });
  }

  // TWO PAYROLLS POSTED AS ONE ENTRY (12/9/26 audit): the month's unposted
  // payrolls whose largest lines add up to one charge on that account.
  for (const [m, list] of byMonth) {
    const open = list.filter((x) => !x.posted);
    if (open.length < 2) continue;
    const bigs = open.map((x) => [...x.p.lines].sort((a, b) => b.amount - a.amount)[0]);
    if (bigs.some((b) => !b) || new Set(bigs.map((b) => b!.accCode)).size !== 1) continue;
    const sum = bigs.reduce((a, b) => a + b!.amount, 0);
    const hit = all.find((t) => !used.has(t) && t.account === bigs[0]!.accCode
      && Math.abs(t.month - m) <= 1 && Math.abs(t.amount - sum) <= 2);
    if (hit) { used.add(hit); open.forEach((x) => { x.posted = true; }); }
  }

  const out: CodingFinding[] = [];
  for (const [m, list] of byMonth) {
    const postedCount = list.filter((x) => x.posted).length;
    // The newest month with NOTHING posted is a month not entered yet — the
    // GL's own "not posted" reminders cover that. Partly posted, or an earlier
    // month, is a payroll missed.
    if (m === period && postedCount === 0) continue;
    for (const { p, posted } of list) {
      if (posted) continue;
      const line = lineFor(p);
      if (!line) continue;
      const others = list.filter((x) => x.p !== p && x.posted).map((x) => dayLabel(x.p.payDate));
      out.push({
        kind: "payroll", lineKey: line.key, month: m, tier: m < period ? "fix" : "look", amount: p.total,
        sig: `payroll|${norm(p.invoiceNumber)}`,
        reason: `Payroll not posted: the ${dayLabel(p.payDate)} payroll (invoice ${p.invoiceNumber}, ${money(p.total)}) isn't in the GL — ${MON[m - 1]} shows ${postedCount} of ${list.length} payrolls${others.length ? ` (${others.join(", ")} posted)` : ""}.`,
      });
    }
  }
  return out;
}
