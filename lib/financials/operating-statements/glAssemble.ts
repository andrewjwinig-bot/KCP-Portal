// Merge several uploaded GLs for the same property + year into one continuous
// series, so every month that has been uploaded is visible — whether staff
// upload one cumulative year-to-date file or one file per month.
//
// Each file covers a contiguous range of months. We infer that range from the
// data (the first → last month with activity) so it works on existing uploads
// without re-importing. Within a covered month, the newest upload wins.
//
// Pure (operates on plain GL-shaped objects) so it's unit-tested.

import { reconcileGl, type GlReconciliation } from "./glParser";

export type AssembleInput = {
  uploadedAt: string;
  maxPeriodInFile: number;
  monthly: Record<string, number[]>;
  beginning?: Record<string, number>;
  ytdTotal?: Record<string, number>;
  names?: Record<string, string>;
  /** First month (1–12) the merged data covers — the month the Beginning
   *  Balance opens. Set by assembleGls; lets cash math know a partial-year
   *  import (e.g. Mar–May) has no valid opening for months before it. */
  coverageStartMonth?: number;
  /** Last month (1–12) the report RANGE covers (the GL's "To" date), regardless
   *  of whether the latest months had activity. Set by assembleGls. The cash
   *  sheet uses this as "posted through"; reprojections use maxPeriodInFile (the
   *  last contiguous active month). */
  coverageEnd?: number;
};

/** A GL upload plus its per-account transactions (each carrying a reporting
 *  month 1–12), for merging transactions across uploads. */
export type TxnVersion<T extends { month: number }> = AssembleInput & {
  transactions: Record<string, T[]>;
};

/**
 * Merge several uploads' transactions for one property/year, applying the same
 * coverage rule as {@link assembleGls}: each upload owns the months it covers
 * (its first active month → its max period), and a newer upload's months
 * supersede an older one's. Returns account → transactions. Pure, so the
 * drill-down's "every month" behavior is unit-tested.
 */
export function mergeTransactions<T extends { month: number }>(versions: TxnVersion<T>[]): Record<string, T[]> {
  const ordered = [...versions].sort((a, b) => (a.uploadedAt < b.uploadedAt ? -1 : 1)); // oldest → newest
  const byAccount: Record<string, T[]> = {};
  for (const v of ordered) {
    const start = coverageStart(v);
    const end = Math.min(12, v.maxPeriodInFile || 0);
    for (const acct of Object.keys(byAccount)) {
      byAccount[acct] = byAccount[acct].filter((t) => t.month < start || t.month > end);
    }
    for (const [acct, list] of Object.entries(v.transactions)) {
      const keep = list.filter((t) => t.month >= start && t.month <= end);
      if (keep.length) (byAccount[acct] ??= []).push(...keep);
    }
  }
  for (const acct of Object.keys(byAccount)) if (!byAccount[acct].length) delete byAccount[acct];
  return byAccount;
}

/**
 * How far this property's ledger is POSTED — which is not the same question as
 * how far it last TRANSACTED.
 *
 * `maxPeriodInFile` after assembly is the last CONTIGUOUS ACTIVE month: the
 * loop below stops at the first month with no activity, because the compute
 * needs to know which months carry real figures. For a busy property the two
 * are the same number and nothing noticed the difference for a long time.
 *
 * For a DORMANT one they are not. 0900's August GL was imported and read as
 * "posted through January", because January is where its activity stops — the
 * file covers through August and says so in its own report range. The Neshaminy
 * III Condo GL read "didn't post through March" for the same reason. Both were
 * current; both were reported as five and seven months behind.
 *
 * The range end is the honest answer, and `assembleGls` already keeps it as
 * `coverageEnd` (the cash sheet and the balance sheet have always read it).
 * ANY judgement about whether a property is up to date must use this; only the
 * arithmetic — which months to sum — uses `maxPeriodInFile`.
 *
 * A quiet month is not a missing one.
 */
export function postedThrough(g: { coverageEnd?: number; maxPeriodInFile: number }): number {
  return g.coverageEnd ?? g.maxPeriodInFile;
}

/** The month (1–12) a property is CLOSED through, for the "time to post"
 *  reminders: `postedThrough`, but never a month that had not ENDED when the
 *  newest file of that year was imported. A GL exported on Oct 21 with a
 *  January–October range reads "through October", and that silenced every
 *  reminder for October (1100, 11/2026) — October cannot be closed on the 21st.
 *  Judged in Eastern time. A past year's file imported later is not capped. */
