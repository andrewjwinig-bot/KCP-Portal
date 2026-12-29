// Scale the wall art up on the walls that can take it (owner, 12/17/26: "longer scale wall
// art to help fill bigger walls … expensive but neutral"). Each art piece already sits on a
// clear wall; it is swapped for a larger one where its wall line stays clear across the
// wider span: no door (0.3 m off), window or other opening (0.1 m off), no wall meeting it,
// no other art (0.3 m off) and nothing tall within 0.9 m in front (polish.ts's rule). The
// piece may slide along its wall to fit. Run: npx tsx scripts/testfits/artscale.ts <unit…>
import { readFileSync, writeFileSync } from "fs";
import { corners, overlap, type It } from "./lib3";
type Pt = [number, number];
const DEFS = JSON.parse(readFileSync(new URL("./defs.json", import.meta.url), "utf8"));
const rad = (r: number) => (r * Math.PI) / 180;
const UP: Record<string, string[][]> = {
  "art-neutral-pair-36": [["art-panorama-96", "art-triptych-48"], ["art-triptych-48", "art-panorama-96"]],
  "art-neutral-48": [["art-neutral-72", "art-relief-60"], ["art-relief-60", "art-neutral-72"]],
  "art-neutral-framed-48": [["art-neutral-72", "art-relief-60"], ["art-relief-60", "art-neutral-72"]],
  "art-neutral-36": [["art-relief-60", "art-neutral-48"]],
};
export function scaleArt(p: any, seed: number) {
  const fl = p.floors[0], rooms = fl.rooms, items: (It & { id?: string })[] = p.scenarios[0].items[fl.id];
  const edges: { a: Pt; b: Pt; rm: any; k: number }[] = [];
  for (const rm of rooms) rm.pts.forEach((a: Pt, k: number) => edges.push({ a, b: rm.pts[(k + 1) % rm.pts.length], rm, k }));
  const log: string[] = []; let n = 0;
  for (const it of items) {
    const opts = UP[it.type]; if (!opts) continue;
    const u: Pt = [Math.cos(rad(it.r ?? 0)), -Math.sin(rad(it.r ?? 0))];
    // the wall it hangs on: the nearest edge parallel to its width axis
    let best: { a: Pt; L: number; t: number; d: number } | null = null;
    for (const e of edges) {
      const L = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]); if (L < 0.5) continue;
      const ex = (e.b[0] - e.a[0]) / L, ez = (e.b[1] - e.a[1]) / L;
      if (Math.abs(ex * u[1] - ez * u[0]) > 0.02) continue;
      const t = (it.x - e.a[0]) * ex + (it.z - e.a[1]) * ez, d = Math.abs((it.x - e.a[0]) * ez - (it.z - e.a[1]) * ex);
      if (t < 0 || t > L || d > 0.25) continue;
      if (!best || d < best.d) best = { a: e.a, L, t, d };
    }
    if (!best) { log.push(`${it.type}: wall not found`); continue; }
    const o = best.a, ux = u[0], uz = u[1];
    const T = (q: Pt) => (q[0] - o[0]) * ux + (q[1] - o[1]) * uz, D = (q: Pt) => (q[0] - o[0]) * uz - (q[1] - o[1]) * ux;
    const t0 = T([it.x, it.z]);
    // the run of wall: every edge on this line, merged, cut where another wall meets it
    const blocks: [number, number][] = []; let lo = -1e9, hi = 1e9;
    const onLine = edges.filter((e) => Math.abs(D(e.a)) < 0.06 && Math.abs(D(e.b)) < 0.06);
    const spans = onLine.map((e) => [Math.min(T(e.a), T(e.b)), Math.max(T(e.a), T(e.b))]).sort((a, b) => a[0] - b[0]);
    // the continuous run containing t0
    let run: [number, number] | null = null;
    for (const [s, f] of spans) { if (!run) { if (s <= t0 + 1e-6 && f >= t0 - 1e-6) run = [s, f]; continue; } }
    if (!run) { log.push(`${it.type}: off its wall`); continue; }
    for (let grow = true; grow;) { grow = false; for (const [s, f] of spans) if (s <= run[1] + 0.02 && f > run[1]) { run[1] = f; grow = true; } else if (f >= run[0] - 0.02 && s < run[0]) { run[0] = s; grow = true; } }
    lo = run[0] + 0.15; hi = run[1] - 0.15;
    for (const e of edges) for (const q of [e.a, e.b]) if (Math.abs(D(q)) < 0.12 && T(q) > run[0] + 0.05 && T(q) < run[1] - 0.05 && !onLine.includes(e)) blocks.push([T(q) - 0.15, T(q) + 0.15]);
    for (const e of onLine) for (const op of e.rm.openings ?? []) if (op.edge === e.k) {
      const L = Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]), c: Pt = [e.a[0] + (e.b[0] - e.a[0]) / L * op.t, e.a[1] + (e.b[1] - e.a[1]) / L * op.t];
      const m = /door/.test(op.type) ? 0.3 : 0.1, w = op.w ?? (/double/.test(op.type) ? 1.8 : /window/.test(op.type) ? 1.5 : 0.9);
      blocks.push([T(c) - w / 2 - m, T(c) + w / 2 + m]);
    }
    for (const j of items) if (j !== it && /^art-/.test(j.type) && Math.abs(D([j.x, j.z]) - D([it.x, it.z])) < 0.2) { const w = DEFS[j.type]?.w ?? 1; blocks.push([T([j.x, j.z]) - w / 2 - 0.3, T([j.x, j.z]) + w / 2 + 0.3]); }
    const nIn: Pt = [it.x - (o[0] + ux * t0), it.z - (o[1] + uz * t0)]; const nl = Math.hypot(...nIn) || 1; const nv: Pt = [nIn[0] / nl, nIn[1] / nl];
    const choice = opts[(seed + n) % opts.length];
    let done = false;
    for (const t of choice) {
      const w = DEFS[t].w;
      // the free interval containing t0 (or the nearest centre that fits)
      const cands = [t0]; for (let s = 0.05; s <= 1.5; s += 0.05) cands.push(t0 - s, t0 + s);
      for (const tc of cands) {
        const s = tc - w / 2, f = tc + w / 2; if (s < lo || f > hi) continue;
        if (blocks.some(([b0, b1]) => f > b0 && s < b1)) continue;
        const c: Pt = [o[0] + ux * tc + (it.x - (o[0] + ux * t0)), o[1] + uz * tc + (it.z - (o[1] + uz * t0))];
        const front: Pt[] = [[c[0] - ux * w / 2, c[1] - uz * w / 2], [c[0] + ux * w / 2, c[1] + uz * w / 2], [c[0] + ux * w / 2 + nv[0] * 0.9, c[1] + uz * w / 2 + nv[1] * 0.9], [c[0] - ux * w / 2 + nv[0] * 0.9, c[1] - uz * w / 2 + nv[1] * 0.9]];
        if (items.some((i) => i !== it && DEFS[i.type]?.mount === "floor" && !/rug|seat|chair|armchair|plant|column/.test(i.type) && overlap(corners(i), front))) continue;
        log.push(`${it.type} → ${t}${Math.abs(tc - t0) > 0.01 ? ` (moved ${(tc - t0).toFixed(2)} m)` : ""}`);
        it.type = t; it.x = +c[0].toFixed(3); it.z = +c[1].toFixed(3); done = true; n++; break;
      }
      if (done) break;
    }
    if (!done) log.push(`${it.type}: kept`);
  }
  return log;
}
if (process.argv[2]) for (const unit of process.argv.slice(2)) {
  let seed = [...unit].reduce((s, c) => s + c.charCodeAt(0), 0);
  for (const key of ["open", "balanced", "roomy"]) {
    const f = `public/site/testfits/${unit}/${key}.json`; let p; try { p = JSON.parse(readFileSync(f, "utf8")); } catch { continue; }
    console.log(unit, key, scaleArt(p, seed).join(" · "));
    writeFileSync(f, JSON.stringify(p));
  }
}
