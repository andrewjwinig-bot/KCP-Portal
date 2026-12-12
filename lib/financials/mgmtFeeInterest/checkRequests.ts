// The year's interest, once it is all in, becomes CHECK REQUESTS — Marie's
// scheme (owner, 12/2026, her additions to the workbook): EIGHT in all.
//  · TRANSFERS — the SD accounts' interest moves to the entity's operating
//    account: x7216 and x8276 (2010), x7448 (4000). Coded <entity>-0110-0000;
//    the JE is DR <entity>-0110-0000 / CR <entity>-0430-0000.
//  · MGMT FEE DEPOSITS — LIK's fee on each fee-paying account, to KORM1:
//    x7448 (4000 — its second request), x6888, x9436, x8177, x8086. Coded
//    6610-8501; LIK books DR 2010-0110-0000 / CR 2010-4510-0000.
// Each carries the cash account Marie set and a backup page of the account's
// monthly interest and U&O. Pure — `checkRequestSync.ts` saves them.

import type { CheckRequestLine, InterestBackup, JournalLine } from "@/lib/checkRequests/types";
import type { AccountResult, MgmtFeeInterestResult } from "./compute";

export const FEE_ACCOUNT = "6610";
export const FEE_SUB = "8501";

/** Marie's cash accounts, by Liberty account (the workbook's rows 34–39). */
export const CHECK_PLAN: Record<string, { transfer?: { cashAccount: number }; fee?: { cashAccount: number } }> = {
  x7216: { transfer: { cashAccount: 3 } },
  x7448: { transfer: { cashAccount: 2 }, fee: { cashAccount: 1 } },
  x6888: { fee: { cashAccount: 1 } },
  x9436: { fee: { cashAccount: 1 } },
  x8276: { transfer: { cashAccount: 4 } },
  x8177: { fee: { cashAccount: 1 } },
  x8086: { fee: { cashAccount: 1 } },
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const pct = (f: number) => `${Math.round(f * 10000) / 100}%`;
const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** Every account has all twelve months — the year is in. */
export function yearComplete(r: MgmtFeeInterestResult): boolean {
  return r.accounts.every((a) => a.months.length === 12 && a.months.every((v) => v != null));
}

export type FeeDraft = {
  /** `<last4>:transfer` or `<last4>:fee` — the request's identity. */
  key: string;
  kind: "transfer" | "fee";
  entity: string;
  cashAccount: number;
  amount: number;
  lines: CheckRequestLine[];
  purpose: string;
  journal: JournalLine[];
  backup: InterestBackup;
};

const backupOf = (year: number, a: AccountResult, kind: "transfer" | "fee", amount: number): InterestBackup => ({
  year, kind, last4: a.last4, account: a.name, entity: a.code, months: a.months,
  interest: a.interest, uo: a.uo, hasUo: a.hasUo, income: a.income, feePct: a.feePct, fee: a.fee, amount,
});

/** The eight requests, in the workbook's column order (transfer before fee). */
export function feeDrafts(r: MgmtFeeInterestResult): FeeDraft[] {
  const out: FeeDraft[] = [];
  for (const a of r.accounts) {
    const plan = CHECK_PLAN[a.last4];
    if (!plan) continue;
    if (plan.transfer && a.income > 0) {
      const amount = r2(a.income);
      out.push({
        key: `${a.last4}:transfer`, kind: "transfer", entity: a.code, cashAccount: plan.transfer.cashAccount, amount,
        lines: [{ invoice: "", entity: a.code, account: "0110", sub: "0000", amount }],
        purpose: `${r.year} interest on ${a.name} (Liberty ${a.last4}) transferred to ${a.code} operating: ${money(a.interest)} credited Jan–Dec.`,
        journal: [
          { side: "DR", account: `${a.code}-0110-0000`, amount },
          { side: "CR", account: `${a.code}-0430-0000`, amount },
        ],
        backup: backupOf(r.year, a, "transfer", amount),
      });
    }
    if (plan.fee && a.feePct != null && a.fee && a.fee > 0) {
      const amount = r2(a.fee);
      out.push({
        key: `${a.last4}:fee`, kind: "fee", entity: a.code, cashAccount: plan.fee.cashAccount, amount,
        lines: [{ invoice: "", entity: a.code, account: FEE_ACCOUNT, sub: FEE_SUB, amount }],
        purpose: `${r.year} management fee on interest income — ${a.name} (Liberty ${a.last4}): ${pct(a.feePct)} of ${money(a.income)} (interest ${money(a.interest)}${a.uo ? ` + U&O ${money(a.uo)}` : ""}).`,
        journal: [
          { side: "DR", account: "2010-0110-0000", amount },
          { side: "CR", account: "2010-4510-0000", amount },
        ],
        backup: backupOf(r.year, a, "fee", amount),
      });
    }
  }
  return out;
}
