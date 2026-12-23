// OFFICE-BUILDING CLEANING IS A FORMULA ON OCCUPANCY, NEVER LAST YEAR +3%
// (owner, 12/2026: "all cleaning for the office buildings is a formula tied
// to our rates not just +3% thats wrong and never shouldve happened"; "and
// factor in the porter rate"). PBS cleans the business parks by the SF it
// cleans, so the cost moves with leasing: more vacancy, less cleaning.
//
// The 2026 JV III and NI LLC budget workbooks ("Allocated Expenses" tab) set
// the method, and the draft follows it month by month off its own occupancy
// (a suite is occupied in a month it pays rent — the leasing calls included):
//
//   Cleaning & Supplies = occupied SF × (cleaning + supply $/SF/mo)
//                       + the building's share of the porter
//   Vacancies           = vacant SF × the vacant-space $/SF/mo
//
// 2026's rates were "2025 amt grown 3%" — each later year grows 3% again.
// A suite we never clean (3620-110 and 3620-310 — dark) is in neither.
// The four input rates can be typed for a budget year (`cleaningRateStore.ts`,
// the Cleaning & Supplies ⓘ) and then apply to every office building.
// Pure; pinned by `cleaningRates.test.ts`.

import type { RentRow } from "./leaseRevenue";

/** 2026's rates, per SF per MONTH (the workbooks' Allocated Expenses). */
export const CLEANING_2026 = {
  /** Cleaning $0.11845 + supply $0.019776 on occupied SF. */
  cleaning: 0.11845,
  supply: 0.019776,
  /** On vacant SF. */
  vacant: 0.007725,
  /** The porter, a month, across BOTH business parks. */
  porter: 5499.17,
} as const;
export const CLEANING_BASE_YEAR = 2026;
/** The rates are HELD FLAT year to year (owner, 12/21/26: "why are our
 *  cleaning budgeted lines so much higher … when i didnt even change the
 *  rates") — a new PBS rate is typed on the Cleaning Rates card. */
export const CLEANING_GROWTH = 1;

/** Each building's share of the porter — the workbooks' "Alternate" column
 *  (NI LLC 72.59%, JV III 27.41%). 40C0 carries none. */
export const PORTER_SHARE: Record<string, number> = {
  "3610": 0.0821, "3620": 0.0962, "3640": 0.0958,
  "4050": 0.106, "4060": 0.2118, "4070": 0.1207, "4080": 0.251,
  "40A0": 0.0296, "40B0": 0.0068, "40C0": 0,
};

/** Suites we never clean — out of occupied and vacant SF alike ("Alternate SF
 *  for 3620 excludes ISD Renal, who is responsible for cleaning their own
 *  space"; owner, 12/21/26: "remove suites 3620-110 and 3620-310 from
 *  cleaning area since those spaces are dark and are not cleaned ever"). */
// Kor Center C (Polymershapes) has had no cleaning billed since 2019 — the 2026
// budget carried $29,856 of it, and its NNN tenant would have paid it.
// Just Children (40B0-1) cleans its own: PBS's bill at Kor Center B is the
// other suites' SF to the dollar, as it is every other building's in full.
export const SELF_CLEANING_UNITS = new Set(["3620-110", "3620-310", "40C0-CP", "40B0-1"]);

export const isCleaningProperty = (code: string) => String(code).toUpperCase() in PORTER_SHARE;

/** The line this applies to: the business parks' Cleaning & Supplies. */
export const isCleaningLine = (label: string) => /^\s*cleaning\s*(&|and)\s*supplies\s*$/i.test(label);

/** Which rates were typed (the rest are 2026's, held flat). */
export type CleaningRateKey = "cleaning" | "supply" | "vacant" | "porter";
export const CLEANING_RATE_KEYS: CleaningRateKey[] = ["cleaning", "supply", "vacant", "porter"];
/** Rates typed for a budget year, shared by every office building. */
export type CleaningRateInputs = Partial<Record<CleaningRateKey, number>> & { by?: string; at?: string };

