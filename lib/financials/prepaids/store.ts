// One document per statement key: its recorded bills, the GL payments set
// aside (not a bill), and the true-ups sent to Skyline.
import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import type { PrepaidBill, PrepaidKind } from "./schedule";

const PREFIX = "prepaid-bills";

export type TrueUpRecord = { kind: PrepaidKind; amount: number; through: string; at: string; by: string };

export type PrepaidDoc = {
  key: string;
  bills: PrepaidBill[];
  /** GL payment ids that are not bills (a reclass, a refund) — never asked again. */
  dismissed: string[];
  trueUps: TrueUpRecord[];
};

export const emptyPrepaidDoc = (key: string): PrepaidDoc => ({ key, bills: [], dismissed: [], trueUps: [] });

export async function getPrepaidDoc(key: string): Promise<PrepaidDoc> {
  const d = (await getJSON(PREFIX, key, { retryOnMiss: true })) as PrepaidDoc | null;
  return d ? { ...emptyPrepaidDoc(key), ...d, key } : emptyPrepaidDoc(key);
}

/** For a write: a failed read THROWS, never reads as empty (it would be saved
 *  over every bill on file). */
export async function updatePrepaidDoc(key: string, fn: (d: PrepaidDoc) => PrepaidDoc): Promise<PrepaidDoc> {
  const cur = await getPrepaidDoc(key);
  const next = fn(cur);
  await storeJSON(PREFIX, key, next);
  return next;
}
