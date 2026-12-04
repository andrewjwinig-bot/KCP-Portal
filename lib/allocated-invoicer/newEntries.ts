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
import { isCashAccount } from "@/lib/financials/cashAccounts";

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
 *  reclassed"; and "add the 2010 and balance sheet trace"). Evidence, in order,
 *  all from GLs the portal holds:
 *   1. 2000's income / expense accounts — moved (an EARLIER 2000 import carried
 *      the same entry there, the new one does not) or offset (the new file
 *      carries the opposite amount there, the other side of the reclass);
 *   2. another entity's books (2010) — the same entry on one of ITS income /
 *      expense accounts, moved out or credited back the same way;
 *   3. 2000's balance sheet — suspense, prepaid, accrual, intercompany —
 *      never payables (21xx) or cash, which are the other side of an ordinary
 *      bill. Read as "booked against", not a reclass.
 *  Outside 2000's income / expense accounts an offset must match on the date or
 *  ref, never on the amount alone. Null when nothing is found. */
export type EntryOrigin = {
  account: string;
  how: "moved" | "offset";
  description: string;
  /** The entity's books it was found in, when not 2000's (e.g. "2010"). */
  entity?: string;
  accountName?: string;
  /** reclass — from an income / expense account; balance — the 2000 balance-sheet account it was booked against. */
  kind: "reclass" | "balance";
};

export type OriginBook = { entity: string; before: Record<string, GlTransaction[]>; now: Record<string, GlTransaction[]>; names?: Record<string, string> };

const isPl = (acct: string) => /^[4-9]/.test(acct);
const cents = (n: number) => Math.round(n * 100);
const isBalanceSource = (acct: string, names: Record<string, string>) => !isPl(acct) && !/^21\d\d-/.test(acct) && !isCashAccount(acct, names[acct] ?? "");

function trace(
  c: EntryChange,
  before: Record<string, GlTransaction[]>,
  now: Record<string, GlTransaction[]>,
  eligible: (acct: string) => boolean,
  amountAlone: boolean,
): { account: string; how: "moved" | "offset"; description: string } | null {
  const want = cents(c.amount);
  const sameEntry = (t: GlTransaction) => t.month === c.month && cents(t.amount) === want && (t.date ?? "") === (c.date ?? "") && (t.ref ?? "").trim() === c.ref.trim();
  const inNow = (acct: string, t: GlTransaction) => (now[acct] ?? []).some((x) => x.month === t.month && cents(x.amount) === cents(t.amount) && (x.date ?? "") === (t.date ?? "") && (x.ref ?? "").trim() === (t.ref ?? "").trim());
  for (const [acct, list] of Object.entries(before)) {
    if (acct === c.account || !eligible(acct)) continue;
    const hit = list.find((t) => sameEntry(t) && !inNow(acct, t));
    if (hit) return { account: acct, how: "moved", description: hit.description ?? "" };
  }
  const offsets: { acct: string; t: GlTransaction; strong: boolean }[] = [];
  for (const [acct, list] of Object.entries(now)) {
    if (acct === c.account || !eligible(acct)) continue;
    for (const t of list) {
      if (t.month !== c.month || cents(t.amount) !== -want) continue;
      const sameDate = (t.date ?? "") === (c.date ?? "");
      const sameRef = !!c.ref.trim() && (t.ref ?? "").trim() === c.ref.trim();
      const strong = amountAlone ? sameDate && (sameRef || !c.ref.trim()) : sameDate || sameRef;
      offsets.push({ acct, t, strong });
    }
  }
  const pick = offsets.find((o) => o.strong) ?? (amountAlone && offsets.length === 1 ? offsets[0] : null);
  return pick ? { account: pick.acct, how: "offset", description: pick.t.description ?? "" } : null;
}

export function originOf(
  c: EntryChange,
  before: Record<string, GlTransaction[]>,
  now: Record<string, GlTransaction[]>,
  opts: { names?: Record<string, string>; others?: OriginBook[] } = {},
): EntryOrigin | null {
  if (c.status !== "new") return null;
  const names = opts.names ?? {};
  const pl = trace(c, before, now, isPl, true);
  if (pl) return { ...pl, accountName: names[pl.account], kind: "reclass" };
  for (const b of opts.others ?? []) {
    const x = trace(c, b.before, b.now, isPl, false);
    if (x) return { ...x, entity: b.entity, accountName: b.names?.[x.account], kind: "reclass" };
  }
  const bs = trace(c, before, now, (a) => isBalanceSource(a, names), false);
  if (bs) return { ...bs, accountName: names[bs.account], kind: "balance" };
  return null;
}

/** A reclass booked as ONE entry for several charges (seven payrolls' marketing
 *  moved in a single journal line): new entries on an account with no origin of
 *  their own, whose TOTAL matches one opposite entry in 2010's income / expense
 *  accounts or 2000's balance sheet, take it as their origin. Pure. */
export function groupOrigins(
  changes: EntryChange[],
  now: Record<string, GlTransaction[]>,
  opts: { names?: Record<string, string>; others?: OriginBook[] } = {},
): EntryChange[] {
  const names = opts.names ?? {};
  const open = new Map<string, EntryChange[]>();
  for (const c of changes) if (c.status === "new" && !c.origin) open.set(c.account, [...(open.get(c.account) ?? []), c]);
  const found = new Map<string, EntryOrigin>();
  for (const [acct, list] of open) {
    if (list.length < 2) continue;
    const total = cents(list.reduce((t, c) => t + c.amount, 0));
    const books: { entity?: string; book: Record<string, GlTransaction[]>; eligible: (a: string) => boolean; kind: "reclass" | "balance"; names?: Record<string, string> }[] = [
      { book: now, eligible: isPl, kind: "reclass", names },
      ...(opts.others ?? []).map((b) => ({ entity: b.entity, book: b.now, eligible: isPl, kind: "reclass" as const, names: b.names })),
      { book: now, eligible: (a: string) => isBalanceSource(a, names), kind: "balance", names },
    ];
    for (const b of books) {
      const hits = Object.entries(b.book).flatMap(([a, ts]) => a === acct || !b.eligible(a) ? [] : ts.filter((t) => cents(t.amount) === -total).map((t) => ({ a, t })));
      if (hits.length === 1) {
        found.set(acct, { account: hits[0].a, how: "offset", description: hits[0].t.description ?? "", entity: b.entity, accountName: b.names?.[hits[0].a], kind: b.kind });
        break;
      }
    }
  }
  return changes.map((c) => (c.status === "new" && !c.origin && found.has(c.account) ? { ...c, origin: found.get(c.account)! } : c));
}

/** How an origin reads: "2010 8000-9900", "1520-0000 Prepaid Expenses". */
export function originLabel(o: EntryOrigin): string {
  return [o.entity, o.account, o.kind === "balance" ? o.accountName : null].filter(Boolean).join(" ");
}
