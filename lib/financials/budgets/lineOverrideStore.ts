// Typed budget months, one document per (budget year, property) — the same
// shape as the leasing assumptions and the Expenses step.

import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";
import { withCurrentLineKeys } from "@/lib/financials/operating-statements/lineRenames";
import { applyEdit, type LineOverrides } from "./lineOverrides";
import { condoDraftSeeds2027 } from "./condoBudget2026";
import { FIGURE_MOVES, moveFigures } from "./movedFigures";

const PREFIX = "budget-line-overrides";
const idFor = (budgetYear: number, propertyCode: string) => `${budgetYear}-${propertyCode.toUpperCase()}`;

const sep = (amount: number) => { const m: (number | null)[] = new Array(12).fill(null); m[8] = amount; return m; };

/** Figures known from a document rather than typed, laid UNDER the stored
 *  typed months (anything typed on the same key wins). Keyed `<year>-<code>`.
 *  9000 Butler & Main's FLOOD policy (owner, 11/2026): policy 0006262172, new
 *  business 9/15/2026 at $3,757.00 (receipt 188060) — the 2027 renewal in
 *  September at +3%, on the Insurance line's Other bucket — with the EXCESS
 *  flood policy DNF002326 ($2,771.78, 9/9/2026), also +3% in September. */
const OUTSIDE_CONSULTANTS = { months: new Array(12).fill(10000), by: "Catch-all · $10,000/mo kept (owner, 12/2026) — most outside consultants post to 2000" };

export const SEEDED_LINE_OVERRIDES: Record<string, LineOverrides> = {
  // 2010 Outside Consultants: $10,000 a month as a catch-all (owner, 12/2026:
  // "lets leave in the budget 10k/mo though just as like a catch all"), though
  // Randy notes most of it is charged to 2000. Seeded under both the line's
  // key and its whole-line override, so it holds whether or not the line
  // splits into GL sub-lines (8030 / 8320); ↺ hands it back to the T-12.
  "2027-2010": {
    "Expenses::Outside Consultants": OUTSIDE_CONSULTANTS,
    "Expenses::Outside Consultants#@line": OUTSIDE_CONSULTANTS,
    // Insurance: 2026's $600 a month "Liab" is the SAME coverage as the row the
    // bill-back adds, "Allocated LIK Policies" (owner, 12/22/26: "take out the
    // $7,236 liab thats the same policy") — budgeted once, on that row.
    "Expenses::Insurance#Liability/Liab": { months: new Array(12).fill(0), by: "Same policies as Allocated LIK Policies — budgeted there" },
  },
  // The JV III condo (PIIICO): its 2026 budget +3%, line by line (condoBudget2026.ts).
  "2027-PIIICO": condoDraftSeeds2027(),
  "2027-9000": {
    // Parking lot (owner: "somewhere between 1100 and 9510 sized … closer to
    // 1100"): 1100 budgets $3,600 sweeping / $5,000 maintenance, 9510 $16,583 /
    // $21,378. Sweeping $400 a month; maintenance $6,000 recurring, quarterly
    // like 1100 (the line's base bucket); no big project.
    "Reimbursable Expenses::Parking Lot Cleaning": { months: new Array(12).fill(400), by: "Estimate · between 1100 and 9510, closer to 1100 — $400/mo sweeping" },
    "Reimbursable Expenses::Parking Lot Maintenance": { months: [0, 0, 1500, 0, 0, 1500, 0, 0, 1500, 0, 0, 1500], by: "Estimate · $6,000 recurring, quarterly (1100 $5,000 · 9510 $11,078)" },
    // Business taxes: no Philadelphia BIRT in Ambler (9510, our other Montgomery
    // centre, budgets $0) — the PA annual report and any borough business
    // privilege tax, a $500 placeholder in April with the other centres' filings.
    "Non-Reimbursable Expenses::Business Taxes": { months: [0, 0, 0, 500, 0, 0, 0, 0, 0, 0, 0, 0], by: "Estimate · PA annual report + any Ambler business privilege tax — confirm with the borough" },
    // Legal & accounting: a new LLC's first full-year return / K-1s and renewals
    // on 8 of 13 leases ending 12/31/2027 — near 1100's $6,939 and 7300's $8,549.
    "Non-Reimbursable Expenses::Legal & Accounting": { months: new Array(12).fill(500), by: "Estimate · first full-year return + 2027 lease renewals (1100 $6,939 · 7300 $8,549)" },
    // Trash: owned since 9/3/2026, so this year holds two months of it. Solid
    // Waste Services bills $642 a month (Sep and Oct 2026).
    "Reimbursable Expenses::Trash Removal": { months: new Array(12).fill(642), by: "From the GL: Solid Waste Services Inc $642 a month", source: "From the GL: Solid Waste Services Inc $642 a month, the latest bill, held flat" },
    // Liability and property come from the bound 26-27 renewal (insuranceRenewal.ts).
    // Flood is TWO policies, both renewing in September: the primary
    // (0006262172, $3,757 from 9/15/2026) and the EXCESS flood (Lloyd's
    // DNF002326 via Howden, 9/9/2026–9/9/2027, $2,771.78 incl. surplus lines
    // tax and fees — invoice 13581). Each +3% at renewal.
    "Reimbursable Expenses::Insurance#Other": { months: sep(Math.round(3757 * 1.03) + Math.round(2771.78 * 1.03)), by: "Flood policies", source: "Flood · primary policy 0006262172 $3,757 (paid 9/15/2026) + excess DNF002326 $2,771.78 (Howden invoice 13581, 9/9/2026) · each +3% at the Sep 2027 renewal" },
  },
};

