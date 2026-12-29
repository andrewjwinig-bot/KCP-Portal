// THE PAYROLL ENTRY FOR SKYLINE — "PR082 – Korman Payroll Entry" rebuilt
// (owner, 12/2026: "this is what we should import into skyline for each pay
// period alongside the invoices for reimbursement … use the allocations we have
// in the portal already").
//
// The SAME Payroll Register (By Pay Statements) Harry imports for the invoices
// is read here by its column HEADINGS (Pay Type / Amt, Deductions / EE Amt /
// ER Amt, Taxes / Amt, Net Pay / Amt) — the invoice parser reads fixed column
// positions, and a register pasted one column over reads every rate as pay.
//
// The entry is on 2000, in the workbook's fixed order: cash (0110) credited for
// net pay, every tax withheld (employee + employer), the 401k (employee +
// employer), loan repayments and HSA; the employees' medical share to
// 8000-3100; then each cost pool DEBITED its salaries, fringe (employer
// deductions) and employer taxes — reimbursable / not where the pool splits —
// and the internal commissions of the three funds on their own 8500 line.
// Each employee's pay is split by the PORTAL'S allocation (the invoicer's own
// `invoicerAllocation`), not the workbook's. Butler & Main receives none
// (owner); any share with no pool — or an employee not in the allocation —
// posts to Other (8080) and is said in the email, so the entry always balances.
// The pay date and period code (PR + month + payroll of the month) come from
// the register itself — nothing is keyed.
//
// Checked against the 8/28/2026 workbook: every line to the cent (one cent of
// rounding lands on a different line). Pure; the store + email are
// `skylineEntrySend.ts`.

import * as XLSX from "xlsx";
import type { AllocationEmployee } from "../types";

export type Pool = "lik" | "niLlc" | "jv3" | "sc" | "ow" | "marketing" | "other";

// ── The register ─────────────────────────────────────────────────────────────

export type RegisterPerson = {
  name: string;
  employeeId?: string;
  pay: number;
  commission: number;
  /** Employee deductions by label ("401k", "Medical", "HSA Family" …). */
  ee: Record<string, number>;
  /** Employer deductions by label (fringe). */
  er: Record<string, number>;
  eeTax: number;
  erTax: number;
  net: number;
};

export type RegisterRead = {
  payDate?: string;
  people: RegisterPerson[];
  /** The report's own totals block, where it prints one. */
  reportTotals?: { pay: number; ee: number; er: number; eeTax: number; erTax: number; net: number };
};

const txt = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
const num = (v: unknown): number | null => {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const s = txt(v).replace(/[$,]/g, "");
  if (!s) return null;
  const neg = /^\(.*\)$/.test(s);
  const n = Number(s.replace(/[()]/g, ""));
  return Number.isFinite(n) ? (neg ? -n : n) : null;
};
const add = (o: Record<string, number>, k: string, v: number) => { o[k] = (o[k] || 0) + v; };
const EMP = /Default\s*-\s*#(\d+)/i;