export function closedThrough(
  g: { coverageEnd?: number; maxPeriodInFile: number },
  year: number,
  files: { uploadedAt?: string }[],
): number {
  const posted = postedThrough(g);
  const newest = files.map((f) => f.uploadedAt ?? "").filter(Boolean).sort().pop();
  if (!newest) return posted;
  const at = new Date(newest);
  if (Number.isNaN(at.getTime())) return posted;
  const [y, m] = at.toLocaleDateString("en-CA", { timeZone: "America/New_York" }).split("-").map(Number);
  if (y > year) return posted;
  if (y < year) return 0;
  return Math.min(posted, m - 1);
}

/** The last month (1–12) a full GL carries ANY activity — at least
 *  `maxPeriodInFile`. A quiet property (0900: January, then nothing until
 *  September) reads "actuals through January" by the contiguous rule, and a
 *  September posting report was then added on top of the GL's own September.
 *  Interim posting reports fill only months AFTER this. */
export function actualsThrough(g: { monthly: Record<string, number[]>; maxPeriodInFile: number } | null | undefined): number {
  if (!g) return 0;
  let last = g.maxPeriodInFile || 0;
  for (let m = 12; m > last; m--) {
    if (Object.values(g.monthly).some((nets) => Math.abs(nets?.[m - 1] ?? 0) > 0.005)) { last = m; break; }
  }
  return last;
}

/** The last month (1–12, at most `upTo`) with any INCOME or EXPENSE account
 *  (4000 and up) posted — the last month an operating statement has anything
 *  to show. A balance-sheet entry dated ahead does not count. 0 when none. */
export function lastPlMonth(monthly: Record<string, number[]>, upTo = 12): number {
  for (let m = Math.min(12, upTo); m >= 1; m--) {
    for (const [acct, nets] of Object.entries(monthly)) {
      if (/^[4-9]/.test(acct) && Math.abs(nets?.[m - 1] ?? 0) > 0.005) return m;
    }
  }
  return 0;
}

/** The last month the REPROJECTION may read as actual: `maxPeriodInFile`, less
 *  trailing months that are only a stub. A GL exported before a month's bills
 *  are in still carries a stray entry in it (12/22/26: $6 of bank interest at
 *  1100, dated November), and the whole month then read as posted — November's
 *  RENT was $0, and every 2027 line grown off the year was a month short. A
 *  month with fewer than half the income / expense accounts the property's
 *  usual month posts is not closed; the budget stands in for it. A property
 *  whose usual month posts under four accounts (dormant land) is not judged. */
export function lastFullMonth(g: { monthly: Record<string, number[]>; maxPeriodInFile: number } | null | undefined): number {
  let last = Math.min(12, g?.maxPeriodInFile || 0);
  if (!g || last < 2) return last;
  const count = Array.from({ length: 12 }, (_, i) =>
    Object.entries(g.monthly).filter(([a, nets]) => /^[4-9]/.test(a) && Math.abs(nets?.[i] ?? 0) > 0.005).length);
  while (last > 1) {
    const before = count.slice(0, last - 1).sort((a, b) => a - b);
    const usual = before[Math.floor(before.length / 2)];
    if (usual < 4 || count[last - 1] * 2 >= usual) break;
    last--;
  }
  return last;
}

/** First month (1–12) with any activity in a file = where its coverage starts. */
export function coverageStart(g: AssembleInput): number {
  const max = Math.max(1, Math.min(12, g.maxPeriodInFile || 12));
  for (let m = 1; m <= max; m++) {
    if (Object.values(g.monthly).some((nets) => Math.abs(nets?.[m - 1] ?? 0) > 0.005)) return m;
  }
  return max;
}

/**
 * Merge GLs (same key + year). Newer uploads overwrite older ones for the
 * months they cover; beginning balance comes from the file that starts earliest
 * (the year opening); YTD Total + max period come from the furthest-reaching
 * file. Returns null for an empty list. Preserves all extra fields of the
 * newest file (id, key, fileName, …).
 */
