// THE BOUND RENEWAL, BY PROPERTY — the broker's "26-27 LIK Management
// Allocation" (owner, 12/2026: "should we plug in the insurance allocations
// into the budgets?"). The program renews November 1st; this is the premium
// each entity is billed for 11/1/2026 – 11/1/2027, split as the workbook
// splits it: General Liability, Excess Liability, Property, Terrorism.
//
// It replaces the guess for the budget year: January – October 2027 sit in
// this policy year, so they are its premium ÷ 12 — not last year's Nov/Dec
// rate held flat (`renewalMonths`) — and only November – December take +3%
// for the 27-28 renewal. Liability (GL + excess) lands on the Insurance
// line's Liability bucket, Property (property + terrorism) on its Property
// bucket, so the tenants' estimates follow: a retail tenant's INS share is
// the Property bucket, liability is a CAM line, and an office building's
// insurance is inside CAM.
//
// Pure. The premium is the WHOLE property's — it goes on ONE Insurance line
// (the reimbursable one where a property carries two); see `lineItems.ts`.

export type InsurancePremium = {
  gl: number;
  excess: number;
  property: number;
  terrorism: number;
  /** Last policy year's total, as the workbook lists it (reference). */
  prior?: number;
};

/** Premiums by POLICY YEAR (the year the policy is bound — 2026 = 11/1/2026
 *  to 11/1/2027) and property code. Several workbook rows can make one
 *  property (Trust #4's Four Seasons + McDonald's, Gray's Ferry's centre +
 *  its vacant rear parcel, Spring Garden's two houses) — summed here. Not
 *  budgeted, so not here: The Korman Co's vacant land, Bellmawr (0800), the
 *  condo (no premium). */
export const INSURANCE_PREMIUMS: Record<number, Record<string, InsurancePremium>> = {
  2026: {
    "8200": { gl: 3340.59, excess: 3796.91, property: 1179.75, terrorism: 64.47, prior: 6766.23 },
    "5600": { gl: 162.9, excess: 185.16, property: 220.88, terrorism: 12.07, prior: 527.98 },
    "7200": { gl: 3235.94, excess: 3677.98, property: 2441.7, terrorism: 133.44, prior: 6853.58 },
    "1100": { gl: 662.95, excess: 753.52, property: 1307.54, terrorism: 71.46, prior: 7903.22 },
    "7010": { gl: 25715.18, excess: 29227.88, property: 12386.08, terrorism: 676.92, prior: 52560.46 },
    "2300": { gl: 16516.75, excess: 18772.95, property: 12522.66, terrorism: 684.38, prior: 49089.33 },
    // The centre (39,125.58 / 44,470.13) + the vacant rear parcel (10 / 11.37).
    "4500": { gl: 39135.58, excess: 44481.5, property: 15752.36, terrorism: 860.89, prior: 79784.05 },
    "7300": { gl: 8387.98, excess: 9533.79, property: 388.64, terrorism: 21.24, prior: 17051.81 },
    "40A0": { gl: 754.14, excess: 857.17, property: 4863.43, terrorism: 265.79, prior: 8552.81 },
    "40B0": { gl: 648.88, excess: 737.54, property: 4151.02, terrorism: 226.86, prior: 7374.66 },
    "40C0": { gl: 900, excess: 1022.94, property: 5658.47, terrorism: 309.24, prior: 9923.91 },
    "3610": { gl: 2091.04, excess: 2376.69, property: 5557.63, terrorism: 303.73, prior: 17859.21 },
    "3620": { gl: 2451, excess: 2785.81, property: 6632.92, terrorism: 362.5, prior: 20880.99 },
    "3640": { gl: 2439.69, excess: 2772.96, property: 6792.16, terrorism: 371.2, prior: 20849.41 },
    "4060": { gl: 5394.49, excess: 6131.39, property: 34683.52, terrorism: 1895.5, prior: 60900.3 },
    "4050": { gl: 2700.39, excess: 3069.27, property: 16842.89, terrorism: 920.49, prior: 29963.84 },
    // Contents only — the workbook asks whether to allocate 15% of Building 5.
    "4900": { gl: 0, excess: 0, property: 447.92, terrorism: 24.48, prior: 157.58 },
    "4070": { gl: 3075.38, excess: 3495.5, property: 19539.45, terrorism: 1067.86, prior: 34691.14 },
    "4080": { gl: 9982.92, excess: 11346.61, property: 40204.22, terrorism: 2197.21, prior: 71180.24 },
    "1500": { gl: 0, excess: 0, property: 487.44, terrorism: 26.64, prior: 961.08 },
    "9510": { gl: 1737.29, excess: 1974.62, property: 3399.15, terrorism: 185.76, prior: 36697.65 },
    "9000": { gl: 1308.91, excess: 1487.71, property: 2797.17, terrorism: 152.87 },
    "9840": { gl: 200, excess: 227.32, property: 0, terrorism: 0 },
    "9820": { gl: 400, excess: 454.64, property: 0, terrorism: 0 },
    "9800": { gl: 200, excess: 227.32, property: 0, terrorism: 0, prior: 489.51 },
    "9860": { gl: 200, excess: 227.32, property: 0, terrorism: 0 },
    "9200": { gl: 10, excess: 11.37, property: 0, terrorism: 0, prior: 150 },
    "0900": { gl: 20, excess: 22.73, property: 0, terrorism: 0 },
    "2070": { gl: 210, excess: 238.69, property: 0, terrorism: 0, prior: 3000 },
  },
};

/** The policy renews November 1st. */
export const RENEWAL_MONTH = 10;
/** The next renewal's assumed increase until it is bound. */
export const NEXT_RENEWAL_GROWTH = 1.03;

export type RenewalSeed = {
  policyYear: number;
  premium: InsurancePremium;
  /** The next policy year's premium, when it is bound too. */
  next: InsurancePremium | null;
  liability: number;
  property: number;
};

const r0 = (n: number) => Math.round(n);

/** The renewal that covers a budget year's January – October, if known. */
export function insuranceRenewalFor(budgetYear: number, propertyCode: string): RenewalSeed | null {
  const code = String(propertyCode).toUpperCase();
  const premium = INSURANCE_PREMIUMS[budgetYear - 1]?.[code];
  if (!premium) return null;
  return {
    policyYear: budgetYear - 1,
    premium,
    next: INSURANCE_PREMIUMS[budgetYear]?.[code] ?? null,
    liability: premium.gl + premium.excess,
    property: premium.property + premium.terrorism,
  };
}

/** One coverage laid by month: Jan – Oct this policy's ÷ 12, Nov – Dec the
 *  next policy's (bound, else +3%). */
export function renewalSpread(annual: number, nextAnnual: number | null): number[] {
  const next = nextAnnual ?? annual * NEXT_RENEWAL_GROWTH;
  return Array.from({ length: 12 }, (_, i) => r0((i < RENEWAL_MONTH ? annual : next) / 12));
}
