// 4060-600 (Six Neshaminy, the whole sixth floor, 18,474 RSF): walls off the architect's sheet, in
// the sheet's points (1/8" = 1'-0", 9 pt/ft). The two wings run at 45°, read in u = x+y / w = x−y
// (UW). The stairs, elevators, restrooms and electric room are rooms inside the floor, never
// furnished; the building corridor and the elevator lobby are open floor (a whole-floor tenant).
import { makePlan, write, polyArea, type Pt, type Item, type Room } from "../lib";
import { officeKit } from "../fixwalls";
import { checkAll } from "../lib3";
const K = 0.3048 / 9, X0 = 260, Y0 = 313;
export const m = (x: number, y: number): Pt => [+((x - X0) * K).toFixed(3), +((y - Y0) * K).toFixed(3)];
export const UW = (u: number, w: number): [number, number] => [(u + w) / 2, (u - w) / 2];
type P2 = [number, number];
function edgeFor(pts: P2[], d: P2) {
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const t = ((d[0] - a[0]) * (b[0] - a[0]) + (d[1] - a[1]) * (b[1] - a[1])) / L;
    const off = Math.abs((d[0] - a[0]) * (b[1] - a[1]) - (d[1] - a[1]) * (b[0] - a[0])) / L;
    if (off < 4 && t > 0 && t < L) return { edge: i, t: +(t * K).toFixed(3) };
  }
  throw new Error("no edge for door at " + d);
}
const room = (name: string, type: string, pts: P2[], doors: (P2 | [P2, number])[] = [], extra: Partial<Room> = {}): Room => {
  let p = pts; const a = p.reduce((s, q, i) => s + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0);
  if (a < 0) p = [...p].reverse();
  return { name, type, pts: p.map(([x, y]) => m(x, y)), openings: doors.map((d) => { const [pt, w] = Array.isArray(d[0]) ? d as [P2, number] : [d as P2, 0]; return { ...edgeFor(p, pt), type: "door" as const, ...(w ? { w } : {}) }; }), ...extra };
};
const quad = (u0: number, u1: number, w0: number, w1: number): P2[] => [UW(u0, w1), UW(u1, w1), UW(u1, w0), UW(u0, w0)];
const kits = new Map<Room, { rect: P2[]; door: P2; offset?: number; noGuests?: boolean }>();
const off = (pts: P2[], door: P2, kit?: { rect?: P2[]; door?: P2; offset?: number; noGuests?: boolean }) => {
  const r = room("Private Office", "office", pts, [door]);
  if (kit) kits.set(r, { rect: kit.rect ?? pts, door: kit.door ?? door, offset: kit.offset, noGuests: kit.noGuests });
  return r;
};
// The floor outline, clockwise from the top of the left wing.
const shellPt: P2[] = [[743, 313], [1024, 313], [1024, 331], [1585, 331], [1585, 313], [1865, 313], [2349, 797], [2349, 1303], [2069, 1303],
  UW(2342, 767), [1059, 787], [544, 1302], [260, 1302], [260, 796]];
