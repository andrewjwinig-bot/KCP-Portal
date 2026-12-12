// What each Allocated Expenses send billed, transaction by transaction, per
// month — so a later true-up can name exactly which entries are new to a month
// already billed, and which were taken out (`transactions.ts`).

import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import type { BilledSnapshot } from "./transactions";

const PREFIX = "alloc-billed-tx";

export async function getBilledSnapshot(month: string): Promise<BilledSnapshot | null> {
  try { return ((await getJSON(PREFIX, month, { retryOnMiss: true })) as BilledSnapshot | null) ?? null; } catch { return null; }
}

export async function getBilledSnapshots(months: string[]): Promise<Record<string, BilledSnapshot | null>> {
  const out: Record<string, BilledSnapshot | null> = {};
  for (const m of [...new Set(months)]) out[m] = await getBilledSnapshot(m);
  return out;
}

/** Saved after a send is delivered: the month as it now stands in the GL is what has been billed. */
export async function saveBilledSnapshot(snap: BilledSnapshot): Promise<void> {
  await storeJSON(PREFIX, snap.month, snap);
}
