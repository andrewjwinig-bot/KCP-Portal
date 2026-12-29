// Full checker for any rotation (the shipped test's own rules): furniture in a wall, at a door,
// overlapping, or outside the suite / inside a walled room it doesn't belong to.
import { readFileSync } from "fs";
const DEFS: Record<string, { w: number; d: number; mount: string; work: number }> =
  JSON.parse(readFileSync(new URL("./defs.json", import.meta.url), "utf8"));
type Pt = [number, number];
export type It = { type: string; x: number; z: number; r?: number };
export function corners(i: It, w = DEFS[i.type].w, d = DEFS[i.type].d): Pt[] {
  const a = (-(i.r ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Pt[]).map(([u, v]) => { const x = (u * w) / 2, z = (v * d) / 2; return [i.x + x * c - z * s, i.z + x * s + z * c]; });
}
const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function ptSeg(p: Pt, a: Pt, b: Pt) { const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz; const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz); }
function segSeg(a: Pt, b: Pt, c: Pt, d: Pt) { const d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b); if (d1 * d2 < 0 && d3 * d4 < 0) return 0; return Math.min(ptSeg(a, c, d), ptSeg(b, c, d), ptSeg(c, a, b), ptSeg(d, a, b)); }
function inside(p: Pt, poly: Pt[]) { return poly.every((q, k) => cross(q, poly[(k + 1) % poly.length], p) >= 0) || poly.every((q, k) => cross(q, poly[(k + 1) % poly.length], p) <= 0); }
export function inPoly([x, z]: Pt, poly: Pt[]) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; }
export function overlap(a: Pt[], b: Pt[], tol = 0.01) {
  for (const poly of [a, b]) for (let k = 0; k < poly.length; k++) {
    const p = poly[k], q = poly[(k + 1) % poly.length]; const nx = -(q[1] - p[1]), nz = q[0] - p[0], L = Math.hypot(nx, nz);
    const proj = (pts: Pt[]) => pts.map(([x, z]) => (x * nx + z * nz) / L); const A = proj(a), B = proj(b);
    if (Math.min(Math.max(...A), Math.max(...B)) - Math.max(Math.min(...A), Math.min(...B)) < tol) return false;
  }
  return true;
}
type Rm = { name: string; shell?: boolean; pts: Pt[]; wall?: string; openings?: { type: string; edge: number; t: number }[] };
const floorIt = (i: It) => DEFS[i.type] && DEFS[i.type].mount === "floor" && !/rug/.test(i.type);
export function checkAll(plan: any, only?: (i: It) => boolean): string[] {
  const fl = plan.floors[0], rooms: Rm[] = fl.rooms, items: It[] = plan.scenarios[0].items[fl.id];
  const shell = rooms.find((r) => r.shell)!.pts, bad: string[] = [];
  const mine = only ?? (() => true);
  const lbl = (i: It) => `${i.type}@${i.x.toFixed(2)},${i.z.toFixed(2)}`;
  for (const i of items) {
    if (!DEFS[i.type]) { bad.push(`${i.type}: no def`); continue; }
    if (!floorIt(i) || /column/.test(i.type) || !mine(i)) continue;
    const box = corners(i);
    if (!inPoly([i.x, i.z], shell)) bad.push(`${lbl(i)} outside the suite`);
    for (const rm of rooms) {
      const half = rm.shell ? 0.11 : 0.056;
      rm.pts.forEach((a, k) => { const b = rm.pts[(k + 1) % rm.pts.length]; const near = inside(a, box) ? 0 : Math.min(...box.map((p, j) => segSeg(p, box[(j + 1) % 4], a, b))); if (near < half - 0.005) bad.push(`${lbl(i)} in the ${rm.name} wall`); });
      if (!rm.shell && rm.wall !== "none" && rm.name !== "Stair" && inPoly([i.x, i.z], rm.pts) && /storage|Restroom|Elevator|Stair/.test(rm.name) && DEFS[i.type].work) bad.push(`${lbl(i)} inside ${rm.name}`);
    }
  }
  // door swings
  for (const rm of rooms) for (const o of rm.openings ?? []) {
    if (!/door/.test(o.type)) continue;
    const a = rm.pts[o.edge], b = rm.pts[(o.edge + 1) % rm.pts.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
    const cx = a[0] + ux * o.t, cz = a[1] + uz * o.t, w = 0.45, d = 0.9;
    for (const s of [1, -1]) {
      const nx = -uz * s, nz = ux * s; const zone: Pt[] = [[cx - ux * w, cz - uz * w], [cx + ux * w, cz + uz * w], [cx + ux * w + nx * d, cz + uz * w + nz * d], [cx - ux * w + nx * d, cz - uz * w + nz * d]];
      if (!inPoly([cx + nx * 0.3, cz + nz * 0.3], shell)) continue;
      for (const i of items) { if (!floorIt(i) || /column/.test(i.type) || !mine(i)) continue; if (overlap(corners(i), zone)) bad.push(`${lbl(i)} blocks the ${rm.name} door`); }
    }
  }
  const fl2 = items.filter((i) => floorIt(i));
  for (let p = 0; p < fl2.length; p++) for (let q = p + 1; q < fl2.length; q++) {
    if (!mine(fl2[p]) && !mine(fl2[q])) continue;
    if (overlap(corners(fl2[p]), corners(fl2[q]), 0.03)) bad.push(`${lbl(fl2[p])} overlaps ${lbl(fl2[q])}`);
  }
  return bad;
}
export const work = (items: It[]) => items.reduce((s, i) => s + (DEFS[i.type]?.work ?? 0), 0);
