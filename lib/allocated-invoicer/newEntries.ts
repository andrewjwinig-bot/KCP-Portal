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
  /** Where a new entry came from, when the GLs show it (`originOf`). */
  origin?: EntryOrigin | null;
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
  return withoutRekeyed(out).sort((a, b) => a.month - b.month || a.account.localeCompare(b.account) || (a.date ?? "").localeCompare(b.date ?? ""));
}

/** A charge that only had its ref or description edited between imports (e.g.
 *  Canon's 9/30 bill re-keyed with its invoice # 614334) reads as removed AND
 *  new — same account, date and amount. It was billed once and nets to $0, so
 *  the pair is dropped rather than listed as a credit and a charge (12/3/26). */
function withoutRekeyed(list: EntryChange[]): EntryChange[] {
  const k = (c: EntryChange) => [c.account, c.month, c.date ?? "", Math.round(Math.abs(c.amount) * 100)].join("|");
  const removed = new Map<string, number>();
  for (const c of list) if (c.status === "removed") removed.set(k(c), (removed.get(k(c)) ?? 0) + 1);
  const pairs = new Map<string, number>();
  for (const c of list) {
    if (c.status !== "new") continue;
    const n = removed.get(k(c)) ?? 0;
    if (n > 0) { removed.set(k(c), n - 1); pairs.set(k(c), (pairs.get(k(c)) ?? 0) + 1); }
  }
  const dropNew = new Map(pairs), dropRemoved = new Map(pairs);
  return list.filter((c) => {
    const m = c.status === "new" ? dropNew : dropRemoved;
    const n = m.get(k(c)) ?? 0;
    if (n > 0) { m.set(k(c), n - 1); return false; }
    return true;
  });
}

function change(status: "new" | "removed", acct: string, t: GlTransaction, names: Record<string, string>, sign: number): EntryChange {
  return {
    status, month: t.month, account: acct, accountName: names[acct] ?? "",
    date: t.date, ref: t.ref ?? "", vendor: t.vendor ?? "", description: t.description ?? "",
    amount: Math.round(sign * t.amount * 100) / 100,
  };
}

/** Where a NEW allocated entry came from (owner, 12/3/26: "trace it back from
 *  the old GLs to see what account codes they were before they were
 *  reclassed"). Two kinds of evidence, both from entries the portal holds:
 *   • moved   — an EARLIER 2000 import carried the same entry (month, date,
 *               amount, ref) on another account, and the new file no longer does;
 *   • offset  — the NEW file carries the opposite amount on another account in
 *               the same month (the other side of the reclass entry), matched on
 *               date + ref where it can, else on the amount alone.
 *  Null when neither is found — the entry is new to 2000 outright. */
export type EntryOrigin = { account: string; how: "moved" | "offset"; description: string };

export function originOf(
  c: EntryChange,
  before: Record<string, GlTransaction[]>,
  now: Record<string, GlTransaction[]>,
): EntryOrigin | null {
  if (c.status !== "new") return null;
  // Only an income or expense account can be where a charge was RECLASSED
  // from: the other side of an ordinary bill is Accounts Payable (2110) or
  // cash, which read as a "reclass from 2110" on every late invoice (12/3/26).
  const isPl = (acct: string) => /^[4-9]/.test(acct);
  const cents = (n: number) => Math.round(n * 100);
  const want = cents(c.amount);
  const sameEntry = (t: GlTransaction) => t.month === c.month && cents(t.amount) === want && (t.date ?? "") === (c.date ?? "") && (t.ref ?? "").trim() === c.ref.trim();
  const inNow = (acct: string, t: GlTransaction) => (now[acct] ?? []).some((x) => x.month === t.month && cents(x.amount) === cents(t.amount) && (x.date ?? "") === (t.date ?? "") && (x.ref ?? "").trim() === (t.ref ?? "").trim());
  for (const [acct, list] of Object.entries(before)) {
    if (acct === c.account || !isPl(acct)) continue;
    const hit = list.find((t) => sameEntry(t) && !inNow(acct, t));
    if (hit) return { account: acct, how: "moved", description: hit.description ?? "" };
  }
  const offsets: { acct: string; t: GlTransaction; strong: boolean }[] = [];
  for (const [acct, list] of Object.entries(now)) {
    if (acct === c.account || !isPl(acct)) continue;
    for (const t of list) {
      if (t.month !== c.month || cents(t.amount) !== -want) continue;
      const strong = (t.date ?? "") === (c.date ?? "") && ((t.ref ?? "").trim() === c.ref.trim() || !c.ref.trim());
      offsets.push({ acct, t, strong });
    }
  }
  const pick = offsets.find((o) => o.strong) ?? (offsets.length === 1 ? offsets[0] : null);
  return pick ? { account: pick.acct, how: "offset", description: pick.t.description ?? "" } : null;
}
