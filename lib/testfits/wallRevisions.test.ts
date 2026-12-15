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
});
