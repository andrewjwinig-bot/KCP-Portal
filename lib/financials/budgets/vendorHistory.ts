// Every charge a GL vendor has billed a property, across every year imported —
// the actuals a GL-priced budget item stands on (owner, 12/2026: "if we base
// it on actuals lets be able to pull up all the actuals").
import "server-only";
import { assembledTransactions, listFullGls } from "@/lib/financials/operating-statements/statementStore";
import { vendorKey, vendorOfTx } from "./glContractPricing";

export type VendorCharge = { year: number; month: number; date: string | null; account: string; description: string; ref: string; amount: number };
/** `postedThrough`: the last month the property's GL has posted that year —
 *  a month after it is not posted yet, not $0 (owner: "only show posted
 *  months … no need to show them as 0"). */
export type VendorHistory = { vendor: string; years: { year: number; months: number[]; total: number; postedThrough: number }[]; charges: VendorCharge[] };

export async function vendorHistory(key: string, vendor: string, accounts?: string[] | null): Promise<VendorHistory> {
  const all = await listFullGls();
  const want = vendorKey(vendor);
  const only = accounts?.length ? new Set(accounts) : null;
  const years = [...new Set(all.map((g) => g.year))].sort((a, b) => a - b);
  const charges: VendorCharge[] = [];
  const posted = new Map<number, number>();
  for (const year of years) {
    const byAcct = await assembledTransactions(key, year, all).catch(() => ({} as Awaited<ReturnType<typeof assembledTransactions>>));
    let through = 0;
    for (const txs of Object.values(byAcct)) for (const t of txs) if (t.month > through && t.month <= 12) through = t.month;
    posted.set(year, through);
    for (const [account, txs] of Object.entries(byAcct)) {
      if (only && !only.has(account)) continue;
      for (const t of txs) {
        const v = vendorOfTx(t);
        if (!v || vendorKey(v) !== want) continue;
        charges.push({ year, month: t.month, date: t.date, account, description: t.description, ref: t.ref, amount: t.amount });
      }
    }
  }
  const byYear = new Map<number, number[]>();
  for (const c of charges) {
    const m = byYear.get(c.year) ?? new Array(12).fill(0);
    if (c.month >= 1 && c.month <= 12) m[c.month - 1] += c.amount;
    byYear.set(c.year, m);
  }
  charges.sort((a, b) => b.year - a.year || b.month - a.month || String(b.date).localeCompare(String(a.date)));
  return {
    vendor,
    years: [...byYear.entries()].sort((a, b) => a[0] - b[0]).map(([year, months]) => ({
      year, months: months.map((v) => Math.round(v * 100) / 100), total: Math.round(months.reduce((a, v) => a + v, 0) * 100) / 100,
      postedThrough: posted.get(year) || 12,
    })),
    charges,
  };
}
