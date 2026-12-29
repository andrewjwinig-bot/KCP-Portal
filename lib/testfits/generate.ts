// NEW LAYOUT — the planner fills a vacant suite for a number of people
// (owner, 12/2026: "a button to try a new layout or a button to insert #
// employees and you create the optimal layout for that # employees"; "the
// roomy layout is still tight desks … start with bigger cubicles or different
// layout"). It starts from the layout on screen and KEEPS THE WALLS AND THE
// ROOMS (owner: no new walls), everything inside a room (the private office,
// conference, lunch room, reception) and the open-area pieces that are not
// workstations (lounge, booth, columns, copier). Only the open-area
// workstations (and loose plants / rolling whiteboards) are cleared, and the
// open floor is laid out in clean RECTANGULAR BLOCKS (owner: "think of clean
// lines and blocks not cramming into these random impossible to access
// cubicles") with the roomiest workstation that reaches the count — 8×8
// cubicles, then 6×6 cubicles, then desks, then 4-desk pods. Clearances are
// the published planning standards: 60–72" desk edge to desk edge between
// facing rows, 42" past a row's end, a cross-aisle every 10–12 stations.
// "Try Another" walks through the other arrangements that also reach it
// (another workstation, the rows turned the other way, with or without single
// rows).
//
// Pure: the planner's catalog sizes come in through `def` (window.__kcp.def in
// the planner bundle). Pinned by generate.test.ts.

export type Pt = [number, number];
export type PieceDef = { w: number; d: number; cat: string; mount?: string; work: number };
export type DefOf = (type: string) => PieceDef | null;

type Item = { id: string; type: string; x: number; z: number; r?: number; [k: string]: unknown };
type Room = { id?: string; name?: string; type?: string; pts: Pt[]; openings?: { edge: number; t: number; type: string; w?: number }[] };
type Plan = {
  name?: string;
  active?: string;
  floors: { id: string; rooms: Room[] }[];
  scenarios: { id: string; name?: string; items: Record<string, Item[]> }[];
  [k: string]: unknown;
};

export type LayoutStyle = "auto" | "cube8" | "cube6" | "desks" | "pods" | "mix";
export const STYLE_LABEL: Record<LayoutStyle, string> = {
  auto: "Best fit",
  cube8: "8×8 cubicles",
  cube6: "6×6 cubicles",
  desks: "Open desks",
  pods: "4-desk pods",
  mix: "Mixed (cubicles + desks)",
};

/** One kind of workstation and how its rows are laid. Footprints include the
 *  tucked-in chair, so `aisle` is what stays clear beyond them: 48" in front
 *  of desks and pods (the chair rolls back into it — 95" desk edge to desk
 *  edge across it), 42" in front of a cubicle (the chair stays inside it). */
type Kit = {
  style: Exclude<LayoutStyle, "auto" | "mix">;
  main: string;
  /** The one-person piece a pair is made of (8×8: two singles = one pair). */
  filler?: string;
  gap: number;
  aisle: number;
  /** Most stations in one run before a cross-aisle. */
  maxRun: number;
  /** Fewest in a run — no two-desk islands. */
  minRun: number;
  noun: [string, string];
};

// Roomiest first — "Best fit" takes the first that reaches the count.
const KITS: Kit[] = [
  { style: "cube8", main: "cube-8x8-pair", filler: "cube-8x8", gap: 0, aisle: 1.07, maxRun: 6, minRun: 2, noun: ["8×8 cubicle", "8×8 cubicles"] },
  { style: "cube6", main: "cube-6x6-pair", filler: "cube-6x6", gap: 0, aisle: 1.07, maxRun: 8, minRun: 3, noun: ["6×6 cubicle", "6×6 cubicles"] },
  { style: "desks", main: "ws-sitstand-140-dual", gap: 0, aisle: 1.22, maxRun: 8, minRun: 3, noun: ["desk", "desks"] },
  { style: "pods", main: "pod-4", gap: 1.07, aisle: 1.22, maxRun: 3, minRun: 2, noun: ["pod desk", "pod desks"] },
];

// ── geometry ────────────────────────────────────────────────────────────────

type Rect = { x0: number; z0: number; x1: number; z1: number };

export function polyArea(p: Pt[]): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x1, z1] = p[i], [x2, z2] = p[(i + 1) % p.length];
    a += x1 * z2 - x2 * z1;
  }
  return Math.abs(a) / 2;
}

