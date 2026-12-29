import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";

// A suite's walls and doors as CORRECTED on the unit page by Drew / admin
// (lib/testfits/walls.ts). One document per suite, `testfit-walls/<unit>`:
// laid over every layout served for the suite (app/api/website/testfit),
// ahead of lib/testfits/rooms.ts and the shipped plan — a test-fit never
// moves a wall, so a door added on one layout is on all of them.
const WALLS = "testfit-walls";

export type SuiteWalls = { unit: string; rooms: unknown[]; savedAt: string; savedBy: string };

export async function getSuiteWalls(unit: string): Promise<SuiteWalls | null> {
  const d = (await getJSON(WALLS, unit.toUpperCase())) as SuiteWalls | null;
  return d && Array.isArray(d.rooms) && d.rooms.length ? d : null;
}

export async function saveSuiteWalls(unit: string, rooms: unknown[], savedBy: string): Promise<SuiteWalls> {
  const doc: SuiteWalls = { unit: unit.toUpperCase(), rooms, savedAt: new Date().toISOString(), savedBy };
  await storeJSON(WALLS, doc.unit, doc);
  return doc;
}
