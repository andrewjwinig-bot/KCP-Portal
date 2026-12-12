// Bring a shipped layout up to the house rules: offices laid out one way (chair's back to the
// wall opposite the door, 39" to the desk), every piece clear of the walls, nothing in a door swing.
import { readFileSync, writeFileSync } from "fs";
import { checkAll, corners, inPoly, type It } from "./lib3";
type Pt = [number, number];
const segDist = (p: Pt, a: Pt, b: Pt) => { const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz; const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz); };
const deg = (r: number) => ((Math.round(r) % 360) + 360) % 360;
export function officeKit(room: { pts: Pt[]; openings?: { edge: number }[] }, shell: Pt[], offset = 0): It[] {
  const e = room.openings![0].edge, f = (e + 2) % 4, a = room.pts[f], b = room.pts[(f + 1) % 4];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]), t: Pt = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
  const mid: Pt = [(a[0] + b[0]) / 2 + t[0] * offset, (a[1] + b[1]) / 2 + t[1] * offset];
  const cen: Pt = [room.pts.reduce((s, p) => s + p[0], 0) / 4, room.pts.reduce((s, p) => s + p[1], 0) / 4];
  let n: Pt = [-t[1], t[0]]; if ((cen[0] - mid[0]) * n[0] + (cen[1] - mid[1]) * n[1] < 0) n = [-n[0], -n[1]];
  const onShell = shell.some((p, k) => { const q = shell[(k + 1) % shell.length]; return segDist(mid, p, q) < 0.05 && segDist(a, p, q) < 0.05 && segDist(b, p, q) < 0.05; });
  const half = onShell ? 0.11 : 0.056;
  const P = (d: number, s = 0): Pt => [+(mid[0] + n[0] * (half + d) + t[0] * s).toFixed(3), +(mid[1] + n[1] * (half + d) + t[1] * s).toFixed(3)];
  const rDesk = deg((Math.atan2(-n[0], -n[1]) * 180) / Math.PI), rExec = deg((Math.atan2(n[0], n[1]) * 180) / Math.PI);
  const [dx, dz] = P(1.35), [ex, ez] = P(0.678), [g1x, g1z] = P(2.05, -0.42), [g2x, g2z] = P(2.05, 0.42);
  return [{ type: "desk-fixed-140", x: dx, z: dz, r: rDesk }, { type: "seat-exec-leather", x: ex, z: ez, r: rExec },
    { type: "seat-dining", x: g1x, z: g1z, r: rDesk }, { type: "seat-dining", x: g2x, z: g2z, r: rDesk }];
}
/** Push every piece clear of the walls (along each offending wall's normal, toward the piece). */
export function pushClear(plan: any, keep: (i: It) => boolean = () => false) {
  const fl = plan.floors[0], items: It[] = plan.scenarios[0].items[fl.id];
  for (let pass = 0; pass < 12; pass++) {
    let moved = 0;
    for (const i of items) {
      if (keep(i) || /column/.test(i.type)) continue;
      for (const rm of fl.rooms) {
        const half = rm.shell ? 0.11 : 0.056;
        rm.pts.forEach((a: Pt, k: number) => {
          const b: Pt = rm.pts[(k + 1) % rm.pts.length];
          const box = corners(i); let near = Infinity, at: Pt = box[0];
          for (const c of box) { const d = segDist(c, a, b); if (d < near) { near = d; at = c; } }
          // a box edge crossing the wall: use the centre
          if (near >= half - 0.004) return;
          const dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); let nx = -dz / L, nz = dx / L;
          if ((i.x - a[0]) * nx + (i.z - a[1]) * nz < 0) { nx = -nx; nz = -nz; }
          const side = ((at[0] - a[0]) * nx + (at[1] - a[1]) * nz);
          const need = half + 0.012 - side;
          if (need > 0 && need < 0.8) { i.x = +(i.x + nx * need).toFixed(3); i.z = +(i.z + nz * need).toFixed(3); moved++; }
        });
      }
    }
    if (!moved) break;
  }
}
/** Move whatever sits in a door swing (a desk with its whole row) the least distance that clears it. */
export function nudgeBlockers(plan: any) {
  const fl = plan.floors[0], items: It[] = plan.scenarios[0].items[fl.id];
  for (let round = 0; round < 6; round++) {
    const bad = checkAll(plan); const blk = bad.filter((b) => /blocks the/.test(b));
    if (!blk.length) return bad;
    const m = blk[0].match(/^(.+)@(-?[\d.]+),(-?[\d.]+) /)!; const i = items.find((q) => q.type === m[1] && q.x.toFixed(2) === m[2] && q.z.toFixed(2) === m[3])!;
    const group = /ws-|bench|cube/.test(i.type) ? items.filter((q) => q.type === i.type && (q.r ?? 0) % 180 === (i.r ?? 0) % 180 && (Math.abs(q.z - i.z) < 0.02 || Math.abs(q.x - i.x) < 0.02)) : [i];
    const rowAlongX = group.filter((q) => Math.abs(q.z - i.z) < 0.02).length >= group.filter((q) => Math.abs(q.x - i.x) < 0.02).length;
    const grp = /ws-|bench|cube/.test(i.type) ? group.filter((q) => rowAlongX ? Math.abs(q.z - i.z) < 0.02 : Math.abs(q.x - i.x) < 0.02) : [i];
    const before = bad.length; let done = false;
    const steps: Pt[] = [];
    for (let d = 0.05; d <= 1.25; d += 0.05) for (const [dx, dz] of [[d, 0], [-d, 0], [0, d], [0, -d]] as Pt[]) steps.push([dx, dz]);
    for (const [dx, dz] of steps) {
      grp.forEach((q) => { q.x += dx; q.z += dz; });
      const now = checkAll(plan);
      if (now.length < before && !now.some((b) => b.includes(`${i.type}@${i.x.toFixed(2)},${i.z.toFixed(2)}`))) { grp.forEach((q) => { q.x = +q.x.toFixed(3); q.z = +q.z.toFixed(3); }); done = true; break; }
      grp.forEach((q) => { q.x -= dx; q.z -= dz; });
    }
    if (!done) return checkAll(plan);
  }
  return checkAll(plan);
}