export function inPoly([x, z]: Pt, p: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, zi] = p[i], [xj, zj] = p[j];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function segsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const o = (p: Pt, q: Pt, r: Pt) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

const corners = (r: Rect): Pt[] => [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]];
const grow = (r: Rect, m: number): Rect => ({ x0: r.x0 - m, z0: r.z0 - m, x1: r.x1 + m, z1: r.z1 + m });
const inRect = ([x, z]: Pt, r: Rect) => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1;
const rectsOverlap = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.z0 < b.z1 && b.z0 < a.z1;

function edgesCrossRect(p: Pt[], r: Rect): boolean {
  const c = corners(r);
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length];
    for (let k = 0; k < 4; k++) if (segsCross(a, b, c[k], c[(k + 1) % 4])) return true;
  }
  return false;
}

/** The rectangle lies wholly inside the polygon. */
export function rectInPoly(r: Rect, p: Pt[]): boolean {
  return corners(r).every((c) => inPoly(c, p)) && !p.some((v) => inRect(v, r)) && !edgesCrossRect(p, r);
}

/** The rectangle touches the polygon at all. */
function rectHitsPoly(r: Rect, p: Pt[]): boolean {
  return corners(r).some((c) => inPoly(c, p)) || p.some((v) => inRect(v, r)) || edgesCrossRect(p, r);
}

/** A piece's footprint on the floor (its bounding box at any turn). */
function footprint(it: { x: number; z: number; r?: number }, def: { w: number; d: number }): Rect {
  const a = ((it.r ?? 0) * Math.PI) / 180;
  const hw = (Math.abs(Math.cos(a)) * def.w + Math.abs(Math.sin(a)) * def.d) / 2;
  const hd = (Math.abs(Math.sin(a)) * def.w + Math.abs(Math.cos(a)) * def.d) / 2;
  return { x0: it.x - hw, z0: it.z - hd, x1: it.x + hw, z1: it.z + hd };
}

/** The point a door sits at: `t` metres along its edge. */
function doorPoint(room: Room, edge: number, t: number): Pt {
  const a = room.pts[edge], b = room.pts[(edge + 1) % room.pts.length];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const f = Math.min(1, Math.max(0, t / len));
  return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
}

// ── the floor to fill ───────────────────────────────────────────────────────

const WALL = 0.12;          // off a wall
const ROOM_WALL = 0.15;     // off a room's wall
const DOOR_CLEAR = 1.6;     // the square kept clear around a door
const KEEP_CLEAR = 0.6;     // around a piece that stays (lounge, booth, table)
const FIXTURE_CLEAR = 0.1;  // around a column

export type Floor = {
  suite: Room;
  rooms: Room[];
  /** Footprints the new workstations must stay clear of. */
  blocked: Rect[];
  /** The building's columns: an aisle may pass one, a workstation may not sit on one. */
  columns: Rect[];
  /** The pieces that stay, in plan order. */
  kept: Item[];
  /** Workstations (and loose plants, rolling whiteboards) cleared from the open floor. */
  cleared: Item[];
};

const isWorkstation = (def: PieceDef | null) => !!def && (def.cat === "desks" || (def.cat === "seating" && def.work > 0));
/** Loose pieces on the open floor that a new layout clears with the desks —
 *  a potted plant or a rolling whiteboard is not a reason to break a row. */
const isLoose = (type: string, def: PieceDef | null) => !!def && (def.cat === "plants" || type.startsWith("whiteboard"));

/** How far a point is from the nearest wall of any room. */
function wallDistance([x, z]: Pt, rooms: Room[]): number {
  let best = Infinity;
  for (const r of rooms) {
    const p = r.pts;
    for (let i = 0; i < p.length; i++) {
      const [ax, az] = p[i], [bx, bz] = p[(i + 1) % p.length];
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
      best = Math.min(best, Math.hypot(x - ax - t * dx, z - az - t * dz));
    }
  }
  return best;
}
/** A plant tucked against a wall or into a corner is decor, not a row-breaker —
 *  it stays when the desks are relaid (owner: "help make it feel … less sterile"). */
const WALL_PLANT = 0.8;

