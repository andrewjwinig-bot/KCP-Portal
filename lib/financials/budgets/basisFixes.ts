// WHAT THIS YEAR REALLY COST, before a budget is grown off it (owner, 12/22/26,
// auditing the centres' 2027 budgets). Two things in this year's reprojection
// are not this year's cost, and a budget built on them repeats them:
//
//  1. A METER CODED TO THE WRONG ACCOUNT. Parkwood's office-centre electric
//     (PECO 1873484000) posts to 6120-8503, the office part. From March 2026
//     its bills went to -8501 (vacant space) and twice to -8502 (retail CAM):
//     vacant space read $2.46/SF and budgeted $57,000, and the office electric
//     read a third of what it is. Its bills are read on the account they
//     belong to; once the GL is reclassed nothing is left to move.
//  2. A LINE NOBODY HAS SPENT ON. Budgeted monthly, nothing posted in any
//     closed month — the reprojection still carries this year's budget for the
//     months left, so the new year inherited two months of a plan not used.
//
// Pure; the draft passes the GL detail in.

import type { Reprojection } from "@/lib/financials/reprojections/compute";
import type { GlTransaction } from "@/lib/financials/operating-statements/glParser";

export type MeterMove = { code: string; meter: RegExp; name: string; to: string };
export const MISCODED_METERS: MeterMove[] = [
  { code: "7010", meter: /\b1873484000\b/, name: "the office centre's PECO meter", to: "6120-8503" },
];
export const meterMovesFor = (code: string) => MISCODED_METERS.filter((m) => m.code === String(code));

type Gl = Record<string, GlTransaction[]>;
const zeros = () => new Array(12).fill(0) as number[];
const sum = (a: number[]) => a.reduce((s, v) => s + (v || 0), 0);
const isMeter = (mv: MeterMove, t: GlTransaction) => mv.meter.test(`${t.vendor ?? ""} ${t.description ?? ""} ${t.ref ?? ""}`);

/** The meter's charges on every account but its own, by account and month. */
export function strayCharges(mv: MeterMove, gl: Gl): Record<string, number[]> {
  const out: Record<string, number[]> = {};
  for (const [acct, txs] of Object.entries(gl)) {
    if (acct === mv.to || !/^[5-9]/.test(acct)) continue;
    for (const t of txs) if (t.month >= 1 && t.month <= 12 && isMeter(mv, t)) (out[acct] ??= zeros())[t.month - 1] += t.amount;
  }
  return out;
}

type Line = Reprojection["sections"][number]["lines"][number];

function retotal(l: Line): Line {
  const accounts = l.accounts ?? [];
  const add = (k: "actual" | "blended") => accounts.reduce((m, a) => m.map((v, i) => v + (a[k][i] || 0)), zeros());
  const actual = add("actual"), blended = add("blended");
  return { ...l, actual, blended, reprojTotal: sum(blended) };
}

export function withMetersMoved(r: Reprojection, moves: MeterMove[], cur: Gl, prev: Gl): Reprojection {
  let out = r;
  const through = r.actualThroughMonth;
  for (const mv of moves) {
    const stray = strayCharges(mv, cur);
    if (!Object.keys(stray).length) continue;
    const moved = zeros();
    // Off every account it was posted to…
    let sections = out.sections.map((s) => ({ ...s, lines: s.lines.map((l) => {
      if (!l.accounts?.some((a) => stray[a.account])) return l;
      const accounts = l.accounts.map((a) => {
        const x = stray[a.account];
        if (!x) return a;
        const take = x.map((v, i) => (i < through ? v : 0));
        take.forEach((v, i) => { moved[i] += v; });
        return { ...a, actual: a.actual.map((v, i) => v - take[i]), blended: a.blended.map((v, i) => v - take[i]) };
      });
      return retotal({ ...l, accounts });
    }) }));
    // …and onto its own. A month not posted yet takes the same month last year
    // where this year's budget carries nothing for the account.
    const lastYear = zeros();
    for (const t of prev[mv.to] ?? []) if (t.month >= 1 && t.month <= 12) lastYear[t.month - 1] += t.amount;
    for (const m of Object.values(strayCharges(mv, prev))) m.forEach((v, i) => { lastYear[i] += v; });
    sections = sections.map((s) => ({ ...s, lines: s.lines.map((l) => {
      if (!l.accounts?.some((a) => a.account === mv.to)) return l;
      const accounts = l.accounts.map((a) => {
        if (a.account !== mv.to) return a;
        const unbudgeted = sum(a.budget) < 1;
        return { ...a, actual: a.actual.map((v, i) => v + moved[i]),
          blended: a.blended.map((v, i) => (i < through ? v + moved[i] : unbudgeted ? lastYear[i] : v)) };
      });
      return retotal({ ...l, accounts });
    }) }));
    out = { ...out, sections };
  }
  return out;
}

