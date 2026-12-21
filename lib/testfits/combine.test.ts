import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join as pathJoin } from "node:path";
import { combinationStudyPlan, combinePartners, mergeIntoStudy, splitStudy, combineWalls, combinedLabel, combinedRsf, findJoin, shellOf, unionOutline, type Plan, type Pt } from "./combine";

const shipped = (unit: string, key = "open"): Plan =>
  JSON.parse(readFileSync(pathJoin(process.cwd(), "public/site/testfits", unit.toLowerCase(), `${key}.json`), "utf8")) as Plan;

const areaOf = (poly: Pt[]) => Math.abs(poly.reduce((s, p, i) => { const q = poly[(i + 1) % poly.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

describe("combining two contiguous suites", () => {
  it("offers the suites on the same floor of the same building", () => {
    expect(combinePartners("4050-305")).toContain("4050-303");
    expect(combinePartners("4050-303")).toContain("4050-305");
    expect(combinePartners("4050-305")).not.toContain("4050-215");
    expect(combinePartners("4050-305")).not.toContain("4050-305");
  });

  it("lays 4050-303 beside 4050-305 along their stepped demising wall", () => {
    const a = shellOf(shipped("4050-305"))!.pts, b = shellOf(shipped("4050-303"))!.pts;
    const j = findJoin(a, b)!;
    expect(j).not.toBeNull();
    expect(j.shared).toBeGreaterThanOrEqual(4);
    // 303 sits west of 305: its east wall at x 16.709 meets 305's west wall at 4.001.
    expect(j.dx).toBeGreaterThan(-12.9);
    expect(j.dx).toBeLessThan(-12.5);
    expect(Math.abs(j.dy)).toBeLessThan(0.15);
  });

  it("finds no join between suites that do not touch", () => {
    const a = shellOf(shipped("4050-305"))!.pts;
    const far = a.map((p) => [p[0] + 100, p[1]] as Pt);
    // Moved apart, the best shift is to lay it back over itself — an overlap, refused.
    expect(findJoin(a, far)).toBeNull();
  });

  it("traces one outline round both, with the area of the two together", () => {
    const res = combineWalls("4050-305", shipped("4050-305"), "4050-303", shipped("4050-303"))!;
    expect(res).not.toBeNull();
    const rooms = res.plan.floors![0].rooms!;
    const shells = rooms.filter((r) => r.shell);
    expect(shells).toHaveLength(1);
    const a = areaOf(shellOf(shipped("4050-305"))!.pts), b = areaOf(shellOf(shipped("4050-303"))!.pts);
    // Within 2% — the snap onto the shared wall moves it by a few centimetres.
    expect(Math.abs(areaOf(shells[0].pts) - (a + b)) / (a + b)).toBeLessThan(0.02);
    // Each suite's own outline stays, as a room holding its doors and windows.
    expect(rooms.find((r) => r.id === "kq-suite-4050-303")?.openings?.length).toBeGreaterThan(0);
    expect(rooms.find((r) => r.id === "kq-suite-4050-305")?.openings?.length).toBeGreaterThan(0);
    // No id appears twice.
    const ids = rooms.map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("starts the study with both suites' kitchens, restrooms and columns, no other furniture", () => {
    const plan = combinationStudyPlan("4050-305", shipped("4050-305"), "4050-303", shipped("4050-303"))!;
    const items = Object.values(plan.scenarios![0].items!).flat();
    expect(items.some((i) => /^col-4050-303-/.test(String(i.id)))).toBe(true);
    expect(items.some((i) => /^col-4050-305-/.test(String(i.id)))).toBe(true);
    expect(items.every((i) => /^(fix-|kitchen-|fridge$|espresso-machine$|decor-mirror-round$)/.test(String(i.type)) || /^col-/.test(String(i.id)))).toBe(true);
    expect(items.some((i) => String(i.type).startsWith("desk"))).toBe(false);
  });

  it("names and sizes the pair off the rent roll's own figures", () => {
    expect(combinedRsf(["4050-305", "4050-303"])).toBe(2877 + 6422);
    expect(combinedLabel(["4050-305", "4050-303"])).toBe("Building 5 · Suites 303 + 305");
  });

  it("refuses a union of outlines not square to the grid", () => {
    expect(unionOutline([[0, 0], [2, 1], [0, 2]], [[2, 0], [4, 0], [4, 2], [2, 2]])).toBeNull();
  });
});

describe("merging the suite next door into an existing study", () => {
  it("keeps everything the study has and lays the neighbour beside it", () => {
    const study = shipped("4050-305") as Plan & { floors: { spaceNames?: unknown[]; gone?: unknown[]; rooms: unknown[] }[] };
    const drawn = { id: "w-new", name: "", type: "storage", wallOnly: 1, pts: [[6, 2], [6, 8]] as Pt[], openings: [] };
    study.floors[0] = { ...study.floors[0], rooms: [...study.floors[0].rooms, drawn], gone: [[1, 1, 2, 1]], spaceNames: [{ x: 10, z: 5, name: "Suite 305" }] };
    const before = study.floors[0].rooms.length;
    const itemsBefore = Object.values(study.scenarios![0].items!).flat().length;
    const merged = mergeIntoStudy("4050-305", study, "4050-303", shipped("4050-303"))!;
    expect(merged).not.toBeNull();
    const f = merged.floors![0] as { rooms: { id?: string }[]; gone?: unknown[]; spaceNames?: { name: string }[] };
    expect(f.rooms.some((r) => r.id === "w-new")).toBe(true);
    expect(f.rooms.some((r) => r.id === "kq-suite-4050-303")).toBe(true);
    expect(f.rooms.length).toBeGreaterThan(before);
    expect(f.gone).toEqual([[1, 1, 2, 1]]);
    expect(f.spaceNames!.map((n) => n.name)).toEqual(["Suite 305", "Suite 303"]);
    // The study's own furniture stays; the neighbour adds only its fixtures.
    expect(Object.values(merged.scenarios![0].items!).flat().length).toBeGreaterThanOrEqual(itemsBefore);
  });

  it("refuses a study that already combines two suites", () => {
    const combo = combinationStudyPlan("4050-305", shipped("4050-305"), "4050-303", shipped("4050-303"))!;
    expect(mergeIntoStudy("4050-305", combo, "4050-303", shipped("4050-303"))).toBeNull();
  });
});

describe("taking a combination study back to one suite", () => {
  it("drops the neighbour and what was drawn on its side, keeps the rest", () => {
    const study = shipped("4050-305") as Plan & { floors: { rooms: { id?: string; pts: Pt[] }[] }[] };
    const merged = mergeIntoStudy("4050-305", study, "4050-303", shipped("4050-303"))! as Plan & { floors: { rooms: { id?: string; pts: Pt[]; shell?: boolean }[]; gone?: number[][] }[] };
    const b = merged.floors[0].rooms.find((r) => r.id === "kq-suite-4050-303")!;
    const a = merged.floors[0].rooms.find((r) => r.id === "kq-suite-4050-305")!;
    const mid = (pts: Pt[]): Pt => [pts.reduce((s, p) => s + p[0], 0) / pts.length, pts.reduce((s, p) => s + p[1], 0) / pts.length];
    const [bx, bz] = mid(b.pts), [ax, az] = mid(a.pts);
    merged.floors[0].rooms.push({ id: "w-b", pts: [[bx - 1, bz], [bx + 1, bz]] }, { id: "w-a", pts: [[ax - 1, az], [ax + 1, az]] });
    const split = splitStudy("4050-305", merged, "4050-303")! as typeof merged;
    const ids = split.floors[0].rooms.map((r) => String(r.id));
    expect(ids).toContain("w-a");
    expect(ids).not.toContain("w-b");
    expect(ids.some((i) => i.startsWith("303-") || i === "kq-union" || i.startsWith("kq-suite-"))).toBe(false);
    const shells = split.floors[0].rooms.filter((r) => r.shell);
    expect(shells).toHaveLength(1);
    expect(shells[0].pts).toEqual(a.pts);
    expect(Object.values(split.scenarios![0].items!).flat().some((i) => String(i.id).startsWith("303-"))).toBe(false);
  });

  it("refuses a plan that is not a combination", () => {
    expect(splitStudy("4050-305", shipped("4050-305"), "4050-303")).toBeNull();
  });
});
