// RIBBON WINDOWS (owner, 12/2026: "in building 8 the windows are wrap around
// … a clean ribbon around the building"; "buildings 5-8 really"). Buildings
// 5–8 at the Interplex (4050–4080) have continuous bands of glass, so on their
// suites every outside wall that has windows carries them end to end: the
// wall's windows are replaced by panes laid edge to edge (a slim mullion
// between), clear of the corners and of any door on that wall. Applied to the
// shipped plans and to every plan served for those buildings, so a layout
// saved before this still shows the ribbon. Every pane is 5 FT WIDE (owner,
// 12/2026: "nancy told me all windows at the interplex 5678 buildings are 5
// feet wide"): as many as fit in each run, the run's spare length split at
// its two ends. Pure; pinned by generate.test.ts.

type Opening = { id?: string; edge: number; t: number; type: string; w?: number; [k: string]: unknown };
type Room = { pts: [number, number][]; openings?: Opening[]; [k: string]: unknown };
type Plan = { floors?: { rooms?: Room[] }[]; [k: string]: unknown };

export const RIBBON_BUILDINGS = ["4050", "4060", "4070", "4080"];
export const hasRibbonWindows = (unit: string) => RIBBON_BUILDINGS.includes(unit.slice(0, 4));

/** One pane: 5 ft. */
export const PANE = 1.524;
const CORNER = 0.25, MULLION = 0.08, DOOR_GAP = 0.7;

export function ribbonWindows<P extends Plan>(planIn: P): P {
  const plan = JSON.parse(JSON.stringify(planIn)) as P;
  for (const floor of plan.floors ?? []) for (const room of floor.rooms ?? []) {
    const ops = room.openings ?? [];
    const edges = new Set(ops.filter((o) => o.type === "window" || o.type === "bigwindow").map((o) => o.edge));
    if (!edges.size) continue;
    const out = ops.filter((o) => !edges.has(o.edge) || (o.type !== "window" && o.type !== "bigwindow"));
    for (const e of edges) {
      const a = room.pts[e], b = room.pts[(e + 1) % room.pts.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // The runs of wall between the doors on this edge.
      const doors = ops.filter((o) => o.edge === e && o.type !== "window" && o.type !== "bigwindow")
        .map((o) => [o.t - (o.w ?? 1) / 2 - DOOR_GAP, o.t + (o.w ?? 1) / 2 + DOOR_GAP] as const)
        .sort((x, y) => x[0] - y[0]);
      let from = CORNER;
      const runs: [number, number][] = [];
      for (const [d0, d1] of doors) { if (d0 > from) runs.push([from, d0]); from = Math.max(from, d1); }
      if (len - CORNER > from) runs.push([from, len - CORNER]);
      let k = 0;
      for (const [s, f] of runs) {
        const run = f - s;
        const n = Math.floor((run + MULLION) / (PANE + MULLION));
        if (n < 1) continue;
        const lead = (run - (n * PANE + (n - 1) * MULLION)) / 2;
        for (let i = 0; i < n; i++) {
          out.push({ id: `rw${e}-${k++}`, edge: e, t: +(s + lead + PANE / 2 + i * (PANE + MULLION)).toFixed(3), type: "window", w: PANE });
        }
      }
    }
    room.openings = out;
  }
  return plan;
}
