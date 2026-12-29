// SNOW BILLED STRAIGHT TO THE TENANT (owner, 12/28/26: the direct invoices are
// "going out"). Nancy's 2026 leases and renewals: Snow Removal Costs "shall be
// excluded from the determination and calculation of Operating Costs" and are
// billed at the tenant's Proportionate Area as the invoices arrive. So from the
// lease's effective month snow is in NEITHER the monthly estimate NOR the
// year-end reconciliation — a tenant paying the invoices would pay it twice.
//
// Pure: shared by the reconciliation, the move-out close-out, the escrow read
// and every place a statement explains itself.

export type SnowDirect = { effectiveMonth: number; effectiveYear: number };

const monthOf = (ex: SnowDirect) => Math.min(12, Math.max(1, Math.round(ex.effectiveMonth)));

/** Snow Removal is GL 6370 (any suffix, incl. a "-95" gross-up variant); the
 *  label is a fallback for oddly-numbered pools. */
export function isSnowAccount(account: string, label: string): boolean {
  return /^6370\b/.test(account) || /snow/i.test(label);
}

/** How much of the year's snow and of the base year's snow stays in Operating
 *  Costs (1 = all of it, 0 = none, all billed direct).
 *
 *  In the year the lease changes, the snow posted BEFORE the effective month
 *  was still an Operating Cost: `months` (the year's snow by month) says how
 *  much, and it is measured against the WHOLE base year, as the old lease did —
 *  snow falls in a few months, so a twelfth-a-month base would be wrong. With
 *  no months to read, both sides go by the calendar. */
export function snowInOpex(ex: SnowDirect | null | undefined, year: number, months?: number[] | null): { actual: number; base: number } {
  if (!ex || year < ex.effectiveYear) return { actual: 1, base: 1 };
  const before = monthOf(ex) - 1;
  if (year > ex.effectiveYear || before === 0) return { actual: 0, base: 0 };
  const total = (months ?? []).reduce((a, n) => a + (n || 0), 0);
  if (total > 0.5) {
    const kept = Math.min(1, Math.max(0, months!.slice(0, before).reduce((a, n) => a + (n || 0), 0) / total));
    return { actual: kept, base: kept > 0 ? 1 : 0 };
  }
  return { actual: before / 12, base: before / 12 };
}

/** A direct snow bill on the tenant's account — never an estimate they paid,
 *  so never credited back as escrow. Skyline's GL carries the charge CODE
 *  ("CAM to 4060-207"), so the bill has to say snow or carry an SN… code. */
export function isDirectSnowBill(ex: SnowDirect | null | undefined, year: number, month: number, text: string): boolean {
  if (!ex) return false;
  if (year < ex.effectiveYear || (year === ex.effectiveYear && month < monthOf(ex))) return false;
  return /snow|plow|salting|de-?icing|\bSN[A-Z]{1,2}\b/i.test(text);
}

/** The one sentence every statement carries about it. */
export function snowDirectNote(ex: SnowDirect, year: number): string {
  if (year > ex.effectiveYear || monthOf(ex) === 1) return "Snow Removal is billed separately under the lease and is not part of this reconciliation.";
  const from = new Date(ex.effectiveYear, monthOf(ex) - 1, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  return `Snow Removal is billed separately under the lease from ${from}; only snow costs before then are in this reconciliation.`;
}
