// The stored year + what the portal already knows: each property's U&O income
// off its GL (9190-8501) and each Liberty account's latest imported balance.

import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import { assembledGl } from "@/lib/financials/operating-statements/statementStore";
import { loadBalances, type StoredBalance } from "@/lib/financials/bank-balances/store";
import { computeMgmtFeeInterest, emptyDoc, INTEREST_ACCOUNTS, UO_INCOME_ACCOUNT, type MgmtFeeInterestDoc, type MgmtFeeInterestResult } from "./compute";

const PREFIX = "mgmt-fee-interest";

export async function getDoc(year: number): Promise<MgmtFeeInterestDoc> {
  const d = await getJSON(PREFIX, String(year), { retryOnMiss: true }).catch(() => null) as MgmtFeeInterestDoc | null;
  return d ?? emptyDoc(year);
}

export async function saveDoc(doc: MgmtFeeInterestDoc): Promise<void> {
  await storeJSON(PREFIX, String(doc.year), doc);
}

/** U&O income (positive) on each fee-bearing account's GL for the year. */
async function uoFromGl(year: number): Promise<{ byLast4: Record<string, number | null>; through: number }> {
  const byLast4: Record<string, number | null> = {};
  let through = 0;
  await Promise.all(INTEREST_ACCOUNTS.filter((a) => a.feePct != null).map(async (a) => {
    const gl = await assembledGl(a.code, year).catch(() => null);
    if (!gl) { byLast4[a.last4] = null; return; }
    through = Math.max(through, gl.maxPeriodInFile ?? 0);
    const row = gl.monthly[UO_INCOME_ACCOUNT];
    byLast4[a.last4] = row ? Math.round(-row.reduce((s, v) => s + (v ?? 0), 0) * 100) / 100 : 0;
  }));
  return { byLast4, through };
}

export type MgmtFeeInterestView = MgmtFeeInterestResult & {
  doc: MgmtFeeInterestDoc;
  balances: Record<string, { balance: number; asOf: string } | null>;
  glThrough: number;
};

/** Months whose credit should be in by today: a credit lands ~the 5th. */
export function expectedThrough(year: number, now = new Date()): number {
  const y = now.getFullYear();
  if (year < y) return 12;
  if (year > y) return 0;
  return now.getDate() >= 6 ? now.getMonth() + 1 : now.getMonth();
}

export async function loadView(year: number): Promise<MgmtFeeInterestView> {
  const [doc, uo, bal] = await Promise.all([getDoc(year), uoFromGl(year), loadBalances().catch(() => null)]);
  const balances: MgmtFeeInterestView["balances"] = {};
  for (const a of INTEREST_ACCOUNTS) {
    const b = (Object.values(bal?.accounts ?? {}) as StoredBalance[]).find((x) => x.bank === "Liberty Bank" && x.last4 === a.last4);
    balances[a.last4] = b ? { balance: b.balance, asOf: b.asOf } : null;
  }
  return { ...computeMgmtFeeInterest(doc, uo.byLast4, expectedThrough(year)), doc, balances, glThrough: uo.through };
}
