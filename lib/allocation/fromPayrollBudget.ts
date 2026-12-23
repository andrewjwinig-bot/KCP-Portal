// The Payroll Invoicer's allocation, read from the LIK PAYROLL BUDGET (owner,
// 12/2026: Randy Lee was in the 2027 payroll budget but not in the employee
// allocation workbook — "follow the allocation from the 2027 payroll budget
// for this payroll now … and then in january use the 2027 budgeted payroll
// allocation … since thats the budgeted allocation we should follow it").
//
// Each budget employee becomes one allocation row: entity % × the fund's
// building share on the budget's own basis (office / maintenance; Marketing
// stays its own column, billed through the Allocated Expenses),
// exactly as `employeesForBuilding` lands the dollars — so the invoices split
// pay the way the budget does. Recoverable = the maintenance group (6030-8502).
// Middletown has no property code and is left off, as in the workbook (Harry's
// ~95% is the accepted gap). Pure; the loader is `invoicerAllocation.ts`.

import type { AllocationEmployee, AllocationTable } from "../types";
import { EASTWICK_CODE, fundShares, type FundKey, type PayrollBudgetDoc, type PayrollEmployee } from "../financials/budgets/payrollBudget";

/** Pay dates in this year and later take the WHOLE allocation from the
 *  payroll budget; earlier ones read the workbook, filling only anyone it is
 *  missing from the budget. */
export const BUDGET_ALLOCATION_FROM = 2027;

const FUNDS: FundKey[] = ["sc", "niLlc", "jv3"];

/** "Lee, Randolph" / "LEE, RANDOLPH J" / "Randolph Lee" → first + last tokens. */
export function nameParts(raw: string): { first: string; last: string[]; all: string[] } {
  const clean = (s: string) => s.replace(/\s*Default\s*-\s*#\d+\s*$/i, "").toLowerCase().replace(/[^a-z\s,-]/g, " ");
  const s = clean(raw);
  const toks = (x: string) => x.split(/[\s-]+/).filter(Boolean);
  if (s.includes(",")) {
    const [l, f] = s.split(",", 2);
    return { first: toks(f)[0] ?? "", last: toks(l), all: [...toks(l), ...toks(f)] };
  }
  const t = toks(s);
  return { first: t[0] ?? "", last: t.slice(-1), all: t };
}

/** Same person: first names agree and the budget's surname is in the other. */
export function samePerson(budgetName: string, otherName: string): boolean {
  const a = nameParts(budgetName), b = nameParts(otherName);
  if (!a.first || !b.first || a.first !== b.first) return false;
  const surname = a.last[a.last.length - 1];
  return !!surname && b.all.includes(surname);
}

/** One budget employee's share of each property code (fractions of 1). */
export function employeeShares(doc: PayrollBudgetDoc, e: PayrollEmployee): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (k: string, v: number) => { if (v > 0) out[k] = (out[k] || 0) + v; };
  const pct = (k: keyof PayrollEmployee["alloc"]) => (e.alloc?.[k] || 0) / 100;
  for (const f of FUNDS) {
    const t = doc.funds[f];
    const own = fundShares(t, e.group === "maintenance" ? t.basis.maintenance : t.basis.office);
    for (const [code, sh] of Object.entries(own)) add(code, pct(f) * sh);
  }
  // Marketing is NOT spread to the buildings here: it posts to 2000's
  // 7110-9301 (the Skyline payroll entry) and reaches the properties on the
  // ALLOCATED EXPENSES invoices. Kept as the workbook's own "Marketing"
  // column, which the payroll invoices skip — spreading it billed it twice
  // (owner, 12/2026, "i dont want to create a mismatch down the road").
  add("Marketing", pct("marketing"));
  add("2010", pct("likOperating") + pct("likOther"));
  add("4900", pct("owDirect") + pct("owIndirect"));
  add("0800", pct("interstate"));
  add("9000", pct("butlerMain"));
  add(EASTWICK_CODE, pct("eastwick"));
  // Middletown: no property code, never invoiced (see the header).
  for (const k of Object.keys(out)) out[k] = Math.round(out[k] * 1e8) / 1e8;
  return out;
}

/** The budget's entity split as the Skyline payroll entry's cost pools.
 *  Butler & Main has none (owner: it receives no portion) — a share keyed
 *  there is left out and the entry posts it to Other, saying so. */