export type CleaningRates = {
  cleaning: number; supply: number; occupied: number; vacant: number; porter: number; years: number;
  /** Each rate's default (2026's budgeted rate, held flat). */
  defaults: Record<CleaningRateKey, number>;
  /** The rates someone typed. */
  typed: CleaningRateKey[];
  by?: string; at?: string;
};

/** The year's rates: what was typed, else 2026's held flat (a year
 *  before 2026 takes 2026's). */
export function cleaningRatesFor(year: number, inputs?: CleaningRateInputs | null): CleaningRates {
  const years = Math.max(0, year - CLEANING_BASE_YEAR);
  const g = Math.pow(CLEANING_GROWTH, years);
  const defaults: Record<CleaningRateKey, number> = {
    cleaning: CLEANING_2026.cleaning * g, supply: CLEANING_2026.supply * g, vacant: CLEANING_2026.vacant * g, porter: CLEANING_2026.porter * g,
  };
  const typed = CLEANING_RATE_KEYS.filter((k) => Number.isFinite(inputs?.[k]) && (inputs![k] as number) >= 0);
  const v = (k: CleaningRateKey) => (typed.includes(k) ? (inputs![k] as number) : defaults[k]);
  return {
    cleaning: v("cleaning"), supply: v("supply"), occupied: v("cleaning") + v("supply"), vacant: v("vacant"), porter: v("porter"),
    years, defaults, typed, by: inputs?.by, at: inputs?.at,
  };
}

export type CleaningBudget = {
  rates: CleaningRates;
  porterShare: number;
  /** This building's porter, a month. */
  porterMonthly: number;
  occupiedSf: number[];
  vacantSf: number[];
  /** SF set aside as self-cleaning. */
  selfCleaningSf: number;
  /** Occupied × rate + porter, by month (whole dollars). */
  cleaning: number[];
  /** Vacant × rate, by month (whole dollars). */
  vacancies: number[];
};

const norm = (u: string) => String(u).trim().toUpperCase();

/** One building's cleaning, month by month, off the draft's rent rows. */
export function cleaningBudget(code: string, year: number, rows: RentRow[], inputs?: CleaningRateInputs | null): CleaningBudget | null {
  const share = PORTER_SHARE[String(code).toUpperCase()];
  if (share == null) return null;
  const rates = cleaningRatesFor(year, inputs);
  // Each suite once (a suite can carry more than one rent row).
  const suites = new Map<string, { sqft: number; months: number[] }>();
  let selfCleaningSf = 0;
  for (const r of rows) {
    if (!(r.sqft > 0) || r.rentOnly) continue;
    const k = norm(r.unitRef);
    if (SELF_CLEANING_UNITS.has(k)) { if (!suites.has(k)) selfCleaningSf += r.sqft; suites.set(k, { sqft: 0, months: [] }); continue; }
    const hit = suites.get(k);
    if (!hit) suites.set(k, { sqft: r.sqft, months: r.months.slice() });
    else hit.months = hit.months.map((v, i) => v + (r.months[i] || 0));
  }
  const all = [...suites.values()].filter((s) => s.sqft > 0);
  const occupiedSf = Array.from({ length: 12 }, (_, i) => all.reduce((a, s) => a + ((s.months[i] || 0) > 0.5 ? s.sqft : 0), 0));
  const total = all.reduce((a, s) => a + s.sqft, 0);
  const vacantSf = occupiedSf.map((o) => total - o);
  const porterMonthly = rates.porter * share;
  return {
    rates, porterShare: share, porterMonthly, occupiedSf, vacantSf, selfCleaningSf,
    cleaning: occupiedSf.map((sf) => Math.round(sf * rates.occupied + porterMonthly)),
    vacancies: vacantSf.map((sf) => Math.round(sf * rates.vacant)),
  };
}
