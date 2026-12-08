// Once a year's interest is all in, its fee becomes DRAFT check requests to LIK
// (KORM1) — one per fee-paying entity, coded 6610-8501, saved PENDING (not
// sent): Randy / Drew review them on Check Requests and press Send there.
// Idempotent: the request ids are kept per year (`mgmt-fee-interest-checks`);
// a draft still pending follows the figures, one sent is never touched, and
// one someone deleted is not made again.

import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import { takeLock, releaseLock } from "@/lib/lock";
import { allVendors, requests, usedRequestNumbers } from "@/lib/checkRequests/store";
import { portalEntityName } from "@/lib/checkRequests/entityName";
import { nextRequestNumber, requestTotal, statusOf, type CheckRequest } from "@/lib/checkRequests/types";
import { FEE_PAYABLE_TO, type MgmtFeeInterestResult } from "./compute";
import { feeDrafts, yearComplete } from "./checkRequests";

const PREFIX = "mgmt-fee-interest-checks";
export const FEE_ORIGIN = "mgmt-fee-interest";

type Record_ = { year: number; byEntity: Record<string, string>; createdAt?: string };

export type FeeCheckRequest = {
  entity: string; entityName: string; amount: number;
  id: string | null; number: string | null; status: "pending" | "sent" | "past" | "deleted";
};

const etDate = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

async function getRecord(year: number): Promise<Record_> {
  const d = (await getJSON(PREFIX, String(year), { retryOnMiss: true }).catch(() => null)) as Record_ | null;
  return d ?? { year, byEntity: {} };
}

async function statuses(rec: Record_): Promise<FeeCheckRequest[]> {
  return Promise.all(Object.entries(rec.byEntity).map(async ([entity, id]) => {
    const r = await requests.get(id).catch(() => null);
    return {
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
    let changed = false;
    const vendor = (await allVendors().catch(() => [])).find((v) => v.code.toUpperCase() === FEE_PAYABLE_TO);
    const now = new Date().toISOString();
    for (const d of drafts) {
      const id = rec.byEntity[d.entity];
      const prior = id ? await requests.get(id).catch(() => null) : null;
      if (id && !prior) continue; // deleted on purpose — not made again
      if (prior) {
        if (statusOf(prior) !== "pending") continue;
        if (prior.total === d.amount && prior.purpose === d.purpose && JSON.stringify(prior.lines) === JSON.stringify(d.lines)) continue;
        await requests.set(prior.id, { ...prior, lines: d.lines, total: requestTotal(d.lines), purpose: d.purpose, updatedAt: now });
        continue;
      }
      const used = await usedRequestNumbers();
      const onFile = Object.values(await requests.all()).map((x) => x.number);
      const r: CheckRequest = {
        id: `cr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        number: nextRequestNumber(d.entity, etDate(), used, onFile),
        entity: d.entity,
        entityName: portalEntityName(d.entity) ?? d.entity,
        vendorCode: vendor?.code ?? FEE_PAYABLE_TO,
        vendorName: vendor?.name ?? "LIK Management Inc",
        vendorAddress: vendor?.address ?? "",
        dueDate: "",
        poNumber: "",
        purpose: d.purpose,
        cashAccount: 1,
        lines: d.lines,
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
      rec.byEntity[d.entity] = r.id;
      changed = true;
    }
    if (changed) await storeJSON(PREFIX, String(year), { ...rec, createdAt: rec.createdAt ?? now });
    return statuses(rec);
  } finally {
    await releaseLock(lock, token);
  }
}
