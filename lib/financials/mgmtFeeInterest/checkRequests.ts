// The fee, once the year is in, becomes CHECK REQUESTS to LIK (owner, 12/2026:
// "once its all in it should make a check request … for that money to go to
// LIK"; one per entity, a draft for review, coded 6610-8501). Pure — the
// server side (`checkRequestSync.ts`) creates / updates the requests.

import type { CheckRequestLine } from "@/lib/checkRequests/types";
import type { MgmtFeeInterestResult } from "./compute";

export const FEE_ACCOUNT = "6610";
export const FEE_SUB = "8501";

const r2 = (n: number) => Math.round(n * 100) / 100;
const pct = (f: number) => `${Math.round(f * 10000) / 100}%`;
const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Every account has all twelve months — the year is in. */
export function yearComplete(r: MgmtFeeInterestResult): boolean {
  return r.accounts.every((a) => a.months.length === 12 && a.months.every((v) => v != null));
}

export type FeeDraft = { entity: string; amount: number; lines: CheckRequestLine[]; purpose: string };

/** One draft per entity that owes a fee — its accounts' fees as lines. */
export function feeDrafts(r: MgmtFeeInterestResult): FeeDraft[] {
  const by = new Map<string, MgmtFeeInterestResult["accounts"]>();
  for (const a of r.accounts) {
    if (a.feePct == null || !(a.fee && a.fee > 0)) continue;
    by.set(a.code, [...(by.get(a.code) ?? []), a]);
  }
  return Array.from(by, ([entity, accts]) => {
    const lines = accts.map((a) => ({
      invoice: `${r.year} Mgmt Fee on Interest — ${a.name} ${a.last4}`,
      entity, account: FEE_ACCOUNT, sub: FEE_SUB, amount: r2(a.fee ?? 0),
    }));
    const purpose = `${r.year} management fee on interest income: ` + accts.map((a) =>
      `${pct(a.feePct ?? 0)} of ${money(a.income)} (interest ${money(a.interest)}${a.uo ? ` + U&O ${money(a.uo)}` : ""}) on Liberty ${a.last4}`).join("; ") + ".";
    return { entity, amount: r2(lines.reduce((s, l) => s + l.amount, 0)), lines, purpose };
  });
}
