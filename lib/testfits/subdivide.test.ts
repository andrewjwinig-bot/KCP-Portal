import { describe, it, expect } from "vitest";
import { fromSpaces, subdivision, withStudyFixtures, nearestStockLayout } from "./subdivide";

// A 20 m × 10 m suite (2,153 usable SF) leased at 2,400 RSF, a corridor door
// on its south wall near each end, glass along the north.
const shell = {
  shell: true, pts: [[0, 0], [20, 0], [20, 10], [0, 10]] as [number, number][],
  openings: [
    { edge: 0, t: 3, type: "door" }, { edge: 0, t: 17, type: "door" },
    { edge: 2, t: 5, type: "window" }, { edge: 2, t: 15, type: "window" },
  ],
};

describe("a subdivide study", () => {
  it("measures each new suite — usable SF and RSF (usable + 10%) — its entries and the balance", () => {
    const west = { name: "Suite A", sub: 1, pts: [[0, 0], [10, 0], [10, 10], [0, 10]] as [number, number][] };
    const east = { name: "Suite B", sub: 1, pts: [[10, 0], [16, 0], [16, 10], [10, 10]] as [number, number][] };
    const s = subdivision([shell, west, east], 2400)!;
    expect(s.pieces.map((p) => [p.name, p.sf, p.rsf, p.entries, p.windows])).toEqual([
      ["Suite A", 1076, 1184, 1, 1],
      ["Suite B", 646, 710, 0, 1],
    ]);
    expect(s.unassigned).toEqual({ sf: 431, rsf: 474 });
    expect(s.suite.rsf).toBe(2400);
  });
  it("a door drawn on the new suite's own wall to the corridor is an entry", () => {
    const east = { name: "Suite B", sub: 1, pts: [[10, 0], [16, 0], [16, 10], [10, 10]] as [number, number][], openings: [{ edge: 0, t: 2, type: "door" }] };
    expect(subdivision([shell, east], 2400)!.pieces[0].entries).toBe(1);
  });
  it("a door between two new suites is not an entry", () => {
    const east = { name: "Suite B", sub: 1, pts: [[10, 0], [16, 0], [16, 10], [10, 10]] as [number, number][], openings: [{ edge: 3, t: 5, type: "door" }] };
    expect(subdivision([shell, east], 2400)!.pieces[0].entries).toBe(0);
  });
});

describe("the planner's spaces", () => {
  it("each space's RSF is its usable SF plus 10%; the suite keeps the rent roll's RSF", () => {
    const s = fromSpaces([{ name: "Space 1", m2: 150, entries: 1, windows: 4 }, { name: "Space 2", m2: 50, entries: 0, windows: 1 }], 2400);
    expect(s.pieces.map((p) => [p.name, p.rsf, p.entries])).toEqual([["Space 1", 1776, 1], ["Space 2", 592, 0]]);
    expect(s.suite).toEqual({ sf: 2153, rsf: 2400 });
  });
  it("carries each space's new rooms with their SF and RSF", () => {
    const d = fromSpaces([
      { name: "Space 1", m2: 300, entries: 1, windows: 4, x: 1, z: 2, rooms: [{ name: "New Room 1", m2: 15, x: 3, z: 4 }] },
      { name: "Space 2", m2: 100, entries: 1, windows: 2, x: 5, z: 6 },
    ], 5000);
    expect(d.pieces[0].x).toBe(1);
    expect(d.pieces[0].rooms).toEqual([{ codeMax: 2, desks: 0, name: "New Room 1", sf: Math.round(15 * 10.7639), rsf: Math.round(15 * 10.7639 * 1.1), x: 3, z: 4 }]);
    expect(d.pieces[1].rooms).toEqual([]);
  });
});

describe("isFixedFixture", () => {
  it("keeps plumbing and columns, drops furniture", async () => {
    const { isFixedFixture } = await import("./subdivide");
    for (const t of ["kitchen-sink-120", "kitchen-base-60", "fridge", "fix-toilet", "fix-urinal", "fix-column-square-40", "kitchen-dishwasher"]) expect(isFixedFixture(t)).toBe(true);
    for (const t of ["kitchen-cafe-table-4", "desk-exec-180", "meet-table-8", "cube-8x8", "sofa-2", undefined]) expect(isFixedFixture(t)).toBe(false);
  });
});

describe("people in each space", () => {
  it("gives each space its code limit and SF per employee", async () => {
    const { fromSpaces, sfPerEmployee, codeMaxFor } = await import("./subdivide");
    const s = fromSpaces([{ name: "Space 1", m2: 200, entries: 1, windows: 2, desks: 8 }, { name: "Space 2", m2: 100, entries: 1, windows: 1 }], 3000);
    expect(s.pieces[0].rsf).toBe(2368);
    expect(s.pieces[0].codeMax).toBe(16); // RSF ÷ 150, rounded up as the suite's own limit is
    expect(s.pieces[0].desks).toBe(8);
    expect(sfPerEmployee(s.pieces[0].rsf, s.pieces[0].desks)).toBe(296);
    expect(s.pieces[1].codeMax).toBe(8);
    expect(sfPerEmployee(1000, 0)).toBeNull();
    expect(codeMaxFor(0)).toBe(0);
  });
});

describe("a study made before it kept the plumbing", () => {
  const shipped = { scenarios: [{ items: { f1: [
    { id: "k", type: "kitchen-sink-120", x: 1, z: 2 },
    { id: "f", type: "fridge", x: 2, z: 2 },
    { id: "c", type: "fix-column-square-40", x: 5, z: 5 },
    { id: "d", type: "desk-exec-180", x: 3, z: 3 },
  ] } }] };
  it("gets the suite's kitchen and restroom fixtures — never its furniture or columns", () => {
    const study = { scenarios: [{ items: { f1: [] as { type: string }[] } }] };
    const out = withStudyFixtures(study, shipped);
    expect(out.scenarios[0].items.f1.map((i) => i.type).sort()).toEqual(["fridge", "kitchen-sink-120"]);
  });
  it("leaves a study that already has any alone", () => {
    const study = { scenarios: [{ items: { f1: [{ type: "kitchen-base-120", x: 9, z: 9 }] } }] };
    expect(withStudyFixtures(study, shipped)).toBe(study);
  });
});

describe("a study's Today is the stock layout nearest its headcount", () => {
  const stock = [{ key: "open", desks: 15 }, { key: "balanced", desks: 11 }, { key: "roomy", desks: 9 }];
  it("picks the nearest", () => {
    expect(nearestStockLayout(stock, 12)?.key).toBe("balanced");
    expect(nearestStockLayout(stock, 14)?.key).toBe("open");
    expect(nearestStockLayout(stock, 3)?.key).toBe("roomy");
  });
  it("a tie goes to the larger, no desks takes the middle", () => {
    expect(nearestStockLayout(stock, 10)?.key).toBe("balanced");
    expect(nearestStockLayout(stock, 0)?.key).toBe("balanced");
    expect(nearestStockLayout([], 5)).toBeNull();
  });
});