export function readFloor(plan: Plan, defOf: DefOf): Floor {
  const floor = plan.floors[0];
  if (!floor) throw new Error("The plan has no floor.");
  const sorted = [...floor.rooms].sort((a, b) => polyArea(b.pts) - polyArea(a.pts));
  const suite = sorted[0];
  const rooms = sorted.slice(1);
  const sc = plan.scenarios.find((s) => s.id === plan.active) ?? plan.scenarios[0];
  const items = sc?.items?.[floor.id] ?? [];
  const inRoom = (it: Item) => rooms.some((r) => inPoly([it.x, it.z], r.pts));
  const kept: Item[] = [], cleared: Item[] = [];
  for (const it of items) {
    const def = defOf(it.type);
    const wallPlant = def?.cat === "plants" && wallDistance([it.x, it.z], [suite, ...rooms]) <= Math.max(def.w, def.d) / 2 + WALL_PLANT;
    if (!inRoom(it) && (isWorkstation(def) || (isLoose(it.type, def) && !wallPlant))) cleared.push(it);
    else kept.push(it);
  }
  const blocked: Rect[] = [], columns: Rect[] = [];
  for (const it of kept) {
    const def = defOf(it.type);
    if (!def || def.mount === "wall" || def.mount === "ceiling" || inRoom(it)) continue;
    if (it.type.startsWith("fix-column")) { columns.push(grow(footprint(it, def), FIXTURE_CLEAR)); continue; }
    const fix = it.type.startsWith("fix-");
    blocked.push(grow(footprint(it, def), fix ? FIXTURE_CLEAR : KEEP_CLEAR));
  }
  for (const room of [suite, ...rooms]) {
    for (const o of room.openings ?? []) {
      if (o.type !== "door") continue;
      const [x, z] = doorPoint(room, o.edge, o.t);
      blocked.push({ x0: x - DOOR_CLEAR / 2, z0: z - DOOR_CLEAR / 2, x1: x + DOOR_CLEAR / 2, z1: z + DOOR_CLEAR / 2 });
    }
  }
  return { suite, rooms, blocked, columns, kept, cleared };
}

// ── packing: clean rectangular blocks ───────────────────────────────────────
//
// The open floor is rasterised; every maximal clear rectangle is tried and the
// BLOCK that seats the most goes in: every row the same length, starting on
// the same line, every row's open side on an aisle (rows back to back open
// OUTWARD from a shared spine; two single rows may face each other across one
// aisle), 42" past each end of a row unless it runs into a wall. The block
// takes its rectangle, aisles included, and the next goes in what is left.
// Filled as far as the floor goes, the blocks are then trimmed to the count by
// whole columns, so each stays a rectangle.

export type Placement = { type: string; x: number; z: number; r: number; seats: number };

const CELL = 0.15;
const END_CLEAR = 1.07;  // 42" past a row's end

/** Opening toward +v / −v for rows running along u: turn 0 → +z is r 0;
 *  turn 90 → +x is r 90. */
const openToward = (turn: 0 | 90, plus: boolean) => (turn === 0 ? (plus ? 0 : 180) : (plus ? 90 : 270));

type Grid = { u0: number; v0: number; nu: number; nv: number; free: Uint8Array; wall: Uint8Array; columns: Rect[] };
type Box = { i0: number; j0: number; i1: number; j1: number }; // cells, end-exclusive

function rasterise(f: Floor, turn: 0 | 90): Grid {
  const xs = f.suite.pts.map((p) => p[0]), zs = f.suite.pts.map((p) => p[1]);
  const [u0, u1, v0, v1] = turn === 0
    ? [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
    : [Math.min(...zs), Math.max(...zs), Math.min(...xs), Math.max(...xs)];
  const nu = Math.ceil((u1 - u0) / CELL), nv = Math.ceil((v1 - v0) / CELL);
  const free = new Uint8Array(nu * nv), wall = new Uint8Array(nu * nv);
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
    const u = u0 + (i + 0.5) * CELL, v = v0 + (j + 0.5) * CELL;
    const pt: Pt = turn === 0 ? [u, v] : [v, u];
    const cell: Rect = { x0: pt[0] - CELL / 2, z0: pt[1] - CELL / 2, x1: pt[0] + CELL / 2, z1: pt[1] + CELL / 2 };
    if (!inPoly(pt, f.suite.pts) || f.rooms.some((r) => inPoly(pt, r.pts))) { wall[j * nu + i] = 1; continue; }
    if (!rectInPoly(grow(cell, WALL), f.suite.pts)) continue;
    if (f.rooms.some((room) => rectHitsPoly(grow(cell, ROOM_WALL), room.pts))) continue;
    if (f.blocked.some((b) => rectsOverlap(cell, b))) continue;
    free[j * nu + i] = 1;
  }
  return { u0, v0, nu, nv, free, wall, columns: f.columns };
}