/** Read the register's grid (rows of cells, as SheetJS gives them). */
export function readRegisterGrid(grid: unknown[][]): RegisterRead {
  // Columns from the first heading row.
  let cols: { pay: number; payAmt: number; ded: number; ee: number; er: number; tax: number; taxAmt: number; net: number; netAmt: number } | null = null;
  for (const row of grid) {
    const r = (row ?? []).map(txt);
    const pay = r.findIndex((c) => /^pay type$/i.test(c));
    if (pay < 0) continue;
    const after = (from: number, re: RegExp) => r.findIndex((c, i) => i > from && re.test(c));
    const ded = after(pay, /^deductions$/i), tax = after(pay, /^taxes$/i), net = after(pay, /^net pay$/i);
    cols = {
      pay, payAmt: after(pay, /^amt$/i), ded, ee: after(ded, /^ee amt$/i), er: after(ded, /^er amt$/i),
      tax, taxAmt: after(tax, /^amt$/i), net, netAmt: after(net, /^amt$/i),
    };
    break;
  }
  if (!cols || cols.payAmt < 0 || cols.ded < 0 || cols.tax < 0 || cols.net < 0) {
    throw new Error("This doesn't look like the Payroll Register (By Pay Statements) — no Pay Type / Deductions / Taxes / Net Pay headings.");
  }
  const c = cols;

  let payDate: string | undefined;
  for (const row of grid.slice(0, 12)) {
    for (const cell of row ?? []) {
      const m = txt(cell).match(/\b(\d{1,2}\/\d{1,2}\/\d{4})\b/);
      if (m) { payDate = m[1]; break; }
    }
    if (payDate) break;
  }

  const blank = (): RegisterPerson => ({ name: "", pay: 0, commission: 0, ee: {}, er: {}, eeTax: 0, erTax: 0, net: 0 });
  const people: RegisterPerson[] = [];
  let cur: RegisterPerson | null = null;
  let inTotals = false;
  let eeTaxSeen = false;
  let tot = blank();

  for (const row of grid) {
    const r = row ?? [];
    const lead = r.slice(0, c.pay).map(txt);
    const label = txt(r[c.pay]);
    if (lead.some((x) => /^total$/i.test(x)) || /^report totals?/i.test(label)) {
      inTotals = true; cur = null; eeTaxSeen = false; tot = blank();
      continue;
    }
    const m = label.match(EMP);
    if (m && !inTotals) {
      cur = { ...blank(), name: label.replace(EMP, "").replace(/\s+/g, " ").trim(), employeeId: m[1] };
      people.push(cur);
      eeTaxSeen = false;
      continue;
    }
    const p = inTotals ? tot : cur;
    if (!p) continue;

    // Pay
    const payAmt = num(r[c.payAmt]);
    if (label && !/^pay type$/i.test(label) && !/^totals:?$/i.test(label) && payAmt != null) {
      p.pay += payAmt;
      if (/commission/i.test(label)) p.commission += payAmt;
    }
    // Deductions
    const dl = txt(r[c.ded]);
    if (dl && !/^(no )?deductions$/i.test(dl) && !/^totals:?$/i.test(dl)) {
      const e = c.ee >= 0 ? num(r[c.ee]) : null;
      const x = c.er >= 0 ? num(r[c.er]) : null;
      if (e) add(p.ee, dl, e);
      if (x) add(p.er, dl, x);
    }
    // Taxes: the first "Totals:" is the employee's, then "ER Totals:".
    const tl = txt(r[c.tax]);
    const ta = num(r[c.taxAmt]);
    if (/^totals:?$/i.test(tl) && !eeTaxSeen) { p.eeTax += ta ?? 0; eeTaxSeen = true; }
    else if (/^er totals:?$/i.test(tl)) p.erTax += ta ?? 0;
    // Net pay
    const nl = txt(r[c.net]);
    const na = num(r[c.netAmt]);
    if (nl && !/^net pay$/i.test(nl) && !/^totals:?$/i.test(nl) && na != null) p.net += na;
  }
  let reportTotals: RegisterRead["reportTotals"];
  if (inTotals) {
    const s = (o: Record<string, number>) => Object.values(o).reduce((a, b) => a + b, 0);
    reportTotals = { pay: tot.pay, ee: s(tot.ee), er: s(tot.er), eeTax: tot.eeTax, erTax: tot.erTax, net: tot.net };
  }
  return { payDate, people, reportTotals };
}

export function readRegister(buf: Buffer | ArrayBuffer): RegisterRead {
  const wb = XLSX.read(buf, { type: buf instanceof ArrayBuffer ? "array" : "buffer", cellDates: false });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const grid = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null }) as unknown[][];
  return readRegisterGrid(grid);
}

// ── Allocation → pools ───────────────────────────────────────────────────────

const SC_CODES = new Set(["1100", "1500", "2300", "4500", "5600", "7010", "7200", "7300", "8200", "9510"]);
const NI_CODES = new Set(["4050", "4060", "4070", "4080", "40A0", "40B0", "40C0"]);
const JV_CODES = new Set(["3610", "3620", "3630", "3640"]);

