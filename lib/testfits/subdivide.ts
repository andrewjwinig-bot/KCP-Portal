// SUBDIVIDE STUDY MATH (owner, 12/2026: "see if we can maybe subdivide it
// into 3 suites … what would the new subdivided spaces be"; "show the balance
// rather than having to do the subtraction manually"). Pure: the unit page's
// study table reads the planner's plan through it.
//
// A study's new suites are rooms marked `sub` (Measure → Draw Suite). Each is
// measured in usable square feet (the plan), given its share of the suite's
// RENTABLE square feet (the rent roll's RSF over the plan's usable area — the
// load factor), and checked for a way in: an ENTRY is a door on the suite's
// outside wall (the building corridor, a lobby, the exterior) that lands on
// the new suite's boundary or inside it.

type Pt = [number, number];
type Opening = { edge: number; t: number; type: string; w?: number };
type Room = { name?: string; pts: Pt[]; openings?: Opening[]; shell?: boolean; sub?: boolean | number };

export const SQFT_PER_M2 = 10.7639;
const ON = 0.35; // metres: a door this close to a boundary counts as on it

export const polyArea = (P: Pt[]) => {
  let a = 0;
  for (let k = 0; k < P.length; k++) { const [x1, z1] = P[k], [x2, z2] = P[(k + 1) % P.length]; a += x1 * z2 - x2 * z1; }
  return Math.abs(a) / 2;
};

function distToSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dz));
}
const nearBoundary = (p: Pt, P: Pt[]) => P.some((a, k) => distToSeg(p, a, P[(k + 1) % P.length]) <= ON);
function inside(p: Pt, P: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const [xi, zi] = P[i], [xj, zj] = P[j];
    if ((zi > p[1]) !== (zj > p[1]) && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
/** The centre of an opening on a room's edge. */
export function openingPoint(r: Room, o: Opening): Pt | null {
  const a = r.pts[o.edge], b = r.pts[(o.edge + 1) % r.pts.length];
  if (!a || !b) return null;
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if (!L) return null;
  return [a[0] + ((b[0] - a[0]) / L) * o.t, a[1] + ((b[1] - a[1]) / L) * o.t];
}

/** A new room inside a space — an area a new wall closed off, joined to the
 *  space through a door (owner: "new rooms should show sf as well"). */
export type NewRoom = { name: string; sf: number; rsf: number; x?: number; z?: number; desks?: number; codeMax?: number };
/** x / z: a point inside the space on the plan, so the card can rename it
 *  through the planner (`__kcp.nameAt`). */
/** desks: the work seats placed in it (desks, cubicles, office chairs);
 *  codeMax: the most people the code allows — its SF ÷ 150, rounded up as the
 *  suite's own limit is (owner: "how many people can fit in each one"). */
export type Piece = { name: string; sf: number; rsf: number; entries: number; windows: number; x?: number; z?: number; rooms?: NewRoom[]; desks?: number; codeMax?: number; offices?: number; meeting?: number };
export const CODE_SF_PER_PERSON = 150;
/** A new suite's RSF is its usable SF plus a 10% load factor for the common
 *  area (owner, 12/16/26: "put back the RSF for the subdivisions about 10%";
 *  "Usable + RSF"). The suite as a whole keeps the rent roll's RSF. */
export const LOAD_FACTOR = 0.1;
export const rsfFromUsable = (m2: number) => Math.round(m2 * SQFT_PER_M2 * (1 + LOAD_FACTOR));
export const codeMaxFor = (sf: number) => (sf > 0 ? Math.ceil(sf / CODE_SF_PER_PERSON) : 0);
/** SF per employee at the desks placed; null with none placed. */
export const sfPerEmployee = (sf: number, desks: number | undefined) => (desks ? Math.round(sf / desks) : null);
/** `dead`: space marked "Dead space" in the study — given up on purpose, in no suite (owner, 12/16/26). */
export type Subdivision = { pieces: Piece[]; unassigned: { sf: number; rsf: number }; suite: { sf: number; rsf: number }; dead?: { sf: number } };

export function subdivision(rooms: Room[], suiteRsf: number): Subdivision | null {
  const shell = rooms.find((r) => r.shell);
  if (!shell) return null;
  const shellM2 = polyArea(shell.pts);
  const rsfOf = rsfFromUsable;
  const shellOpen = (shell.openings ?? []).map((o) => ({ o, p: openingPoint(shell, o) })).filter((x) => x.p) as { o: Opening; p: Pt }[];
  const subs = rooms.filter((r) => r.sub);
  const pieces = subs.map((r) => {
    const m2 = polyArea(r.pts);
    const onPiece = (p: Pt) => nearBoundary(p, r.pts) || inside(p, r.pts);
    // A shell door in the piece, or a door drawn on the piece's own wall where
    // that wall is the suite's outside wall.
    const own = (r.openings ?? []).filter((o) => o.type === "door").map((o) => openingPoint(r, o)).filter((p): p is Pt => !!p && nearBoundary(p, shell.pts));
    const entries = shellOpen.filter((x) => x.o.type === "door" && onPiece(x.p)).length + own.length;
    const windows = shellOpen.filter((x) => x.o.type === "window" && onPiece(x.p)).length;
    return { name: r.name || "Suite", sf: Math.round(m2 * SQFT_PER_M2), rsf: rsfOf(m2), entries, windows, codeMax: codeMaxFor(rsfOf(m2)) };
  });
  const usedM2 = subs.reduce((s, r) => s + polyArea(r.pts), 0);
  const leftM2 = Math.max(0, shellM2 - usedM2);
  return {
    pieces,
    unassigned: { sf: Math.round(leftM2 * SQFT_PER_M2), rsf: rsfOf(leftM2) },
    suite: { sf: Math.round(shellM2 * SQFT_PER_M2), rsf: suiteRsf || Math.round(shellM2 * SQFT_PER_M2) },
  };
}

/** The planner's own reading of a study (`__kcp.spaces()`): every enclosed
 *  area its walls make, joined through doors — so a wall drawn across a room
 *  or a door taken out makes new spaces without drawing their outlines. Each
 *  takes its share of the suite's RSF by area. */
export type PlannerSpace = { name: string; m2: number; entries: number; windows: number; x?: number; z?: number; desks?: number; offices?: number; meeting?: number; rooms?: { name: string; m2: number; x?: number; z?: number; desks?: number }[] };
export function fromSpaces(spaces: PlannerSpace[], suiteRsf: number, deadM2 = 0): Subdivision {
  const total = spaces.reduce((s, g) => s + g.m2, 0) + Math.max(0, deadM2);
  const rsfOf = rsfFromUsable;
  return {
    pieces: spaces.map((g) => ({
      name: g.name, sf: Math.round(g.m2 * SQFT_PER_M2), rsf: rsfOf(g.m2),
      entries: g.entries, windows: g.windows, x: g.x, z: g.z,
      desks: g.desks ?? 0, codeMax: codeMaxFor(rsfOf(g.m2)), offices: g.offices ?? 0, meeting: g.meeting ?? 0,
      rooms: (g.rooms ?? []).map((r) => ({ name: r.name, sf: Math.round(r.m2 * SQFT_PER_M2), rsf: rsfOf(r.m2), x: r.x, z: r.z, desks: r.desks ?? 0, codeMax: codeMaxFor(rsfOf(r.m2)) })),
    })),
    unassigned: { sf: 0, rsf: 0 },
    suite: { sf: Math.round(total * SQFT_PER_M2), rsf: suiteRsf || Math.round(total * SQFT_PER_M2) },
    ...(deadM2 > 0.1 ? { dead: { sf: Math.round(deadM2 * SQFT_PER_M2) } } : {}),
  };
}

/** What a subdivide study keeps from the layout it is made from: the plumbing
 *  (kitchen cabinets, sink, appliances, restroom fixtures) and the building's
 *  columns — fixed whatever the subdivision (owner: "keep the restrooms and
 *  kitchens since those are fixed … since theres plumbing"). Furniture goes. */
export function isFixedFixture(type: string | undefined): boolean {
  if (!type) return false;
  if (type === "kitchen-cafe-table-4") return false;
  return /^fix-|^kitchen-|^fridge$|^espresso-machine$|^decor-mirror-round$/.test(type);
}

/** A STUDY MADE BEFORE STUDIES KEPT THE PLUMBING gets it back (owner,
 *  12/2026: "youre sure now kitchens will auto-populate into spaces and stay
 *  there for subdivisions" — 4050-117's study was made with no furniture at
 *  all). Where a study carries none of the suite's kitchen / restroom
 *  fixtures, the shipped layout's are laid in; a study that already has any is
 *  left exactly as it is, so one a person changed stays changed. Columns are
 *  laid on separately (`withSuiteColumns`). */
type FixItem = { type?: string; x?: number; z?: number; [k: string]: unknown };
type FixPlan = { scenarios?: Array<{ items?: Record<string, FixItem[]> }> } & Record<string, unknown>;
const isPlumbing = (t: string | undefined) => isFixedFixture(t) && !/^fix-column/.test(t ?? "");

export function withStudyFixtures<T extends Record<string, unknown>>(study: T, shipped: Record<string, unknown> | null | undefined): T {
  const s = study as unknown as FixPlan, sh = shipped as unknown as FixPlan | undefined;
  const from = sh?.scenarios?.[0]?.items ? Object.values(sh.scenarios[0].items)[0] ?? [] : [];
  const fixtures = from.filter((i) => isPlumbing(i?.type));
  if (!fixtures.length || !Array.isArray(s.scenarios)) return study;
  const has = s.scenarios.some((sc) => Object.values(sc?.items ?? {}).some((list) => (list ?? []).some((i) => isPlumbing(i?.type))));
  if (has) return study;
  const scenarios = s.scenarios.map((sc) => {
    if (!sc?.items) return sc;
    const floors = Object.keys(sc.items);
    if (!floors.length) return sc;
    const items = { ...sc.items, [floors[0]]: [...(sc.items[floors[0]] ?? []), ...fixtures.map((f, k) => ({ ...f, id: `fix-${k}-${String(f.id ?? k)}` }))] };
    return { ...sc, items };
  });
  return { ...(study as object), scenarios } as unknown as T;
}

/** A STUDY'S "TODAY" IS THE STOCK LAYOUT NEAREST ITS HEADCOUNT (owner,
 *  12/15/26: "its weird you show todays layout with the subdivided furniture
 *  … as built should be the layout that has similar enough # employees …
 *  weird to compare the furniture where there arent walls"). Of Max /
 *  Balanced / Roomy, the one whose people are closest to the study's desks
 *  (a tie goes to the larger); a study with no desks yet takes the middle. */
export function nearestStockLayout<T extends { key: string; desks: number }>(stock: T[], desks: number): T | null {
  if (!stock.length) return null;
  if (!(desks > 0)) return stock[Math.floor((stock.length - 1) / 2)];
  let best = stock[0];
  for (const l of stock) {
    const d = Math.abs(l.desks - desks), b = Math.abs(best.desks - desks);
    if (d < b || (d === b && l.desks > best.desks)) best = l;
  }
  return best;
}
