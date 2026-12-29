import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { withWallRevisions, WALL_REVISIONS, SUITE_ROOMS } from "./rooms";

const shipped = JSON.parse(fs.readFileSync("public/site/testfits/4080-105/open.json", "utf8"));
const OLD = WALL_REVISIONS["4080-105"][0].was.r4o8752;

/** A study as it was saved before 4080-105 was corrected. */
function oldStudy() {
  const p = structuredClone(shipped);
  const fl = p.floors[0];
  fl.rooms = fl.rooms
    .filter((r: { id: string }) => !["w105-n", "w105-s"].includes(r.id))
    .map((r: { id: string }) => (r.id === "r4o8752" ? { ...r, pts: OLD, openings: [{ id: "o5d1x5j", edge: 1, t: 4.224, type: "door" }] } : r));
  for (const sc of p.scenarios) for (const k of Object.keys(sc.items)) sc.items[k] = sc.items[k].filter((i: { id: string }) => !i.id.startsWith("cab105"));
  return p;
}

describe("a study made before a wall was corrected", () => {
  it("takes the corrected wall, the added walls and the cabinets", () => {
    const out = withWallRevisions("4080-105", oldStudy(), "2026-12-14T12:00:00Z", shipped) as typeof shipped;
    const rooms = out.floors[0].rooms;
    const canon = (SUITE_ROOMS["4080-105"] as { id: string; pts: unknown }[]).find((r) => r.id === "r4o8752")!;
    expect(rooms.find((r: { id: string }) => r.id === "r4o8752").pts).toEqual(canon.pts);
    expect(rooms.some((r: { id: string }) => r.id === "w105-n")).toBe(true);
    const items = Object.values(out.scenarios[0].items)[0] as { id: string }[];
    expect(items.filter((i) => i.id.startsWith("cab105"))).toHaveLength(2);
  });
  it("leaves a wall the study redrew, and a study made after the correction", () => {
    const s = oldStudy();
    s.floors[0].rooms.find((r: { id: string }) => r.id === "r4o8752").pts = [[4.5, 0], [9, 0], [9, 4], [4.5, 4]];
    const out = withWallRevisions("4080-105", s, "2026-12-14T12:00:00Z", shipped) as typeof shipped;
    expect(out.floors[0].rooms.find((r: { id: string }) => r.id === "r4o8752").pts).toEqual([[4.5, 0], [9, 0], [9, 4], [4.5, 4]]);
    expect(withWallRevisions("4080-105", oldStudy(), "2026-12-16T00:00:00Z", shipped)).toEqual(oldStudy());
  });
  it("4050-101: the entries become double doors and Reception opens to the Conference room", () => {
    const p = JSON.parse(fs.readFileSync("public/site/testfits/4050-101/open.json", "utf8"));
    const rooms = p.floors[0].rooms;
    const rev = WALL_REVISIONS["4050-101"][2];
    for (const r of rooms) if (rev.was[r.id]) r.pts = structuredClone(rev.was[r.id]);
    const sh = rooms.find((r: { id: string }) => r.id === "r19sv9m");
    for (const o of sh.openings) if (o.id === "o-entry" || o.id === "o5kmrfs") { o.type = "door"; o.w = 0.85; }
    const out = withWallRevisions("4050-101", p, "2026-12-16T21:00:00Z", p) as typeof p;
    const ops = out.floors[0].rooms.find((r: { id: string }) => r.id === "r19sv9m").openings;
    expect(ops.find((o: { id: string }) => o.id === "o-entry")).toMatchObject({ type: "double", w: 1.8 });
    expect(ops.find((o: { id: string }) => o.id === "o5kmrfs")).toMatchObject({ type: "double", w: 1.55 });
    const canon = SUITE_ROOMS["4050-101"] as Array<{ id: string; pts: number[][] }>;
    expect(out.floors[0].rooms.find((r: { id: string }) => r.id === "r1129z3k").pts).toEqual(canon.find((r) => r.id === "r1129z3k")!.pts);
  });
});

describe("4050-119 east wall", () => {
  it("a study made before the fix loses its east-wall windows and keeps the rest", () => {
    const shell = { id: "r1n1udg", pts: (SUITE_ROOMS["4050-119"][0] as { pts: number[][] }).pts, openings: [
      ...[0, 1, 2].map((k) => ({ id: `rw5-${k}`, edge: 5, t: 1 + k, type: "window", w: 1.524 })),
      { id: "rw6-0", edge: 6, t: 1.1, type: "window", w: 1.524 },
      { id: "o-entry", edge: 9, t: 4.775, type: "door", w: 1.45 },
    ] };
    const out = withWallRevisions("4050-119", { floors: [{ rooms: [shell] }] }, "2026-12-10T00:00:00Z") as { floors: { rooms: { openings: { id: string }[] }[] }[] };
    expect(out.floors[0].rooms[0].openings.map((o) => o.id)).toEqual(["rw6-0", "o-entry"]);
  });
});
