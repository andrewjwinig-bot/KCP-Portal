// THE JV III CONDO BUDGET SETS THE CONDO FEES (owner, 12/2026: "Greg just set
// the expenses and then it calculated the quarterly condo fees.. those should
// trickle down to then be the condo fees in the respective building budgets
// … and building 3 which we dont own but we still need to invoice them").
//
// Neshaminy III Condominium Association is four buildings — 1, 2, 3 and 4
// (3610, 3620, 3630, 3640). JV III owns 1, 2 and 4; Building 3 belongs to
// someone else and is INVOICED its quarterly fee. The association's budget is
// its expense lines (Greg types them on the condo's draft) plus the 3%
// management fee and any capital-reserve contribution; the year's
// assessments cover exactly that, split 6 : 7 : 7 : 7 (owner, 12/2026: "use
// the 6 7 7 7 i think thats like a loosely rounded version of sq feet" — the
// 2026 fees were exactly 6/27 and 7/27 of the total), set as a QUARTERLY
// figure and BILLED MONTHLY — Tanya bills all four buildings on their monthly
// statements (owner, 12/4/26), so each building's fee is its budget's
// "Other-Condo Fee" (6990-8502) a third of a quarter each month.
//
// Pure — the draft (`draft.ts`) reads the condo's lines and lays the result on
// the condo and the three buildings; `condoFeeStore.ts` keeps it between them.

/** The association's buildings and their SF as the condo budget carries them
 *  (the 2026 workbook's Adjusted sheet) — the declaration's, not the rent
 *  roll's, which measures rentable space. */
export const CONDO_UNITS: { code: string; name: string; sf: number; parts: number; owned: boolean }[] = [
  { code: "3610", name: "Building 1", sf: 43_742, parts: 6, owned: true },
  { code: "3620", name: "Building 2", sf: 49_538, parts: 7, owned: true },
  { code: "3630", name: "Building 3", sf: 49_538, parts: 7, owned: false },
  { code: "3640", name: "Building 4", sf: 49_538, parts: 7, owned: true },
];

/** Building 3 is Jefferson's — billed monthly by Tanya like the others (the
 *  portal's own quarterly invoice, condoInvoice.ts, is not sent). */
export const BUILDING_3_OWNER = "Jefferson";

/** The condo statement's key and its Skyline property code. */
export const CONDO_KEY = "CONDO";
export const CONDO_PROPERTY = "PIIICO";

/** The management fee: 3% of the assessments (the workbook's "Management Fee
 *  (3%)" = 0.03 × condo fee revenue). */
export const CONDO_MGMT_PCT = 3;

/** Assessments are billed — and the management fee paid — in these months. */
export const CONDO_FEE_MONTHS = [0, 3, 6, 9];

/** Each building's quarterly assessment in years budgeted before the portal,
 *  for "vs last year". 2026 from the workbook's Required Contributions row. */
export const CONDO_FEES_PRIOR: Record<number, Record<string, number>> = {
  2025: { "3610": 15_261, "3620": 17_271, "3630": 17_271, "3640": 17_271 },
  2026: { "3610": 12_354, "3620": 14_413, "3630": 14_413, "3640": 14_413 },
};

export type CondoUnitFee = {
  code: string; name: string; sf: number; owned: boolean;
  /** Share of the association, 4 decimals (0.2222) — for display. */
  pct: number;
  /** The exact share (parts ÷ 27) the money is figured on, so the four add to
   *  100% — the 4-place figures do not. */
  share: number;
  quarterly: number;
  annual: number;
  /** Last year's quarterly assessment, when known. */
  prior: number | null;
};

export type CondoFees = {
  year: number;
  /** The association's budgeted expenses, the management fee aside. */
  expenses: number;
  /** Capital-reserve contribution budgeted on top (typed; 0 by default). */
  reserve: number;
  mgmtPct: number;
  /** The management fee on the assessments actually billed. */
  mgmtFee: number;
  /** Every building's assessments for the year (Building 3's included). */
  total: number;
  units: CondoUnitFee[];
  /** Assessments less everything they fund — a few dollars of rounding. */
  surplus: number;
  /** The condo's operating-expense lines with a budget (management fee and
   *  the condo fee aside), by label — what the buildings' dues pay for. */
  paidLines?: string[];
  /** The association's budgeted SNOW, within `expenses` — the part of each
   *  building's fee the tenant estimates ease in (`snowEstimateShare`). */
  snow?: number;
  /** When the condo's draft computed this (stamped by the store). */
  at?: string;
};

