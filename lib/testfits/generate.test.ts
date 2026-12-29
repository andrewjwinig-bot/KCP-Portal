import { describe, expect, it } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { generateLayout, polyArea, readFloor, rectInPoly, inPoly, type PieceDef } from "./generate";
import { ribbonWindows, hasRibbonWindows, SOLID_WALLS } from "./windows";

// The planner's catalog sizes for the pieces 4080-208's layouts use (read off
// window.__kcp.def), so the packing is checked against the real footprints.
const DEFS: Record<string, PieceDef> = {"cube-8x8":{"w":2.44,"d":2.44,"cat":"desks","mount":"floor","work":1},
  "cube-8x8-pair":{"w":4.88,"d":2.44,"cat":"desks","mount":"floor","work":2},
  "cube-single":{"w":1.85,"d":1.85,"cat":"desks","mount":"floor","work":1},
  "cube-6x6":{"w":1.83,"d":1.83,"cat":"desks","mount":"floor","work":1},
  "cube-6x6-pair":{"w":3.66,"d":1.83,"cat":"desks","mount":"floor","work":2},
  "ws-sitstand-140-dual":{"w":1.4,"d":1.3,"cat":"desks","mount":"floor","work":1},
  "pod-4":{"w":2.8,"d":2.64,"cat":"desks","mount":"floor","work":4},
  "meet-table-8":{"w":3.8,"d":2.5,"cat":"meeting","mount":"floor","work":0},
  "meet-credenza-av":{"w":1.82,"d":0.5,"cat":"meeting","mount":"floor","work":0},
  "plant-snake":{"w":0.45,"d":0.45,"cat":"plants","mount":"floor","work":0},
  "desk-fixed-140":{"w":1.4,"d":0.7,"cat":"desks","mount":"floor","work":0},
  "desk-exec-180":{"w":1.83,"d":0.91,"cat":"desks","mount":"floor","work":1},
  "seat-exec-leather":{"w":0.68,"d":0.68,"cat":"seating","mount":"floor","work":1},
  "seat-dining":{"w":0.5,"d":0.54,"cat":"seating","mount":"floor","work":0},
  "store-bookcase-low":{"w":1.2,"d":0.34,"cat":"storage","mount":"floor","work":0},
  "plant-fiddle":{"w":0.8,"d":0.8,"cat":"plants","mount":"floor","work":0},
  "fridge":{"w":0.76,"d":0.74,"cat":"kitchen","mount":"floor","work":0},
  "kitchen-sink-120":{"w":1.2,"d":0.62,"cat":"kitchen","mount":"floor","work":0},
  "kitchen-base-60":{"w":0.6,"d":0.62,"cat":"kitchen","mount":"floor","work":0},
  "kitchen-microwave":{"w":0.5,"d":0.38,"cat":"kitchen","mount":"surface","work":0},
  "kitchen-cafe-table-4":{"w":1.8,"d":1.8,"cat":"kitchen","mount":"floor","work":0},
  "kitchen-water-cooler":{"w":0.36,"d":0.38,"cat":"kitchen","mount":"floor","work":0},
  "store-rack-industrial":{"w":1.8,"d":0.62,"cat":"storage","mount":"floor","work":0},
  "tech-copier-mfp":{"w":0.64,"d":0.68,"cat":"tech","mount":"floor","work":0},
  "recep-desk-straight-180":{"w":1.8,"d":1.4,"cat":"reception","mount":"floor","work":1},
  "armchair":{"w":0.82,"d":0.8,"cat":"lounge","mount":"floor","work":0},
  "fix-column-square-40":{"w":0.43,"d":0.43,"cat":"fixtures","mount":"floor","work":0},
  "fix-column-square-60":{"w":0.63,"d":0.63,"cat":"fixtures","mount":"floor","work":0},
  "rug-rect-300":{"w":3,"d":2,"cat":"decor","mount":"floor","work":0},
  "sofa-3":{"w":2.22,"d":0.9,"cat":"lounge","mount":"floor","work":0},
  "coffee-table-round":{"w":0.9,"d":0.9,"cat":"lounge","mount":"floor","work":0},
  "lamp-floor-drum":{"w":0.45,"d":0.45,"cat":"lighting","mount":"floor","work":0},
  "meet-round-4":{"w":2.1,"d":2.1,"cat":"meeting","mount":"floor","work":0},
  "whiteboard-mobile":{"w":1.9,"d":0.6,"cat":"meeting","mount":"floor","work":0},
  "phone-booth":{"w":1,"d":1,"cat":"pods","mount":"floor","work":0},
  "plant-monstera":{"w":1.3,"d":1.3,"cat":"plants","mount":"floor","work":0},
  "store-credenza":{"w":1.8,"d":0.45,"cat":"storage","mount":"floor","work":0},
  "ws-fixed-120":{"w":1.2,"d":1.3,"cat":"desks","mount":"floor","work":1},
  "meet-table-6":{"w":3,"d":2.2,"cat":"meeting","mount":"floor","work":0}};
