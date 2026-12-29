// A TALL WINDOW BESIDE A DOOR IS A SIDELIGHT (owner, 12/16/26: "thats what
// im trying to do make it a sidelight" — then "yes swap it"). Before the
// planner had a Sidelight, the owner placed a Tall window (2.2 m wide) next to
// a study's new door to draw one. A study is served with every such window
// turned into a Sidelight: its default 18" width, snapped flush beside the
// door on the side it was on — what the Door tool's Sidelight does when placed
// (app.js /*KQsidelight*/). A tall window not beside a door is left alone.
// Pure; pinned by sidelights.test.ts.

type Pt = [number, number];
type Opening = { id?: string; edge: number; t: number; type: string; w?: number; [k: string]: unknown };
type Room = { pts: Pt[]; openings?: Opening[]; [k: string]: unknown };
type Plan = { floors?: Array<{ rooms?: Room[]; [k: string]: unknown }>; [k: string]: unknown };

/** The planner's default widths (app.js `as`). */
const DEFAULT_W: Record<string, number> = { door: 0.92, double: 1.8, glassdoor: 0.95, sliding: 1, opening: 1.6, bigwindow: 2.2 };
const SIDELIGHT_W = 0.46;
const JAMB = 0.06;
/** How far a tall window's edge may sit from a door's and still be its sidelight. */
const NEAR = 1.0;

const isDoor = (o: Opening) => o.type !== "window" && o.type !== "bigwindow" && o.type !== "sidelight";
const widthOf = (o: Opening) => (typeof o.w === "number" && o.w > 0 ? o.w : DEFAULT_W[o.type] ?? 0.92);

function frame(room: Room, o: Opening) {
  const n = room.pts.length;
  const a = room.pts[o.edge % n], b = room.pts[(o.edge + 1) % n];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const u: Pt = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  return { p: [a[0] + u[0] * o.t, a[1] + u[1] * o.t] as Pt, u, len };
}

export function withSidelights<P extends Plan>(plan: P): P {
  const floors = plan.floors;
  if (!floors?.length) return plan;
  const rooms = floors[0].rooms ?? [];
  const doors = rooms.flatMap((room) => (room.openings ?? []).filter(isDoor).map((o) => ({ o, ...frame(room, o) })));
  let changed = false;
  const next = rooms.map((room) => {
    const ops = room.openings ?? [];
    if (!ops.some((o) => o.type === "bigwindow")) return room;
    const out = ops.map((o) => {
      if (o.type !== "bigwindow") return o;
      const w = frame(room, o);
      const ww = widthOf(o);
      let best: { s: number; dw: number; gap: number } | null = null;
      for (const d of doors) {
        if (Math.abs(w.u[0] * d.u[1] - w.u[1] * d.u[0]) > 0.05) continue; // not the same wall line
        const dx = d.p[0] - w.p[0], dy = d.p[1] - w.p[1];
        if (Math.abs(dx * -w.u[1] + dy * w.u[0]) > 0.2) continue;
        const s = dx * w.u[0] + dy * w.u[1];
        const dw = widthOf(d.o);
        const gap = Math.abs(s) - (ww / 2 + dw / 2);
        if (gap < NEAR && (!best || gap < best.gap)) best = { s, dw, gap };
      }
      if (!best) return o;
      // Centre the sidelight beside the door, on the side the window was on.
      const t = o.t + best.s - Math.sign(best.s || 1) * (best.dw / 2 + JAMB + SIDELIGHT_W / 2);
      if (t < SIDELIGHT_W / 2 + 0.03 || t > w.len - SIDELIGHT_W / 2 - 0.03) return o;
      changed = true;
      const { w: _drop, ...rest } = o;
      void _drop;
      return { ...rest, type: "sidelight", t: Math.round(t * 1000) / 1000 };
    });
    return { ...room, openings: out };
  });
  return changed ? ({ ...plan, floors: [{ ...floors[0], rooms: next }, ...floors.slice(1)] } as P) : plan;
}
