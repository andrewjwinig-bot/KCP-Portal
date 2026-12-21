// The names and figures of a COMBINATION STUDY (combine.ts) — client-safe:
// which suites could be combined with a suite, "Suites 303 + 305", and the
// pair's rent-roll SF. The geometry lives in combine.ts.

import { TEST_FITS, testFitFor } from "./index";

const floorOf = (unit: string): { building: string; floor: string } | null => {
  const m = unit.match(/^([0-9A-Z]+)-(\d)\d\d$/i);
  return m ? { building: m[1].toUpperCase(), floor: m[2] } : null;
};

/** The suites one could be COMBINED with: other test-fit suites of the same
 *  building, on the same floor, drawn square to the same grid. Whether they
 *  actually touch is findJoin's to say (the server checks before it builds). */
export function combinePartners(unit: string): string[] {
  const me = floorOf(unit);
  const tf = testFitFor(unit);
  if (!me || !tf || tf.north == null) return [];
  return Object.keys(TEST_FITS).filter((u) => {
    if (u === unit.toUpperCase()) return false;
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

