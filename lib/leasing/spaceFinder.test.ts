import { describe, expect, it } from "vitest";
import { codeLimit, countRooms, matchCandidates, type Candidate } from "./spaceFinder";

const c = (id: string, kind: Candidate["kind"], sf: number, offices: number | null, building = "Building 8"): Candidate => ({
  id, kind, unit: "4080-" + id, building, name: id, sf, offices, meeting: 1, codeMax: codeLimit(sf), href: "/units/4080-" + id,
});

const all = [
  c("a", "suite", 2400, 4),
  c("b", "suite", 4300, 9),
  c("c", "subdivision", 1600, 4),
  c("d", "suite", 3000, null),
  c("e", "suite", 1200, 2, "Building 5"),
];

describe("Space Finder", () => {
  it("needs at least the offices asked, and drops a suite with no plan", () => {
    const ids = matchCandidates(all, { offices: 4 }).map((x) => x.id);
    expect(ids).toEqual(["c", "a", "b"]);
    expect(ids).not.toContain("d");
  });

  it("fits the people under the code limit, nearest in size first", () => {
    const ids = matchCandidates(all, { people: 12 }).map((x) => x.id);
    // 12 people → 1,800 SF; code limit = SF / 150 rounded up.
    expect(ids).toEqual(["a", "d", "b"]);
    expect(codeLimit(1600)).toBe(11);
  });

  it("filters by SF range, building, and can leave subdivisions out", () => {
    expect(matchCandidates(all, { minSf: 2000, maxSf: 3500 }).map((x) => x.id)).toEqual(["a", "d"]);
    expect(matchCandidates(all, { building: "Building 5" }).map((x) => x.id)).toEqual(["e"]);
    expect(matchCandidates(all, { subdivisions: false }).some((x) => x.kind === "subdivision")).toBe(false);
  });

  it("counts offices and meeting rooms off the walls, never the shell or a drawn suite", () => {
    expect(countRooms([
      { type: "office" }, { type: "office" }, { type: "meeting" }, { type: "open" },
      { type: "office", shell: true }, { type: "office", sub: true }, { type: "office", wallOnly: true },
    ])).toEqual({ offices: 2, meeting: 1 });
  });
});