const winsOn = (edge: number, step = 2.6, w = 1.6) => { const a = shellPt[edge], b = shellPt[(edge + 1) % shellPt.length]; const L = Math.hypot(b[0] - a[0], b[1] - a[1]) * K; return Array.from({ length: Math.max(0, Math.floor((L - 1.2) / step)) }, (_, i) => ({ edge, t: +(1.3 + i * step).toFixed(2), type: "window" as const, w })); };
const suite: Room = { name: "Suite 600", type: "open", shell: true, pts: shellPt.map(([x, y]) => m(x, y)), openings: [
  { id: "o-entry", ...edgeFor(shellPt, [1348, 787]), type: "door", w: 1.6 },
  ...[0, 2, 4, 5, 6, 7, 8, 10, 11, 12, 13].flatMap((e) => winsOn(e)),
] };
const offs: Room[] = [
  // left wing, upper-left row (exterior u1056, fronts u1202; 608's front u1171)
  off(quad(1056, 1202, 237, 359), UW(1202, 260)),
  off(quad(1056, 1202, 110, 232), UW(1202, 132)),
  off(quad(1056, 1202, -17, 105), UW(1202, 82)),
  off(quad(1056, 1202, -144, -22), UW(1202, -121)),
  off(quad(1056, 1202, -276, -150), UW(1202, -172)),
  off(quad(1056, 1171, -395, -281), UW(1171, -302), { noGuests: true }),
  off([[260, 796], UW(1056, -395), UW(1234, -395), UW(1234, -522), [324, 846], [260, 846]], UW(1213, -395), { rect: quad(1056, 1234, -522, -395) }),
  // left wing, lower-right row (fronts u1688, exterior u1841)
  off(quad(1688, 1841, -335, -157), UW(1688, -313)),
  off(quad(1688, 1841, -463, -341), UW(1688, -441)),
  off(quad(1688, 1841, -590, -468), UW(1688, -491)),
  off(quad(1688, 1841, -717, -595), UW(1688, -695)),
  // corner, bottom left
  off([[260, 1180], [401, 1180], [401, 1302], [260, 1302]], [385, 1180]),
  off([[405, 1205], [482, 1205], UW(1841, -723), [539, 1302], [405, 1302]], [467, 1205], { rect: [[405, 1205], [520, 1205], [520, 1302], [405, 1302]], noGuests: true }),
  // top
  off([[973, 313], [1024, 313], [1024, 331], [1070, 331], [1070, 444], [973, 444]], [1055, 444], { rect: [[973, 313], [1070, 313], [1070, 444], [973, 444]], offset: -0.55 }),
  off([[1078, 331], [1212, 331], [1212, 444], [1078, 444]], [1091, 444]),
  off([[1216, 331], [1304, 331], [1304, 444], [1216, 444]], [1304, 428]),
  off([[1585, 313], [1723, 313], [1723, 448], [1585, 448]], [1707, 448]),
  off([[1729, 313], [1865, 313], UW(2244, 1552), UW(2244, 1361), [1806, 452], [1729, 452]], [1745, 452], { rect: [[1729, 313], [1806, 313], [1806, 452], [1729, 452]] }),
  // right wing, upper-right row (fronts w1361, exterior w1552)
  off(quad(2249, 2435, 1361, 1552), UW(2412, 1361)),
  off(quad(2440, 2594, 1361, 1552), UW(2571, 1361)),
  off(quad(2598, 2752, 1361, 1552), UW(2730, 1361)),
  off(quad(2757, 3005, 1361, 1552), UW(2780, 1361)),
  // right wing, lower-left row (exterior w767, fronts w919; 0627's front w905)
  off([[1594, 700], [1669, 700], [1669, 775], [1594, 775]], [1669, 768], { noGuests: true, offset: 0.25 }),
  off(quad(2470, 2562, 767, 919), UW(2541, 919)),
  off(quad(2568, 2689, 767, 919), UW(2668, 919)),
  off(quad(2695, 2817, 767, 919), UW(2795, 919)),
  off(quad(2822, 2944, 767, 919), UW(2844, 919)),
  off(quad(2949, 3199, 767, 905), UW(2971, 905)),
  // corner, bottom right
  off([UW(3010, 1361), UW(3010, 1552), [2348, 797], [2348, 907], [2207, 907], [2207, 846]], [2207, 892], { rect: [[2207, 846], [2348, 846], [2348, 907], [2207, 907]] }),
  off([[2207, 913], [2348, 913], [2348, 1075], [2207, 1075]], [2207, 928]),
  off([[2207, 1083], [2348, 1083], [2348, 1302], [2207, 1302]], [2207, 1096]),
  off([UW(3204, 919), [2109, 1190], [2203, 1190], [2203, 1302], [2069, 1302], UW(3204, 767)], UW(3226, 919), { rect: [[2109, 1190], [2203, 1190], [2203, 1302], [2109, 1302]], door: [2156, 1190] }),
];
export const conf = room("Conference", "meeting", quad(1288, 1454, 22, 261), [UW(1311, 261), UW(1454, 43)]);
const closet = room("Closet", "storage", quad(1352, 1454, 266, 296), [[UW(1403, 296), 1.2]]);
const server = room("Server", "storage", quad(1288, 1454, -174, 17), [UW(1454, -130)]);
const supA = room("Supply Room", "storage", quad(1272, 1374, -294, -195), [UW(1272, -236)]);
const supB = room("Supply Room", "storage", quad(1379, 1454, -294, -179), [UW(1454, -236)]);
export const brk = room("Break Room", "kitchen", [[260, 846], [324, 846], [356, 878], [395, 839], [442, 839], [520, 918], [418, 1020], [260, 1020]], []);
(brk.openings as any[]).push({ ...edgeFor(brk.pts.map(([x, z]) => [x / K + X0, z / K + Y0]) as P2[], [418.5, 839]), type: "opening", w: +(44 * K).toFixed(3) });
const file = room("File Room", "storage", [[1126, 452], [1323, 452], [1323, 563], [1126, 563]], [[1126, 466], [1323, 466]]);
const coreA = room("Restrooms", "storage", [[875, 646], [920, 600], [1266, 600], [1266, 787], [1017, 787]], [[1080, 600], [1249, 600]]);
const coreB = room("Stairs & Elevators", "storage", [[1427, 601], [1673, 601], [1673, 700], [1590, 700], [1590, 787], [1427, 787]], [[[1427, 660], 1.1], [[1427, 740], 1.1]]);
const stairL = room("Stairs", "storage", [UW(1521, -152), UW(1628, -152), UW(1628, -374), UW(1640, -374), UW(1640, -477), UW(1521, -477)], [UW(1521, -300)]);
const stairR = room("Stairs", "storage", [UW(2760, 980), UW(2982, 980), UW(2982, 968), UW(3083, 968), UW(3083, 1092), UW(2760, 1092)], [UW(2850, 1092)]);
export const rooms: Room[] = [suite, ...offs, conf, closet, server, supA, supB, brk, file, coreA, coreB, stairL, stairR];
const sh = shellPt.map(([x, y]) => m(x, y));
export const officeItems = (): Item[] => offs.flatMap((o) => {
  const k = kits.get(o);
  if (!k) return officeKit(o as never, sh) as Item[];
  const r = room("kit", "office", k.rect, [k.door]);
  const its = officeKit(r as never, sh, k.offset ?? 0) as Item[];
  return k.noGuests ? its.filter((i) => i.type !== "seat-dining") : its;
});
const cxz = (p: P2) => m(p[0], p[1]);
export const roomItems = (): Item[] => {
  const [cx, cz] = cxz(UW(1371, 141)), [b1x, b1z] = cxz([300, 960]), [b2x, b2z] = cxz([360, 960]);
  return [
    { type: "meet-table-8", x: cx, z: cz, r: 45 },
    { type: "kitchen-cafe-table-4", x: b1x, z: b1z },
    { type: "kitchen-cafe-table-4", x: b2x, z: b2z },
    { type: "recep-desk-straight-180", x: m(1348, 0)[0], z: m(0, 690)[1], r: 0 },
  ];
};
export const base = (extra: Item[] = []) => makePlan("4060-600", "base", "Suite 600 · Base", "Building 6 · Floor 6", rooms, [...officeItems(), ...roomItems(), ...extra]);
console.error("6600 suite SF", Math.round(polyArea(sh) / 0.0929));
if (process.argv[2] === "check") { const b = base(); console.log(checkAll(b)); write("4060-600", "probe", b); }
