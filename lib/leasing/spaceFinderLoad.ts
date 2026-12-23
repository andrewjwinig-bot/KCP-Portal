import "server-only";
import { resolveCurrentRentroll } from "@/lib/rentroll/current";
import { INTERPLEX_BUILDINGS } from "@/lib/interplex/spaces";
import { isSharedSpace } from "@/lib/officeWorks/offices";
import { testFitFor } from "@/lib/testfits";
import { SUITE_ROOMS, withWallRevisions } from "@/lib/testfits/rooms";
import { getSuiteWalls } from "@/lib/testfits/wallStore";
import { allStudies } from "@/lib/testfits/store";
import { codeLimit, countRooms, type Candidate } from "./spaceFinder";

const BUILDING_OF: Record<string, string> = Object.fromEntries(
  Object.entries(INTERPLEX_BUILDINGS).map(([b, code]) => [code, /^\d$/.test(b) ? `Building ${b}` : `Kor Center ${b}`]),
);

type Unit = { unitRef: string; occupantName?: string; isVacant?: boolean; sqft?: number; amenity?: unknown };

/** The suite's walls as served (Drew's corrections first, then the code's). */
async function roomsOf(unit: string): Promise<unknown[] | null> {
  const saved = await getSuiteWalls(unit).catch(() => null);
  if (saved) {
    const revised = withWallRevisions(unit, { floors: [{ rooms: saved.rooms }] }, saved.savedAt);
    return ((revised.floors as Array<{ rooms?: unknown[] }>)[0]?.rooms) ?? saved.rooms;
  }
  return (SUITE_ROOMS[unit] as unknown[] | undefined) ?? null;
}

export async function loadSpaceFinder(): Promise<{ candidates: Candidate[]; asOf: string | null; buildings: string[]; studiesWithoutSpaces: { unit: string; name: string }[] }> {
  const [roll, studies] = await Promise.all([resolveCurrentRentroll().catch(() => null), allStudies().catch(() => [])]);
  const vacant = new Map<string, { building: string; suite: string; sf: number }>();
  for (const p of (roll?.properties ?? []) as { propertyCode: string; units?: Unit[] }[]) {
    const building = BUILDING_OF[p.propertyCode.toUpperCase()];
    if (!building) continue;
    for (const u of p.units ?? []) {
      const suite = u.unitRef.split("-").slice(1).join("-");
      if (!u.isVacant || u.amenity || !((u.sqft ?? 0) > 0) || !suite || isSharedSpace(suite, u.occupantName || "")) continue;
      vacant.set(u.unitRef.toUpperCase(), { building, suite, sf: Math.round(u.sqft!) });
    }
  }
  const candidates: Candidate[] = [];
  for (const [unit, v] of vacant) {
    const fit = testFitFor(unit);
    const rooms = fit ? await roomsOf(unit) : null;
    const counted = rooms ? countRooms(rooms as never) : null;
    const desks = fit?.layouts.map((l) => l.desks) ?? [];
    candidates.push({
      id: unit, kind: "suite", unit, building: v.building, name: `Suite ${v.suite}`,
      sf: v.sf, usable: fit?.usableSf ?? null, offices: counted?.offices ?? null, meeting: counted?.meeting ?? null,
      fitsMin: desks.length ? Math.min(...desks) : null, fitsMax: desks.length ? Math.max(...desks) : null,
      codeMax: codeLimit(v.sf), href: `/units/${encodeURIComponent(unit)}`,
    });
  }
  const studiesWithoutSpaces: { unit: string; name: string }[] = [];
  // Which studies each listed suite came from, so a twin is only ever a suite
  // of ANOTHER study — two equal halves of one study are two suites.
  const inStudies = new Map<string, Set<string>>();
  for (const s of studies) {
    const unit = s.unit.toUpperCase(), v = vacant.get(unit);
    if (!v) continue;
    if (!s.spaces?.length) { studiesWithoutSpaces.push({ unit, name: s.name || "Subdivide Study" }); continue; }
    for (const sp of s.spaces) {
      // A suite left the same in two studies (one copied from the other and
      // tweaked elsewhere) is ONE option — listed once, naming both studies.
      const twin = candidates.find((c) => c.kind === "subdivision" && c.unit === unit && !inStudies.get(c.id)?.has(s.layout)
        && c.offices === sp.offices && c.meeting === sp.meeting
        && Math.abs((c.usable ?? 0) - sp.usable) <= Math.max(10, sp.usable * 0.01));
      if (twin) {
        inStudies.get(twin.id)!.add(s.layout);
        const nm = s.name || "Subdivide Study";
        if (!(twin.studyName ?? "").split(", ").includes(nm)) twin.studyName = `${twin.studyName}, ${nm}`;
        continue;
      }
      inStudies.set(`${unit}:${s.layout}:${sp.name}`, new Set([s.layout]));
      candidates.push({
        id: `${unit}:${s.layout}:${sp.name}`, kind: "subdivision", unit, building: v.building, name: sp.name,
        sf: sp.rsf, usable: sp.usable, offices: sp.offices, meeting: sp.meeting, codeMax: sp.codeMax || codeLimit(sp.rsf),
        studyName: s.name || "Subdivide Study", entries: sp.entries,
        ...(s.combines?.length ? { combines: s.combines } : {}),
        href: `/units/${encodeURIComponent(unit)}?layout=${encodeURIComponent(s.layout)}#layouts`,
      });
    }
  }
  const buildings = [...new Set(candidates.map((c) => c.building))].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return { candidates, asOf: (roll as { reportTo?: string } | null)?.reportTo ?? null, buildings, studiesWithoutSpaces };
}