const rasterCache = new WeakMap<Floor, Map<number, Grid>>();
function gridFor(f: Floor, turn: 0 | 90): Grid {
  let m = rasterCache.get(f);
  if (!m) rasterCache.set(f, (m = new Map()));
  let g = m.get(turn);
  if (!g) m.set(turn, (g = rasterise(f, turn)));
  return { ...g, free: g.free.slice() };
}

/** Every maximal all-free rectangle at least `minU` × `minV` cells. */
function freeRects(g: Grid, minU: number, minV: number): Box[] {
  const h = new Int32Array(g.nu);
  const out: Box[] = [];
  for (let j = 0; j < g.nv; j++) {
    for (let i = 0; i < g.nu; i++) h[i] = g.free[j * g.nu + i] ? h[i] + 1 : 0;
    const st: number[] = [];
    for (let i = 0; i <= g.nu; i++) {
      const hi = i < g.nu ? h[i] : 0;
      while (st.length && h[st[st.length - 1]] >= hi) {
        const top = st.pop() as number;
        const height = h[top];
        const left = st.length ? st[st.length - 1] + 1 : 0;
        if (height >= minV && i - left >= minU) out.push({ i0: left, j0: j - height + 1, i1: i, j1: j + 1 });
      }
      st.push(i);
    }
  }
  return out;
}

/** Most of the strip just past a rectangle's side is wall or room. */
function wallPast(g: Grid, b: Box, side: "u0" | "u1" | "v0" | "v1"): boolean {
  const reach = Math.round(0.7 / CELL);
  let hit = 0, n = 0;
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= g.nu || j >= g.nv ? 1 : g.wall[j * g.nu + i]);
  if (side === "u0" || side === "u1") {
    const i = side === "u0" ? b.i0 - reach : b.i1 - 1 + reach;
    for (let j = b.j0; j < b.j1; j++) { n++; hit += at(i, j); }
  } else {
    const j = side === "v0" ? b.j0 - reach : b.j1 - 1 + reach;
    for (let i = b.i0; i < b.i1; i++) { n++; hit += at(i, j); }
  }
  return n > 0 && hit / n > 0.5;
}

type Row = { open: "plus" | "minus" | "both" };
type Seg = { kind: "aisle" } | { kind: "rows"; rows: Row[] };
type Lay = { segs: Seg[]; span: number; rows: number };

/** The rows that best fill a depth, front to back: single rows (back on a
 *  wall or a walkway) at either end, pairs back to back opening outward, pods
 *  open both ways — an aisle on every open side, shared where rows face. */
const layMemo = new Map<string, Lay | null>();
function rowsFor(depth: number, d: number, aisle: number, pods: boolean, singles: boolean, wallV0: boolean, wallV1: boolean): Lay | null {
  const key = `${depth.toFixed(2)}|${d}|${aisle}|${pods}|${singles}|${wallV0}|${wallV1}`;
  if (layMemo.has(key)) return layMemo.get(key) ?? null;
  let best: (Lay & { backed: number }) | null = null;
  const sOpts = singles && !pods ? [true, false] : [false];
  for (const s0 of sOpts) for (const s1 of sOpts) for (let m = 0; m < 12; m++) {
    const groups: Row[][] = [];
    if (s0) groups.push([{ open: "plus" }]);
    for (let k = 0; k < m; k++) groups.push(pods ? [{ open: "both" }] : [{ open: "minus" }, { open: "plus" }]);
    if (s1) groups.push([{ open: "minus" }]);
    if (!groups.length) continue;
    const segs: Seg[] = [];
    if (!s0) segs.push({ kind: "aisle" });
    groups.forEach((gr, k) => {
      // Two single rows facing each other share the aisle between them.
      if (k > 0) segs.push({ kind: "aisle" });
      segs.push({ kind: "rows", rows: gr });
    });
    if (!s1) segs.push({ kind: "aisle" });
    const span = segs.reduce((t, sg) => t + (sg.kind === "aisle" ? aisle : sg.rows.length * d), 0);
    if (span > depth + 1e-6) break;
    const rows = groups.reduce((t, gr) => t + gr.length, 0);
    // A single row puts its BACK to a wall where there is one.
    const backed = (s0 && wallV0 ? 1 : 0) + (s1 && wallV1 ? 1 : 0) - (s0 && !wallV0 ? 1 : 0) - (s1 && !wallV1 ? 1 : 0);
    if (!best || rows > best.rows || (rows === best.rows && (backed > best.backed || (backed === best.backed && span < best.span)))) best = { segs, span, rows, backed };
  }
  const res = best ? { segs: best.segs, span: best.span, rows: best.rows } : null;
  layMemo.set(key, res);
  return res;
}

