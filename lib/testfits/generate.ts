// NEW LAYOUT — the planner fills a vacant suite for a number of people
// (owner, 12/2026: "a button to try a new layout or a button to insert #
// employees and you create the optimal layout for that # employees"; "the
// roomy layout is still tight desks … start with bigger cubicles or different
// layout"). It starts from the layout on screen and KEEPS THE WALLS AND THE
// ROOMS (owner: no new walls), everything inside a room (the private office,
// conference, lunch room, reception) and the open-area pieces that are not
// workstations (lounge, booth, columns, copier). Only the open-area
// workstations are cleared, and the open floor is filled in rows with the
// roomiest workstation that reaches the count — 8×8 cubicles, then 6×6
// cubicles, then desks, then 4-desk pods — each row on an aisle, clear of the
// doors. "Try Another" walks through the other arrangements that also reach
// it (another workstation, turned the other way, shifted along the floor).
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

export type LayoutStyle = "auto" | "cube8" | "cube6" | "desks" | "pods";
export const STYLE_LABEL: Record<LayoutStyle, string> = {
  auto: "Best fit",
  cube8: "8×8 cubicles",
  cube6: "6×6 cubicles",
  desks: "Open desks",
  pods: "4-desk pods",
};

/** One kind of workstation and how its rows are laid. `pairRows`: two rows
 *  back to back (the second turned around) before each aisle. */
type Kit = {
  style: Exclude<LayoutStyle, "auto">;
  main: string;
  /** A narrower piece of the same depth to fill the end of a row. */
  filler?: string;
  gap: number;
  aisle: number;
  pairRows: boolean;
  noun: [string, string];
};

// Roomiest first — "Best fit" takes the first that reaches the count.
const KITS: Kit[] = [
  { style: "cube8", main: "cube-8x8-pair", filler: "cube-8x8", gap: 0, aisle: 1.2, pairRows: false, noun: ["8×8 cubicle", "8×8 cubicles"] },
  { style: "cube6", main: "cube-single", gap: 0, aisle: 1.2, pairRows: true, noun: ["6×6 cubicle", "6×6 cubicles"] },
  { style: "desks", main: "ws-sitstand-140-dual", gap: 0, aisle: 1.0, pairRows: true, noun: ["desk", "desks"] },
  { style: "pods", main: "pod-4", gap: 0.9, aisle: 1.0, pairRows: false, noun: ["pod desk", "pod desks"] },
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
  /** The pieces that stay, in plan order. */
  kept: Item[];
  /** Workstations cleared from the open floor. */
  cleared: Item[];
};

const isWorkstation = (def: PieceDef | null) => !!def && (def.cat === "desks" || (def.cat === "seating" && def.work > 0));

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
    if (!inRoom(it) && isWorkstation(def)) cleared.push(it);
    else kept.push(it);
  }
  const blocked: Rect[] = [];
  for (const it of kept) {
    const def = defOf(it.type);
    if (!def || def.mount === "wall" || def.mount === "ceiling" || inRoom(it)) continue;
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
  return { suite, rooms, blocked, kept, cleared };
}

function fits(r: Rect, f: Floor, placed: Rect[]): boolean {
  if (!rectInPoly(grow(r, WALL), f.suite.pts)) return false;
  if (f.rooms.some((room) => rectHitsPoly(grow(r, ROOM_WALL), room.pts))) return false;
  if (f.blocked.some((b) => rectsOverlap(r, b))) return false;
  return !placed.some((p) => rectsOverlap(r, p));
}

// ── packing ─────────────────────────────────────────────────────────────────

export type Placement = { type: string; x: number; z: number; r: number; seats: number };

/** Fill the floor with one kit, rows running along x (turn 0) or along z
 *  (turn 90), the first row shifted by `phase` metres. */