const defOf = (t: string) => DEFS[t] ?? null;
const plan = (k: string) => JSON.parse(readFileSync(join(process.cwd(), "public/site/testfits/4080-208", `${k}.json`), "utf8"));

type Item = { type: string; x: number; z: number; r?: number };
type R = { x0: number; z0: number; x1: number; z1: number };
const rectOf = (it: Item): R => {
  const d = DEFS[it.type];
  const turned = Math.round((((it.r ?? 0) % 180) + 180) % 180) === 90;
  const w = turned ? d.d : d.w, dd = turned ? d.w : d.d;
  return { x0: it.x - w / 2, z0: it.z - dd / 2, x1: it.x + w / 2, z1: it.z + dd / 2 };
};
const overlap = (a: R, b: R) => a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.z0 < b.z1 - 1e-6 && b.z0 < a.z1 - 1e-6;

describe("New Layout", () => {
  for (const [people, style] of [[10, "auto"], [10, "cube8"], [20, "auto"], [26, "auto"], [20, "desks"], [14, "pods"], [12, "cube6"], [18, "mix"]] as const) {
    it(`seats ${people} (${style}) inside the suite, clear of the rooms and of each other`, () => {
      const src = plan("roomy");
      const g = generateLayout(src, defOf, people, style);
      expect(g.short).toBeUndefined();
      expect(g.desks).toBeGreaterThanOrEqual(people);
      const floor = g.plan.floors[0];
      const suite = [...floor.rooms].sort((a, b) => polyArea(b.pts) - polyArea(a.pts))[0];
      const rooms = floor.rooms.filter((r) => r !== suite);
      const before = readFloor(src, defOf);
      const items = g.plan.scenarios[0].items[floor.id] as Item[];
      const fresh = items.slice(before.kept.length);
      // The rooms' furniture and the other pieces stay exactly as they were.
      expect(items.slice(0, before.kept.length)).toEqual(before.kept);
      expect(fresh.length).toBeGreaterThan(0);
      fresh.forEach((it, i) => {
        const r = rectOf(it);
        expect(rectInPoly(r, suite.pts)).toBe(true);
        for (const room of rooms) expect(inPoly([it.x, it.z], room.pts)).toBe(false);
        for (const other of fresh.slice(i + 1)) expect(overlap(r, rectOf(other))).toBe(false);
        for (const k of before.kept) {
          const inside = rooms.some((rm) => inPoly([k.x, k.z], rm.pts));
          if (DEFS[k.type]?.mount === "floor" && !inside) expect(overlap(r, rectOf(k))).toBe(false);
        }
      });
    });
  }

  // Owner, 12/2026: "you know that would never work at all ever" — the old
  // packer turned paired rows to face each other with no aisle, backs on the
  // walkway. Every workstation's open side must face 36"+ of clear floor.
  for (const [people, style] of [[20, "desks"], [12, "cube6"], [10, "cube8"], [26, "auto"], [18, "mix"]] as const) {
    it(`every ${style} workstation for ${people} opens onto a clear aisle`, () => {
      const src = plan("roomy");
      const g = generateLayout(src, defOf, people, style);
      const before = readFloor(src, defOf);
      const items = g.plan.scenarios[0].items[g.plan.floors[0].id] as Item[];
      const fresh = items.slice(before.kept.length);
      const solid = items.filter((it) => DEFS[it.type]?.mount === "floor" && !it.type.startsWith("rug") && !it.type.startsWith("fix-column"));
      for (const it of fresh) {
        if (it.type === "pod-4") continue;
        const r = rectOf(it);
        const t = ((((it.r ?? 0) % 360) + 360) % 360);
        const A = 0.91;
        const front: R = t === 0 ? { x0: r.x0, z0: r.z1, x1: r.x1, z1: r.z1 + A }
          : t === 180 ? { x0: r.x0, z0: r.z0 - A, x1: r.x1, z1: r.z0 }
          : t === 90 ? { x0: r.x1, z0: r.z0, x1: r.x1 + A, z1: r.z1 }
          : { x0: r.x0 - A, z0: r.z0, x1: r.x0, z1: r.z1 };
        for (const o of solid) if (o !== it) expect(overlap(front, rectOf(o)), `${it.type} at ${it.x},${it.z} faces ${o.type}`).toBe(false);
      }
    });
  }

  it("keeps a plant by a wall and clears one in the middle of the floor", () => {
    const src = plan("roomy");
    const fl = src.floors[0];
    const items = src.scenarios[0].items[fl.id] as Item[];
    const plant: PieceDef = { w: 0.8, d: 0.8, cat: "plants", mount: "floor", work: 0 };
    items.push({ type: "plant-fiddle", x: 0.6, z: 20.3 }, { type: "plant-fiddle", x: 4, z: 12.5 });
    const f = readFloor(src, (t) => (t === "plant-fiddle" ? plant : defOf(t)));
    expect(f.kept.some((it) => it.x === 0.6 && it.z === 20.3)).toBe(true);
    expect(f.cleared.some((it) => it.x === 4 && it.z === 12.5)).toBe(true);
  });

  it("Best fit takes the roomiest workstation that reaches the count", () => {
    expect(generateLayout(plan("roomy"), defOf, 10).style).toBe("cube8");
    expect(generateLayout(plan("roomy"), defOf, 26).style).not.toBe("cube8");
  });

  // Owner, 12/2026: "you can also do a mix of like cubicles and desks".
  it("Mixed puts two kinds of workstation on the floor", () => {
    const src = plan("roomy");
    const g = generateLayout(src, defOf, 18, "mix");
    expect(g.short).toBeUndefined();
    expect(g.style).toBe("mix");
    const fresh = (g.plan.scenarios[0].items[g.plan.floors[0].id] as Item[]).slice(readFloor(src, defOf).kept.length);
    expect(new Set(fresh.map((it) => it.type.replace(/-pair$/, ""))).size).toBeGreaterThan(1);
  });

  it("Try Another gives a different arrangement", () => {
    const a = generateLayout(plan("roomy"), defOf, 12, "auto", 0);
    const b = generateLayout(plan("roomy"), defOf, 12, "auto", 1);
    expect(a.options).toBeGreaterThan(1);
    expect(JSON.stringify(a.plan.scenarios)).not.toBe(JSON.stringify(b.plan.scenarios));
  });

  it("says the most it can seat when the count does not fit", () => {
    const g = generateLayout(plan("roomy"), defOf, 60, "cube8");
    expect(g.short).toBeGreaterThan(0);
    expect(g.short).toBeLessThan(60);
  });
});

