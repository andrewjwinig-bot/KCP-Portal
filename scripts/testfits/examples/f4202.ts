import { base, m } from "./s4202";
import { fill, write, deskCount, type Item } from "../lib";
import { checkAll } from "../lib3";
import { nudgeBlockers } from "../fixwalls";
const U = "3640-202", N = "Suite 202";
const name = (p: any, key: string, n: string) => { p.id = `p-${U}-${key}`; p.name = `${N} · ${n}`; p.scenarios[0].name = n; p.meta.layout = key; return p; };
const items = (p: any) => Object.values(p.scenarios[0].items)[0] as Item[];
function addWhereFree(plan: any, groups: Item[][][]) {
  const its = items(plan);
  for (const options of groups) for (const opt of options) {
    const add = opt.map((i) => ({ id: "i" + Math.random().toString(36).slice(2, 9), ...i }));
    its.push(...add);
    if (checkAll(plan, (i: any) => add.includes(i)).length === 0) break;
    its.splice(its.length - add.length, add.length);
  }
}
const grid = (type: string, xs: number[], zs: number[], r = 0): Item[][] => xs.flatMap((x) => zs.map((z) => [{ type, x, z, r }]));
const xs = (a: number, b: number, st = 0.3) => Array.from({ length: Math.round((b - a) / st) + 1 }, (_, i) => +(a + i * st).toFixed(2));
const [rx, rz] = m(250, 470);
const rec: Item = { type: "recep-desk-straight-180", x: rx, z: rz, r: 90 };
const team: Record<string, Item[]> = { open: [rec], balanced: [rec], roomy: [rec] };
const spec: [string, string, number, string][] = [["open", "Open Plan", +(process.argv[2] ?? 18), "desks"], ["balanced", "Balanced", +(process.argv[3] ?? 10), "pods"], ["roomy", "Roomy", +(process.argv[4] ?? 4), "cube8"]];
for (const [k, n, ppl, style] of spec) {
  const g = fill(base(team[k]), ppl, style as never, 0); const p = name(g.plan as any, k, n); nudgeBlockers(p);
  addWhereFree(p, [grid("lounge-set-group", xs(m(600,0)[0], m(1100,0)[0]), xs(m(0,400)[1], m(0,900)[1])), grid("plant-fiddle", xs(m(600,0)[0], m(1150,0)[0]), xs(m(0,340)[1], m(0,360)[1]))].filter((_, i) => k !== "open" || i === 1));
  const bad = checkAll(p); console.log(k, deskCount(items(p)), bad.length ? bad.slice(0, 4) : "clear"); write(U, k, p);
}