export function entityPools(e: PayrollEmployee): NonNullable<AllocationEmployee["pools"]> {
  const a = e.alloc ?? {};
  const f = (...k: (keyof typeof a)[]) => k.reduce((s, x) => s + (a[x] || 0), 0) / 100;
  const out: NonNullable<AllocationEmployee["pools"]> = {
    lik: f("likOperating", "likOther"), jv3: f("jv3"), niLlc: f("niLlc"), sc: f("sc"),
    ow: f("owDirect", "owIndirect"), marketing: f("marketing"), other: f("interstate", "middletown", "eastwick"),
  };
  for (const k of Object.keys(out) as (keyof typeof out)[]) if (!out[k]) delete out[k];
  return out;
}

/** A budget employee as an allocation row, named as the register names them
 *  where they are on it, so the invoicer's own matcher finds them. */
export function budgetRow(doc: PayrollBudgetDoc, e: PayrollEmployee, registerName?: string): AllocationEmployee {
  const top = employeeShares(doc, e);
  return { name: registerName ?? e.name, recoverable: e.group === "maintenance", top, allocations: top, marketingToGroups: {}, source: "budget", pools: entityPools(e) };
}

/** The workbook's "Eastwick" column is a NAME, not a code — it is 9200. Its
 *  rows are re-keyed to the code, so the invoice says 9200. Never matched by
 *  label: 1500 is ALSO called Eastwick, and looking the name up there put
 *  9200's share of the 12/16/26 payroll on 1500's invoice. */
export function withEastwickCode(table: AllocationTable, names: Record<string, string> = {}): AllocationTable {
  const isEastwick = (k: string) => /eastwick/i.test(k) && !/^\s*1500\b/.test(k);
  const fix = (m: Record<string, number>) => {
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(m ?? {})) { const c = isEastwick(k) ? EASTWICK_CODE : k; out[c] = (out[c] || 0) + v; }
    return out;
  };
  const employees = table.employees.map((e) => { const top = fix(e.top ?? e.allocations); return { ...e, top, allocations: top }; });
  const propertyMeta = Object.fromEntries(Object.entries(table.propertyMeta).filter(([k]) => !isEastwick(k)));
  propertyMeta[EASTWICK_CODE] = { code: EASTWICK_CODE, label: names[EASTWICK_CODE] ?? "Eastwick JV XII" };
  return { ...table, employees, propertyMeta };
}

type RegisterEmp = { name?: string; employeeId?: string | number };

/** The WHOLE table from the budget (January 2027 on). Labels come from the
 *  workbook's property list where it has them, else `names`. */
export function budgetAllocationTable(
  doc: PayrollBudgetDoc, register: RegisterEmp[], baseMeta: AllocationTable["propertyMeta"] = {}, names: Record<string, string> = {},
): AllocationTable {
  const employees = doc.employees.map((e) => {
    const r = register.find((p) => p.name && samePerson(e.name, p.name));
    return budgetRow(doc, e, r?.name);
  });
  return { employees, prs: { salaryREC: {}, salaryNR: {} }, propertyMeta: metaFor(employees, baseMeta, names) };
}

/** The workbook, plus a budget row for anyone on the register it has no row
 *  for (and the budget does). Returns the names filled. */
/** What share of a row's pay the invoicer bills (1 = all of it). */
export function allocatedTotal(e: AllocationEmployee): number {
  return Object.values(e.allocations ?? {}).reduce((a, v) => a + (Number(v) || 0), 0);
}

export function fillFromBudget(
  table: AllocationTable, doc: PayrollBudgetDoc, missing: RegisterEmp[], names: Record<string, string> = {},
  opts: { onlyComplete?: boolean } = {},
): { table: AllocationTable; filled: string[] } {
  const add: AllocationEmployee[] = [];
  for (const p of missing) {
    const e = p.name ? doc.employees.find((x) => samePerson(x.name, p.name!)) : undefined;
    if (!e) continue;
    const row = budgetRow(doc, e, p.name);
    // A row replacing a short workbook row must itself reach 100%.
    if (opts.onlyComplete && Math.abs(allocatedTotal(row) - 1) > 0.005) continue;
    add.push(row);
  }
  if (!add.length) return { table, filled: [] };
  const replaced = (w: AllocationEmployee) => add.some((a) => samePerson(a.name, w.name) || (a.employeeId != null && String(a.employeeId) === String(w.employeeId)));
  const employees = [...table.employees.filter((w) => !replaced(w)), ...add];
  return { table: { ...table, employees, propertyMeta: metaFor(employees, table.propertyMeta, names) }, filled: add.map((a) => a.name) };
}

function metaFor(employees: AllocationEmployee[], base: AllocationTable["propertyMeta"], names: Record<string, string>) {
  const meta = { ...base };
  for (const e of employees) for (const k of Object.keys(e.top ?? {})) {
    if (!meta[k]) meta[k] = { code: k, label: names[k] ?? k };
  }
  return meta;
}