describe("ribbon windows (Buildings 5–8)", () => {
  it("covers each glass wall end to end and keeps the doors", () => {
    expect(hasRibbonWindows("4080-208")).toBe(true);
    expect(hasRibbonWindows("3610-104")).toBe(false);
    const room = { pts: [[0, 0], [10, 0], [10, 5], [0, 5]] as [number, number][], openings: [
      { edge: 0, t: 2, type: "window" }, { edge: 0, t: 7, type: "window" }, { edge: 2, t: 5, type: "door" },
    ] };
    const out = ribbonWindows({ floors: [{ rooms: [room] }] }).floors![0].rooms![0].openings!;
    const covered = out.filter((o) => o.edge === 0).reduce((s, o) => s + Number((o as { w?: number }).w ?? 0), 0);
    expect(covered).toBeGreaterThan(7.5);
    expect(out.filter((o) => o.edge === 0).every((o) => (o as { w?: number }).w === 1.524)).toBe(true);
    expect(out.some((o) => o.type === "door" && o.edge === 2)).toBe(true);
    expect(out.filter((o) => o.edge === 2 && o.type === "window")).toHaveLength(0);
  });

  it("leaves a tall window (a sidelight someone placed) as it is", () => {
    const room = { pts: [[0, 0], [10, 0], [10, 5], [0, 5]] as [number, number][], openings: [
      { edge: 1, t: 2, type: "door" }, { edge: 1, t: 3.4, type: "bigwindow", w: 0.6 },
    ] };
    const out = ribbonWindows({ floors: [{ rooms: [room] }] }).floors![0].rooms![0].openings!;
    expect(out).toEqual(room.openings);
  });

  it("a wall shared with the suite next door is never glass, whatever a saved plan carries", () => {
    for (const [unit, walls] of Object.entries(SOLID_WALLS)) for (const k of ["open", "balanced", "roomy"]) {
      const shipped = JSON.parse(readFileSync(`public/site/testfits/${unit}/${k}.json`, "utf8"));
      const shell = shipped.floors[0].rooms.find((r: { shell?: boolean }) => r.shell);
      const e = shell.pts.length - 1;
      // As shipped, and with windows drawn back onto every wall of it.
      const glass = shell.pts.map((_: unknown, edge: number) => ({ id: `g${edge}`, edge, t: 1, type: "window", w: 1.524 }));
      const again = ribbonWindows({ floors: [{ rooms: [{ ...shell, openings: glass }] }] }, unit).floors![0].rooms![0];
      for (const room of [shell, again]) for (const o of room.openings.filter((x: { type: string }) => x.type === "window")) {
        const a = room.pts[o.edge], b = room.pts[(o.edge + 1) % (e + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const at = [a[0] + ((b[0] - a[0]) * o.t) / l, a[1] + ((b[1] - a[1]) * o.t) / l];
        for (const [p, q] of walls) {
          const on = (v: number, x: number, y: number) => v > Math.min(x, y) - 0.1 && v < Math.max(x, y) + 0.1;
          expect(on(at[0], p[0], q[0]) && on(at[1], p[1], q[1]), `${unit} ${k} window on its demising wall`).toBe(false);
        }
      }
    }
  });

  it("the shipped 4080-208 plans carry the ribbon", () => {
    for (const k of ["open", "balanced", "roomy"]) {
      const suite = plan(k).floors[0].rooms[0];
      expect(suite.openings.filter((o: { type: string }) => o.type === "window").length).toBeGreaterThan(15);
    }
  });
});