const uniq = (xs: number[], fallback: number) => {
  const out: number[] = [];
  for (const x of xs.length ? xs : [fallback]) if (!out.some((y) => Math.abs(y - x) < 0.01)) out.push(x);
  return out;
};

/** The rows of a lay-out, front to back from `vStart`: centre line and open side. */
function rowCentres(lay: Lay, aisle: number, d: number, vStart: number): { vc: number; open: Row["open"] }[] {
  const out: { vc: number; open: Row["open"] }[] = [];
  let v = vStart;
  for (const sg of lay.segs) {
    if (sg.kind === "aisle") { v += aisle; continue; }
    for (const row of sg.rows) { out.push({ vc: v + d / 2, open: row.open }); v += d; }
  }
  return out;
}

type Block = {
  kit: Kit;
  /** cols[k] = the k-th column of the block, one unit per row. */
  cols: Placement[][];
  /** A run held to a wall end loses columns from its open end. */
  anchor: "u0" | "u1" | "mid";
  turn: 0 | 90;
  perCol: number;
  used: Box;
};

/** One block in a free rectangle. */
function blockIn(g: Grid, b: Box, kit: Kit, defOf: DefOf, turn: 0 | 90, singles: boolean): Block | null {
  const main = defOf(kit.main);
  if (!main) return null;
  const unitDef = (kit.filler && defOf(kit.filler)) || main;
  const unitType = kit.filler ?? kit.main;
  const w = unitDef.w, d = main.d, perUnit = unitDef.work;
  const pods = kit.style === "pods";
  const U = (b.i1 - b.i0) * CELL, V = (b.j1 - b.j0) * CELL;
  const wu0 = wallPast(g, b, "u0"), wu1 = wallPast(g, b, "u1");
  const wv0 = wallPast(g, b, "v0"), wv1 = wallPast(g, b, "v1");
  const ends = (wu0 ? 0 : END_CLEAR) + (wu1 ? 0 : END_CLEAR);
  let n = Math.min(kit.maxRun, Math.floor((U - ends + kit.gap + 1e-6) / (w + kit.gap)));
  if (n < kit.minRun) return null;
  const lay = rowsFor(V, d, kit.aisle, pods, singles, wv0, wv1);
  if (!lay) return null;
  const pitch = w + kit.gap;
  const uLo = g.u0 + b.i0 * CELL + (wu0 ? 0 : END_CLEAR), uHi = g.u0 + b.i1 * CELL - (wu1 ? 0 : END_CLEAR);
  let anchor: Block["anchor"] = wu0 && !wu1 ? "u0" : wu1 && !wu0 ? "u1" : "mid";
  const len0 = n * w + (n - 1) * kit.gap;
  const vLo = g.v0 + b.j0 * CELL, vHi = g.v0 + b.j1 * CELL;
  const first = lay.segs[0].kind === "rows", last = lay.segs[lay.segs.length - 1].kind === "rows";
  // Where the slack allows, try the block at either end and centred, in both
  // directions, and keep the place where the building's columns cut it least.
  const uSlack = uHi - uLo - len0, vSlack = vHi - vLo - lay.span;
  const uOpts = anchor === "u0" ? [uLo] : anchor === "u1" ? [uHi - len0] : uniq([(uLo + uHi - len0) / 2, uLo, uHi - len0].filter(() => uSlack > 0.01), (uLo + uHi - len0) / 2);
  const vPref = first && !last ? vLo : last && !first ? vHi - lay.span : (vLo + vHi - lay.span) / 2;
  const vOpts = uniq([vPref, vLo, vHi - lay.span].filter(() => vSlack > 0.01), vPref);
  const half = turn === 0 ? [w / 2, d / 2] : [d / 2, w / 2];
  let pick: { uStart: number; vStart: number; runStart: number; runLen: number } | null = null;
  for (const vs of vOpts) for (const us of uOpts) {
    const rowsV = rowCentres(lay, kit.aisle, d, vs);
    const ok: boolean[] = [];
    for (let k = 0; k < n; k++) ok.push(rowsV.every((rv) => {
      const uc = us + k * pitch + w / 2;
      const [x, z] = turn === 0 ? [uc, rv.vc] : [rv.vc, uc];
      const r: Rect = { x0: x - half[0], z0: z - half[1], x1: x + half[0], z1: z + half[1] };
      return !g.columns.some((c) => rectsOverlap(r, c));
    }));
    let rs = 0, rl = 0;
    for (let k = 0; k < n; ) {
      if (!ok[k]) { k++; continue; }
      let e = k;
      while (e < n && ok[e]) e++;
      if (e - k > rl) { rl = e - k; rs = k; }
      k = e;
    }
    if (!pick || rl > pick.runLen) pick = { uStart: us, vStart: vs, runStart: rs, runLen: rl };
    if (rl === n) break;
  }
  if (!pick || pick.runLen < kit.minRun) return null;
  const uStart = pick.uStart + pick.runStart * pitch;
  const vStart = pick.vStart;
  if (pick.runLen < n) {
    if (anchor === "u0" && pick.runStart > 0) anchor = "mid";
    if (anchor === "u1" && pick.runStart + pick.runLen < n) anchor = "mid";
    n = pick.runLen;
  }
  const rows = rowCentres(lay, kit.aisle, d, vStart);
  const unitAt = (k: number, row: { vc: number; open: Row["open"] }): Placement => {
    const uc = uStart + k * pitch + w / 2;
    const [x, z] = turn === 0 ? [uc, row.vc] : [row.vc, uc];
    return { type: unitType, x: +x.toFixed(3), z: +z.toFixed(3), r: pods ? turn : openToward(turn, row.open === "plus"), seats: perUnit };
  };
  const cols: Placement[][] = [];
  for (let k = 0; k < n; k++) cols.push(rows.map((row) => unitAt(k, row)));
  const len = n * w + (n - 1) * kit.gap;
  const used: Box = {
    i0: Math.max(b.i0, Math.floor((uStart - END_CLEAR - g.u0) / CELL)),
    i1: Math.min(b.i1, Math.ceil((uStart + len + END_CLEAR - g.u0) / CELL)),
    j0: Math.max(b.j0, Math.floor((vStart - g.v0) / CELL)),
    j1: Math.min(b.j1, Math.ceil((vStart + lay.span - g.v0) / CELL)),
  };
  return { kit, cols, anchor, turn, perCol: rows.length * perUnit, used };
}

