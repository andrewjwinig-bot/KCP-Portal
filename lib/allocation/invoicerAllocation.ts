// The Payroll Invoicer's allocation for a pay date (owner, 12/2026: "follow
// the allocation from the 2027 payroll budget for this payroll now … in
// january use the 2027 budgeted payroll allocation"). ONE loader for every
// route that builds payroll invoices (parse, generate, Avid send), so the
// screen, the PDFs and what goes to AvidXchange cannot split differently.
//
//  - Pay date in BUDGET_ALLOCATION_FROM (2027) or later → the WHOLE
//    allocation is that year's payroll budget (as the Payroll Budget page
//    shows it — building SF locked for the year on first use,
//    `payrollFlowLoad.ts`). Only percentages leave the
//    budget; never pay.
//  - Earlier → the allocation workbook, plus anyone on the register it has no
//    row for — or whose row falls short of 100% — from next year's payroll
//    budget (else this year's).

import "server-only";
import { readSecureFile, SECURE_FILES } from "@/lib/secureFiles";
import { parseAllocationWorkbook } from "./parseAllocationWorkbook";
import { allocatedTotal, BUDGET_ALLOCATION_FROM, budgetAllocationTable, fillFromBudget, withEastwickCode } from "./fromPayrollBudget";
import { makeAllocationMatcher } from "../invoicing/buildInvoices";
import { payrollDocForBudgets } from "../financials/budgets/payrollFlowLoad";
import { PROPERTY_DEFS } from "../properties/data";
import type { AllocationTable } from "../types";

export type AllocationSource = {
  /** "workbook" — the workbook alone; "workbook+budget" — some rows filled
   *  from the budget; "budget" — the payroll budget throughout. */
  kind: "workbook" | "workbook+budget" | "budget";
  budgetYear?: number;
  /** Register names whose allocation came from the budget. */
  fromBudget: string[];
};

type RegisterEmp = { name?: string; employeeId?: string | number };

export function payYearOf(payDate?: string | null): number {
  const m = String(payDate ?? "").match(/(\d{4})/);
  return m ? Number(m[1]) : new Date().getFullYear();
}

const NAMES: Record<string, string> = Object.fromEntries(PROPERTY_DEFS.map((p) => [p.id, p.name]));

async function readWorkbook(): Promise<AllocationTable | null> {
  try { return withEastwickCode(parseAllocationWorkbook(await readSecureFile(SECURE_FILES.allocation)), NAMES); } catch { return null; }
}

export async function invoicerAllocation(payDate: string | null | undefined, register: RegisterEmp[]): Promise<{ table: AllocationTable; source: AllocationSource }> {
  const year = payYearOf(payDate);
  const workbook = await readWorkbook();

  if (year >= BUDGET_ALLOCATION_FROM) {
    const pb = await payrollDocForBudgets(year, { lock: true });
    if (!pb?.doc) throw new Error(`The ${year} payroll budget couldn't be read, and from ${BUDGET_ALLOCATION_FROM} payroll is allocated by it.`);
    const table = budgetAllocationTable(pb.doc, register, workbook?.propertyMeta ?? {}, NAMES);
    return { table, source: { kind: "budget", budgetYear: year, fromBudget: table.employees.map((e) => e.name) } };
  }

  if (!workbook) throw new Error("The allocation workbook couldn't be read.");
  const match = makeAllocationMatcher(workbook);
  const missing = register.filter((p) => p.name && !match(p as any));
  // A workbook row short of 100% bills part of someone's pay to no one —
  // Harry's 5% Middletown, which has no property to bill (owner, 12/2026:
  // "we cant actually bill middletown … i dont want to have it unrecovered").
  // Such a row takes next year's budget split instead, if that reaches 100%.
  const short = register.filter((p) => { const w = p.name ? match(p as any) : undefined; return w && allocatedTotal(w) < 0.995; });
  if (!missing.length && !short.length) return { table: workbook, source: { kind: "workbook", fromBudget: [] } };
  for (const y of [year + 1, year]) {
    const pb = await payrollDocForBudgets(y, { lock: true }).catch(() => null);
    if (!pb?.doc) continue;
    const a = fillFromBudget(workbook, pb.doc, missing, NAMES);
    const b = fillFromBudget(a.table, pb.doc, short, NAMES, { onlyComplete: true });
    const filled = [...a.filled, ...b.filled];
    if (filled.length) return { table: b.table, source: { kind: "workbook+budget", budgetYear: y, fromBudget: filled } };
  }
  return { table: workbook, source: { kind: "workbook", fromBudget: [] } };
}
