import { describe, it, expect } from "vitest";
import { withSidelights } from "./sidelights";

type Op = { id?: string; edge: number; t: number; type: string; w?: number };
const room = (openings: Op[]) => ({
  pts: [[0, 0], [10, 0], [10, 5], [0, 5]] as [number, number][],
  openings,
});

describe("a tall window beside a door is served as a sidelight", () => {
  it("turns it into an 18-inch sidelight flush beside the door, on its side", () => {
    const plan = { floors: [{ rooms: [room([{ id: "d", edge: 0, t: 3, type: "door" }, { id: "tw", edge: 0, t: 4.8, type: "bigwindow" }])] }] };
    const ops = withSidelights(plan).floors[0].rooms[0].openings;
    const sl = ops.find((o) => o.id === "tw")!;
    expect(sl.type).toBe("sidelight");
    expect(sl.w).toBeUndefined();
    expect(sl.t).toBeCloseTo(3 + 0.46 + 0.06 + 0.23, 3);
  });

  it("finds the door on another room's side of the same wall, and the left side too", () => {
    const a = room([{ id: "tw", edge: 0, t: 1.2, type: "bigwindow", w: 1 }]);
    const b = { pts: [[0, 0], [10, 0], [10, -4], [0, -4]] as [number, number][], openings: [{ id: "d", edge: 0, t: 3, type: "door" }] };
    const ops = withSidelights({ floors: [{ rooms: [a, b] }] }).floors[0].rooms[0].openings;
    expect(ops[0].type).toBe("sidelight");
    expect(ops[0].t).toBeCloseTo(3 - 0.75, 3);
  });

  it("leaves a tall window that is not beside a door", () => {
    const plan = { floors: [{ rooms: [room([{ id: "d", edge: 0, t: 1, type: "door" }, { id: "tw", edge: 0, t: 7, type: "bigwindow" }, { id: "w2", edge: 2, t: 1.5, type: "bigwindow" }])] }] };
    expect(withSidelights(plan)).toBe(plan);
  });
});
