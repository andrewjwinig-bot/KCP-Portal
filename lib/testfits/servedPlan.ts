import "server-only";
import { planPath, testFitFor } from "@/lib/testfits";
import { hasRibbonWindows, ribbonWindows } from "@/lib/testfits/windows";
import { SUITE_ROOMS, withSuiteRooms, withWallRevisions } from "@/lib/testfits/rooms";
import { getSuiteWalls } from "@/lib/testfits/wallStore";
import { withSuiteColumns } from "@/lib/testfits/columns";
import { combinationStudyPlan, combineWalls, mergeIntoStudy, type Plan } from "@/lib/testfits/combine";

// A suite's plan AS SERVED — its shipped layout, its walls as they are now
// (Drew's saved walls, else SUITE_ROOMS, else the shipped plan's), its
// columns and ribbon windows. Read by /api/website/testfit (every layout the
// planner opens) and by the unit page's save route (a combination study is
// built from the two suites' served walls, lib/testfits/combine.ts).

/** The suite's first shipped layout (its kitchen and restroom fixtures). */
export async function shippedPlan(unit: string, base: string): Promise<Record<string, unknown> | null> {
  const first = testFitFor(unit)?.layouts[0]?.key;
  if (!first) return null;
  try {
    const r = await fetch(new URL(planPath(unit, first), base), { cache: "no-store" });
    return r.ok ? ((await r.json()) as Record<string, unknown>) : null;
  } catch { return null; }
}

/** A layout never moves a wall (owner: "dont build new offices or add walls"):
 *  a saved plan is served with the suite's CURRENT walls and doors — the
 *  corrected set in lib/testfits/rooms.ts where there is one, else the shipped
 *  layout's — so a door added after a layout was saved (4060-101's corridor
 *  door, 12/2026) reaches it too. Then Buildings 5–8's ribbon windows. */
export async function walledPlan(unit: string, plan: Record<string, unknown>, base: string): Promise<Record<string, unknown>> {
  let walled = plan;
  const corrected = await getSuiteWalls(unit).catch(() => null);
  const floors0 = plan.floors as Array<Record<string, unknown>> | undefined;
  if (corrected && floors0?.length) {
    // Walls Drew saved BEFORE a correction in WALL_REVISIONS take it too
    // (owner, 12/16/26: 4050-101's doubled wall was "still there" — his saved
    // set overrode the fix, and a study read the corrected walls as new).
    const revised = withWallRevisions(unit, { floors: [{ rooms: corrected.rooms }] }, corrected.savedAt);
    const rooms = (revised.floors as Array<{ rooms?: unknown[] }>)[0]?.rooms ?? corrected.rooms;
    walled = { ...plan, floors: [{ ...floors0[0], rooms }, ...floors0.slice(1)] };
  }
  else if (SUITE_ROOMS[unit]) walled = withSuiteRooms(unit, plan);
  else {
    const first = testFitFor(unit)?.layouts[0]?.key;
    try {
      const r = first ? await fetch(new URL(planPath(unit, first), base), { cache: "no-store" }) : null;
      const shipped = r?.ok ? ((await r.json()) as { floors?: Array<{ rooms?: unknown[] }> }) : null;
      const rooms = shipped?.floors?.[0]?.rooms;
      const floors = plan.floors as Array<Record<string, unknown>> | undefined;
      if (rooms?.length && floors?.length) walled = { ...plan, floors: [{ ...floors[0], rooms }, ...floors.slice(1)] };
    } catch { /* the saved walls, as they were */ }
  }
  // The building's columns are structural too: every plan carries the suite's own.
  walled = withSuiteColumns(unit, walled);
  return hasRibbonWindows(unit) ? ribbonWindows(walled, unit) : walled;
}

/** A suite's walls as they are now: its first shipped layout, walled. */
export async function servedWalls(unit: string, base: string): Promise<Record<string, unknown> | null> {
  const shipped = await shippedPlan(unit, base);
  return shipped ? walledPlan(unit, shipped, base) : null;
}

/** The two suites' walls as one plan (combine.ts), in the first suite's frame. */
export async function combinedWalls(unit: string, partner: string, base: string) {
  const [a, b] = await Promise.all([servedWalls(unit, base), servedWalls(partner, base)]);
  return a && b ? combineWalls(unit, a as Plan, partner, b as Plan) : null;
}

/** A NEW combination study of the two suites, or null when they do not share a wall. */
export async function newCombinationStudy(unit: string, partner: string, base: string): Promise<Plan | null> {
  const [a, b] = await Promise.all([servedWalls(unit, base), servedWalls(partner, base)]);
  return a && b ? combinationStudyPlan(unit, a as Plan, partner, b as Plan) : null;
}

/** An EXISTING study's plan with the neighbouring suite merged in beside it
 *  (mergeIntoStudy), or null when they do not share a wall. */
export async function studyWithNeighbour(study: Record<string, unknown>, unit: string, partner: string, base: string): Promise<Plan | null> {
  const b = await servedWalls(partner, base);
  return b ? mergeIntoStudy(unit, study as Plan, partner, b as Plan) : null;
}
