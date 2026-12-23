// LIK'S INSURANCE, BILLED BACK TO THE PROPERTIES ONCE A YEAR (owner, 12/21/26:
// "they should all follow the same allocation to the properties … bill it once
// and recoup it all at once … less headache and coding and room for mistakes").
//
// Howden bills LIK Management for workers comp and four corporate policies
// (professional liability, employment practices, cyber, fiduciary) in one
// invoice. Each policy's full amount is split by the PAYROLL BUDGET'S
// allocation, weighted by wages — each employee's share of total pay, then
// that employee's allocation % down to the buildings exactly as the payroll
// budget lands their pay (fund → building on the fund's basis, Marketing-All
// through the marketing split). One invoice per property, sent once.
//
//   - Workers comp follows the pay it insures: 6010-8501 for office staff,
//     6030-8502 (recoverable) for maintenance, 7110-8501 for the marketing
//     share; The Office Works' direct staff 6030-8502, indirect 6010-8501.
//   - The corporate policies are LIK's overhead: 6510-8501 Insurance,
//     non-recoverable.
//   - 2010 (LIK Management) is INVOICED its own share like any property
//     (owner, 12/22/26: "there should be an invoice for it" — the bill sits on
//     2000), workers comp on its Payroll & Benefits; its invoice takes the
//     rounding. Eastwick is 9200. Only a share with no property to bill
//     (Middletown) is not invoiced.
//
// Pure; the route is /api/financials/budgets/payroll/insurance.

import { EASTWICK_CODE, fundShares, wagesOf, type FundKey, type PayrollBudgetDoc, type PayrollEmployee } from "./payrollBudget";

export type BillBackPolicy = {
  id: string;
  line: string;
  carrier: string;
  policyNo: string;
  /** Premium + fees and taxes, as invoiced. */
  amount: number;
  kind: "workComp" | "corporate";
};

export type InsuranceBill = {
  /** Store key and the AvidXchange period: "ins-2026-27". */
  id: string;
  vendor: string;
  invoiceNo: string;
  invoiceDate: string;
  policyStart: string;
  policyEnd: string;
  /** The payroll budget year whose allocation splits it. */
  payrollYear: number;
  policies: BillBackPolicy[];
};

/** Howden invoice #16580 (12/2/26), the 11/1/26 – 11/1/27 policy year. */
export const INSURANCE_BILL_SEED: InsuranceBill = {
  id: "ins-2026-27",
  vendor: "Howden US Specialty",
  invoiceNo: "16580",
  invoiceDate: "2026-12-02",
  policyStart: "2026-11-01",
  policyEnd: "2027-11-01",
  payrollYear: 2027,
  policies: [
    { id: "wc", line: "Workers' Compensation", carrier: "Sompo America", policyNo: "MWR30115899600", amount: 2549, kind: "workComp" },
    { id: "mpl", line: "Miscellaneous Professional Liability", carrier: "Westchester Fire", policyNo: "G24152339 017", amount: 9640, kind: "corporate" },
    { id: "epl", line: "Employment Practices Liability", carrier: "Zurich American", policyNo: "MPL 1064734-09", amount: 5394, kind: "corporate" },
    { id: "cyber", line: "Cyber", carrier: "At-Bay Specialty", policyNo: "AB-6630994-01", amount: 2871.96, kind: "corporate" },
    { id: "fiduciary", line: "Fiduciary Liability", carrier: "Federal (Chubb)", policyNo: "J06372582", amount: 1920, kind: "corporate" },
  ],
};

/** Where the payroll budget's workers comp figure comes from, in words — the
 *  invoice only while the premium IS the invoice's; null with no premium. */
export function workCompSource(doc: Pick<PayrollBudgetDoc, "year" | "workCompPremium">): string | null {
  const p = doc.workCompPremium || 0;
  if (!(p > 0)) return null;
  const usd = "$" + p.toLocaleString("en-US", { minimumFractionDigits: p % 1 ? 2 : 0, maximumFractionDigits: 2 });
  const us = (iso: string) => { const [y, m, d] = iso.split("-"); return [Number(m), Number(d), y.slice(2)].join("/"); };
  const how = "split across employees by share of pay.";
  const b = INSURANCE_BILL_SEED, wc = b.policies.find((x) => x.kind === "workComp");
  if (wc && doc.year === b.payrollYear && Math.abs(wc.amount - p) < 0.005) {
    return `Workers' comp: ${usd} premium from Howden invoice #${b.invoiceNo} (${us(b.invoiceDate)}), ${wc.carrier} policy ${wc.policyNo}, ${us(b.policyStart)} to ${us(b.policyEnd)}, ${how}`;
  }
  return `Workers' comp: ${usd} premium, typed in, ${how}`;
}