function markUsed(g: Grid, b: Box) {
  for (let j = b.j0; j < b.j1; j++) for (let i = b.i0; i < b.i1; i++) g.free[j * g.nu + i] = 0;
}

/** Fill the floor block by block — each time the block, in any clear
 *  rectangle, that seats the most. */
function pack(f: Floor, kit: Kit, defOf: DefOf, turn: 0 | 90, singles: boolean, g: Grid = gridFor(f, turn), limit = 24): Block[] {
  const main = defOf(kit.main);
  if (!main) return [];
  const unit = (kit.filler && defOf(kit.filler)) || main;
  const minU = Math.ceil((2 * unit.w + kit.gap) / CELL);
  const minV = Math.ceil((main.d + kit.aisle) / CELL);
  const out: Block[] = [];
  for (let guard = 0; guard < limit; guard++) {
    let best: { blk: Block; seats: number; area: number } | null = null;
    const rects = freeRects(g, minU, minV)
      .map((b) => ({ b, bound: Math.min(kit.maxRun, Math.floor(((b.i1 - b.i0) * CELL + kit.gap) / (unit.w + kit.gap))) * Math.floor(((b.j1 - b.j0) * CELL) / main.d) * unit.work }))
      .sort((a, c) => c.bound - a.bound);
    for (const { b: box, bound } of rects) {
      if (best && bound < best.seats) break;
      const blk = blockIn(g, box, kit, defOf, turn, singles);
      if (!blk) continue;
      const n = blk.cols.length * blk.perCol;
      const area = (blk.used.i1 - blk.used.i0) * (blk.used.j1 - blk.used.j0);
      if (!best || n > best.seats || (n === best.seats && area < best.area)) best = { blk, seats: n, area };
    }
    if (!best) break;
    out.push(best.blk);
    markUsed(g, best.blk.used);
  }
  return out;
}

/** Take whole columns off the blocks until the count is met: a block that is
 *  all surplus goes first (smallest first), then columns off the longest run —
 *  its open end if it is held to a wall, else alternately from each end so
 *  it stays centred. */
