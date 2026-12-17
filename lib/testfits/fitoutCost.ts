// A subdivide study's FIT-OUT ESTIMATE (owner, 12/2026: "show a rough TI
// cost and payback … is it worth splitting the suite"). Pure — the card, the
// study PDF and the test all call it.
//
// The study already measures its work (app.js KQdiff → `__kcp.changes()`):
// every new wall as a run in feet, every wall taken out, doors added and
// removed. Those quantities × the unit rates below, plus a refresh of the
// finishes (paint, carpet) and the fixed cost of setting up each added suite,
// give the cost; the new suites' RSF × the asking rent gives the rent it buys.
//
// Rates (Nancy, 12/2026: ~$1 to paint and ~$6 for new carpet a square foot,
// ~$20,000 for a new wall). A wall is NOT a flat $20,000: a short stub costs
// far less than a demising wall across the suite, so it is a per-wall charge
// plus a per-foot one, and the permits / drawings / mobilization are paid
// ONCE per project, however many walls. The defaults put a 40 ft wall at
// $20,500 on its own ($5,000 + $1,500 + 40 × $350) and a 10 ft one at $10,000.

export type FitoutRates = {
  /** Permits, drawings, mobilization — once, when the study changes any wall or door. */
  project: number;
  /** A new wall: each, plus per linear foot (to deck, drywall, outlets, ceiling patch). */
  wallEach: number;
  wallPerFt: number;
  /** A wall taken out: each, plus per foot (demo, patch floor and ceiling). */
  removeEach: number;
  removePerFt: number;
  /** A new door: frame, door, hardware, cut opening. */
  door: number;
  /** A door taken out and the opening filled. */
  doorRemoved: number;
  /** Finishes over the usable SF of the new suites. */
  paintPsf: number;
  carpetPsf: number;
  /** Each suite beyond the first: its own HVAC zone, electric, exit signs and alarm devices. */
  perAddedSuite: number;
  /** Contingency on the whole, in percent. */
  contingencyPct: number;
};

export const DEFAULT_FITOUT_RATES: FitoutRates = {
  project: 5000,
  wallEach: 1500,
  wallPerFt: 350,
  removeEach: 500,
  removePerFt: 40,
  door: 3500,
  doorRemoved: 1500,
  paintPsf: 1,
  carpetPsf: 6,
  perAddedSuite: 10000,
  contingencyPct: 10,
};

/** Every rate's label, for the rates editor and the PDF. */
export const FITOUT_RATE_FIELDS: { key: keyof FitoutRates; label: string; unit: string }[] = [
  { key: "project", label: "Permits, drawings & mobilization", unit: "per project" },
  { key: "wallEach", label: "New wall", unit: "each" },
  { key: "wallPerFt", label: "New wall", unit: "per LF" },
  { key: "removeEach", label: "Wall removed", unit: "each" },
  { key: "removePerFt", label: "Wall removed", unit: "per LF" },
  { key: "door", label: "New door", unit: "each" },
  { key: "doorRemoved", label: "Door removed (infill)", unit: "each" },
  { key: "paintPsf", label: "Paint", unit: "per SF" },
  { key: "carpetPsf", label: "Carpet", unit: "per SF" },
  { key: "perAddedSuite", label: "Each added suite (HVAC zone, electric, life safety)", unit: "each" },
  { key: "contingencyPct", label: "Contingency", unit: "%" },
];

/** Rates as stored: every field a number ≥ 0, a missing one the default. */
export function cleanFitoutRates(raw: unknown): FitoutRates {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_FITOUT_RATES };
  for (const k of Object.keys(out) as (keyof FitoutRates)[]) {
    const v = Number(r[k]);
    if (r[k] != null && r[k] !== "" && Number.isFinite(v) && v >= 0 && v < 10_000_000) out[k] = Math.round(v * 100) / 100;
  }
  if (out.contingencyPct > 100) out.contingencyPct = 100;
  return out;
}

/** What the study changes (app.js KQdiff's sum). The runs are each wall in feet. */
export type FitoutChanges = {
  newWallFt: number; removedWallFt: number; doorsAdded: number; doorsRemoved: number;
  newWallRuns?: number[]; removedWallRuns?: number[];
};

