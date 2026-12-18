// THE PAYROLL BUDGET FLOWS INTO EVERY PROPERTY'S BUDGET (owner: "2010 budget
// need work since theres no salary allocation but we do allocate Drew Alison
// and Randy … that needs to accurately flow through"; "worth doing a check that
// all payroll allocations flow correctly to their respective properties").
//
// The 2010 LIK Payroll Budget already works every employee's gross down to the
// building (`allocatePayroll`). This turns that into what each property's draft
// carries, by GL account:
//   - a fund building (SC / NI LLC / JV III): its office share → Salaries &
//     Wages 6010-8501, its marketing share → Marketing 7110-8501, its maintenance
//     share → Maintenance Salaries 6030-8502 — the accounts the workbook's
//     payroll blocks always used;
//   - LIK Management (2010): everything allocated to LIK Operating + Other →
//     8000-9900 "Payroll & Benefits", the account the 2026 LIK budget carries
//     it on (inside the statement's LIK Management Clearing line);
//   - The Office Works (4900): OW DIRECT is the secretarial staff → Secretarial
//     Salaries 6030-8502, OW INDIRECT the supervisor → Supervisory Salaries
//     6010-8501 — as its 2026 workbook budgets them, whatever the employee's
//     account elsewhere;
//   - Interstate (0800), Butler & Main (9000): office / maintenance →
//     6010-8501 / 6030-8502;
//   - Eastwick: no property code, so nowhere to land — reported, not dropped.
//
// Pure: the draft and the payroll page's flow check both read it.

import { allocatePayroll, type PayrollAllocation, type PayrollBudgetDoc } from "./payrollBudget";
import type { PoolBlock, PoolEntries } from "./payrollPools";

export type PayrollTarget = {
  /** Property code, or null where the entity has none (Eastwick). */
  code: string | null;
  name: string;
  gl: string;
  /** The block the dollars belong to — "Salaries & Wages", "Maintenance Salaries"… */
  label: string;
  annual: number;
  /** The employees' AUTO ALLOWANCES (with the taxes on them) inside this
   *  account — shown as their own "Auto Allowance" row under the salary line
   *  so the salary figure reads as pay (owner: "i dont want it to look like
   *  we are pushing too much through as salaries"). Same GL: it is billed
   *  and booked with payroll. */
  auto?: boolean;
};

export const AUTO_ALLOWANCE_LABEL = "Auto Allowance";

export const LIK_PAYROLL_GL = "8000-9900";
const OFFICE_GL = "6010-8501";
const MAINT_GL = "6030-8502";
export const MARKETING_GL = "7110-8501";
/** The most the funds are charged for marketing payroll in a year. */
export const MARKETING_CAP = 75000;
export const MARKETING_OVER_CAP_LABEL = "Marketing over the $75K cap";

const MISC_KEYS: Record<string, ("likOperating" | "likOther" | "interstate" | "middletown" | "owDirect" | "owIndirect" | "eastwick" | "butlerMain")[]> = {
  "2010": ["likOperating", "likOther"],
  "0800": ["interstate", "middletown"],
  "4900": ["owDirect", "owIndirect"],
  "9000": ["butlerMain"],
  eastwick: ["eastwick"],
};

/** Every dollar of the payroll budget, by the property and GL account it lands on. */
export function payrollTargets(a: PayrollAllocation): PayrollTarget[] {
  const out: PayrollTarget[] = [];
  // THE $75K MARKETING PASS-THROUGH CAP (owner, 12/2026): the funds' share of
  // Alison's Marketing-All is capped at $75,000 in all, split as the marketing
  // is (SC 46% / NI LLC 34% / JV III 20%). What is over the cap is LIK's own,
  // on 2010's Payroll & Benefits — so every dollar still lands.
  let overCap = 0;
  for (const f of a.funds) {
    const cap = a.marketing.total > 0 ? MARKETING_CAP * (a.marketing.byFund[f.fund] || 0) / a.marketing.total : 0;
    const scale = f.marketing > cap && f.marketing > 0 ? cap / f.marketing : 1;
    overCap += f.marketing * (1 - scale);
    for (const r0 of f.rows) {
      const r = { ...r0, marketing: r0.marketing * scale };
      if (r.office) out.push({ code: r.code, name: f.label, gl: OFFICE_GL, label: "Salaries & Wages", annual: r.office });
      // MARKETING lands on the property's Marketing line (7110-8501), as the
      // 2026 workbooks budget it ("From 2026 Payroll Budget") — the actuals
      // arrive there too, billed on the Allocated Expenses. On 6010 it was
      // counted twice: once as salary, once in Marketing grown off actuals.
      if (r.marketing) out.push({ code: r.code, name: f.label, gl: MARKETING_GL, label: "Marketing", annual: r.marketing });
      if (r.maintenance) out.push({ code: r.code, name: f.label, gl: MAINT_GL, label: "Maintenance Salaries", annual: r.maintenance });
    }
  }
  for (const m of a.misc) {
    const keys = MISC_KEYS[m.key] ?? [];
    const office = keys.reduce((s, k) => s + (a.byEntity[k]?.office || 0), 0);
    const maint = keys.reduce((s, k) => s + (a.byEntity[k]?.maintenance || 0), 0);
    if (m.code === "4900") {
      const direct = a.byEntity.owDirect?.total || 0, indirect = a.byEntity.owIndirect?.total || 0;
      if (direct) out.push({ code: "4900", name: m.label, gl: MAINT_GL, label: "Secretarial Salaries", annual: direct });
      if (indirect) out.push({ code: "4900", name: m.label, gl: OFFICE_GL, label: "Supervisory Salaries", annual: indirect });
      continue;
    }
    if (m.code === "2010") {
      // LIK carries its payroll as one Payroll & Benefits figure.
      if (office + maint) out.push({ code: "2010", name: m.label, gl: LIK_PAYROLL_GL, label: "Payroll & Benefits", annual: office + maint });
      if (overCap > 0.005) out.push({ code: "2010", name: m.label, gl: LIK_PAYROLL_GL, label: MARKETING_OVER_CAP_LABEL, annual: overCap });
      continue;
    }
    if (office) out.push({ code: m.code, name: m.label, gl: OFFICE_GL, label: "Salaries & Wages", annual: office });
    if (maint) out.push({ code: m.code, name: m.label, gl: MAINT_GL, label: "Maintenance Salaries", annual: maint });
  }
  if (overCap > 0.005 && !out.some((t) => t.label === MARKETING_OVER_CAP_LABEL)) {
    out.push({ code: "2010", name: "LIK Management", gl: LIK_PAYROLL_GL, label: MARKETING_OVER_CAP_LABEL, annual: overCap });
  }
  return out;
}