/** The pool an allocation key (a property code or a workbook column) lands in. */
export function poolOfKey(key: string): Pool | null {
  const k = key.trim().toUpperCase();
  const code = k.match(/^([0-9][0-9A-Z]{3})\b/)?.[1] ?? k;
  if (/MARKET/.test(k)) return "marketing";
  if (/EASTWICK|MIDD?LE?TOWN|MIDDELTOWN|INTERSTATE/.test(k)) return "other";
  if (code === "2010") return "lik";
  if (code === "4900") return "ow";
  if (code === "0800" || code === "9200") return "other";
  if (JV_CODES.has(code)) return "jv3";
  if (NI_CODES.has(code)) return "niLlc";
  if (SC_CODES.has(code)) return "sc";
  return null; // 9000 Butler & Main (owner: none) and anything unknown
}

/** One employee's share of each pool (fractions of 1). */
export function poolShares(a: AllocationEmployee): Partial<Record<Pool, number>> {
  if (a.pools) return { ...a.pools };
  const out: Partial<Record<Pool, number>> = {};
  for (const [k, raw] of Object.entries(a.allocations ?? a.top ?? {})) {
    let v = Number(raw) || 0;
    if (v > 1) v /= 100;
    const p = poolOfKey(k);
    if (p && v > 0) out[p] = (out[p] || 0) + v;
  }
  return out;
}

// ── The entry ────────────────────────────────────────────────────────────────

type Credit = "net" | "taxes" | "k401" | "loans" | "hsa" | "medical";
type LineKind =
  | { credit: Credit }
  | { pool: Pool; part: "salary" | "fringe" | "tax"; rec?: boolean }
  | { pool: Pool; part: "commission" };

const FUND_LINES = (pool: "niLlc" | "jv3" | "sc") => {
  const [base, name] = pool === "niLlc" ? ["8010", "NILLC"] : pool === "jv3" ? ["8015", "JV III"] : ["8020", "SC"];
  const sc = pool === "sc";
  return [
    { account: `${base}-0000`, description: `${name} Salaries - Reimburse`, kind: { pool, part: "salary", rec: true } as LineKind },
    { account: `${base}-0500`, description: `${name} Salaries - Non-Reimb`, kind: { pool, part: "salary", rec: false } as LineKind },
    { account: `${base}-1000`, description: `${name} Fringe Benefits${sc ? "-" : "- "}Reimb`, kind: { pool, part: "fringe", rec: true } as LineKind },
    { account: `${base}-1500`, description: `${name} Fringe - Non-Reimb`, kind: { pool, part: "fringe", rec: false } as LineKind },
    { account: `${base}-2000`, description: `${name} Taxes${sc ? " - " : "-"}Reimb`, kind: { pool, part: "tax", rec: true } as LineKind },
    { account: `${base}-2500`, description: `${name} Taxes - Non-Reimb`, kind: { pool, part: "tax", rec: false } as LineKind },
    { account: `${base}-8500`, description: `${pool === "niLlc" ? "NI LLC" : name} -Internal Commissions - NR`, kind: { pool, part: "commission" } as LineKind },
  ];
};

/** The workbook's Import Report, in its order — accounts and wording never change. */
export const ENTRY_LINES: { account: string; description: string; kind: LineKind }[] = [
  { account: "0110-0000", description: "Net Pay", kind: { credit: "net" } },
  { account: "0110-0000", description: "EE and ER Tax withholdings", kind: { credit: "taxes" } },
  { account: "0110-0000", description: "401k payment", kind: { credit: "k401" } },
  { account: "0110-0000", description: "Loan Payments", kind: { credit: "loans" } },
  { account: "0110-0000", description: "HSA payments", kind: { credit: "hsa" } },
  { account: "8000-3100", description: "EE Medical Plan Reimb to Employer", kind: { credit: "medical" } },
  { account: "7110-9301", description: "Marketing Salaries", kind: { pool: "marketing", part: "salary" } },
  { account: "7110-1500", description: "Marketing Fringe - Non-Reimb", kind: { pool: "marketing", part: "fringe" } },
  { account: "7110-2500", description: "Marketing Taxes - Non-Reimb", kind: { pool: "marketing", part: "tax" } },
  { account: "8000-0000", description: "LIK Mgmt Salaries", kind: { pool: "lik", part: "salary" } },
  { account: "8000-1000", description: "LIK Mgmt Fringe Benefits", kind: { pool: "lik", part: "fringe" } },
  { account: "8000-2000", description: "LIK Mgmt Taxes", kind: { pool: "lik", part: "tax" } },
  ...FUND_LINES("niLlc"),
  ...FUND_LINES("jv3"),
  ...FUND_LINES("sc"),
  { account: "8050-0000", description: "OW Salaries", kind: { pool: "ow", part: "salary" } },
  { account: "8050-1000", description: "OW Fringe Benefits", kind: { pool: "ow", part: "fringe" } },
  { account: "8050-2000", description: "OW Taxes", kind: { pool: "ow", part: "tax" } },
  { account: "8080-0000", description: "Other  Salaries", kind: { pool: "other", part: "salary" } },
  { account: "8080-1000", description: "Other Fringe Benefits", kind: { pool: "other", part: "fringe" } },
  { account: "8080-2000", description: "Other Taxes", kind: { pool: "other", part: "tax" } },
];

