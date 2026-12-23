// The payroll budget as the BUDGETS and the PAYROLL INVOICER read it — the
// stored (or seeded) doc with each building's square footage laid on
// (`withRollSqft`), so a building's share on the Payroll Budget page, in its
// draft and on the payroll invoices cannot differ.
//
// SQUARE FOOTAGE IS LOCKED FOR THE YEAR once the invoicer first allocates by
// that year's budget (owner, 12/2026: "lets just follow the budgeted line …
// we rarely change allocations midyear"). Before that it is the live rent
// roll; after, a rent-roll change no longer moves anyone's building shares.
// An allocation % changed on the page still takes effect on the next payroll.

import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import { getPayrollBudget } from "./payrollBudgetStore";
import { withRollSqft, type PayrollBudgetDoc } from "./payrollBudget";
import { resolveCurrentRentroll } from "@/lib/rentroll/current";

const LOCK = "payroll-alloc-sqft";

/** Each property's rentable SF off the current rent roll. */
export async function rollSqft(): Promise<Record<string, number>> {
  const roll = await resolveCurrentRentroll().catch(() => null);
  const out: Record<string, number> = {};
  for (const p of roll?.properties ?? []) if (p.totalSqft > 0) out[p.propertyCode] = p.totalSqft;
  return out;
}

export type SqftLock = { sqft: Record<string, number>; lockedAt: string };

/** The year's building SF: the lock if there is one, else the live rent
 *  roll — which `lock` then records as the year's. */
export async function sqftForYear(year: number, opts: { lock?: boolean } = {}): Promise<{ sqft: Record<string, number>; lockedAt: string | null }> {
  const locked = (await getJSON(LOCK, String(year)).catch(() => null)) as SqftLock | null;
  if (locked?.sqft && Object.keys(locked.sqft).length) return { sqft: locked.sqft, lockedAt: locked.lockedAt };
  const live = await rollSqft();
  if (opts.lock && Object.keys(live).length) {
    const lockedAt = new Date().toISOString();
    await storeJSON(LOCK, String(year), { sqft: live, lockedAt } satisfies SqftLock);
    return { sqft: live, lockedAt };
  }
  return { sqft: live, lockedAt: null };
}

export async function payrollDocForBudgets(year: number, opts: { lock?: boolean } = {}): Promise<{ doc: PayrollBudgetDoc; seeded: boolean; sqftLockedAt: string | null } | null> {
  const pb = await getPayrollBudget(year).catch(() => null);
  if (!pb?.doc) return null;
  const { sqft, lockedAt } = await sqftForYear(year, opts);
  return { doc: withRollSqft(pb.doc, sqft), seeded: pb.seeded, sqftLockedAt: lockedAt };
}
