// Every 2000 G&A transaction an Allocated Expenses send bills, for the team's
// reference (owner, 12/3/26: "a transaction tab to include every transaction
// that is being allocated … any transaction from a prior period needs to be
// highlighted or mentioned"; "so we dont lose them and get confused").
//
// A send bills its NEW month(s) whole, plus a TRUE-UP of anything that changed
// in a month already billed. To say exactly which entries are new to a billed
// month, each send keeps a SNAPSHOT of every transaction it billed, per month
// (`billedTxStore.ts`). The next true-up compares the GL against it:
//   • in the GL, not in the snapshot  → NEW since billed (prior period)
//   • in the snapshot, not in the GL  → REMOVED since billed (reclassed out)
// A month billed before snapshots existed can only say which ACCOUNTS changed:
// every entry on those accounts that month is listed and flagged.
// Pure — pinned by transactions.test.ts.

import type { GLTransaction } from "./glParser";
import { baseAccountCode } from "./carryover";

export type SnapTx = Pick<GLTransaction, "accountCode" | "accountName" | "date" | "jrn" | "ref" | "description" | "net">;

export type BilledSnapshot = {
  month: string;          // YYYY-MM
  savedAt: string;
  /** The send that billed it (its period key). */
  period: string;
  tx: SnapTx[];
};

export type TxStatus = "this-month" | "prior-new" | "prior-removed" | "prior-account";

