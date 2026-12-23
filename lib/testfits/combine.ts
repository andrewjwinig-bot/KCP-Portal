// COMBINATION STUDIES (owner, 12/21/26: "a subdivide study for 2 contiguous
// spaces in the third floor of 4050 as a possible combination of spaces not
// just a subdivision"). Two vacant suites side by side become ONE plan: the
// suite the study is made on keeps its frame, the neighbour is laid beside it,
// and the demising wall between them is an ordinary wall the study can take
// out (Remove) or put a door through — the same study tools.
//
// THE NEIGHBOUR IS PLACED BY ITS OWN OUTLINE, never guessed. Each suite's
// test-fit was traced off its own architect sheet, but suites on one floor of
// one building drawn square to the same grid (the same `north` on TEST_FITS)
// differ only by a shift: findJoin tries every pairing of the two outlines'
// corners and keeps the shift that lays the most corners on each other with
// neither suite overlapping the other (4050-303 meets 4050-305 on five corners
// of the stepped demising wall, within ~10 cm). The neighbour's corners near
// the shared wall are then snapped onto it exactly, so the planner draws one
// wall there, not two.
//
// ONE STRAIGHT DEMISING WALL has only its two ends in common, so three shared
// corners never happen (4050-117 + 119: "says it doesnt share a wall but it
// does", owner, 12/22/26). Then the join is the longest wall the two outlines
// have in common end to end — the same length, each suite on its own side of
// it, no window on it (glass is the outside of the building). Only suites the
// floor map shows touching are ever offered (combineNames.ts).
//
// ONE OUTLINE (`shell`) FOR THE PAIR: the planner reads the suite's area, its
// floor stamp and its spaces' entries off a single shell, so the combined plan
// carries the UNION of the two outlines as its shell (no openings) and each
// suite's own outline as an ordinary room holding its doors and windows.
// Orthogonal outlines are traced cell by cell over the two outlines' own
// coordinates; two suites meeting on one whole wall are spliced along it, so an
// angled corner elsewhere (4080-105 + 106) does not matter.
//
// Pure: no storage. Pinned by combine.test.ts.

import { suiteNo, combinedSuites } from "./combineNames";
import { SUITE_COLUMNS } from "./columns";
import { isFixedFixture } from "./subdivide";
export { combinePartners, combinedLabel, combinedRsf, combinedSuites, suiteNo } from "./combineNames";

export type Pt = [number, number];
type Opening = { id?: string; edge: number; t: number; [k: string]: unknown };
export type Room = { id?: string; name?: string; type?: string; shell?: boolean; pts: Pt[]; openings?: Opening[]; [k: string]: unknown };
type Item = { id?: string; type?: string; x?: number; z?: number; [k: string]: unknown };
type Floor = { id?: string; rooms?: Room[]; [k: string]: unknown };
export type Plan = { floors?: Floor[]; scenarios?: Array<{ items?: Record<string, Item[]>; [k: string]: unknown }>; [k: string]: unknown };

/** How close two corners must be to count as the same corner (metres). */
export const JOIN_TOL = 0.2;
/** Fewest shared corners for two outlines to count as touching. */
const MIN_SHARED = 3;

/** How far the two suites' tracings of one straight wall may differ in length. */
const WALL_TOL = 0.3;
/** The shortest straight wall that can join two suites (metres). */
const MIN_WALL = 3;

/** `wall` when the two meet along ONE whole straight wall: the edge of each
 *  outline that is that wall (a's index, b's index). */
export type Join = { dx: number; dy: number; shared: number; wall?: [number, number] };
type Outline = Pt[] | Pick<Room, "pts" | "openings">;
const ptsOf = (o: Outline): Pt[] => (Array.isArray(o) ? o : o.pts);
/** The edges carrying a window: the outside of the building. */
const glazed = (o: Outline) => new Set(Array.isArray(o) ? [] : (o.openings ?? []).filter((x) => /window/.test(String(x.type ?? ""))).map((x) => x.edge));