/** SNOW POSTED TO PARKING LOT MAINTENANCE (7010, owner, 12/22/26: "the $35,309
 *  feb recurring parking lot maint line"). Associated Paving plows and salts
 *  the centres; its February and March 2026 invoices at Parkwood went to
 *  6360, while the same storms' at Brookwood (2/3, 2/16, 2/26, 3/5) went to
 *  Snow Removal, and one Parkwood payment was split between the two. The
 *  budget carries snow on its own line, so the lot line leaves them out. */
export const SNOW_ON_LOT: { code: string; vendor: RegExp; account: RegExp; months: number[] }[] = [
  { code: "7010", vendor: /associated paving/i, account: /^6360-/, months: [12, 1, 2, 3] },
];
export const isSnowOnLot = (code: string, account: string, month: number, vendor: string) =>
  SNOW_ON_LOT.some((s) => s.code === String(code) && s.account.test(account) && s.months.includes(month) && s.vendor.test(vendor));

export function withoutSnowOnLot(r: Reprojection, code: string, cur: Gl): Reprojection {
  const off: Record<string, number[]> = {};
  for (const [acct, txs] of Object.entries(cur)) for (const t of txs) {
    if (t.month <= r.actualThroughMonth && isSnowOnLot(code, acct, t.month, `${t.vendor ?? ""} ${t.description ?? ""}`)) (off[acct] ??= zeros())[t.month - 1] += t.amount;
  }
  if (!Object.keys(off).length) return r;
  return { ...r, sections: r.sections.map((s) => ({ ...s, lines: s.lines.map((l) => {
    if (!l.accounts?.some((a) => off[a.account])) return l;
    return retotal({ ...l, accounts: l.accounts.map((a) => !off[a.account] ? a
      : { ...a, actual: a.actual.map((v, i) => v - off[a.account][i]), blended: a.blended.map((v, i) => v - off[a.account][i]) }) });
  }) })) };
}

/** A PROJECT DONE THIS YEAR THAT THE NEXT BUDGET DOES NOT REPEAT (owner,
 *  12/22/26: "Take paving out"). This year's column keeps it — it was spent —
 *  and only the new year's growth leaves it out. For the one year it was done. */
type OneOff = { code: string; year: number; vendor: RegExp; account: RegExp; label: string; months?: number[] };
/** LIK's June 30, 2026 bill for the allocated expenses (8200: July). The
 *  centres' share of what 2000 really spent January–October equals the REST of
 *  LIK's bills without it (2300 building maintenance: share $3,124, billed
 *  $3,181 beside June's $5,844; computers: share $4,255, June alone $12,489),
 *  so it is not a year's cost and the next year does not repeat it. Not
 *  "LIK Management-Clearing", the monthly payroll and G&A. */
const LIK_JUNE_BILL: OneOff[] = ["1100", "2300", "4500", "5600", "7010", "7200", "7300", "8200"].map((code) => ({
  code, year: 2026, vendor: /^\s*LIK Management(?!-Clearing)/i, account: /^(6220-8501|8)/, label: "LIK bill", months: [code === "8200" ? 7 : 6],
}));
export const ONE_OFF_WORK: OneOff[] = [
  { code: "4500", year: 2026, vendor: /al horgan/i, account: /^6360-/, label: "Al Horgan paving" },
  // (owner: "a 14K april recurring parking lot maint item … doesnt seem like
  // it should be recurring"); its winter bills are snow (SNOW_ON_LOT).
  { code: "7010", year: 2026, vendor: /associated paving/i, account: /^6360-/, label: "Associated Paving work", months: [4] },
  { code: "1100", year: 2026, vendor: /compass sign/i, account: /^6360-/, label: "Compass Sign work" },
  // The rest of the July paving job whose $21,750 was capitalized to 1430.
  { code: "9510", year: 2026, vendor: /associated paving|recl from 6360/i, account: /^6360-/, label: "July paving", months: [7] },
  // A damage repair and its reimbursement.
  { code: "2300", year: 2026, vendor: /j\.?w\.? elect/i, account: /^6360-/, label: "damage repair, net of its reimbursement", months: [7, 8] },
  { code: "9510", year: 2026, vendor: /reclass (404 cr|tenant floor)/i, account: /^6220-8501/, label: "tenant floor credits" },
  // The flood premium, budgeted on Insurance.
  { code: "9000", year: 2026, vendor: /^\s*LIK Management(?!-Clearing)/i, account: /^6220-/, label: "flood premium posted here", months: [10] },
  { code: "9000", year: 2026, vendor: /hdl servicing/i, account: /^6220-/, label: "HDL work" }, // (owner: "9000 HDL is one time")
  { code: "7300", year: 2026, vendor: /ballard spahr/i, account: /^8310-/, label: "Ballard Spahr bill" }, // ("same with 7300")
  // 2026's lot repairs, where Greg typed 2027's as a Big Project.
  ...["4060", "4070", "4080"].map((code) => ({ code, year: 2026, vendor: /associated paving/i, account: /^6360-/, label: "lot repairs (2027's are the Big Project)" })),
  { code: "4900", year: 2026, vendor: /w\/o unsupported|adjust suspense/i, account: /^8/, label: "write-offs", months: [1] },
  // Prior-year write-offs booked January 1.
  { code: "7010", year: 2026, vendor: /write ?off/i, account: /^8/, label: "write-offs", months: [1] },
  { code: "5600", year: 2026, vendor: /write ?off/i, account: /^8/, label: "write-off", months: [1] },
  { code: "4500", year: 2026, vendor: /recognize\s+the expense from 20/i, account: /^8/, label: "prior-year expense", months: [1] },
  ...LIK_JUNE_BILL,
];
const oneOffsOf = (code: string, year: number) => ONE_OFF_WORK.filter((w) => w.code === String(code) && w.year === year);
export const hasOneOffWork = (code: string, year: number) => oneOffsOf(code, year).length > 0;
export const isOneOffWork = (code: string, year: number, account: string, month: number, vendor: string) =>
  oneOffsOf(code, year).some((w) => w.account.test(account) && (!w.months || w.months.includes(month)) && w.vendor.test(vendor));