function pack(f: Floor, kit: Kit, defOf: DefOf, turn: 0 | 90, phase: number): Placement[] {
  const main = defOf(kit.main);
  if (!main) return [];
  const filler = kit.filler ? defOf(kit.filler) : null;
  const xs = f.suite.pts.map((p) => p[0]), zs = f.suite.pts.map((p) => p[1]);
  // Work in a frame where rows run along "u" and stack along "v".
  const [u0, u1, v0, v1] = turn === 0
    ? [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)]
    : [Math.min(...zs), Math.max(...zs), Math.min(...xs), Math.max(...xs)];
  const toRect = (u: number, v: number, w: number, d: number): Rect =>
    turn === 0 ? { x0: u, z0: v, x1: u + w, z1: v + d } : { x0: v, z0: u, x1: v + d, z1: u + w };
  const out: Placement[] = [];
  const placed: Rect[] = [];
  const STEP = 0.1;
  let v = v0 + WALL + phase;
  let rowInGroup = 0;
  while (v + main.d <= v1) {
    const flip = kit.pairRows && rowInGroup === 1;
    let any = false;
    let u = u0 + WALL;
    while (u + Math.min(main.w, filler?.w ?? main.w) <= u1) {
      let put = false;
      for (const [type, def] of [[kit.main, main], ...(filler ? [[kit.filler as string, filler] as const] : [])] as const) {
        const rect = toRect(u, v, def.w, main.d);
        if (fits(rect, f, placed)) {
          placed.push(rect);
          const cx = (rect.x0 + rect.x1) / 2, cz = (rect.z0 + rect.z1) / 2;
          const r = (turn + (flip ? 180 : 0)) % 360;
          out.push({ type, x: +cx.toFixed(3), z: +cz.toFixed(3), r, seats: def.work });
          u += def.w + kit.gap;
          put = any = true;
          break;
        }
      }
      if (!put) u += STEP;
    }
    if (kit.pairRows && rowInGroup === 0) { rowInGroup = 1; v += main.d; continue; }
    rowInGroup = 0;
    v += any ? main.d + kit.aisle : STEP;
  }
  return out;
}

export type Candidate = { kit: Kit; turn: 0 | 90; phase: number; placements: Placement[]; capacity: number };

const PHASES = [0, 0.3, 0.6, 0.9];

/** Every arrangement of every kit the style allows, with how many it seats. */
export function candidates(f: Floor, defOf: DefOf, style: LayoutStyle): Candidate[] {
  const kits = style === "auto" ? KITS : KITS.filter((k) => k.style === style);
  const out: Candidate[] = [];
  for (const kit of kits) for (const turn of [0, 90] as const) for (const phase of PHASES) {
    const placements = pack(f, kit, defOf, turn, phase);
    out.push({ kit, turn, phase, placements, capacity: placements.reduce((s, p) => s + p.seats, 0) });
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
  const all = candidates(f, defOf, style).filter((c) => c.capacity > 0);
  if (!all.length) throw new Error("No workstations fit on this floor.");
  const kitRank = (c: Candidate) => KITS.findIndex((k) => k.style === c.kit.style);
  // "Try Another" should look different, not shift a row by a foot: one
  // option per workstation × turn (its best packing), roomiest first, then the
  // other shifts of each.
  const reach = all.filter((c) => c.capacity >= need);
  const best = new Map<string, Candidate>();
  for (const c of reach) {
    const k = `${c.kit.style}|${c.turn}`;
    const b = best.get(k);
    if (!b || c.capacity > b.capacity) best.set(k, c);
  }
  const firsts = [...best.values()].sort((a, b) => kitRank(a) - kitRank(b) || b.capacity - a.capacity);
  const rest = reach.filter((c) => !firsts.includes(c)).sort((a, b) => kitRank(a) - kitRank(b) || b.capacity - a.capacity);
  // Distinct arrangements only — two shifts can land the same rows.
  const seen = new Set<string>();
  const options = [...firsts, ...rest].filter((c) => {
    const k = `${c.kit.style}|${c.placements.map((p) => `${p.type}${p.x}${p.z}`).join(",")}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  let chosen: Candidate;
  let short: number | undefined;
  if (options.length) chosen = options[((variant % options.length) + options.length) % options.length];
  else {
    chosen = [...all].sort((a, b) => b.capacity - a.capacity)[0];
    short = chosen.capacity + keptSeats;
  }
  // Take workstations until the count is met, nearest the windows' wall first
  // (the scan's own order).
  const take: Placement[] = [];
  let seats = 0;
  for (const p of chosen.placements) {
    if (seats >= need) break;
    take.push(p);
    seats += p.seats;
  }
  const floorId = plan.floors[0].id;
  const sc = plan.scenarios.find((s) => s.id === plan.active) ?? plan.scenarios[0];
  sc.items[floorId] = [
    ...f.kept,
    ...take.map((p) => ({ id: newId(), type: p.type, x: p.x, z: p.z, r: p.r })),
  ];
  const units = take.reduce((s, p) => s + p.seats, 0);
  const has = (t: string) => f.rooms.some((r) => r.type === t);
  const extras = [has("office") && "private office", has("meeting") && "conference room", has("kitchen") && "lunch room"].filter(Boolean);
  const summary = [`${units} ${units === 1 ? chosen.kit.noun[0] : chosen.kit.noun[1]}`, ...extras].join(", ");
  return { plan, desks: units + keptSeats, summary, style: chosen.kit.style, options: Math.max(1, options.length), ...(short != null ? { short } : {}) };
}
