// The office cleaning INPUT RATES, typed once per budget year for every
// office building (owner: "these should apply to all the office buildings but
// allow us to edit the input rates"). Unset fields keep the default —
// 2026's budgeted rate +3% a year (`cleaningRates.ts`).

import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import type { CleaningRateInputs } from "./cleaningRates";

const PREFIX = "budget-cleaning-rates";

export async function getCleaningRateInputs(year: number): Promise<CleaningRateInputs> {
  const d = (await getJSON(PREFIX, String(year))) as CleaningRateInputs | null;
  return d ?? {};
}

export async function saveCleaningRateInputs(year: number, inputs: CleaningRateInputs): Promise<void> {
  await storeJSON(PREFIX, String(year), { ...inputs, at: new Date().toISOString() });
}