/** The stored typed months, under today's line names and with any figure the
 *  owner asked to move on its new line. */
async function readStored(budgetYear: number, propertyCode: string): Promise<LineOverrides> {
  const id = idFor(budgetYear, propertyCode);
  return moveFigures(withCurrentLineKeys(propertyCode, ((await getJSON(PREFIX, id)) as LineOverrides | null) ?? {}), FIGURE_MOVES[id]);
}

export async function getLineOverrides(budgetYear: number, propertyCode: string): Promise<LineOverrides> {
  const stored = await readStored(budgetYear, propertyCode);
  return withSeeds(SEEDED_LINE_OVERRIDES[idFor(budgetYear, propertyCode)] ?? {}, stored);
}

/** The seeds laid UNDER the stored typed months (12/2026 audit). A seeded
 *  WHOLE-LINE figure (`<line>#@line`) steps aside once anything is typed into
 *  one of that line's buckets, items or accounts — it used to beat them, so a
 *  $20,000 Big Project typed into the condo's Landscaping moved nothing (and
 *  with it Buildings 1–4's condo fees). A key cleared with ↺ is stored as a
 *  blank entry (`releaseSeed`), which reads as "not typed" and hides its seed. */
export function withSeeds(seeds: LineOverrides, stored: LineOverrides): LineOverrides {
  const out: LineOverrides = {};
  for (const [k, v] of Object.entries(seeds)) {
    if (k.endsWith("#@line")) {
      const line = k.slice(0, -"@line".length);
      if (Object.entries(stored).some(([sk, sv]) => sk.startsWith(line) && sk !== k && sv?.months?.some((m) => m != null))) continue;
    }
    out[k] = v;
  }
  return { ...out, ...stored };
}

/** ↺ on a SEEDED key: deleting the stored entry would hand the line straight
 *  back to its seed, so the release is kept as a blank entry instead. */
export function releaseSeed(doc: LineOverrides, seeds: LineOverrides, key: string, month: number | "all", value: unknown, by: string): LineOverrides {
  if (month !== "all" || value != null || !seeds[key]) return doc;
  return { ...doc, [key]: { months: new Array(12).fill(null), by, at: new Date().toISOString() } };
}

export async function editLineOverride(
  budgetYear: number, propertyCode: string, key: string, month: number | "all", value: number | null | number[], by: string,
): Promise<LineOverrides> {
  // Edits the STORED doc only — a seed is never written in, so ↺ hands a seeded key back to its seed.
  const stored = await readStored(budgetYear, propertyCode);
  const doc = releaseSeed(applyEdit(stored, key, month, value, by), SEEDED_LINE_OVERRIDES[idFor(budgetYear, propertyCode)] ?? {}, key, month, value, by);
  await storeJSON(PREFIX, idFor(budgetYear, propertyCode), doc);
  return doc;
}
