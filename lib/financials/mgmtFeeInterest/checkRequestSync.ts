// Once a year's interest is all in, it becomes Marie's EIGHT draft check
// requests (`checkRequests.ts`: three interest transfers to operating, five
// management fee deposits to KORM1), saved PENDING (not sent): Randy / Drew
// review them on Check Requests and press Send there.
// Idempotent: the request ids are kept per year (`mgmt-fee-interest-checks`);
// a draft still pending follows the figures, one sent is never touched, and
// one someone deleted is not made again.

import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import { takeLock, releaseLock } from "@/lib/lock";
import { allVendors, requests, usedRequestNumbers } from "@/lib/checkRequests/store";
import { portalEntityName } from "@/lib/checkRequests/entityName";
import { cashAccountOf, nextRequestNumber, requestTotal, statusOf, type CheckRequest } from "@/lib/checkRequests/types";
import { FEE_PAYABLE_TO, type MgmtFeeInterestResult } from "./compute";
import { CHECK_PLAN, feeDrafts, yearComplete, type FeeDraft } from "./checkRequests";
import { INTEREST_ACCOUNTS } from "./compute";

const PREFIX = "mgmt-fee-interest-checks";
export const FEE_ORIGIN = "mgmt-fee-interest";

/** byKey: `<last4>:transfer` / `<last4>:fee` → request id. byEntity is the
 *  first form (one fee request per entity), read as that entity's fee key. */
type Record_ = { year: number; byKey: Record<string, string>; byEntity?: Record<string, string>; createdAt?: string };

export type FeeCheckRequest = {
  key: string; kind: "transfer" | "fee"; last4: string; cashAccount: number;
  entity: string; entityName: string; amount: number;
  id: string | null; number: string | null; status: "pending" | "sent" | "past" | "deleted";
};

const etDate = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

async function getRecord(year: number): Promise<Record_> {
  const d = (await getJSON(PREFIX, String(year), { retryOnMiss: true }).catch(() => null)) as Record_ | null;
  const byKey: Record<string, string> = { ...(d?.byKey ?? {}) };
  for (const [entity, id] of Object.entries(d?.byEntity ?? {})) {
    const fee = INTEREST_ACCOUNTS.find((a) => a.code === entity && CHECK_PLAN[a.last4]?.fee);
    if (fee && !byKey[`${fee.last4}:fee`]) byKey[`${fee.last4}:fee`] = id;
  }
  return { year, byKey, createdAt: d?.createdAt };
}

async function statuses(rec: Record_): Promise<FeeCheckRequest[]> {
  const order = INTEREST_ACCOUNTS.flatMap((a) => [`${a.last4}:transfer`, `${a.last4}:fee`]);
  const entries = Object.entries(rec.byKey).sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
  return Promise.all(entries.map(async ([key, id]) => {
    const r = await requests.get(id).catch(() => null);
    const [last4, kind] = key.split(":") as [string, "transfer" | "fee"];
    const entity = INTEREST_ACCOUNTS.find((a) => a.last4 === last4)?.code ?? "";
    return {
      key, kind, last4, cashAccount: r?.cashAccount ?? CHECK_PLAN[last4]?.[kind]?.cashAccount ?? 1,
      entity, entityName: portalEntityName(entity) ?? entity, amount: r?.total ?? 0,
      id: r ? id : null, number: r?.number ?? null, status: r ? statusOf(r) : "deleted",
    } as FeeCheckRequest;
  }));
}

export async function syncFeeCheckRequests(result: MgmtFeeInterestResult, by: string | null): Promise<FeeCheckRequest[]> {
  const year = result.year;
  if (!yearComplete(result)) return statuses(await getRecord(year));
  const lock = `mgmt-fee-cr-${year}`;
  const token = await takeLock(lock, 2 * 60_000);
  if (!token) return statuses(await getRecord(year));
  try {
    const rec = await getRecord(year);
    const drafts = feeDrafts(result);
    const vendor = (await allVendors().catch(() => [])).find((v) => v.code.toUpperCase() === FEE_PAYABLE_TO);
    const now = new Date().toISOString();
    const hadOld = !!(await getJSON(PREFIX, String(year)).catch(() => null) as Record_ | null)?.byEntity;
    let changed = hadOld;
    // A fee goes to LIK (KORM1); a transfer is the entity paying its own
    // operating account.
    const payee = (d: FeeDraft) => d.kind === "fee"
      ? { vendorCode: vendor?.code ?? FEE_PAYABLE_TO, vendorName: vendor?.name ?? "LIK Management Inc", vendorAddress: vendor?.address ?? "" }
      : { vendorCode: "", vendorName: `${portalEntityName(d.entity) ?? d.entity} — Operating Account`, vendorAddress: "" };
    const fields = (d: FeeDraft) => ({
      purpose: d.purpose, cashAccount: cashAccountOf(d.cashAccount), lines: d.lines,
      journal: d.journal, interestBackup: d.backup, ...payee(d),
    });
    for (const d of drafts) {
      const id = rec.byKey[d.key];
      const prior = id ? await requests.get(id).catch(() => null) : null;
      if (id && !prior) continue; // deleted on purpose — not made again
      if (prior) {
        if (statusOf(prior) !== "pending") continue;
        const next = { ...prior, ...fields(d), total: requestTotal(d.lines) };
        if (JSON.stringify({ ...next, updatedAt: "" }) === JSON.stringify({ ...prior, updatedAt: "" })) continue;
        await requests.set(prior.id, { ...next, updatedAt: now });
        continue;
      }
      const used = await usedRequestNumbers();
      const onFile = Object.values(await requests.all()).map((x) => x.number);
      const r: CheckRequest = {
        id: `cr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        number: nextRequestNumber(d.entity, etDate(), used, onFile),
        entity: d.entity,
        entityName: portalEntityName(d.entity) ?? d.entity,
        ...payee(d),
        dueDate: "",
        poNumber: "",
        ...fields(d),
        total: requestTotal(d.lines),
        attachments: [],
        preparedBy: by,
        status: "pending",
        sentAt: null,
        origin: FEE_ORIGIN,
        createdAt: now,
        updatedAt: now,
      };
      await requests.set(r.id, r);
      rec.byKey[d.key] = r.id;
      changed = true;
    }
    if (changed) await storeJSON(PREFIX, String(year), { year, byKey: rec.byKey, createdAt: rec.createdAt ?? now });
    return statuses(rec);
  } finally {
    await releaseLock(lock, token);
  }
}