/** The corporate policies post to the property's INSURANCE, non-recoverable
 *  (owner, 12/21/26: "put it in their insurance line … allocated") — never
 *  in what tenants reimburse. */
export const CORPORATE_ACCOUNT = "6510-8501";
const ACCT = { office: "6010-8501", maintenance: "6030-8502", marketing: "7110-8501" } as const;
/** LIK Management carries its payroll on one account, so its workers comp goes there. */
const LIK_CODE = "2010", LIK_WC_ACCOUNT = "8000-9900";

export type BillBackLine = { policyId: string; line: string; account: string; amount: number };
export type BillBackProperty = { code: string; lines: BillBackLine[]; total: number; share: number };
export type BillBackSplit = {
  properties: BillBackProperty[];
  /** Not invoiced: a share with no property code (Middletown). */
  retained: { label: string; amount: number }[];
  retainedTotal: number;
  billed: number;
  total: number;
};

const FUNDS: FundKey[] = ["sc", "niLlc", "jv3"];

/** One employee's dollars, by (code, kind of pay), for a share of `amount`. */
function employeeCells(doc: PayrollBudgetDoc, e: PayrollEmployee, amount: number, out: Map<string, number>, retained: Record<string, number>) {
  const pct = (k: keyof PayrollEmployee["alloc"]) => (e.alloc?.[k] || 0) / 100;
  const group = e.group === "maintenance" ? "maintenance" : "office";
  const add = (code: string, kind: keyof typeof ACCT, v: number) => {
    if (!v) return;
    const key = `${code}|${kind}`;
    out.set(key, (out.get(key) || 0) + v);
  };
  for (const f of FUNDS) {
    const t = doc.funds[f];
    const sh = fundShares(t, group === "maintenance" ? t.basis.maintenance : t.basis.office);
    for (const [code, s] of Object.entries(sh)) add(code, group, amount * pct(f) * s);
  }
  const mkt = amount * pct("marketing");
  const splitTot = FUNDS.reduce((a, f) => a + (doc.marketingSplit[f] || 0), 0);
  if (mkt && splitTot) {
    for (const f of FUNDS) {
      const t = doc.funds[f];
      for (const [code, s] of Object.entries(fundShares(t, t.basis.marketing))) add(code, "marketing", mkt * ((doc.marketingSplit[f] || 0) / splitTot) * s);
    }
  } else if (mkt) retained["Marketing (no split)"] = (retained["Marketing (no split)"] || 0) + mkt;
  add("4900", "maintenance", amount * pct("owDirect"));
  add("4900", "office", amount * pct("owIndirect"));
  add("0800", group, amount * pct("interstate"));
  add("9000", group, amount * pct("butlerMain"));
  const keep = (label: string, v: number) => { if (v) retained[label] = (retained[label] || 0) + v; };
  add(LIK_CODE, group, amount * (pct("likOperating") + pct("likOther")));
  add(EASTWICK_CODE, group, amount * pct("eastwick"));
  keep("Middletown (no property code)", amount * pct("middletown"));
  // Anyone allocated short of 100% leaves the rest with LIK.
  const allocated = Object.values(e.alloc ?? {}).reduce((a, v) => a + (v || 0), 0) / 100;
  if (allocated < 1) add(LIK_CODE, group, amount * (1 - allocated));
}