export type TxRow = {
  status: TxStatus;
  /** Plain words for the Status column — never blank on a prior-period row. */
  note: string;
  month: string;          // YYYY-MM the entry is dated in
  date: string;
  accountCode: string;
  accountName: string;
  suffix: string;
  jrn: string;
  ref: string;
  description: string;
  /** Signed effect on what is billed (a removed entry is its negative). */
  amount: number;
  /** For a prior-period entry: the account it came from, when the GLs show it. */
  cameFrom?: string;
  /** reclass — moved off that account; against — booked against a balance-sheet
   *  account (an intercompany due-to, say), not a reclass. */
  cameFromKind?: "reclass" | "against";
  /** The same bill (ref + amount + account) ALSO sits in the GL on another
   *  date — it may be billed twice. Holds the send (`flagRepeats`). */
  duplicate?: string;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

export function monthName(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(y, m - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" });
}

export function txKey(t: SnapTx): string {
  return [t.accountCode, t.date, t.jrn ?? "", t.ref ?? "", (t.description ?? "").trim(), r2(t.net).toFixed(2)].join("|");
}

export function toSnap(t: GLTransaction | SnapTx): SnapTx {
  return { accountCode: t.accountCode, accountName: t.accountName, date: t.date, jrn: t.jrn ?? "", ref: t.ref ?? "", description: t.description ?? "", net: r2(t.net) };
}

/** a − b as multisets (identical lines can repeat in a ledger). */
function minus(a: SnapTx[], b: SnapTx[]): SnapTx[] {
  const left = new Map<string, number>();
  for (const t of b) left.set(txKey(t), (left.get(txKey(t)) ?? 0) + 1);
  const out: SnapTx[] = [];
  for (const t of a) {
    const k = txKey(t);
    const n = left.get(k) ?? 0;
    if (n > 0) left.set(k, n - 1);
    else out.push(t);
  }
  return out;
}

const suffixOf = (code: string) => (code.match(/-(\d{4})$/)?.[1] ?? "");

function row(t: SnapTx, month: string, status: TxStatus, note: string, sign = 1): TxRow {
  return {
    status, note, month, date: t.date, accountCode: t.accountCode, accountName: t.accountName,
    suffix: suffixOf(t.accountCode), jrn: t.jrn, ref: t.ref, description: t.description, amount: r2(sign * t.net),
  };
}

/**
 * The rows of the Transactions tab.
 *   fresh — the new month(s) billed whole.
 *   late  — months already billed whose allocation changed; `changedBases` are
 *           the base accounts (e.g. "8310") whose billed share moved.
 */
export function transactionRows(args: {
  fresh: { month: string; transactions: SnapTx[] }[];
  late: { month: string; transactions: SnapTx[]; changedBases: string[] }[];
  snapshots: Record<string, BilledSnapshot | null | undefined>;
  /** Rebuilding a send already made: every entry in its late months is listed
   *  (which ones were new can no longer be told apart). */
  sentView?: boolean;
}): TxRow[] {
  const out: TxRow[] = [];
  for (const f of [...args.fresh].sort((a, b) => a.month.localeCompare(b.month))) {
    for (const t of f.transactions) out.push(row(t, f.month, "this-month", `${monthName(f.month)} — this send's month`));
  }
  for (const l of [...args.late].sort((a, b) => a.month.localeCompare(b.month))) {
    const name = monthName(l.month);
    const snap = args.snapshots[l.month];
    if (snap) {
      // An entry only re-keyed (ref / description edited) is in both lists at
      // the same account, date and amount: billed once, nets to $0 — not listed.
      const added = minus(l.transactions, snap.tx);
      const gone = minus(snap.tx, l.transactions);
      const same = (t: SnapTx) => [t.accountCode, t.date, Math.round(Math.abs(t.net) * 100)].join("|");
      const goneKeys = new Map<string, number>();
      for (const t of gone) goneKeys.set(same(t), (goneKeys.get(same(t)) ?? 0) + 1);
      const rekeyed = new Map<string, number>();
      for (const t of added) {
        const n = goneKeys.get(same(t)) ?? 0;
        if (n > 0) { goneKeys.set(same(t), n - 1); rekeyed.set(same(t), (rekeyed.get(same(t)) ?? 0) + 1); }
      }
      const skip = (m: Map<string, number>) => (t: SnapTx) => {
        const n = m.get(same(t)) ?? 0;
        if (n > 0) { m.set(same(t), n - 1); return false; }
        return true;
      };
      const keepAdded = added.filter(skip(new Map(rekeyed)));
      const keepGone = gone.filter(skip(new Map(rekeyed)));
      for (const t of keepAdded) {
        out.push(row(t, l.month, "prior-new", `PRIOR PERIOD — ${name}: posted after ${name} was billed`));
      }
      for (const t of keepGone) {
        out.push(row(t, l.month, "prior-removed", `PRIOR PERIOD — ${name}: billed in ${name}, no longer in the GL (reclassed or voided) — credit`, -1));
      }
    } else {
      const bases = new Set(l.changedBases);
      for (const t of l.transactions) {
        if (!bases.has(baseAccountCode(t.accountCode))) continue;
        out.push(row(t, l.month, "prior-account", args.sentView
          ? `PRIOR PERIOD — ${name}: dated in a month billed before this send; its late charges came from entries like these`
          : `PRIOR PERIOD — ${name}: this account changed after ${name} was billed (entry not individually tracked before 12/2026)`));
      }
    }
  }
  return out;
}

/** One line per prior-period month + account: what moved, for the email and the top of the tab. */
export function priorPeriodSummary(rows: TxRow[]): { month: string; accountCode: string; accountName: string; amount: number; count: number }[] {
  const m = new Map<string, { month: string; accountCode: string; accountName: string; amount: number; count: number }>();
  for (const r of rows) {
    if (r.status === "this-month") continue;
    const k = `${r.month}|${r.accountCode}`;
    const cur = m.get(k) ?? { month: r.month, accountCode: r.accountCode, accountName: r.accountName, amount: 0, count: 0 };
    cur.amount = r2(cur.amount + r.amount);
    cur.count++;
    m.set(k, cur);
  }
  return [...m.values()].sort((a, b) => a.month.localeCompare(b.month) || a.accountCode.localeCompare(b.accountCode));
}

const shortMon = (ym: string) => { const [y, m] = ym.split("-").map(Number); return new Date(y, m - 1, 1).toLocaleString("en-US", { month: "short" }) + " " + y; };

/** Plain words for an entry billed after its own month (owner, 12/3/26: "very
 *  clear if older charges are being invoiced later … that they havent been
 *  billed already and why they havent and if they were reclassed where they
 *  came from"). Null for an entry of the send's own month. Printed under the
 *  entry on the invoice's backup pages and in Charges Allocated. */
export function priorWhy(r: TxRow): string | null {
  if (r.status === "this-month") return r.duplicate ? `CHECK: ${r.duplicate}` : null;
  const mon = shortMon(r.month);
  // The entry's date is beside it, so the line says only why it bills now.
  const why = r.status === "prior-removed"
    ? `Billed with ${mon}; since reclassed out or voided — credited back`
    : r.status === "prior-account"
      ? `Its account changed after ${mon} was billed`
      : `${!r.cameFrom ? "New posting" : r.cameFromKind === "against" ? `New posting, booked against ${r.cameFrom}` : `Reclassed from ${r.cameFrom}`} — not in the GL when ${mon} was billed`;
  return r.duplicate ? `${why} · CHECK: ${r.duplicate}` : why;
}

/** An entry of this send whose ref, amount and account ALSO sit in the GL on
 *  another date: the same bill entered twice, or re-dated after it was billed.
 *  `ledger` is every allocated entry the GL now carries, all months. Only a
 *  ref'd entry is judged — two unreferenced lines of the same amount are
 *  ordinary recurring charges. Pure. */
export function flagRepeats(rows: TxRow[], ledger: (SnapTx & { month: string })[]): TxRow[] {
  const cents = (n: number) => Math.round(n * 100);
  const byKey = new Map<string, (SnapTx & { month: string })[]>();
  for (const t of ledger) {
    const ref = (t.ref ?? "").trim();
    if (!ref) continue;
    const k = `${t.accountCode}|${ref}|${cents(t.net)}`;
    byKey.set(k, [...(byKey.get(k) ?? []), t]);
  }
  return rows.map((r) => {
    if (r.status === "prior-removed" || !r.ref.trim()) return r;
    const others = (byKey.get(`${r.accountCode}|${r.ref.trim()}|${cents(r.amount)}`) ?? []).filter((t) => t.date !== r.date || t.month !== r.month);
    if (!others.length) return r;
    const o = others[0];
    return { ...r, duplicate: `the same bill (ref ${r.ref.trim()}, ${r.amount.toFixed(2)}) is also in the GL dated ${o.date} — make sure it is not billed twice` };
  });
}