function trimBlocks(blocks: Block[], need: number): Block[] {
  let out = blocks.map((bl) => ({ ...bl, cols: [...bl.cols] }));
  let total = out.reduce((t, bl) => t + bl.cols.length * bl.perCol, 0);
  for (let guard = 0; guard < 200 && total > need; guard++) {
    const whole = out
      .filter((bl) => bl.cols.length * bl.perCol <= total - need)
      .sort((a, c) => a.cols.length * a.perCol - c.cols.length * c.perCol)[0];
    if (whole) { out = out.filter((bl) => bl !== whole); total -= whole.cols.length * whole.perCol; continue; }
    const bl = out.filter((x) => x.cols.length > 2 && total - x.perCol >= need).sort((a, c) => c.cols.length - a.cols.length)[0];
    if (!bl) break;
    const fromEnd = bl.anchor === "u0" ? true : bl.anchor === "u1" ? false : bl.cols.length % 2 === 0;
    if (fromEnd) bl.cols.pop(); else bl.cols.shift();
    total -= bl.perCol;
  }
  return out;
}

function mergePairs(units: Placement[], kit: Kit, pair: PieceDef, turn: 0 | 90): Placement[] {
  const rows = new Map<string, Placement[]>();
  for (const p of units) {
    const key = `${turn === 0 ? p.z : p.x}|${p.r}`;
    const list = rows.get(key) ?? [];
    list.push(p);
    rows.set(key, list);
  }
  const out: Placement[] = [];
  for (const row of rows.values()) {
    row.sort((a, b) => (turn === 0 ? a.x - b.x : a.z - b.z));
    let k = 0;
    for (; k + 1 < row.length; k += 2) {
      const a = row[k], b = row[k + 1];
      out.push({ type: kit.main, x: +((a.x + b.x) / 2).toFixed(3), z: +((a.z + b.z) / 2).toFixed(3), r: a.r, seats: pair.work });
    }
    if (k < row.length) out.push(row[k]);
  }
  return out;
}

/** The placements of the blocks, cubicle neighbours merged into pairs. */
function placementsOf(blocks: Block[], defOf: DefOf): Placement[] {
  const out: Placement[] = [];
  for (const bl of blocks) {
    const main = defOf(bl.kit.main);
    const units = bl.cols.flat();
    out.push(...(bl.kit.filler && main ? mergePairs(units, bl.kit, main, bl.turn) : units));
  }
  return out;
}

/** Mixes: a few blocks of the first (roomier) kit, the rest of the floor in
 *  the second — every block on the same turn, so the rows still line up. */
const MIXES: [Kit["style"], Kit["style"]][] = [["cube8", "desks"], ["cube8", "cube6"], ["cube6", "desks"]];
const MIX_FIRST = [1, 2, 3];

export type Candidate = { kit: Kit; mix?: Kit; rank: number; turn: 0 | 90; singles: boolean; blocks: Block[]; placements: Placement[]; capacity: number };

/** Every arrangement of every kit the style allows, filled as far as the
 *  floor goes. `rank` orders them roomiest first: 8×8, 8×8 mixes, 6×6,
 *  6×6 + desks, desks, pods. */
export function candidates(f: Floor, defOf: DefOf, style: LayoutStyle): Candidate[] {
  const kit = (st: Kit["style"]) => KITS.find((k) => k.style === st)!;
  const RANK: Record<string, number> = { cube8: 0, "cube8+desks": 1, "cube8+cube6": 2, cube6: 3, "cube6+desks": 4, desks: 5, pods: 6 };
  const out: Candidate[] = [];
  const add = (k: Kit, mix: Kit | undefined, turn: 0 | 90, singles: boolean, blocks: Block[]) => {
    const placements = placementsOf(blocks, defOf);
    out.push({ kit: k, mix, rank: RANK[mix ? `${k.style}+${mix.style}` : k.style], turn, singles, blocks, placements, capacity: placements.reduce((s, p) => s + p.seats, 0) });
  };
  const pure = style === "auto" ? KITS : style === "mix" ? [] : KITS.filter((k) => k.style === style);
  for (const k of pure) for (const turn of [0, 90] as const) for (const singles of [true, false]) add(k, undefined, turn, singles, pack(f, k, defOf, turn, singles));
  if (style === "auto" || style === "mix") {
    for (const [a, b] of MIXES) for (const turn of [0, 90] as const) for (const singles of [true, false]) for (const n of MIX_FIRST) {
      const g = gridFor(f, turn);
      const first = pack(f, kit(a), defOf, turn, singles, g, n);
      if (!first.length) continue;
      const rest = pack(f, kit(b), defOf, turn, singles, g);
      if (!rest.length) continue;
      add(kit(a), kit(b), turn, singles, [...first, ...rest]);
    }
  }
  return out;
}

