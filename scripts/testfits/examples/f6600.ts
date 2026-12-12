import { base, m, UW } from "./s6600";
import { fill, write, deskCount, type Item } from "../lib";
import { checkAll } from "../lib3";
import { nudgeBlockers } from "../fixwalls";
const U = "4060-600", N = "Suite 600";
const name = (p: any, key: string, n: string) => { p.id = `p-${U}-${key}`; p.name = `${N} · ${n}`; p.scenarios[0].name = n; p.meta.layout = key; return p; };
const items = (p: any) => Object.values(p.scenarios[0].items)[0] as Item[];
function place(plan: any, opts: Item[]) {
  const its = items(plan);
  for (const o of opts) { const it = { id: "i" + Math.random().toString(36).slice(2, 9), ...o } as Item; its.push(it); if (checkAll(plan, (i: any) => i === it).length === 0) return true; its.pop(); }
  return false;
}
// candidates near (u, w), nearest first, in the sheet's points
const near = (type: string, u: number, w: number, r: number, du = 14, dw = 14): Item[] => {
  const o: [number, Item][] = [];
  for (let a = -du; a <= du; a += 4) for (let b = -dw; b <= dw; b += 4) { const [x, y] = UW(u + a, w + b); const [px, pz] = m(x, y); o.push([Math.hypot(a, b), { type, x: px, z: pz, r }]); }
  return o.sort((p, q) => p[0] - q[0]).map(([, i]) => i);
};
const fence = (id: string, pts: [number, number][]) => ({ id, name: "fence", type: "storage", pts: pts.map(([x, y]) => m(x, y)), openings: [] });
const quad = (u0: number, u1: number, w0: number, w1: number) => [UW(u0, w1), UW(u1, w1), UW(u1, w0), UW(u0, w0)];
type Step = [Item[], number];
const L = (t: string, w = 40) => near(t, 1571, w, 45);
const RB = (t: string, u: number) => near(t, u, 1242, 135);
const RA = (t: string, u: number) => near(t, u, 1043, 135);
const plans: Record<string, [string, number, string, Step[]]> = {
  open: ["Open Plan", +(process.argv[2] ?? 70), "desks", [[L("desk-bench-8"), 1], [RB("desk-bench-8", 2445), 1], [RB("desk-bench-8", 2745), 1], [RB("desk-bench-6", 3014), 1], [RA("desk-bench-6", 2590), 1]]],
  balanced: ["Balanced", +(process.argv[3] ?? 55), "mix", [[L("desk-bench-6"), 1], [RB("desk-bench-8", 2445), 1], [RB("desk-bench-8", 2745), 1], [RA("lounge-set-group", 2590), 1]]],
  roomy: ["Roomy", +(process.argv[4] ?? 45), "cube8", [[L("cube-8x8-pair", 0), 1], [L("lounge-set-group", 150), 1], [RB("cube-8x8-pair", 2420), 1], [RB("cube-8x8-pair", 2650), 1], [RB("cube-8x8-pair", 2880), 1], [RA("lounge-set-group", 2590), 1]]],
};
for (const [k, [n, ppl, style, steps]] of Object.entries(plans)) {
  const b0: any = base();
  b0.floors[0].rooms.push(fence("fenceL", quad(1208, 1690, -480, 226) as any), fence("fenceR", quad(2249, 3204, 920, 1365) as any));
  const g = fill(b0, ppl, style as never, 0); const p = name(g.plan as any, k, n);
  p.floors[0].rooms = p.floors[0].rooms.filter((r: any) => !/^fence/.test(r.id));
  nudgeBlockers(p);
  for (const [opts, times] of steps) for (let i = 0; i < times; i++) if (!place(p, opts)) { console.log(k, "no room for", opts[0].type); break; }
  const bad = checkAll(p); console.log(k, deskCount(items(p)), bad.length ? bad.slice(0, 4) : "clear"); write(U, k, p);
}
