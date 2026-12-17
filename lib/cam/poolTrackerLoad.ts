// Loads the CAM pool tracker (poolTracker.ts) for every reconciled building:
// its reprojection (the statement's own pool lines), the kept flags sweep, the
// kept prepaid view (insurance / RET against their schedule) and, for the JV
// III buildings, the condo budget's fee.

import "server-only";
import { getJSON } from "@/lib/storage";
import { loadReprojection } from "@/lib/financials/reprojections/load";
import { getReviewSweep } from "@/lib/financials/operating-statements/flagStore";
import { flagItems } from "@/lib/financials/operating-statements/flagTier";
import { CONDO_FEES_PRIOR } from "@/lib/financials/budgets/condoFees";
import type { PrepaidProperty } from "@/lib/financials/prepaids/load";
import { OFFICE_RECON_FIXTURES } from "./office/registry";
import { RETAIL_RECON_FIXTURES } from "./retail/registry";
import { condoCheck, feeCheck, judgePool, poolOf, poolTotals, type PoolBuilding, type PoolCheck } from "./poolTracker";

const usd = (n: number) => "$" + Math.round(Math.abs(n)).toLocaleString("en-US");

/** Every building a CAM / RET reconciliation is run for. */
function buildings(): { code: string; name: string; kind: "office" | "retail" }[] {
  return [
    ...Object.values(OFFICE_RECON_FIXTURES).map((f) => ({ code: f.propertyCode, name: f.name, kind: "office" as const })),
    ...Object.values(RETAIL_RECON_FIXTURES).filter((f) => !f.hidden).map((f) => ({ code: f.propertyCode, name: f.name, kind: "retail" as const })),
  ];
}

/** Insurance and real estate taxes against the prepaid schedule (kept view). */
function prepaidChecks(v: PrepaidProperty | null): PoolCheck[] {
  if (!v) return [];
  const out: PoolCheck[] = [];
  for (const [k, what] of [["ins", "Insurance"], ["ret", "Real estate taxes"]] as const) {
    const kv = v.kinds?.[k];
    if (!kv || (!kv.hasBills && !kv.hasActivity)) continue;
    const off = Math.round(kv.trueUp ?? 0);
    out.push({
      what,
      ok: Math.abs(off) < 100,
      detail: Math.abs(off) < 100 ? "Amortized on the prepaid schedule" : `Booked ${off > 0 ? "under" : "over"} the prepaid schedule by ${usd(off)} — a true-up is due`,
      amount: Math.abs(off),
    });
  }
  if (v.unpaid) out.push({ what: "Tax bills", ok: false, detail: `${v.unpaid} bill${v.unpaid === 1 ? "" : "s"} past due with no payment in the GL` });
  return out;
}

export async function loadPoolTracker(year: number): Promise<PoolBuilding[]> {
  const sweep = await getReviewSweep(year, { anyRules: true, allowStale: true }).catch(() => null);
  const items = sweep ? flagItems(sweep) : [];
  const out: PoolBuilding[] = [];
  for (const b of buildings()) {
    const loaded = await loadReprojection(b.code, year).catch(() => null);
    if (!loaded) continue;
    const rp = loaded.reprojection;
    const { lines, through, recoveries } = poolOf(rp);
    const poolSections = new Set(rp.sections.filter((s) => s.role === "reimbursable-expense").map((s) => s.name));
    const view = (await getJSON("prepaid-view", `${year}-${b.code}`).catch(() => null)) as PrepaidProperty | null;
    const checks: PoolCheck[] = [
      feeCheck(rp),
      condoCheck(rp, CONDO_FEES_PRIOR[year]?.[b.code] ?? null),
      ...prepaidChecks(view),
    ].filter((c): c is PoolCheck => !!c);
    const issues = items
      .filter((i) => i.propertyKey === b.code && poolSections.has(i.section))
      .map((i) => ({ line: i.line, kind: i.kind, why: i.why, amount: Math.round(i.amount), tier: i.tier as "fix" | "look", month: i.monthLabel }))
      .sort((a, c) => (a.tier === c.tier ? c.amount - a.amount : a.tier === "fix" ? -1 : 1));
    const base = { code: b.code, name: b.name, kind: b.kind, through, pool: poolTotals(lines), recoveries, lines: lines.sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff)), checks, issues };
    out.push({ ...base, status: judgePool(base) });
  }
  return out;
}