export function assembleGls<T extends AssembleInput>(gls: T[]): T | null {
  if (!gls.length) return null;
  const ordered = [...gls].sort((a, b) => (a.uploadedAt < b.uploadedAt ? -1 : 1)); // oldest → newest

  const monthly: Record<string, number[]> = {};
  const names: Record<string, string> = {};
  let beginning: Record<string, number> | undefined;
  let beginningStart = Infinity;
  let ytdTotal: Record<string, number> | undefined;
  let maxRangeEnd = 0;
  let uploadedAt = ordered[0].uploadedAt;

  for (const g of ordered) {
    const start = coverageStart(g);
    const end = Math.min(12, g.maxPeriodInFile || 0);
    // The newer file is the whole truth for the months it covers: an account
    // it no longer lists (a charge reclassified out, an entry voided) is ZERO
    // there, not the older file's figure — the same rule mergeTransactions
    // applies to the detail.
    for (const arr of Object.values(monthly)) for (let m = start; m <= end; m++) arr[m - 1] = 0;
    for (const [acct, nets] of Object.entries(g.monthly)) {
      const arr = (monthly[acct] ??= new Array(12).fill(0));
      for (let m = start; m <= end; m++) arr[m - 1] = nets?.[m - 1] ?? 0;
    }
    if (g.names) for (const [a, n] of Object.entries(g.names)) if (n && !names[a]) names[a] = n;
    if (g.beginning && start <= beginningStart) { beginning = g.beginning; beginningStart = start; }
    if (end >= maxRangeEnd) { maxRangeEnd = end; if (g.ytdTotal) ytdTotal = g.ytdTotal; }
    if (g.uploadedAt > uploadedAt) uploadedAt = g.uploadedAt;
  }

  // "Actuals through" = the last month of the CONTIGUOUS run of active months
  // from the first active month — NOT the report-range end, and not a stray
  // later entry (e.g. a year-end balance-sheet line posted to December). That
  // way a GL run for the whole year with only Jan–Feb posted reports Feb, so the
  // reprojection fills Mar–Dec from budget.
  const monthActive = (m: number) =>
    Object.values(monthly).some((nets) => Math.abs(nets[m - 1] ?? 0) > 0.005);
  let firstActive = 0;
  for (let m = 1; m <= 12 && firstActive === 0; m++) if (monthActive(m)) firstActive = m;
  let through = firstActive;
  for (let m = firstActive + 1; m <= 12; m++) {
    if (monthActive(m)) through = m;
    else break;
  }
  const maxPeriodInFile = through || maxRangeEnd;
  // The month the Beginning Balance opens at — the earliest-covering file's
  // start. For a Mar–May import this is 3, so cash math knows Jan/Feb have no
  // valid opening yet (rather than mislabeling March's opening as January's).
  const coverageStartMonth = beginningStart === Infinity ? (firstActive || 1) : beginningStart;

  const base = ordered[ordered.length - 1]; // newest, for id/key/fileName/etc.
  return { ...base, monthly, beginning, ytdTotal, names, maxPeriodInFile, uploadedAt, coverageStartMonth, coverageEnd: maxRangeEnd };
}

/**
 * Does the ledger TIE — judged one uploaded FILE at a time, never on the
 * assembled composite.
 *
 * `assembleGls` stitches several uploads together: the opening balances come
 * from the earliest file and the ending balances from the furthest-reaching
 * one. Reconciling THAT against itself compares one file's opening with
 * another file's close, and the two are not on the same basis — a Skyline GL
 * run for August alone opens its income and expense accounts at zero, not at
 * their Jan–Jul total. So a Jan–Jul upload plus an August one reported every
 * active P&L account as broken: 4500 read "48 DON'T TIE" on a ledger whose
 * files each tied on upload. The question the pill asks is "did an import come
 * in whole", and that is a property of each file.
 *
 * Only files that still CONTRIBUTE a month are judged: a bad upload that a
 * later re-upload fully replaced is not what the statement is reading, and
 * must not keep the pill red.
 */
export function reconcileGlFiles<T extends AssembleInput & { names?: Record<string, string> }>(gls: T[]): GlReconciliation {
  const ordered = [...gls].sort((a, b) => (a.uploadedAt < b.uploadedAt ? -1 : 1));
  const out: GlReconciliation = { checked: 0, reconciled: 0, mismatches: [], trialBalanceNet: 0 };
  ordered.forEach((g, i) => {
    const start = coverageStart(g);
    const end = Math.min(12, g.maxPeriodInFile || 0);
    const newer = ordered.slice(i + 1);
    let contributes = false;
    for (let m = start; m <= end && !contributes; m++) {
      if (!newer.some((n) => coverageStart(n) <= m && m <= Math.min(12, n.maxPeriodInFile || 0))) contributes = true;
    }
    if (!contributes) return;
    const r = reconcileGl(g);
    out.checked += r.checked;
    out.reconciled += r.reconciled;
    out.mismatches.push(...r.mismatches);
    out.trialBalanceNet += r.trialBalanceNet;
  });
  return out;
}