/** Every dollar of the payroll budget by property and account, with the auto
 *  allowances split out as their own targets (`auto: true`). The allowance's
 *  share is the doc allocated with and without it — allocation is linear in
 *  each employee's gross, so the two add back to the whole to the cent. */
export function payrollTargetsOf(doc: PayrollBudgetDoc): PayrollTarget[] {
  const full = payrollTargets(allocatePayroll(doc));
  if (!doc.employees.some((e) => e.autoMonthly)) return full;
  const base = payrollTargets(allocatePayroll({ ...doc, employees: doc.employees.map((e) => ({ ...e, autoMonthly: 0 })) }));
  const key = (t: PayrollTarget) => `${t.code ?? ""}|${t.gl}`;
  const baseBy = new Map<string, number>();
  for (const t of base) baseBy.set(key(t), (baseBy.get(key(t)) ?? 0) + t.annual);
  const auto = new Map<string, PayrollTarget>();
  for (const t of full) {
    const k = key(t);
    const a = auto.get(k) ?? { code: t.code, name: t.name, gl: t.gl, label: AUTO_ALLOWANCE_LABEL, annual: 0, auto: true };
    a.annual += t.annual;
    auto.set(k, a);
  }
  const out = [...base];
  for (const [k, a] of auto) {
    const v = a.annual - (baseBy.get(k) ?? 0);
    if (Math.abs(v) >= 0.5) out.push({ ...a, annual: v });
  }
  return out;
}

/** The targets as pool blocks the draft already knows how to lay onto a
 *  property's lines (`applyPools`): one block per GL + label, each property's
 *  share its dollars over the block's total, and the total "entered". */
export function payrollBudgetBlocks(targets: PayrollTarget[], year: number): { blocks: PoolBlock[]; entries: PoolEntries } {
  const by = new Map<string, { gl: string; label: string; rows: Map<string, number> }>();
  for (const t of targets) {
    if (!t.code) continue;
    const key = `pb:${t.gl}|${t.label}`;
    const b = by.get(key) ?? { gl: t.gl, label: t.label, rows: new Map<string, number>() };
    b.rows.set(t.code.toUpperCase(), (b.rows.get(t.code.toUpperCase()) ?? 0) + t.annual);
    by.set(key, b);
  }
  const blocks: PoolBlock[] = [];
  const entries: PoolEntries = {};
  for (const [key, b] of by) {
    const total = [...b.rows.values()].reduce((s, v) => s + v, 0);
    if (!(total > 0)) continue;
    const shares: Record<string, number> = {};
    for (const [code, v] of b.rows) shares[code] = (v / total) * 100;
    blocks.push({ key, label: b.label, gl: b.gl, priorTotal: Math.round(total), shares, note: `From the ${year} Payroll Budget` });
    entries[key] = { annual: total };
  }
  // An Auto Allowance block goes LAST: it is laid on as a row under the
  // salary line its account's other blocks have already set.
  const isAuto = (b: PoolBlock) => b.label === AUTO_ALLOWANCE_LABEL ? 1 : 0;
  return { blocks: blocks.sort((x, y) => isAuto(x) - isAuto(y) || x.gl.localeCompare(y.gl) || x.label.localeCompare(y.label)), entries };
}

// ─── The check: does every allocation land on a budget line? ───────────────
type MappingLike = { sections: { role: string; lines: { label: string; mask: string }[] }[] } | null;

export type PayrollFlowRow = PayrollTarget & {
  /** The budget line the dollars land on — null when they land nowhere. */
  line: string | null;
  /** Why they land nowhere: no property code, no budget, or no line takes the account. */
  problem?: "no-code" | "not-budgeted" | "no-line";
};

/**
 * Every allocation, beside the line of its property's budget it lands on — the
 * SAME rule the draft applies (`applyPools`: the first operating expense line
 * whose mask takes the account). A row that lands nowhere says why, so money
 * never leaves the payroll budget without reaching a property.
 */
export function payrollFlowCheck(
  targets: PayrollTarget[],
  mappingOf: (code: string) => MappingLike,
  isBudgeted: (code: string) => boolean,
  matches: (mask: string, account: string) => boolean,
  expenseRoles: Set<string>,
): PayrollFlowRow[] {
  return targets.map((t) => {
    if (!t.code) return { ...t, line: null, problem: "no-code" as const };
    if (!isBudgeted(t.code)) return { ...t, line: null, problem: "not-budgeted" as const };
    const m = mappingOf(t.code);
    for (const sec of m?.sections ?? []) {
      if (!expenseRoles.has(sec.role)) continue;
      const l = sec.lines.find((x) => x.mask && matches(x.mask, t.gl));
      if (l) return { ...t, line: l.label };
    }
    return { ...t, line: null, problem: "no-line" as const };
  });
}