export type Generated = {
  plan: Plan;
  /** People the layout seats: the new workstations + the ones kept (private office, reception). */
  desks: number;
  summary: string;
  style: Exclude<LayoutStyle, "auto">;
  /** How many arrangements reach the count — "Try Another" cycles through them. */
  options: number;
  /** Set when the floor cannot seat the count: the most it can. */
  short?: number;
};

let seq = 0;
const newId = () => `g${Date.now().toString(36)}${(seq++).toString(36)}`;

/** Fill the suite for `people`. `variant` picks among the arrangements that
 *  reach it (Try Another); with none, the one that seats the most. */
export function generateLayout(planIn: Plan, defOf: DefOf, people: number, style: LayoutStyle = "auto", variant = 0): Generated {
  const plan = JSON.parse(JSON.stringify(planIn)) as Plan;
  const f = readFloor(plan, defOf);
  const keptSeats = f.kept.reduce((s, it) => s + (defOf(it.type)?.work ?? 0), 0);
  const need = Math.max(1, people - keptSeats);
  const full = candidates(f, defOf, style).filter((c) => c.capacity > 0);
  if (!full.length) throw new Error("No workstations fit on this floor.");
  // The arrangements that reach the count, trimmed to it by whole columns,
  // roomiest workstation first.
  const reach = full
    .filter((c) => c.capacity >= need)
    .map((c) => {
      // A mix keeps its first kit whole and takes the trim off the second.
      let blocks: Block[];
      if (c.mix) {
        const first = c.blocks.filter((bl) => bl.kit === c.kit);
        const firstSeats = first.reduce((t, bl) => t + bl.cols.length * bl.perCol, 0);
        const rest = firstSeats < need ? trimBlocks(c.blocks.filter((bl) => bl.kit !== c.kit), need - firstSeats) : [];
        if (!rest.length) return null;
        blocks = [...first, ...rest];
      } else blocks = trimBlocks(c.blocks, need);
      const placements = placementsOf(blocks, defOf);
      return { ...c, blocks, placements, capacity: placements.reduce((s, p) => s + p.seats, 0) };
    })
    .filter((c): c is Candidate => !!c && c.capacity >= need)
    .sort((a, b) => a.rank - b.rank || a.capacity - b.capacity);
  const seen = new Set<string>();
  const options = reach.filter((c) => {
    const k = c.placements.map((p) => `${p.type}${p.x}${p.z}${p.r}`).sort().join(",");
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  let chosen: Candidate;
  let short: number | undefined;
  if (options.length) chosen = options[((variant % options.length) + options.length) % options.length];
  else {
    chosen = [...full].sort((a, b) => b.capacity - a.capacity)[0];
    short = chosen.capacity + keptSeats;
  }
  const take = chosen.placements;
  const floorId = plan.floors[0].id;
  const sc = plan.scenarios.find((s) => s.id === plan.active) ?? plan.scenarios[0];
  sc.items[floorId] = [
    ...f.kept,
    ...take.map((p) => ({ id: newId(), type: p.type, x: p.x, z: p.z, r: p.r })),
  ];
  const units = take.reduce((s, p) => s + p.seats, 0);
  // Count by kit, from the blocks that were placed (a trimmed mix can end up one kind).
  const byKit = new Map<Kit, number>();
  for (const bl of chosen.blocks) byKit.set(bl.kit, (byKit.get(bl.kit) ?? 0) + bl.cols.length * bl.perCol);
  const kitsUsed = [...byKit].filter(([, n]) => n > 0);
  const has = (t: string) => f.rooms.some((r) => r.type === t);
  const extras = [has("office") && "private office", has("meeting") && "conference room", has("kitchen") && "lunch room"].filter(Boolean);
  const summary = [...kitsUsed.map(([k, n]) => `${n} ${n === 1 ? k.noun[0] : k.noun[1]}`), ...extras].join(", ");
  const placedStyle: Generated["style"] = kitsUsed.length > 1 ? "mix" : (kitsUsed[0]?.[0] ?? chosen.kit).style;
  return { plan, desks: units + keptSeats, summary, style: placedStyle, options: Math.max(1, options.length), ...(short != null ? { short } : {}) };
}
