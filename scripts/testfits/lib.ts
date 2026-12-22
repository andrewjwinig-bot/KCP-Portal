// Scratch builder for suite test-fits (not shipped). Run with tsx.
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { generateLayout, inPoly, rectInPoly, polyArea, type LayoutStyle } from "../../lib/testfits/generate";
import { ribbonWindows } from "../../lib/testfits/windows";

export const DEFS: Record<string, { w: number; d: number; cat: string; mount: string; work: number }> =
  JSON.parse(readFileSync(new URL("./defs.json", import.meta.url), "utf8"));
export const defOf = (t: string) => (DEFS[t] as never) ?? null;

export type Pt = [number, number];
export type Opening = { id?: string; edge: number; t: number; type: "door" | "window"; w?: number };
export type Room = { id?: string; name: string; type: string; pts: Pt[]; openings?: Opening[]; wall?: string; edges?: Record<string, { wall: string }>; shell?: boolean };
export type Item = { id?: string; type: string; x: number; z: number; r?: number; [k: string]: unknown };

let n = 0;
const uid = (p: string) => `${p}${(++n).toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/** pt (display) → metres, given pt-per-foot and the origin. */
export function toM(pts: Pt[], ptPerFt: number, ox: number, oy: number): Pt[] {
  const k = 0.3048 / ptPerFt;
  return pts.map(([x, y]) => [+((x - ox) * k).toFixed(3), +((y - oy) * k).toFixed(3)] as Pt);
}
export const edgeLen = (pts: Pt[], e: number) => {
  const a = pts[e], b = pts[(e + 1) % pts.length];
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
};

export function makePlan(unit: string, key: string, name: string, floorName: string, rooms: Room[], items: Item[]) {
  const fid = "f" + unit.slice(5).toLowerCase();
  const plan = {
    v: 1, id: `p-${unit}-${key}`, name, units: "imperial",
    floors: [{ id: fid, name: floorName, ceiling: 2.75, rooms: rooms.map((r) => ({ id: r.id ?? uid("r"), ...r, openings: (r.openings ?? []).map((o) => ({ id: o.id ?? uid("o"), ...o })) })), zones: [] }],
    teams: [], people: [],
    scenarios: [{ id: "s1", name: name.split(" · ").pop(), assign: {}, items: { [fid]: items.map((i) => ({ id: i.id ?? uid("i"), r: 0, ...i })) } }],
    active: "s1", nextTag: 1, meta: { created: Date.now(), unit, layout: key },
  };
  return ribbonWindows(plan as never, unit) as typeof plan;
}

/** Footprint of an item (axis-aligned, r in 90° steps). */
export function rectOf(it: Item) {
  const d = DEFS[it.type]; if (!d) throw new Error("no def " + it.type);
  const turned = Math.round(((it.r ?? 0) % 180) / 90) % 2 === 1;
  const w = turned ? d.d : d.w, dd = turned ? d.w : d.d;
  return { x0: it.x - w / 2, z0: it.z - dd / 2, x1: it.x + w / 2, z1: it.z + dd / 2 };
}

/** Problems: an item through the suite wall or a room wall, or two overlapping (floor pieces). */
export function check(plan: { floors: { rooms: Room[] }[]; scenarios: { items: Record<string, Item[]> }[] }) {
  const rooms = plan.floors[0].rooms, suite = rooms[0].pts, inner = rooms.slice(1);
  const items = Object.values(plan.scenarios[0].items)[0];
  const bad: string[] = [];
  const floor = items.filter((i) => DEFS[i.type]?.mount === "floor" && !/^rug/.test(i.type) && (i.r ?? 0) % 90 === 0);
  for (const it of items) {
    const d = DEFS[it.type]; if (!d || d.mount === "wall" || d.mount === "surface" || ((it.r ?? 0) % 90 !== 0)) continue;
    const r0 = rectOf(it), e = 0.02;
    const r = { x0: r0.x0 + e, z0: r0.z0 + e, x1: r0.x1 - e, z1: r0.z1 - e };
    const home = inner.find((rm) => inPoly([it.x, it.z], rm.pts));
    const corners: Pt[] = [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]];
    if (!rectInPoly(r, suite)) bad.push(`${it.type}@${it.x},${it.z} through the suite wall`);
    else if (home && !rectInPoly(r, home.pts) && home.wall !== "none") bad.push(`${it.type}@${it.x},${it.z} through ${home.name}`);
    else if (!home) for (const rm of inner) if (rm.wall !== "none" && corners.some((c) => inPoly(c, rm.pts))) bad.push(`${it.type}@${it.x},${it.z} into ${rm.name}`);
  }
  for (let i = 0; i < floor.length; i++) for (let j = i + 1; j < floor.length; j++) {
    const a = rectOf(floor[i]), b = rectOf(floor[j]);
    const ov = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0), oz = Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0);
    if (ov > 0.03 && oz > 0.03) bad.push(`${floor[i].type}@${floor[i].x},${floor[i].z} overlaps ${floor[j].type}@${floor[j].x},${floor[j].z}`);
  }
  return bad;
}

export function deskCount(items: Item[]) {
  return items.reduce((s, i) => s + (DEFS[i.type]?.work ?? 0), 0);
}

export function fill(base: ReturnType<typeof makePlan>, people: number, style: LayoutStyle, variant = 0) {
  return generateLayout(base as never, defOf as never, people, style, variant);
}

export function write(unit: string, key: string, plan: unknown) {
  const dir = `public/site/testfits/${unit}`; mkdirSync(dir, { recursive: true });
  writeFileSync(`${dir}/${key}.json`, JSON.stringify(plan));
}
export { polyArea };
