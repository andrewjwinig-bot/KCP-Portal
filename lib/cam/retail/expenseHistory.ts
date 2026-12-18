// Multi-year retail operating-expense history (actuals), powering the trend
// columns shown to the right of FINAL on the retail Final Expense Summary.
//
// Code-level seed — the same pattern the office side uses (baseYearExpenses.ts).
// Keyed by property, then by the EXPENSE-POOL line label (so the recon's pool
// lines match directly), plus the Property Insurance ("ins") and Real Estate
// Taxes ("ret") pools. The recon page shows a MOVING window: the up-to-3 years
// immediately before the reconciliation year, so it advances on its own.

export type RetailExpenseHistory = {
  /** Pool line label → year (4-digit string) → annual actual $. */
  lines: Record<string, Record<string, number>>;
  /** Property insurance pool, year → $. */
  ins: Record<string, number>;
  /** Real-estate-tax pool, year → $. */
  ret: Record<string, number>;
};

export const RETAIL_EXPENSE_HISTORY: Record<string, RetailExpenseHistory> = {
  // Brookwood Shopping Center (2300). Labels match POOL_2300's camLines.
  // NOTE: the recon year (2025) is NOT seeded here — it's pulled live from the
  // CAM/RET reconciliation FINAL (seed pool + any Final Expense Summary
  // overrides) so the history always shows the actual finalized amount. Only
  // prior, frozen years live in this seed.
  // 2024 re-keyed 12/2026 from the 2024 CAM Billings workbook (the recon as
  // billed); it had carried the 2026 ESTIMATE's figures (Parking Lot
  // Maintenance $31,600, snow $44,290) by mistake.
  "2300": {
    lines: {
      "Maintenance Salaries": { "2024": 20886.70, "2023": 17880 },
      "Electric (Common)": { "2024": 7117.71, "2023": 6426.54 },
      "Water / Sewer": { "2024": 0, "2023": 0 },
      "Building Maintenance": { "2024": 39647.08, "2023": 19484.44 },
      "Parking Lot Cleaning": { "2024": 34147.76, "2023": 32134.44 },
      "Security": { "2024": 0, "2023": 0 },
      // 2024 includes the $46,353.44 Cap Ex Amortization (2021 paving), billed
      // inside this line that year ($9,244.00 of it was repairs).
      "Parking Lot Maintenance": { "2024": 55597.44, "2023": 62821.44 },
      "Snow Removal": { "2024": 47514, "2023": 1655 },
      "Landscaping": { "2024": 38156.97, "2023": 11255.02 },
      "Liability Insurance": { "2024": 38499.76 },
    },
    ins: { "2024": 9170.39 },
    ret: { "2024": 147961.59 },
  },

  // Gray's Ferry Shopping Center (4500). Labels match POOL_4500's camLines.
  // Recon year (2025) is pulled live from the reconciliation; only frozen prior
  // years live here.
  "4500": {
    lines: {
      "Maintenance Salaries": { "2024": 30559, "2023": 23880 },
      "Electric (Common)": { "2024": 8357, "2023": 7240.56 },
      "Water / Sewer": { "2024": 2225, "2023": 792 },
      "Building Maintenance": { "2024": 23900, "2023": 46489.88 },
      "Parking Lot Cleaning": { "2024": 47215, "2023": 49940 },
      "Security": { "2024": 128750, "2023": 142939.4 },
      "Parking Lot Maintenance": { "2024": 37975, "2023": 75034.35 },
      "Snow Removal": { "2024": 32445, "2023": 0 },
      "Trash Removal": { "2024": 20832, "2023": 11105.37 },
      "Landscaping": { "2024": 20724, "2023": 17090.29 },
      "Liability Insurance": { "2024": 67496 },
    },
    ins: { "2024": 11932 },
    ret: { "2024": 189959 },
  },

  // Shops of Lafayette Hill (9510). Labels match POOL_9510's camLines. No
  // separate INS pool here (insurance is in CAM), so `ins` is empty. Recon year
  // (2025) is pulled live; 2024 is from the CAM Billings schedule's prior-year
  // column.
  "9510": {
    lines: {
      "Parking Lot Cap Ex": { "2024": 35571 },
      "Maintenance Salaries": { "2024": 7200 },
      "Electric (Common)": { "2024": 1755.89 },
      "Water / Sewer": { "2024": 0 },
      "Building Maintenance": { "2024": 9651.36 },
      "Parking Lot Cleaning": { "2024": 18349.96 },
      "Security": { "2024": 0 },
      "Parking Lot Maintenance": { "2024": 16377.20 },
      "Snow Removal": { "2024": 22678.81 },
      "Trash Removal": { "2024": 27555.22 },
      "Landscaping": { "2024": 1314.40 },
      "Liability Insurance": { "2024": 30581.37 },
    },
    ins: {},
    ret: { "2024": 31692.54 },
  },
};

/** The up-to-`n` most recent years strictly before `reconYear` that carry any
 *  history for this property, newest first. Moving window. */
export function retailHistoryYears(property: string, reconYear: number, n = 3): number[] {
  const h = RETAIL_EXPENSE_HISTORY[property];
  if (!h) return [];
  const set = new Set<number>();
  const collect = (m: Record<string, number>) => {
    for (const y of Object.keys(m)) {
      const yy = Number(y);
      if (Number.isFinite(yy) && yy < reconYear) set.add(yy);
    }
  };
  for (const m of Object.values(h.lines)) collect(m);
  collect(h.ins);
  collect(h.ret);
  return [...set].sort((a, b) => b - a).slice(0, n);
}

const pick = (m: Record<string, number> | undefined, years: number[]): (number | null)[] =>
  years.map((y) => (m && m[String(y)] != null ? m[String(y)] : null));

export function retailLineHistory(property: string, label: string, years: number[]): (number | null)[] {
  return pick(RETAIL_EXPENSE_HISTORY[property]?.lines[label], years);
}
export function retailInsHistory(property: string, years: number[]): (number | null)[] {
  return pick(RETAIL_EXPENSE_HISTORY[property]?.ins, years);
}
export function retailRetHistory(property: string, years: number[]): (number | null)[] {
  return pick(RETAIL_EXPENSE_HISTORY[property]?.ret, years);
}
