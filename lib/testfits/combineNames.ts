// The names and figures of a COMBINATION STUDY (combine.ts) — client-safe:
// which suites could be combined with a suite, "Suites 303 + 305", and the
// pair's rent-roll SF. The geometry lives in combine.ts.

import { TEST_FITS, testFitFor } from "./index";

const floorOf = (unit: string): { building: string; floor: string } | null => {
  const m = unit.match(/^([0-9A-Z]+)-(\d)\d\d$/i);
  return m ? { building: m[1].toUpperCase(), floor: m[2] } : null;
};

/** Pairs on one floor, drawn to one grid, that DO NOT TOUCH on the building's
 *  floor map (owner, 12/22/26: 117 + 119 "says it doesnt share a wall but it
 *  does" — the menu also offered pairs that never could). Checked against
 *  lib/buildings/plans by combine.test.ts, so a new suite cannot be missed. */
const APART: [string, string][] = [
  ["4050-101", "4050-117"], ["4050-101", "4050-119"], ["4080-208", "4080-218"], ["4080-300", "4080-317"],
];
/** Pairs in Buildings 1, 2 and 4 — no true north measured, so the grid can't be
 *  compared by it — that share a wall and are drawn to one grid (their window
 *  walls line up when joined). 3640-300 + 301 touch too but are NOT here: the
 *  two wrap round the elevators and stairs, and one outline would count that
 *  core as their floor (9% too much). */
const NEXT_DOOR: [string, string][] = [["3610-201", "3610-203"], ["3620-301", "3620-307"]];
const paired = (list: [string, string][], a: string, b: string) => list.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

/** The suites one could be COMBINED with: other test-fit suites of the same
 *  building, on the same floor, drawn square to the same grid, that share a
 *  wall. Where the wall is is findJoin's to say. */
export function combinePartners(unit: string): string[] {
  const me = floorOf(unit);
  const tf = testFitFor(unit);
  if (!me || !tf) return [];
  return Object.keys(TEST_FITS).filter((u) => {
    const mine = unit.toUpperCase();
    if (u === mine || paired(APART, u, mine)) return false;
    if (paired(NEXT_DOOR, u, mine)) return true;
    if (tf.north == null) return false;
    const f = floorOf(u);
    const other = TEST_FITS[u];
    return !!f && f.building === me.building && f.floor === me.floor && other.north != null && Math.abs(other.north - tf.north!) < 0.5;
  }).sort();
}

/** Suite "305" of "4050-305". */
export const suiteNo = (unit: string) => unit.split("-").slice(1).join("-");

/** "Suites 303 + 305" — the lower number first. */
export function combinedSuites(units: string[]): string {
  const nos = units.map(suiteNo).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  return `Suites ${nos.join(" + ")}`;
}

/** The pair's rent-roll SF: the two suites' own. */
export function combinedRsf(units: string[]): number {
  return units.reduce((s, u) => s + (testFitFor(u)?.rsf ?? 0), 0);
}

/** "Building 5 · Suites 303 + 305". */
export function combinedLabel(units: string[]): string {
  const building = (testFitFor(units[0])?.label ?? "").split(" · ")[0];
  return building ? `${building} · ${combinedSuites(units)}` : combinedSuites(units);
}

