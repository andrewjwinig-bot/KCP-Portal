import { check, type Item } from "./lib";
/** Add each optional piece at the first candidate spot that keeps the plan clean. */
export function addWhereFree(plan: any, groups: Item[][][]) {
  const items: Item[] = Object.values(plan.scenarios[0].items)[0] as Item[];
  const placed: string[] = [];
  for (const options of groups) {
    for (const opt of options) {
      const before = check(plan).length;
      items.push(...opt.map((i) => ({ id: "i" + Math.random().toString(36).slice(2, 9), r: 0, ...i })));
      if (check(plan).length === before) { placed.push(opt.map((o) => o.type).join("+")); break; }
      items.splice(items.length - opt.length, opt.length);
    }
  }
  return placed;
}

/** A private office in a rectangular room: the desk faces the door from the far wall. */
export function officeKit(r: { pts: [number, number][]; openings?: { edge: number }[] }, opts: { guests?: number; bookcase?: boolean } = {}): Item[] {
  const xs = r.pts.map((p) => p[0]), zs = r.pts.map((p) => p[1]);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
  const de = r.openings?.[0]?.edge ?? 2;
  const a = r.pts[de], b = r.pts[(de + 1) % r.pts.length];
  // which side is the door on?
  const side = Math.abs(a[1] - b[1]) < 0.01 ? (Math.abs(a[1] - z0) < 0.01 ? "top" : "bottom") : (Math.abs(a[0] - x0) < 0.01 ? "left" : "right");
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, g = opts.guests ?? 2;
  const out: Item[] = [];
  if (side === "bottom" || side === "top") {
    const far = side === "bottom" ? z0 : z1, s = side === "bottom" ? 1 : -1;
    out.push({ type: "desk-fixed-140", x: cx, z: far + s * 1.05, r: side === "bottom" ? 180 : 0 });
    out.push({ type: "seat-exec-leather", x: cx, z: far + s * 0.36, r: side === "bottom" ? 0 : 180 });
    for (let i = 0; i < g; i++) out.push({ type: "seat-dining", x: cx + (i - (g - 1) / 2) * 0.84, z: far + s * 1.95, r: side === "bottom" ? 180 : 0 });
  } else {
    const far = side === "right" ? x0 : x1, s = side === "right" ? 1 : -1;
    out.push({ type: "desk-fixed-140", x: far + s * 1.05, z: cz, r: side === "right" ? 90 : 270 });
    out.push({ type: "seat-exec-leather", x: far + s * 0.36, z: cz, r: side === "right" ? 270 : 90 });
    for (let i = 0; i < g; i++) out.push({ type: "seat-dining", x: far + s * 1.95, z: cz + (i - (g - 1) / 2) * 0.84, r: side === "right" ? 90 : 270 });
  }
  return out;
}