/** The one-off work posted in the closed months: by account and month, and in words by account. */
export function oneOffWork(code: string, year: number, through: number, cur: Gl): { off: Record<string, number[]>; notes: Record<string, string> } {
  const off: Record<string, number[]> = {}, notes: Record<string, string> = {};
  for (const w of oneOffsOf(code, year)) for (const [acct, txs] of Object.entries(cur)) {
    if (!w.account.test(acct)) continue;
    const hits = txs.filter((t) => t.month >= 1 && t.month <= through && (!w.months || w.months.includes(t.month)) && w.vendor.test(`${t.vendor ?? ""} ${t.description ?? ""}`));
    if (!hits.length) continue;
    for (const t of hits) (off[acct] ??= zeros())[t.month - 1] += t.amount;
    const said = `leaves out ${year}'s one-time ${w.label}, $${Math.round(hits.reduce((s, t) => s + t.amount, 0)).toLocaleString("en-US")}`;
    notes[acct] = notes[acct] ? `${notes[acct]} · ${said}` : said;
  }
  return { off, notes };
}

const EXPENSE = /expense/;

/** An ACCOUNT budgeted this year whose spending all posted to another account
 *  of the same line (7010 Trash: budgeted on 6270-8502, billed on 6270-8503)
 *  leaves its leftover months behind as a row of its own, counted beside the
 *  account really billed. They go on that account; the empty one is dropped. */
function foldUnusedAccounts(l: Line, through: number): Line {
  const accts = l.accounts ?? [];
  if (accts.length < 2) return l;
  const posted = (a: (typeof accts)[number]) => a.actual.slice(0, through).filter((v) => Math.abs(v || 0) >= 0.5).length;
  const host = [...accts].sort((a, b) => posted(b) - posted(a) || Math.abs(sum(b.actual)) - Math.abs(sum(a.actual)))[0];
  if (posted(host) < through / 2) return l;
  const unused = accts.filter((a) => a !== host && posted(a) === 0
    && a.budget.slice(0, through).filter((v) => Math.abs(v || 0) >= 0.5).length >= through / 2);
  if (!unused.length) return l;
  const accounts = accts.filter((a) => !unused.includes(a)).map((a) => a !== host ? a
    : { ...a, blended: a.blended.map((v, i) => v + unused.reduce((s, u) => s + (u.blended[i] || 0), 0)) });
  return { ...l, accounts };
}

/** Expense lines budgeted through the closed months with nothing posted in
 *  any of them: this year's cost is $0, not the budget left over. */
export function withoutUnusedLines(r: Reprojection): Reprojection {
  const through = r.actualThroughMonth;
  if (through < 6 || through >= 12) return r;
  return { ...r, sections: r.sections.map((s) => !EXPENSE.test(s.role) ? s : { ...s, lines: s.lines.map((l0) => {
    const l = foldUnusedAccounts(l0, through);
    const closed = l.budget.slice(0, through).filter((v) => Math.abs(v || 0) >= 0.5).length;
    if (closed < through / 2 || l.actual.slice(0, through).some((v) => Math.abs(v || 0) >= 0.5)) return l;
    return { ...l, blended: zeros(), reprojTotal: 0, accounts: l.accounts?.map((a) => ({ ...a, blended: zeros() })) };
  }) }) };
}

/** What the office tenants pay back of the office electric, this year's closed
 *  months: reimbursed ÷ the office account's bills. Null without both. */
export function officeElectricRate(r: Reprojection, expenseAccount: string, isReimb: (label: string) => boolean): number | null {
  let paid = 0, bill = 0;
  for (const s of r.sections) for (const l of s.lines) {
    if (s.role === "reimbursement" && isReimb(l.label)) paid += sum(l.actual.slice(0, r.actualThroughMonth));
    for (const a of l.accounts ?? []) if (a.account === expenseAccount) bill += sum(a.actual.slice(0, r.actualThroughMonth));
  }
  return paid > 0 && bill > 0 ? Math.min(1, paid / bill) : null;
}