/** Every policy split to the properties, to the cent. */
export function billBackSplit(doc: PayrollBudgetDoc, bill: InsuranceBill): BillBackSplit {
  const wages = doc.employees.map(wagesOf);
  const W = wages.reduce((a, v) => a + v, 0);
  const byCode = new Map<string, BillBackLine[]>();
  const retainedBy: Record<string, number> = {};
  let total = 0, billed = 0;
  for (const p of bill.policies) {
    const amt = Math.round((p.amount || 0) * 100) / 100;
    if (!(amt > 0)) continue;
    total += amt;
    const cells = new Map<string, number>();
    const kept: Record<string, number> = {};
    if (!(W > 0)) { retainedBy["No payroll to split by"] = (retainedBy["No payroll to split by"] || 0) + amt; continue; }
    doc.employees.forEach((e, i) => employeeCells(doc, e, (amt * wages[i]) / W, cells, kept));
    let policyBilled = 0;
    const put = (code: string, account: string, cents: number) => {
      const lines = byCode.get(code) ?? [];
      const same = lines.find((l) => l.policyId === p.id && l.account === account);
      if (same) same.amount = Math.round((same.amount + cents) * 100) / 100;
      else lines.push({ policyId: p.id, line: p.line, account, amount: cents });
      byCode.set(code, lines);
      policyBilled += cents;
    };
    const likAccount = p.kind === "workComp" ? LIK_WC_ACCOUNT : CORPORATE_ACCOUNT;
    for (const [key, v] of cells) {
      const [code, kind] = key.split("|") as [string, keyof typeof ACCT];
      const cents = Math.round(v * 100) / 100;
      if (!cents) continue;
      put(code, code === LIK_CODE ? likAccount : p.kind === "workComp" ? ACCT[kind] : CORPORATE_ACCOUNT, cents);
    }
    let keptTotal = 0;
    for (const [label, v] of Object.entries(kept)) { const cents = Math.round(v * 100) / 100; retainedBy[label] = (retainedBy[label] || 0) + cents; keptTotal += cents; }
    // The rounding goes on LIK's own invoice, so billed + not invoiced = the policy.
    const pennies = Math.round((amt - policyBilled - keptTotal) * 100) / 100;
    if (pennies) put(LIK_CODE, likAccount, pennies);
    billed += policyBilled;
  }
  const r2 = (n: number) => Math.round(n * 100) / 100;
  billed = r2(billed); total = r2(total);
  const properties = [...byCode.entries()]
    .map(([code, lines]) => {
      const t = r2(lines.reduce((a, l) => a + l.amount, 0));
      return { code, lines, total: t, share: total ? t / total : 0 };
    })
    .filter((p) => p.total > 0)
    .sort((a, b) => a.code.localeCompare(b.code));
  const retained = Object.entries(retainedBy).map(([label, amount]) => ({ label, amount: r2(amount) })).filter((r) => Math.abs(r.amount) >= 0.01);
  const retainedTotal = r2(total - billed);
  return { properties, retained, retainedTotal, billed, total };
}

/** `IN` + property + the policy year's first MMYY — the same building and
 *  policy year always carry the same number, so Avid's duplicate check holds. */
export function insuranceInvoiceNumber(code: string, bill: Pick<InsuranceBill, "policyStart">): string {
  const [y, m] = bill.policyStart.split("-");
  return `IN${code}${m}${y.slice(2)}`;
}

export const policyYearLabel = (b: Pick<InsuranceBill, "policyStart" | "policyEnd">) => {
  const mdy = (s: string) => { const [y, m, d] = s.split("-"); return `${Number(m)}/${Number(d)}/${y.slice(2)}`; };
  return `${mdy(b.policyStart)} – ${mdy(b.policyEnd)}`;
};

/** A bill as saved — only the policy amounts and lines are kept from the client. */
export function sanitizeBill(raw: any, base: InsuranceBill = INSURANCE_BILL_SEED): InsuranceBill {
  const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) && x >= 0 ? Math.round(x * 100) / 100 : 0; };
  const policies = (Array.isArray(raw?.policies) ? raw.policies : base.policies).slice(0, 20).map((p: any, i: number) => ({
    id: String(p?.id ?? `p${i}`).slice(0, 40),
    line: String(p?.line ?? "").slice(0, 80) || "Policy",
    carrier: String(p?.carrier ?? "").slice(0, 80),
    policyNo: String(p?.policyNo ?? "").slice(0, 60),
    amount: n(p?.amount),
    kind: p?.kind === "workComp" ? "workComp" as const : "corporate" as const,
  }));
  return { ...base, policies };
}

/** The budget year's Allocated LIK Policies for one property: its share of the
 *  CORPORATE policies on this bill, +3% for the next renewal, in the month the
 *  policy starts (November). Workers comp is left out — it rides the salaries
 *  through the payroll budget. Null where the property is billed none. */
export function allocatedPoliciesRow(split: BillBackSplit, bill: InsuranceBill, code: string, growth = 1.03): { months: number[]; note: string; current: number } | null {
  const p = split.properties.find((x) => x.code === String(code));
  if (!p) return null;
  const corporate = new Set(bill.policies.filter((q) => q.kind !== "workComp").map((q) => q.id));
  const current = p.lines.filter((l) => corporate.has(l.policyId)).reduce((a, l) => a + l.amount, 0);
  if (current < 0.5) return null;
  const startMonth = Number(String(bill.policyStart).slice(5, 7)) || 11;
  const months = new Array(12).fill(0);
  months[startMonth - 1] = Math.round(current * growth);
  const names = bill.policies.filter((q) => q.kind !== "workComp").map((q) => q.line).join(", ");
  const monthName = new Date(Date.UTC(2000, startMonth - 1, 1)).toLocaleString("en-US", { month: "long", timeZone: "UTC" });
  const dollars = "$" + Math.round(current).toLocaleString("en-US");
  return {
    months, current,
    note: (p.share * 100).toFixed(2) + "% of LIK's corporate policies (" + names + ") — " + bill.vendor + " #" + bill.invoiceNo + ", " + dollars
      + " this year; +" + Math.round((growth - 1) * 100) + "% for the next renewal, billed once in " + monthName + ". Out of every tenant pool.",
  };
}
