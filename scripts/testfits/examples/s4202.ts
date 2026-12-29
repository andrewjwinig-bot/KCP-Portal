// 3640-202 (Four Neshaminy, Suite 202, 3,678 RSF): walls off the architect's sheet, in the disp
// image's pixels (4.2857 px/pt, 5.25 pt/ft — checked on the 12' offices, the 14'-9" conference
// room and the 26'-8" open work area).
import { makePlan, write, polyArea, type Pt, type Item, type Room } from "../lib";
import { officeKit } from "../fixwalls";
import { checkAll } from "../lib3";
const K = 1 / 4.2857 / 5.25 * 0.3048, X0 = 70, Y0 = 115;
export const m = (x: number, y: number): Pt => [+((x - X0) * K).toFixed(3), +((y - Y0) * K).toFixed(3)];
const P = (a: [number, number][]) => a.map(([x, y]) => m(x, y));
export const tl = (px: number) => +(px * K).toFixed(3);
const R = (name: string, type: string, pts: [number, number][], doors: [number, number, number?][]): Room =>
  ({ name, type, pts: P(pts), openings: doors.map(([edge, t, w]) => ({ edge, t: tl(t), type: "door" as const, ...(w ? { w } : {}) })) });
// The corner closet (top right) and the shaft on the left are outside the suite.
const shellPx: [number, number][] = [[100, 115], [1172, 115], [1172, 240], [1450, 240], [1450, 1325], [130, 1325], [130, 1045], [160, 1045], [160, 590], [100, 590]];
const suite: Room = { name: "Suite 202", type: "open", shell: true, pts: P(shellPx), openings: [
  { id: "o-entry", edge: 9, t: tl(590 - 545), type: "door", w: 0.95 },
  ...[1.2, 3.4, 5.6, 7.8, 10, 12.2, 14.4].map((t) => ({ edge: 3, t, type: "window" as const, w: 1.6 })),
  ...[1.4, 3.8, 6.2, 8.6, 11, 13.4, 15.8].map((t) => ({ edge: 4, t, type: "window" as const, w: 1.6 })),
] };
const offs = [
  R("Private Office", "office", [[675, 120], [1170, 120], [1170, 330], [675, 330]], [[2, 1170 - 725]]),
  R("Private Office", "office", [[1172, 245], [1447, 245], [1447, 470], [1172, 470]], [[3, 470 - 427]]),
  R("Private Office", "office", [[1172, 475], [1447, 475], [1447, 980], [1172, 980]], [[3, 980 - 937]]),
  R("Private Office", "office", [[130, 985], [340, 985], [340, 1325], [130, 1325]], [[0, 170]]),
  R("Private Office", "office", [[345, 985], [565, 985], [565, 1325], [345, 1325]], [[0, 175]]),
  R("Private Office", "office", [[575, 985], [800, 985], [800, 1325], [575, 1325]], [[0, 40]]),
];
export const conf = R("Conference", "meeting", [[805, 985], [1447, 985], [1447, 1325], [805, 1325]], [[0, 35]]);
const server = R("Server", "storage", [[105, 120], [320, 120], [320, 330], [105, 330]], [[1, 102]]);
export const brk = { ...R("Break Room", "kitchen", [[325, 120], [675, 120], [675, 330], [325, 330]], []), edges: { 2: { wall: "none" } } } as Room;
const stor = R("Storage", "storage", [[390, 338], [575, 338], [575, 740], [390, 740]], [[2, 575 - 430]]);
const clo = R("Closet", "storage", [[160, 710], [215, 710], [215, 980], [160, 980]], [[1, 135, 0.9]]);
export const rooms: Room[] = [suite, ...offs, conf, server, brk, stor, clo];
const sh = P(shellPx);
export const officeItems = (): Item[] => offs.flatMap((o) => officeKit(o as never, sh) as Item[]);
const [bx0, bz0] = m(325, 120), [bx1] = m(675, 120);
const [cx0, cz0] = m(805, 985), [cx1, cz1] = m(1447, 1325);
export const roomItems = (): Item[] => [
  { type: "kitchen-sink-120", x: bx0 + 1.9, z: bz0 + 0.056 + 0.31, r: 0 },
  { type: "kitchen-base-120", x: bx0 + 3.1, z: bz0 + 0.056 + 0.31, r: 0 },
  { type: "fridge", x: bx1 - 0.056 - 0.4, z: bz0 + 0.056 + 0.39, r: 0 },
  { type: "kitchen-cafe-table-4", x: bx0 + 2.6, z: bz0 + 1.6 },
  { type: "meet-table-8", x: (cx0 + cx1) / 2 - 2.1, z: (cz0 + cz1) / 2, r: 0 },
  { type: "meet-table-8", x: (cx0 + cx1) / 2 + 2.1, z: (cz0 + cz1) / 2, r: 0 },
];
export const base = (extra: Item[] = []) => makePlan("3640-202", "base", "Suite 202 · Base", "Building 4 · Floor 2 · Suite 202", rooms, [...officeItems(), ...roomItems(), ...extra]);
console.error("4202 suite SF", Math.round(polyArea(sh) / 0.0929));
if (process.argv[2] === "check") { const b = base(); console.log(checkAll(b)); write("3640-202", "probe", b); }
