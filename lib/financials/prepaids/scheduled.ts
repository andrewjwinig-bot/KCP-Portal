// The Prepaids schedule as the flag check reads it — light (one document, no
// GL), so the Flags sweep can ask for every property.
import "server-only";
import { getJSON } from "@/lib/storage";
import { monthIndex, scheduleForYear, type PrepaidBill, type PrepaidKind } from "./schedule";

/** By kind, the year's months as the recorded bills spread them — only for a
 *  kind with a bill covering the year. Null when nothing is recorded. */
export async function scheduledAmortization(key: string, year: number): Promise<Partial<Record<PrepaidKind, number[]>> | null> {
  const doc = (await getJSON("prepaid-bills", key).catch(() => null)) as { bills?: PrepaidBill[] } | null;
  const bills = doc?.bills ?? [];
  if (!bills.length) return null;
  const s = scheduleForYear(bills, year);
  const out: Partial<Record<PrepaidKind, number[]>> = {};
  for (const k of ["ret", "ins"] as PrepaidKind[]) {
    if (bills.some((b) => b.kind === k && monthIndex(b.coverFrom) <= year * 12 + 11 && monthIndex(b.coverFrom) + b.months - 1 >= year * 12)) out[k] = s[k];
  }
  return Object.keys(out).length ? out : null;
}
