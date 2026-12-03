// WHAT A 2000 IMPORT ADDED TO THE ALLOCATED BUCKET (owner, 12/3/26: "i need to
// know what new transactions got allocated … right now i have no idea what got
// added into the bucket"). Compares the NEWEST 2000 G&A GL upload with every
// upload before it, entry by entry, on the allocated accounts (-9301 / -9302 /
// -9303): an entry in the new file the earlier ones never carried is NEW; one
// they carried and the new file does not is REMOVED (reclassed out / voided).
// Those two lists are exactly what a late-charge true-up bills. Each entry is
// split to the properties by ALLOC_PCT, as the invoices split it.
// `diffEntries` is pure — pinned by newEntries.test.ts.

import type { GlTransaction } from "@/lib/financials/operating-statements/glParser";

export type EntryChange = {
  status: "new" | "removed";
  month: number;
  account: string;
  accountName: string;
  date: string | null;
  ref: string;
  vendor: string;
  description: string;
  /** Signed effect on the bucket — a removed entry is its negative. */
  amount: number;
};

const ALLOCATED = /-(9301|9302|9303)$/;
const key = (acct: string, t: GlTransaction) =>
  [acct, t.month, t.date ?? "", (t.ref ?? "").trim(), (t.vendor ?? "").trim(), (t.description ?? "").trim(), (Math.round(t.amount * 100) / 100).toFixed(2)].join("|");

/** Entries in `now` that `before` lacks (new) and the reverse (removed), as
 *  multisets, limited to the allocated accounts and to `months`. */
export function diffEntries(
  before: Record<string, GlTransaction[]>,
  now: Record<string, GlTransaction[]>,
  months: Set<number>,
  names: Record<string, string> = {},
): EntryChange[] {
  const out: EntryChange[] = [];
  const accts = new Set([...Object.keys(before), ...Object.keys(now)].filter((a) => ALLOCATED.test(a)));
  for (const acct of [...accts].sort()) {
    const b = (before[acct] ?? []).filter((t) => months.has(t.month));
    const n = (now[acct] ?? []).filter((t) => months.has(t.month));
    const left = new Map<string, number>();
    for (const t of b) left.set(key(acct, t), (left.get(key(acct, t)) ?? 0) + 1);
    const matched = new Map<string, number>();
    for (const t of n) {
      const k = key(acct, t);
      const c = left.get(k) ?? 0;
      if (c > 0) { left.set(k, c - 1); matched.set(k, (matched.get(k) ?? 0) + 1); }
      else out.push(change("new", acct, t, names, 1));
    }
    const used = new Map(matched);
    for (const t of b) {
      const k = key(acct, t);
      const c = used.get(k) ?? 0;
      if (c > 0) used.set(k, c - 1);
      else out.push(change("removed", acct, t, names, -1));
    }
  }
  return out.sort((a, b) => a.month - b.month || a.account.localeCompare(b.account) || (a.date ?? "").localeCompare(b.date ?? ""));
}

function change(status: "new" | "removed", acct: string, t: GlTransaction, names: Record<string, string>, sign: number): EntryChange {
  return {
    status, month: t.month, account: acct, accountName: names[acct] ?? "",
    date: t.date, ref: t.ref ?? "", vendor: t.vendor ?? "", description: t.description ?? "",
    amount: Math.round(sign * t.amount * 100) / 100,
  };
}
