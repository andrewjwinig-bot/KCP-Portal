// The condo fees the JV III condo's draft computed, KEPT per budget year so
// each building's draft reads its assessment without rebuilding the condo's
// (`budget-condo-fees/<year>`), and the reserve contribution someone typed
// (`budget-condo-settings/<year>`). The condo's draft writes the fees every
// time it is built, so a change to its expenses reaches the buildings the next
// time they open.

import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import type { CondoFees } from "./condoFees";

const FEES = "budget-condo-fees";
const SETTINGS = "budget-condo-settings";

export type CondoSettings = { reserve: number; by?: string; at?: string };

export async function getCondoFees(year: number): Promise<CondoFees | null> {
  const d = (await getJSON(FEES, String(year))) as CondoFees | null;
  return d?.units?.length ? d : null;
}

export async function saveCondoFees(fees: CondoFees): Promise<void> {
  await storeJSON(FEES, String(fees.year), { ...fees, at: new Date().toISOString() });
}

export async function getCondoSettings(year: number): Promise<CondoSettings> {
  const d = (await getJSON(SETTINGS, String(year))) as CondoSettings | null;
  return { reserve: Number(d?.reserve) || 0, by: d?.by, at: d?.at };
}

export async function saveCondoSettings(year: number, s: CondoSettings): Promise<void> {
  await storeJSON(SETTINGS, String(year), { reserve: Math.round(Number(s.reserve) || 0), by: s.by, at: new Date().toISOString() });
}