export type FitoutLine = { label: string; qty: string; amount: number };

export type FitoutEstimate = {
  lines: FitoutLine[];
  subtotal: number;
  contingency: number;
  total: number;
  /** The total over the suite's rent-roll SF — the TI $/SF a deal is judged on. */
  perRsf: number | null;
  /** The new suites' RSF × the asking rent, a year. */
  annualRent: number | null;
  /** Months of that rent the work takes to earn back. */
  months: number | null;
};

const ft = (n: number) => `${Math.round(n).toLocaleString("en-US")} LF`;
const sf = (n: number) => `${Math.round(n).toLocaleString("en-US")} SF`;

/**
 * The estimate. `suites` are the study's new suites (usable SF and RSF);
 * `suiteRsf` the suite's rent-roll SF; `rentPsf` the asking rent a year.
 */
export function estimateFitout(
  changes: FitoutChanges | null,
  suites: { usable: number; rsf: number }[],
  rates: FitoutRates,
  opts: { suiteRsf?: number | null; rentPsf?: number | null } = {},
): FitoutEstimate {
  const c = changes ?? { newWallFt: 0, removedWallFt: 0, doorsAdded: 0, doorsRemoved: 0 };
  const runs = (c.newWallRuns ?? []).filter((x) => x > 0);
  const gone = (c.removedWallRuns ?? []).filter((x) => x > 0);
  // A count of walls: the runs, else one wall for any length measured.
  const newWalls = runs.length || (c.newWallFt > 0 ? 1 : 0);
  const removedWalls = gone.length || (c.removedWallFt > 0 ? 1 : 0);
  const lines: FitoutLine[] = [];
  const add = (label: string, qty: string, amount: number) => { if (amount > 0) lines.push({ label, qty, amount: Math.round(amount) }); };

  const construction = newWalls + removedWalls + c.doorsAdded + c.doorsRemoved > 0;
  if (construction) add("Permits, drawings & mobilization", "1 project", rates.project);
  if (newWalls) {
    add("New walls", `${newWalls} ${newWalls === 1 ? "wall" : "walls"}`, newWalls * rates.wallEach);
    add("New walls, by length", ft(c.newWallFt), c.newWallFt * rates.wallPerFt);
  }
  if (removedWalls) {
    add("Walls removed", `${removedWalls} ${removedWalls === 1 ? "wall" : "walls"}`, removedWalls * rates.removeEach);
    add("Walls removed, by length", ft(c.removedWallFt), c.removedWallFt * rates.removePerFt);
  }
  add("New doors", `${c.doorsAdded} ${c.doorsAdded === 1 ? "door" : "doors"}`, c.doorsAdded * rates.door);
  add("Doors removed", `${c.doorsRemoved} ${c.doorsRemoved === 1 ? "door" : "doors"}`, c.doorsRemoved * rates.doorRemoved);
  const usable = suites.reduce((s, x) => s + (x.usable || 0), 0);
  add("Paint", sf(usable), usable * rates.paintPsf);
  add("Carpet", sf(usable), usable * rates.carpetPsf);
  const added = Math.max(0, suites.length - 1);
  add("Added suites (HVAC zone, electric, life safety)", `${added} ${added === 1 ? "suite" : "suites"}`, added * rates.perAddedSuite);

  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const contingency = Math.round(subtotal * rates.contingencyPct / 100);
  const total = subtotal + contingency;
  const suiteRsf = opts.suiteRsf && opts.suiteRsf > 0 ? opts.suiteRsf : suites.reduce((s, x) => s + (x.rsf || 0), 0);
  const perRsf = suiteRsf > 0 ? Math.round(total / suiteRsf * 100) / 100 : null;
  const rent = opts.rentPsf && opts.rentPsf > 0 ? opts.rentPsf : null;
  const rsf = suites.reduce((s, x) => s + (x.rsf || 0), 0);
  const annualRent = rent && rsf > 0 ? Math.round(rsf * rent) : null;
  const months = annualRent ? Math.round(total / (annualRent / 12) * 10) / 10 : null;
  return { lines, subtotal, contingency, total, perRsf, annualRent, months };
}