const SPLITS_REC = new Set<Pool>(["niLlc", "jv3", "sc"]);
export const POOL_LABEL: Record<Pool, string> = {
  lik: "LIK Management", niLlc: "NI LLC", jv3: "JV III", sc: "Shopping Centers", ow: "The Office Works", marketing: "Marketing", other: "Other",
};

export type EntryLine = { account: string; description: string; amount: number };
export type SkylineEntry = {
  payDate: string;
  periodCode: string;
  initials: string;
  lines: EntryLine[];
  /** Debits by pool (salary / fringe / taxes), for the email. */
  byPool: { pool: Pool; label: string; salary: number; fringe: number; tax: number }[];
  debits: number;
  credits: number;
  ties: boolean;
  /** What the property invoices for this pay period should add to: each
   *  employee's pay (less commissions), 401k match and employer taxes × the
   *  share their allocation places on a property, Marketing aside (billed on
   *  the Allocated Expenses invoices) — the invoices' own rule.
   *  The send checks it against what went to AvidXchange. */
  invoiced: number;
  /** Plain-English notes — no names, no pay (the email goes to accounting). */
  notes: string[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** "PR" + 2-digit month + the payroll of the month (day ≤14 → 1, ≤28 → 2, else 3). */
export function periodCodeOf(payDate: string): string {
  const m = payDate.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return "PR";
  const day = Number(m[2]);
  return `PR${m[1].padStart(2, "0")}${day <= 14 ? 1 : day <= 28 ? 2 : 3}`;
}

export function buildSkylineEntry(args: {
  register: RegisterRead;
  match: (p: { name: string; employeeId?: string }) => AllocationEmployee | undefined;
  initials?: string;
}): SkylineEntry {
  const { register, match } = args;
  const payDate = register.payDate ?? "";
  const notes: string[] = [];
  type Acc = { salary: [number, number]; fringe: [number, number]; tax: [number, number]; commission: number };
  const acc = {} as Record<Pool, Acc>;
  const get = (p: Pool) => (acc[p] ??= { salary: [0, 0], fringe: [0, 0], tax: [0, 0], commission: 0 });

  let unmatched = 0;
  let invoiced = 0;
  const partial: number[] = [];
  const credit: Record<Credit, number> = { net: 0, taxes: 0, k401: 0, loans: 0, hsa: 0, medical: 0 };
  const unknownDed = new Set<string>();

  for (const p of register.people) {
    credit.net += p.net;
    credit.taxes += p.eeTax + p.erTax;
    // Every deduction is money the company pays out: the employee's share
    // from their pay, the employer's on top (fringe).
    for (const [label, v] of Object.entries(p.ee)) {
      const l = label.toLowerCase();
      if (/loan/.test(l)) credit.loans += v;
      else if (/401/.test(l)) credit.k401 += v;
      else if (/hsa/.test(l)) credit.hsa += v;
      else if (/medical/.test(l)) credit.medical += v;
      else unknownDed.add(label);
    }
    let er401k = 0;
    for (const [label, v] of Object.entries(p.er)) {
      if (/401/.test(label) && !/loan/i.test(label)) { credit.k401 += v; er401k += v; }
      else unknownDed.add(`${label} (employer)`);
    }
    const fringe = Object.values(p.er).reduce((a, b) => a + b, 0);
    if (p.pay === 0 && fringe === 0 && p.erTax === 0) continue;

    const a = match({ name: p.name, employeeId: p.employeeId });
    const shares = a ? poolShares(a) : {};
    if (!a) unmatched++;
    const total = Object.values(shares).reduce((s, v) => s + (v || 0), 0);
    if (a && Math.abs(total - 1) > 0.0005) partial.push(Math.round((1 - total) * 1000) / 10);
    // The payroll invoices bill every share but Marketing (that reaches the
    // properties on the Allocated Expenses invoices, via 7110-9301).
    invoiced += (p.pay - p.commission + er401k + p.erTax) * Math.max(0, Math.min(1, total) - (shares.marketing || 0));
    const rest = Math.max(0, 1 - total);
    if (rest > 0.0005) shares.other = (shares.other || 0) + rest;
    const scale = total > 1 ? 1 / total : 1; // never post more than the pay
    const rec = !!a?.recoverable;
    for (const [pool, f0] of Object.entries(shares) as [Pool, number][]) {
      const f = (f0 || 0) * scale;
      if (!f) continue;
      const g = get(pool);
      const i = SPLITS_REC.has(pool) && rec ? 0 : 1;
      const comm = SPLITS_REC.has(pool) ? p.commission * f : 0;
      g.salary[i] += p.pay * f - comm;
      g.commission += comm;
      g.fringe[i] += fringe * f;
      g.tax[i] += p.erTax * f;
    }
  }
  if (unmatched) notes.push(`${unmatched} employee${unmatched === 1 ? " is" : "s are"} not in the payroll allocation — their pay is posted to Other (8080).`);
  for (const gap of partial) {
    notes.push(gap > 0
      ? `One employee's allocation adds to ${(100 - gap).toFixed(1)}% — the ${gap.toFixed(1)}% with no pool is posted to Other (8080).`
      : `One employee's allocation adds to ${(100 - gap).toFixed(1)}% — scaled back to 100%.`);
  }
  if (unknownDed.size) notes.push(`Deduction${unknownDed.size === 1 ? "" : "s"} the entry has no line for: ${[...unknownDed].join(", ")} — add the account before importing.`);

  const amountOf = (k: LineKind): number => {
    if ("credit" in k) return -credit[k.credit];
    const g = acc[k.pool];
    if (!g) return 0;
    if (k.part === "commission") return g.commission;
    const pair = g[k.part];
    if (!SPLITS_REC.has(k.pool)) return pair[0] + pair[1];
    return k.rec ? pair[0] : pair[1];
  };
  const isCredit = (i: number) => "credit" in ENTRY_LINES[i].kind;
  const raw = ENTRY_LINES.map((l) => amountOf(l.kind));
  const lines: EntryLine[] = ENTRY_LINES.map((l, i) => ({ account: l.account, description: l.description, amount: r2(raw[i]) }));

  const debitsRaw = raw.filter((_, i) => !isCredit(i)).reduce((a, b) => a + b, 0);
  const creditsRaw = -raw.filter((_, i) => isCredit(i)).reduce((a, b) => a + b, 0);
  // Cents: the debits are shares of pay, so they are rounded and the last cent
  // goes on the largest debit — the entry must net to exactly $0.00.
  // To the cent (owner: "shouldnt be off the summary report even by $0.01").
  const tiesRaw = Math.round(debitsRaw * 100) === Math.round(creditsRaw * 100);
  const diff = r2(-lines.reduce((a, l) => a + l.amount, 0));
  if (tiesRaw && diff !== 0) {
    let big = -1;
    lines.forEach((l, i) => { if (!isCredit(i) && (big < 0 || l.amount > lines[big].amount)) big = i; });
    if (big >= 0) lines[big].amount = r2(lines[big].amount + diff);
  }
  let ties = tiesRaw && unknownDed.size === 0;
  if (!tiesRaw) notes.push(`The register doesn't balance: pay, fringe and employer taxes are ${money(debitsRaw)} against ${money(creditsRaw)} of net pay, taxes and deductions.`);

  // The report's own totals block, where printed, must agree with the people.
  const t = register.reportTotals;
  if (t) {
    const sum = (f: (p: RegisterPerson) => number) => register.people.reduce((a, p) => a + f(p), 0);
    const checks: [string, number, number][] = [
      ["Pay", t.pay, sum((p) => p.pay)],
      ["Net pay", t.net, sum((p) => p.net)],
      ["Employee taxes", t.eeTax, sum((p) => p.eeTax)],
      ["Employer taxes", t.erTax, sum((p) => p.erTax)],
    ];
    for (const [what, report, read] of checks) {
      // EXACT, to the cent — a penny off is a misread line, never rounding.
      if (Math.round(report * 100) !== Math.round(read * 100)) { ties = false; notes.push(`${what} read ${money(read)} but the register's totals print ${money(report)}.`); }
    }
  }

  const byPool = (Object.keys(POOL_LABEL) as Pool[])
    .filter((p) => acc[p])
    .map((p) => ({
      pool: p, label: POOL_LABEL[p],
      salary: r2(acc[p].salary[0] + acc[p].salary[1] + acc[p].commission),
      fringe: r2(acc[p].fringe[0] + acc[p].fringe[1]),
      tax: r2(acc[p].tax[0] + acc[p].tax[1]),
    }));

  return {
    payDate, periodCode: periodCodeOf(payDate), initials: args.initials ?? "MJ", lines, byPool,
    debits: r2(debitsRaw), credits: r2(creditsRaw), ties, invoiced: r2(invoiced), notes,
  };
}

export function money(n: number): string {
  return `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Does the entry agree with the invoices that went to AvidXchange? Same
 *  register, same allocation, same pay period — they must, to the cent. */
export function invoiceTie(e: SkylineEntry, invoiceTotal: number | null | undefined): { ties: boolean; text: string } | null {
  if (invoiceTotal == null || !Number.isFinite(invoiceTotal)) return null;
  const gap = r2(invoiceTotal - e.invoiced);
  return Math.round(gap * 100) === 0
    ? { ties: true, text: `Ties to the ${money(invoiceTotal)} of payroll invoices sent to AvidXchange.` }
    : { ties: false, text: `The invoices sent to AvidXchange total ${money(invoiceTotal)}, but this entry's property share is ${money(e.invoiced)} (invoices ${gap > 0 ? "higher" : "lower"} by ${money(Math.abs(gap))}). Check before importing.` };
}

/** The entry's lines as they go in the import file — every $0 line dropped. */
export const importLines = (e: Pick<SkylineEntry, "lines">): EntryLine[] => e.lines.filter((l) => Math.abs(l.amount) >= 0.005);

/**
 * The import file — a MACHINE IMPORT, deliberately unthemed (as the workbook's
 * Import Report): no header, data from row 1, positional columns
 * JRNL | 2000 | account | initials | date | description | period | amount.
 */
export function skylineEntryXlsx(e: SkylineEntry): Buffer {
  const m = e.payDate.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const date = m ? new Date(Date.UTC(Number(m[3]), Number(m[1]) - 1, Number(m[2]))) : e.payDate;
  // Skyline refuses a file with a $0 row (owner), so a line that came to
  // nothing this payroll (no loans, no HSA …) is left out of the file.
  const rows = importLines(e).map((l) => ["JRNL", 2000, l.account, e.initials, date, l.description, e.periodCode, l.amount]);
  const ws = XLSX.utils.aoa_to_sheet(rows, { cellDates: true, dateNF: "m/d/yyyy" });
  for (let r = 0; r < rows.length; r++) {
    const d = ws[XLSX.utils.encode_cell({ r, c: 4 })];
    if (d) d.z = "m/d/yyyy";
    const a = ws[XLSX.utils.encode_cell({ r, c: 7 })];
    if (a) a.z = "#,##0.00";
  }
  ws["!cols"] = [{ wch: 6 }, { wch: 6 }, { wch: 11 }, { wch: 5 }, { wch: 11 }, { wch: 40 }, { wch: 8 }, { wch: 12 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Import Report");
  return XLSX.write(wb, { type: "buffer", bookType: "xlsx" }) as Buffer;
}
