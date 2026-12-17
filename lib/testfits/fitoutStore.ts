import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import { cleanFitoutRates, type FitoutRates } from "./fitoutCost";

// The fit-out estimate's unit rates (one set for every suite, `testfit-fitout/
// rates`) and each suite's asking rent (`testfit-fitout-rent/<unit>`). Edited
// on a subdivide study by Drew / Alison / admin (canSubdivide).
const RATES = "testfit-fitout";
const RENT = "testfit-fitout-rent";

export type StoredRates = { rates: FitoutRates; savedAt?: string; savedBy?: string };
export type StoredRent = { unit: string; rentPsf: number; savedAt: string; savedBy: string };

export async function getFitoutRates(): Promise<StoredRates> {
  const d = (await getJSON(RATES, "rates").catch(() => null)) as StoredRates | null;
  return { ...(d ?? {}), rates: cleanFitoutRates(d?.rates) };
}

export async function saveFitoutRates(raw: unknown, savedBy: string): Promise<StoredRates> {
  const doc: StoredRates = { rates: cleanFitoutRates(raw), savedAt: new Date().toISOString(), savedBy };
  await storeJSON(RATES, "rates", doc);
  return doc;
}

export async function getAskingRent(unit: string): Promise<StoredRent | null> {
  const d = (await getJSON(RENT, unit.toUpperCase()).catch(() => null)) as StoredRent | null;
  return d && Number(d.rentPsf) > 0 ? d : null;
}

export async function saveAskingRent(unit: string, rentPsf: number, savedBy: string): Promise<StoredRent> {
  const doc: StoredRent = { unit: unit.toUpperCase(), rentPsf: Math.round(rentPsf * 100) / 100, savedAt: new Date().toISOString(), savedBy };
  await storeJSON(RENT, doc.unit, doc);
  return doc;
}
