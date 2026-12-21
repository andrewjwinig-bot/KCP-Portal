// SPACE FINDER (owner, 12/16/26: "it would be nice for Nancy to be able to like
// search by # offices, # employees … when a prospect calls … and then it would
// be great to also have all the subdivided spaces as well (indicated as
// subdivisions) … i dont have xxx but i could subdivide this and create it …
// big spaces can have multiple subdivision plans that are options").
//
// Every vacant Interplex office suite as it is — its private offices and
// meeting rooms counted off its walls, the people its test-fits seat and the
// code allows — and every space of every saved subdivide study, each a suite
// Nancy could make. Pure: the loader (spaceFinderLoad.ts) gathers them.

export type Candidate = {
  id: string;
  kind: "suite" | "subdivision";
  unit: string;
  /** "Building 8" / "Kor Center A". */
  building: string;
  /** "Suite 208", or the study's space name ("Suite 101B"). */
  name: string;
  /** Rent roll SF for a suite; RSF (usable + 10%) for a subdivision. */
  sf: number;
  usable?: number | null;
  /** Private offices / meeting rooms; null where no plan is drawn yet. */
  offices: number | null;
  meeting: number | null;
  /** The test-fit layouts' people, fewest–most (a suite with test-fits). */
  fitsMin?: number | null;
  fitsMax?: number | null;
  /** The code's limit: SF ÷ 150, rounded up. */
  codeMax: number;
  /** A subdivision: the study it is from and whether it has a way in. */
  studyName?: string;
  entries?: number;
  /** A combination study's other suite(s) (lib/testfits/combine.ts). */
  combines?: string[];
  href: string;
};

export type Search = { offices?: number | null; people?: number | null; minSf?: number | null; maxSf?: number | null; building?: string | null; subdivisions?: boolean };

const num = (v: number | null | undefined) => (v != null && Number.isFinite(v) && v > 0 ? v : null);

/** The candidates that answer the call, closest first: at least the offices
 *  asked for (a suite with no plan drawn can't say, so it is left out when
 *  offices are asked), room in the code for the people, inside the SF range.
 *  Closest = fewest offices over what was asked, then nearest in size to it. */
export function matchCandidates(all: Candidate[], q: Search): Candidate[] {
  const offices = num(q.offices), people = num(q.people), minSf = num(q.minSf), maxSf = num(q.maxSf);
  const want = people ? people * 150 : null;
  return all
    .filter((c) => (q.subdivisions ?? true) || c.kind === "suite")
    .filter((c) => !q.building || c.building === q.building)
    .filter((c) => !offices || (c.offices != null && c.offices >= offices))
    .filter((c) => !people || c.codeMax >= people)
    .filter((c) => (!minSf || c.sf >= minSf) && (!maxSf || c.sf <= maxSf))
    .sort((a, b) =>
      (offices ? (a.offices! - offices) - (b.offices! - offices) : 0)
      || (want ? Math.abs(a.sf - want) - Math.abs(b.sf - want) : a.sf - b.sf)
      || (a.kind === b.kind ? 0 : a.kind === "suite" ? -1 : 1));
}

/** Private offices and meeting rooms off a suite's walls. */
export function countRooms(rooms: { type?: string; shell?: unknown; sub?: unknown; wallOnly?: unknown }[]): { offices: number; meeting: number } {
  const real = rooms.filter((r) => !r.shell && !r.sub && !r.wallOnly);
  return { offices: real.filter((r) => r.type === "office").length, meeting: real.filter((r) => r.type === "meeting").length };
}

export const codeLimit = (sf: number) => (sf > 0 ? Math.ceil(sf / 150) : 0);