export function unitShares(units = CONDO_UNITS): { code: string; pct: number }[] {
  const tot = units.reduce((s, u) => s + u.parts, 0);
  return units.map((u) => ({ code: u.code, pct: tot ? Math.round((u.parts / tot) * 1e4) / 1e4 : 0 }));
}

/** The year's assessments: what covers the expenses, the reserve and a 3%
 *  fee on the assessments themselves — R = (expenses + reserve) ÷ (1 − 3%) —
 *  split by share and rounded to the dollar per quarter. */
export function computeCondoFees(year: number, expenses: number, reserve = 0, mgmtPct = CONDO_MGMT_PCT): CondoFees {
  const need = Math.max(0, expenses + reserve) / (1 - mgmtPct / 100);
  const shares = unitShares();
  const totParts = CONDO_UNITS.reduce((s, u) => s + u.parts, 0);
  const units: CondoUnitFee[] = CONDO_UNITS.map((u) => {
    const pct = shares.find((s) => s.code === u.code)!.pct;
    const share = totParts ? u.parts / totParts : 0;
    const quarterly = Math.round((need * share) / 4);
    return { ...u, pct, share, quarterly, annual: quarterly * 4, prior: CONDO_FEES_PRIOR[year - 1]?.[u.code] ?? null };
  });
  const total = units.reduce((s, u) => s + u.annual, 0);
  const mgmtFee = Math.round((total * mgmtPct) / 100);
  return {
    year, expenses: Math.round(expenses), reserve: Math.round(reserve), mgmtPct, mgmtFee, total, units,
    surplus: Math.round(total - expenses - reserve - mgmtFee),
  };
}

/** A quarterly figure in the month each quarter is PAID — January, April,
 *  July and October (owner, 12/21/26: "condo budget is paid quarterly not
 *  monthly"). */
export const CONDO_PAY_MONTHS = [0, 3, 6, 9];
export function quarterMonths(quarterly: number): number[] {
  const out = new Array(12).fill(0);
  for (const m of CONDO_PAY_MONTHS) out[m] = quarterly;
  return out;
}

/** The management fee by month — a twelfth in each, December taking the
 *  rounding so the months add to the year. It stays MONTHLY while the dues
 *  are quarterly (owner, 12/21/26: "keep the management fee monthly"). */
export function mgmtFeeMonths(fee: number): number[] {
  const per = Math.round(fee / 12);
  const out = new Array(12).fill(per);
  out[11] = fee - per * 11;
  return out;
}

/** The condo's operating-expense lines a building's dues pay for — a JV III
 *  building's own line of that name, empty, is drawn under "INCLUDED IN CONDO
 *  DUES" rather than as a $0 (owner, 12/21/26: "so we know that its not $0 its
 *  just included in the dues"). Read off the condo's draft (`paidLines`). */
/** Lines the CONDO pays for every JV III building, whatever the building's GL
 *  shows (owner, 12/21/26: "parking lot cleaning, landscaping, trash removal
 *  are included in condo dues as well"): budgeted $0 on Buildings 1 / 2 / 4 —
 *  the cost rides in the building's Other-Condo Fee (6990) — and drawn under
 *  "INCLUDED IN CONDO DUES". Budgeting them on the building too counted them
 *  twice, in the budget and in the tenants' CAM. */
export const CONDO_PAID_AT_BUILDINGS = /^\s*(parking\s+lot\s+cleaning|landscap|trash\s+removal)/i;

export function condoPaidLabel(label: string): string {
  return String(label).trim().toLowerCase();
}

/** Which condo building a budget property is, if any. */
export function condoUnitOf(code: string): (typeof CONDO_UNITS)[number] | null {
  return CONDO_UNITS.find((u) => u.code === String(code).toUpperCase()) ?? null;
}

export const isCondoAssociation = (keyOrCode: string) => {
  const k = String(keyOrCode).toUpperCase();
  return k === CONDO_KEY || k === CONDO_PROPERTY || k === "3610A";
};

/** The Other-Condo Fee line a building pays its assessment on (6990-8502). */
export const isCondoFeeLine = (label: string, mask: string) =>
  /condo\s*fee/i.test(label) || /6990-8502/.test(mask || "");

/** A building's share of the condo's snow, as it rides in its fee (grossed up
 *  for the 3% management fee, like every assessment). */
export function snowInFee(fees: CondoFees, unitCode: string): number {
  const u = fees.units.find((x) => x.code === unitCode);
  if (!u || !(fees.snow && fees.snow > 0)) return 0;
  return Math.round(((fees.snow / (1 - fees.mgmtPct / 100)) * u.share));
}