export function shellOf(plan: Plan | null | undefined): Room | null {
  return plan?.floors?.[0]?.rooms?.find((r) => r.shell) ?? null;
}

function inside(p: Pt, poly: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

const area = (poly: Pt[]) => Math.abs(poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

/** Does `b` (moved) reach into `a`? Sampled on a 0.5 m grid inside b, kept
 *  0.3 m off b's edges so a shared wall never counts as overlap. */
function overlaps(a: Pt[], b: Pt[]): boolean {
  const xs = b.map((p) => p[0]), ys = b.map((p) => p[1]);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const off = (p: Pt) => [[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3]].every(([dx, dy]) => inside([p[0] + dx, p[1] + dy], b));
  for (let x = x0 + 0.25; x < x1; x += 0.5) for (let y = y0 + 0.25; y < y1; y += 0.5) {
    const p: Pt = [x, y];
    if (!off(p)) continue;
    if ([[0.3, 0], [-0.3, 0], [0, 0.3], [0, -0.3], [0, 0]].every(([dx, dy]) => inside([x + dx, y + dy], a))) return true;
  }
  return false;
}

const signedArea = (p: Pt[]) => p.reduce((s, q, i) => { const n = p[(i + 1) % p.length]; return s + q[0] * n[1] - n[0] * q[1]; }, 0) / 2;

/** The longest straight wall the two outlines have in common end to end. */
function wallJoin(a: Outline, b: Outline): Join | null {
  const A = ptsOf(a), B = ptsOf(b), ga = glazed(a), gb = glazed(b);
  // Walked the same way round, two suites run opposite ways along their wall.
  const flip = Math.sign(signedArea(A)) === Math.sign(signedArea(B)) ? -1 : 1;
  let best: (Join & { len: number }) | null = null;
  A.forEach((p, i) => {
    if (ga.has(i)) return;
    const q = A[(i + 1) % A.length], ax = q[0] - p[0], ay = q[1] - p[1], la = Math.hypot(ax, ay);
    if (la < MIN_WALL) return;
    B.forEach((r, j) => {
      if (gb.has(j)) return;
      const s = B[(j + 1) % B.length], bx = s[0] - r[0], by = s[1] - r[1], lb = Math.hypot(bx, by);
      if (Math.abs(la - lb) > WALL_TOL || (best && Math.min(la, lb) <= best.len)) return;
      // Parallel (within half a degree), and running the way a neighbour's does.
      if ((ax * bx + ay * by) * flip < 0.99996 * la * lb) return;
      const dx = (p[0] + q[0] - r[0] - s[0]) / 2, dy = (p[1] + q[1] - r[1] - s[1]) / 2;
      const moved = B.map((t) => [t[0] + dx, t[1] + dy] as Pt);
      if (overlaps(A, moved) || overlaps(moved, A)) return;
      const round = (v: number) => Math.round(v * 1000) / 1000;
      best = { dx: round(dx), dy: round(dy), shared: 2, wall: [i, j], len: Math.min(la, lb) };
    });
  });
  if (!best) return null;
  const { len: _len, ...join } = best as Join & { len: number };
  void _len;
  return join;
}

/** The shift that lays outline `b` beside outline `a` (b + shift is in a's
 *  frame), or null when the two do not share a wall. Given the outlines as
 *  rooms, a wall with windows on it is never taken for the shared one. */
export function findJoin(a: Outline, b: Outline): Join | null {
  return cornerJoin(ptsOf(a), ptsOf(b)) ?? wallJoin(a, b);
}

/** A stepped demising wall: three or more corners in common. */
function cornerJoin(a: Pt[], b: Pt[]): Join | null {
  let best: { dx: number; dy: number; shared: number; err: number } | null = null;
  const tried = new Set<string>();
  for (const pa of a) for (const pb of b) {
    const dx = pa[0] - pb[0], dy = pa[1] - pb[1];
    const key = `${Math.round(dx / 0.05)}:${Math.round(dy / 0.05)}`;
    if (tried.has(key)) continue;
    tried.add(key);
    let shared = 0, err = 0;
    for (const q of b) {
      const m = [q[0] + dx, q[1] + dy];
      let d = Infinity;
      for (const p of a) d = Math.min(d, Math.hypot(p[0] - m[0], p[1] - m[1]));
      if (d <= JOIN_TOL) { shared++; err += d; }
    }
    if (shared < MIN_SHARED) continue;
    if (best && (shared < best.shared || (shared === best.shared && err >= best.err))) continue;
    if (overlaps(a, b.map((q) => [q[0] + dx, q[1] + dy] as Pt)) || overlaps(b.map((q) => [q[0] + dx, q[1] + dy] as Pt), a)) continue;
    best = { dx, dy, shared, err };
  }
  if (!best) return null;
  // Refine: the mean of the matched corners' own offsets.
  let sx = 0, sy = 0, n = 0;
  for (const q of b) {
    const m: Pt = [q[0] + best.dx, q[1] + best.dy];
    let near: Pt | null = null, d = Infinity;
    for (const p of a) { const e = Math.hypot(p[0] - m[0], p[1] - m[1]); if (e < d) { d = e; near = p; } }
    if (near && d <= JOIN_TOL) { sx += near[0] - q[0]; sy += near[1] - q[1]; n++; }
  }
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return { dx: r(sx / n), dy: r(sy / n), shared: best.shared };
}

/** A point of the neighbour, moved and pulled onto the first suite's outline:
 *  each coordinate within JOIN_TOL of one of the outline's own goes to it. Axis
 *  by axis, so a square outline stays square and the shared wall is one line. */
function snapPoint(p: Pt, a: Pt[]): Pt {
  const snap = (v: number, axis: 0 | 1) => {
    let best = v, d = JOIN_TOL;
    for (const q of a) { const e = Math.abs(q[axis] - v); if (e <= d) { d = e; best = q[axis]; } }
    return Math.round(best * 1000) / 1000;
  };
  return [snap(p[0], 0), snap(p[1], 1)];
}

const orthogonal = (poly: Pt[]) => poly.every((p, i) => { const q = poly[(i + 1) % poly.length]; return Math.abs(p[0] - q[0]) < 1e-6 || Math.abs(p[1] - q[1]) < 1e-6; });

/** The outline of two orthogonal outlines together (their union), traced over
 *  a grid of the outlines' own coordinates. Null when either is not square. */
export function unionOutline(a: Pt[], b: Pt[]): Pt[] | null {
  if (!orthogonal(a) || !orthogonal(b)) return null;
  const uniq = (v: number[]) => v.sort((x, y) => x - y).filter((x, i, s) => i === 0 || x - s[i - 1] > 0.005);
  const xs = uniq([...a, ...b].map((p) => p[0])), ys = uniq([...a, ...b].map((p) => p[1]));
  const W = xs.length - 1, H = ys.length - 1;
  const on = (i: number, j: number) => {
    if (i < 0 || j < 0 || i >= W || j >= H) return false;
    const c: Pt = [(xs[i] + xs[i + 1]) / 2, (ys[j] + ys[j + 1]) / 2];
    return inside(c, a) || inside(c, b);
  };
  const filled: boolean[][] = [];
  for (let i = 0; i < W; i++) { filled[i] = []; for (let j = 0; j < H; j++) filled[i][j] = on(i, j); }
  const f = (i: number, j: number) => i >= 0 && j >= 0 && i < W && j < H && filled[i][j];
  // Boundary edges in grid-index space, each running with the filled cell on
  // its left; then chained into loops.
  const edges = new Map<string, [number, number]>();
  const add = (x0: number, y0: number, x1: number, y1: number) => edges.set(`${x0},${y0}`, [x1, y1]);
  for (let i = 0; i < W; i++) for (let j = 0; j < H; j++) {
    if (!filled[i][j]) continue;
    if (!f(i, j - 1)) add(i + 1, j, i, j);         // top
    if (!f(i + 1, j)) add(i + 1, j + 1, i + 1, j); // right
    if (!f(i, j + 1)) add(i, j + 1, i + 1, j + 1); // bottom
    if (!f(i - 1, j)) add(i, j, i, j + 1);         // left
  }
  let bestLoop: Pt[] | null = null;
  const seen = new Set<string>();
  for (const start of edges.keys()) {
    if (seen.has(start)) continue;
    const loop: [number, number][] = [];
    let k = start;
    while (!seen.has(k) && edges.has(k)) {
      seen.add(k);
      const [x, y] = k.split(",").map(Number);
      loop.push([x, y]);
      const nx = edges.get(k)!;
      k = `${nx[0]},${nx[1]}`;
    }
    // Drop the corners that sit on a straight run.
    const pts = loop.filter((p, i) => {
      const prev = loop[(i - 1 + loop.length) % loop.length], next = loop[(i + 1) % loop.length];
      return !((prev[0] === p[0] && p[0] === next[0]) || (prev[1] === p[1] && p[1] === next[1]));
    }).map(([i, j]) => [xs[i], ys[j]] as Pt);
    if (pts.length >= 4 && (!bestLoop || area(pts) > area(bestLoop))) bestLoop = pts;
  }
  return bestLoop;
}

/** The two outlines as one, cut open along the ONE whole wall they share
 *  (`b` already in a's frame, its two ends of that wall on a's). */
export function spliceOutline(a: Pt[], b: Pt[], [ea, eb]: [number, number]): Pt[] {
  const same = Math.sign(signedArea(a)) === Math.sign(signedArea(b));
  // b walked from one end of the shared wall the long way round to the other.
  const round = b.map((_, k) => b[(eb + 1 + k) % b.length]);
  const path = same ? round : [...round].reverse();
  const rest = a.map((_, k) => a[(ea + 1 + k) % a.length]); // the wall's far end … its near end
  const near = (p: Pt, q: Pt) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.01;
  const loop = [...rest, ...path.filter((p) => !near(p, rest[rest.length - 1]) && !near(p, rest[0]))];
  // Drop the corners that sit on a straight run (a facade across both).
  return loop.filter((p, i) => {
    const o = loop[(i - 1 + loop.length) % loop.length], n = loop[(i + 1) % loop.length];
    const ux = p[0] - o[0], uy = p[1] - o[1], vx = n[0] - p[0], vy = n[1] - p[1];
    return Math.abs(ux * vy - uy * vx) > 0.01 * Math.max(0.1, Math.hypot(ux, uy) * Math.hypot(vx, vy));
  });
}

const prefixId = (id: unknown, p: string) => (typeof id === "string" && id ? `${p}${id}` : id);

/** The neighbour's rooms, moved into the first suite's frame and snapped onto
 *  the shared wall; ids prefixed so nothing collides. */
function movedRooms(rooms: Room[], join: Join, onto: Pt[], prefix: string): Room[] {
  return rooms.map((r) => ({
    ...r,
    id: prefixId(r.id, prefix) as string,
    pts: r.pts.map((p) => snapPoint([p[0] + join.dx, p[1] + join.dy], onto)),
    openings: (r.openings ?? []).map((o) => ({ ...o, id: prefixId(o.id, prefix) as string })),
  }));
}

/** Each suite's outline as an ordinary room (it keeps its doors and windows),
 *  named for the suite, under the union outline. */
const asSuiteRoom = (shell: Room, unit: string): Room => {
  const { shell: _s, ...rest } = shell;
  void _s;
  return { ...rest, id: `kq-suite-${unit}`, name: `Suite ${suiteNo(unit)}`, type: "open" };
};

/** The two suites' walls as ONE plan, in the first suite's frame — or null
 *  when they do not share a wall or an outline is not square to the grid.
 *  `a` / `b` are each suite's served plan (its walls as they are now). */
export function combineWalls(aUnit: string, a: Plan, bUnit: string, b: Plan): { plan: Plan; join: Join } | null {
  const aShell = shellOf(a), bShell = shellOf(b);
  if (!aShell || !bShell) return null;
  const join = findJoin(aShell, bShell);
  if (!join) return null;
  const prefix = `${suiteNo(bUnit)}-`;
  // One whole wall: the neighbour lines up with that wall's two ends only.
  const onto = join.wall ? [aShell.pts[join.wall[0]], aShell.pts[(join.wall[0] + 1) % aShell.pts.length]] : aShell.pts;
  const bRooms = movedRooms(b.floors?.[0]?.rooms ?? [], join, onto, prefix);
  const bShellMoved = bRooms.find((r) => r.shell)!;
  const union = join.wall ? spliceOutline(aShell.pts, bShellMoved.pts, join.wall) : unionOutline(aShell.pts, bShellMoved.pts);
  if (!union) return null;
  const rooms: Room[] = [
    { id: "kq-union", name: `${combinedSuites([aUnit, bUnit])}`, type: "open", shell: true, pts: union, openings: [] },
    asSuiteRoom(aShell, aUnit),
    asSuiteRoom(bShellMoved, bUnit),
    ...(a.floors?.[0]?.rooms ?? []).filter((r) => !r.shell),
    ...bRooms.filter((r) => !r.shell),
  ];
  const floor0 = a.floors?.[0] ?? {};
  return { plan: { ...a, floors: [{ ...floor0, rooms }, ...(a.floors ?? []).slice(1)] }, join };
}

/** A point on the open floor of an outline — inside it, in no room of its
 *  own — nearest the outline's middle. */
function openPoint(outline: Pt[], rooms: Room[]): Pt | null {
  const xs = outline.map((p) => p[0]), ys = outline.map((p) => p[1]);
  const cx = xs.reduce((s, v) => s + v, 0) / xs.length, cy = ys.reduce((s, v) => s + v, 0) / ys.length;
  let best: Pt | null = null, d = Infinity;
  for (let x = Math.min(...xs) + 0.25; x < Math.max(...xs); x += 0.5) for (let y = Math.min(...ys) + 0.25; y < Math.max(...ys); y += 0.5) {
    const p: Pt = [x, y];
    if (!inside(p, outline) || rooms.some((r) => r.pts.length > 2 && inside(p, r.pts))) continue;
    const e = Math.hypot(x - cx, y - cy);
    if (e < d) { d = e; best = [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]; }
  }
  return best;
}

/** The items of a plan, moved by the join (the neighbour's) and kept to the
 *  fixed ones — kitchens, restrooms, columns — as a study starts with. */
function fixedItems(plan: Plan, move: Join | null, prefix: string): Item[] {
  const out: Item[] = [];
  for (const list of Object.values(plan.scenarios?.[0]?.items ?? {})) for (const it of list ?? []) {
    if (!isFixedFixture(it.type) && !/^fix-column/.test(String(it.type ?? ""))) continue;
    if (/^fix-column/.test(String(it.type ?? ""))) continue; // columns come from SUITE_COLUMNS
    out.push(move ? { ...it, id: prefixId(it.id, prefix) as string, x: Number(it.x ?? 0) + move.dx, z: Number(it.z ?? 0) + move.dy } : it);
  }
  return out;
}

/** Both suites' structural columns, the neighbour's moved by the join. */
export function combinedColumns(aUnit: string, bUnit: string, join: Join): Item[] {
  const a = (SUITE_COLUMNS[aUnit] ?? []).map((c, k) => ({ id: `col-${aUnit}-${k}`, ...c }));
  const b = (SUITE_COLUMNS[bUnit] ?? []).map((c, k) => ({ id: `col-${bUnit}-${k}`, ...c, x: c.x + join.dx, z: c.z + join.dy }));
  return [...a, ...b];
}

/** A combined plan's items with its columns re-laid from SUITE_COLUMNS (as
 *  withSuiteColumns does for one suite), so a column is never lost. */
export function withCombinedColumns<P extends Plan>(plan: P, aUnit: string, bUnit: string, join: Join): P {
  const cols = combinedColumns(aUnit, bUnit, join);
  if (!Array.isArray(plan.scenarios)) return plan;
  const scenarios = plan.scenarios.map((sc) => {
    if (!sc?.items) return sc;
    const items: Record<string, Item[]> = {};
    for (const [floor, list] of Object.entries(sc.items)) items[floor] = [...(list ?? []).filter((i) => !/^fix-column/.test(String(i.type ?? ""))), ...cols];
    return { ...sc, items };
  });
  return { ...plan, scenarios };
}

/** A NEW combination study's plan: both suites' walls (combineWalls), their
 *  kitchens and restrooms and their columns — no other furniture — under the
 *  first suite's floor. Null when the two do not share a wall. */
export function combinationStudyPlan(aUnit: string, a: Plan, bUnit: string, b: Plan): Plan | null {
  const walls = combineWalls(aUnit, a, bUnit, b);
  if (!walls) return null;
  const floorId = a.floors?.[0]?.id ?? "f1";
  const items = [...fixedItems(a, null, ""), ...fixedItems(b, walls.join, `${suiteNo(bUnit)}-`), ...combinedColumns(aUnit, bUnit, walls.join)];
  const sc0 = a.scenarios?.[0] ?? { id: "s1", name: "Study" };
  // Each suite's space starts named for the suite ("Suite 303", not the
  // planner's "Suite 305A") — a point on its open floor, as a name typed on
  // the card is kept (spaceNames).
  const rooms = walls.plan.floors![0].rooms ?? [];
  const spaceNames = [aUnit, bUnit].flatMap((u) => {
    const outline = rooms.find((r) => r.id === `kq-suite-${u}`);
    const p = outline ? openPoint(outline.pts, rooms.filter((r) => !r.shell && !String(r.id ?? "").startsWith("kq-"))) : null;
    return p ? [{ x: p[0], z: p[1], name: `Suite ${suiteNo(u)}` }] : [];
  });
  const floor0 = walls.plan.floors![0];
  return {
    ...walls.plan,
    floors: [{ ...floor0, spaceNames }, ...(walls.plan.floors ?? []).slice(1)],
    people: [], teams: [],
    scenarios: [{ ...sc0, assign: {}, items: { [floorId]: items } }],
  };
}

/** An EXISTING subdivide study with its neighbour laid beside it (owner,
 *  12/21/26: "i did a subdivide study but i want to merge nextdoor in that
 *  subdivide study … between the two combined spaces there are a lot more
 *  options for subdividing"). Everything the study has — its own walls,
 *  doors, drawn suites, removed stretches, names and furniture — stays where
 *  it is; the neighbour's walls, kitchens and restrooms come in beside it on
 *  the same join a new combination study uses (its columns are laid when it
 *  is served, withCombinedColumns). Null when the two do not share a wall or
 *  the study is already a combination. */
export function mergeIntoStudy(aUnit: string, study: Plan, bUnit: string, b: Plan): Plan | null {
  const rooms0 = study.floors?.[0]?.rooms ?? [];
  if (rooms0.some((r) => String(r.id ?? "").startsWith("kq-suite-"))) return null;
  const { baseRooms: _base, ...clean } = study as Plan & { baseRooms?: unknown };
  void _base;
  const walls = combineWalls(aUnit, clean, bUnit, b);
  if (!walls) return null;
  const floorId = clean.floors?.[0]?.id ?? "f1";
  const add = fixedItems(b, walls.join, `${suiteNo(bUnit)}-`);
  const scenarios = (clean.scenarios?.length ? clean.scenarios : [{ id: "s1", name: "Study" }]).map((sc) => {
    const items: Record<string, Item[]> = { ...(sc.items ?? {}) };
    items[floorId] = [...(items[floorId] ?? []), ...add];
    return { ...sc, items };
  });
  // The neighbour's space starts named for its suite, unless a name the
  // study already carries falls inside it.
  const rooms = walls.plan.floors![0].rooms ?? [];
  const floor0 = walls.plan.floors![0] as Floor & { spaceNames?: { x: number; z: number; name: string }[] };
  const names = [...(floor0.spaceNames ?? [])];
  const outline = rooms.find((r) => r.id === `kq-suite-${bUnit}`);
  if (outline && !names.some((n) => inside([n.x, n.z], outline.pts))) {
    const p = openPoint(outline.pts, rooms.filter((r) => !r.shell && !String(r.id ?? "").startsWith("kq-")));
    if (p) names.push({ x: p[0], z: p[1], name: `Suite ${suiteNo(bUnit)}` });
  }
  return { ...walls.plan, floors: [{ ...floor0, spaceNames: names }, ...(walls.plan.floors ?? []).slice(1)], scenarios };
}

/** Distance from a point to a polygon's edge. */
function edgeDistance(p: Pt, poly: Pt[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy)));
  }
  return best;
}
/** Inside the outline, or on its edge (a wall drawn along the demising line). */
const insideOrOn = (p: Pt, poly: Pt[]) => inside(p, poly) || edgeDistance(p, poly) < 0.15;
const centerOf = (pts: Pt[]): Pt => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];

