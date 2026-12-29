// Bring a shipped layout up to #2586's look: executive desks in offices with room, 6 ft
// workstations where the aisles hold, 2–4 neutral art pieces on long clear walls, a few
// corner plants. Every addition is checked by the shipped test's own rules.
import { readFileSync, writeFileSync } from "fs";
import { checkAll, corners, overlap, inPoly, type It } from "./lib3";
type Pt = [number, number];
const DEFS = JSON.parse(readFileSync(new URL("./defs.json", import.meta.url), "utf8"));
const id = () => "k" + Math.random().toString(36).slice(2, 10);
const deg = (r: number) => ((Math.round(r * 100) / 100) % 360 + 360) % 360;
const rad = (r: number) => (r * Math.PI) / 180;
const wAx = (r: number): Pt => [Math.cos(rad(r)), -Math.sin(rad(r))];   // local width axis
const dAx = (r: number): Pt => [Math.sin(rad(r)), Math.cos(rad(r))];    // local depth axis (+z)
const dot = (a: Pt, b: Pt) => a[0] * b[0] + a[1] * b[1];
function segDist(p: Pt, a: Pt, b: Pt) { const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz; const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L)) : 0; return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz); }

export function polish(p: any, opts: { art: number; plants: number }) {
  const fl = p.floors[0], items: It[] = p.scenarios[0].items[fl.id], rooms = fl.rooms, shell = rooms.find((r: any) => r.shell);
  const base = checkAll(p).length; if (base) throw new Error("not clean to start: " + checkAll(p).slice(0, 3));
  const ok = () => checkAll(p).length === 0;
  const log: string[] = [];
  // 1. executive desks: swap each office's 1.4 m desk for the 6 ft one, guests 3" off its front
  for (const desk of items.filter((i) => i.type === "desk-fixed-140")) {
    const back: Pt = [-Math.sin(rad(desk.r ?? 0)), -Math.cos(rad(desk.r ?? 0))]; // toward the visitors
    const exec = items.find((i) => i.type === "seat-exec-leather" && Math.hypot(i.x - desk.x, i.z - desk.z) < 1.0)!;
    const guests = items.filter((i) => i.type === "seat-dining" && Math.hypot(i.x - desk.x, i.z - desk.z) < 1.3);
    const save = [desk, ...guests].map((i) => ({ ...i }));
    // desk front edge at face + 1.0 + 0.91: centre moves +0.105 toward the visitors; guests to front + 0.08 + 0.27
    desk.type = "desk-exec-180"; desk.x = +(desk.x + back[0] * 0.105).toFixed(3); desk.z = +(desk.z + back[1] * 0.105).toFixed(3);
    for (const g of guests) { g.x = +(g.x + back[0] * 0.31).toFixed(3); g.z = +(g.z + back[1] * 0.31).toFixed(3); }
    if (!ok()) { [desk, ...guests].forEach((i, k) => Object.assign(i, save[k])); log.push("office kept 1.4 m desk"); } else { log.push("exec desk"); items.splice(items.indexOf(exec), 1); } // the 6 ft desk carries its own chair
    void exec;
  }
  // 2. workstations: stretch each run of 1.4 m desks (back-to-back pairs together) to 1.8, else 1.6
  const ws = items.filter((i) => i.type === "ws-sitstand-140-dual");
  const groups = new Map<string, It[]>();
  for (const i of ws) {
    const r = deg(i.r ?? 0), r180 = r % 180, bk: Pt = [-Math.sin(rad(r)), -Math.cos(rad(r))];
    const spine: Pt = [i.x + bk[0] * 0.65, i.z + bk[1] * 0.65];
    const key = `${r180.toFixed(0)}|${dot(spine, dAx(r180)).toFixed(1)}`;
    (groups.get(key) ?? groups.set(key, []).get(key)!).push(i);
  }
  let stretched = 0;
  for (const g of groups.values()) {
    const r180 = deg(g[0].r ?? 0) % 180, ax = wAx(r180);
    // split into contiguous runs along the row
    const alongs = [...new Set(g.map((i) => +dot([i.x, i.z], ax).toFixed(2)))].sort((a, b) => a - b);
    const runs: number[][] = []; for (const a of alongs) { const last = runs[runs.length - 1]; if (last && a - last[last.length - 1] < 1.45) last.push(a); else runs.push([a]); }
    for (const run of runs) {
      const members = g.filter((i) => { const a = dot([i.x, i.z], ax); return a >= run[0] - 0.05 && a <= run[run.length - 1] + 0.05; });
      const mid = (run[0] + run[run.length - 1]) / 2;
      const save = members.map((i) => ({ ...i }));
      let done = false;
      for (const [t, w] of [["ws-sitstand-180-dual", 1.8], ["ws-sitstand-160-dual", 1.6]] as const) {
        for (const i of members) { const a = dot([i.x, i.z], ax), k = Math.round((a - mid) / 1.4 * 2) / 2; const shift = k * w - (a - mid); i.type = t; i.x = +(i.x + ax[0] * shift).toFixed(3); i.z = +(i.z + ax[1] * shift).toFixed(3); }
        // keep the aisles: no stretched desk within 1.0 m of another workstation or a room door
        const clean = ok() && members.every((m) => !items.some((o) => !members.includes(o) && /^ws-|cube|bench|pod/.test(o.type) && overlap(corners(m, (DEFS[m.type].w) + 1.0, DEFS[m.type].d), corners(o))));
        if (clean) { done = true; stretched += members.length; break; }
        members.forEach((i, k) => Object.assign(i, save[k]));
      }
      void done;
    }
  }
  log.push(`stretched ${stretched} of ${ws.length} desks`);
  // 3. art on the longest clear walls (no window, no door near, nothing tall in front)
  const ARTS = ["art-neutral-pair-36", "art-neutral-48", "art-neutral-framed-48", "art-neutral-36"];
  type Wall = { a: Pt; b: Pt; len: number; n: Pt; room: any };
  const walls: Wall[] = [];
  const meetish = (r: any) => /meeting|kitchen|open|office/.test(r.type) && !r.shell;
  for (const rm of rooms) {
    if (!rm.shell && !meetish(rm)) continue;
    rm.pts.forEach((a: Pt, k: number) => {
      const b: Pt = rm.pts[(k + 1) % rm.pts.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 2.4) return;
      if ((rm.openings ?? []).some((o: any) => o.edge === k && o.type === "window")) return;
      let n: Pt = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len]; const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      const into = (q: Pt) => inPoly(q, rm.pts);
      if (!into([mid[0] + n[0] * 0.3, mid[1] + n[1] * 0.3])) n = [-n[0], -n[1]];
      walls.push({ a, b, len, n, room: rm });
    });
  }
  // walls of walled rooms seen from the open floor too (the core, storage)
  for (const rm of rooms) if (!rm.shell && !meetish(rm)) rm.pts.forEach((a: Pt, k: number) => {
    const b: Pt = rm.pts[(k + 1) % rm.pts.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]); if (len < 3) return;
    let n: Pt = [-(b[1] - a[1]) / len, (b[0] - a[0]) / len]; const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    if (inPoly([mid[0] + n[0] * 0.3, mid[1] + n[1] * 0.3], rm.pts)) n = [-n[0], -n[1]];
    const out: Pt = [mid[0] + n[0] * 0.5, mid[1] + n[1] * 0.5];
    if (!inPoly(out, shell.pts) || rooms.some((o: any) => !o.shell && o !== rm && inPoly(out, o.pts))) return;
    walls.push({ a, b, len, n, room: shell });
  });
  const doors: Pt[] = [];
  for (const rm of rooms) for (const o of rm.openings ?? []) { if (o.type !== "door") continue; const a = rm.pts[o.edge], b = rm.pts[(o.edge + 1) % rm.pts.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); doors.push([a[0] + (b[0] - a[0]) / L * o.t, a[1] + (b[1] - a[1]) / L * o.t]); }
  walls.sort((x, y) => y.len - x.len);
  let placed = 0; const used: Pt[] = [];
  for (const w of walls) {
    if (placed >= opts.art) break;
    const t = ARTS[placed % ARTS.length], aw = DEFS[t].w;
    const ux = (w.b[0] - w.a[0]) / w.len, uz = (w.b[1] - w.a[1]) / w.len;
    for (const f of [0.5, 0.35, 0.65]) {
      const half = w.room.shell ? 0.11 : 0.056;
      const c: Pt = [w.a[0] + ux * w.len * f + w.n[0] * (half + 0.03), w.a[1] + uz * w.len * f + w.n[1] * (half + 0.03)];
      if (doors.some((d) => Math.hypot(d[0] - c[0], d[1] - c[1]) < aw / 2 + 0.9)) continue;
      if (used.some((u) => Math.hypot(u[0] - c[0], u[1] - c[1]) < 6)) continue;
      // nothing tall (desk screens, racks, booths, cubicles, kitchen) within 0.9 m in front
      const front: Pt[] = [[c[0] - ux * aw / 2, c[1] - uz * aw / 2], [c[0] + ux * aw / 2, c[1] + uz * aw / 2], [c[0] + ux * aw / 2 + w.n[0] * 0.9, c[1] + uz * aw / 2 + w.n[1] * 0.9], [c[0] - ux * aw / 2 + w.n[0] * 0.9, c[1] - uz * aw / 2 + w.n[1] * 0.9]];
      if (items.some((i) => DEFS[i.type]?.mount === "floor" && !/rug|seat|chair|armchair|plant/.test(i.type) && overlap(corners(i), front))) continue;
      // art's back to the wall: back (local -z) = -n
      const r = deg((Math.atan2(w.n[0], w.n[1]) * 180) / Math.PI);
      items.push({ id: id(), type: t, x: +c[0].toFixed(3), z: +c[1].toFixed(3), r } as It);
      if (!ok()) { items.pop(); continue; }
      used.push(c); placed++; break;
    }
  }
  log.push(`art ${placed}`);
  // 4. plants in corners of the open floor and the meeting / break rooms
  const have = items.filter((i) => /plant/.test(i.type)).length;
  const want = Math.max(0, opts.plants - have);
  let pl = 0; const PL = ["plant-fiddle", "plant-snake-tall", "plant-fiddle", "plant-monstera"];
  const cand: { c: Pt; rm: any }[] = [];
  for (const rm of rooms) {
    if (!rm.shell && !/meeting|kitchen/.test(rm.type)) continue;
    const P = rm.pts as Pt[];
    P.forEach((v, k) => {
      const a = P[(k - 1 + P.length) % P.length], b = P[(k + 1) % P.length];
      const u1: Pt = [(a[0] - v[0]), (a[1] - v[1])], u2: Pt = [(b[0] - v[0]), (b[1] - v[1])];
      const l1 = Math.hypot(...u1), l2 = Math.hypot(...u2); const bis: Pt = [u1[0] / l1 + u2[0] / l2, u1[1] / l1 + u2[1] / l2]; const bl = Math.hypot(...bis); if (bl < 0.2) return;
      const c: Pt = [v[0] + bis[0] / bl * 0.75, v[1] + bis[1] / bl * 0.75];
      if (!inPoly(c, P)) return; // a reflex corner
      cand.push({ c, rm });
    });
  }
  for (const { c } of cand) {
    if (pl >= want) break;
    if (doors.some((d) => Math.hypot(d[0] - c[0], d[1] - c[1]) < 1.6)) continue;
    if (items.some((i) => /plant/.test(i.type) && Math.hypot(i.x - c[0], i.z - c[1]) < 5)) continue;
    const t = PL[pl % PL.length];
    // stay a metre off any workstation
    const it: It = { type: t, x: +c[0].toFixed(3), z: +c[1].toFixed(3), r: 0 };
    if (items.some((o) => /^ws-|cube|bench|pod|desk-exec|recep/.test(o.type) && overlap(corners(it, DEFS[t].w + 1.0, DEFS[t].d + 1.0), corners(o)))) continue;
    items.push({ id: id(), ...it } as It);
    if (!ok()) { items.pop(); continue; }
    pl++;
  }
  log.push(`plants +${pl} (had ${have})`);
  return log;
}
if (process.argv[2]) {
  const [unit, art, plants] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4])];
  for (const key of ["open", "balanced", "roomy"]) {
    const f = `public/site/testfits/${unit}/${key}.json`, p = JSON.parse(readFileSync(f, "utf8"));
    const log = polish(p, { art, plants });
    console.log(unit, key, log.join(" · "), checkAll(p).length);
    writeFileSync(f, JSON.stringify(p));
  }
}