/** A combination study taken back to ONE suite (owner, 12/21/26: "i want to
 *  uncombine the study i just did"): the union outline goes and this suite's
 *  own outline is the shell again; the neighbour's walls, doors, kitchens,
 *  restrooms and columns go, with anything drawn or placed on its side since
 *  (a wall, a removed stretch, furniture, a space's name). What sits on this
 *  suite's side — a wall along the demising line included — stays. Null when
 *  the plan is not a combination of the two. */
export function splitStudy(aUnit: string, plan: Plan, bUnit: string): Plan | null {
  const floor0 = (plan.floors?.[0] ?? null) as (Floor & { gone?: number[][]; spaceNames?: { x: number; z: number }[]; roomNames?: { x: number; z: number }[] }) | null;
  const rooms = floor0?.rooms ?? [];
  const aOut = rooms.find((r) => r.id === `kq-suite-${aUnit}`);
  const bOut = rooms.find((r) => r.id === `kq-suite-${bUnit}`);
  if (!floor0 || !aOut || !bOut) return null;
  const prefix = `${suiteNo(bUnit)}-`;
  const onB = (p: Pt) => inside(p, bOut.pts) && !insideOrOn(p, aOut.pts);
  const kept: Room[] = [{ ...aOut, id: `kq-shell-${aUnit}`, shell: true }];
  for (const r of rooms) {
    const id = String(r.id ?? "");
    if (r.shell || id.startsWith("kq-suite-") || id === "kq-union" || id.startsWith(prefix)) continue;
    if (!r.pts?.length || onB(centerOf(r.pts))) continue;
    kept.push(r);
  }
  const keepPoint = (n: { x: number; z: number }) => !onB([n.x, n.z]);
  const floorId = floor0.id ?? "f1";
  const scenarios = (plan.scenarios ?? []).map((sc) => {
    const items: Record<string, Item[]> = {};
    for (const [f, list] of Object.entries(sc.items ?? {})) {
      items[f] = (list ?? []).filter((it) => {
        const id = String(it.id ?? "");
        if (id.startsWith(prefix) || id.startsWith(`col-${bUnit}-`)) return false;
        return f !== floorId || !onB([Number(it.x ?? 0), Number(it.z ?? 0)]);
      });
    }
    return { ...sc, items };
  });
  const out = { ...floor0, rooms: kept } as typeof floor0;
  if (Array.isArray(floor0.gone)) out.gone = floor0.gone.filter((g) => !onB([(g[0] + g[2]) / 2, (g[1] + g[3]) / 2]));
  if (Array.isArray(floor0.spaceNames)) out.spaceNames = floor0.spaceNames.filter(keepPoint);
  if (Array.isArray(floor0.roomNames)) out.roomNames = floor0.roomNames.filter(keepPoint);
  const { baseRooms: _base, ...rest } = plan as Plan & { baseRooms?: unknown };
  void _base;
  return { ...rest, floors: [out, ...(plan.floors ?? []).slice(1)], scenarios };
}
