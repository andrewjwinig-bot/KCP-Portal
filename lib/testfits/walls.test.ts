import { describe, it, expect } from "vitest";
import { canEditWalls } from "./walls";

describe("who may change a suite's walls and doors", () => {
  it("Drew and admin only", () => {
    expect(canEditWalls("drew")).toBe(true);
    expect(canEditWalls("admin")).toBe(true);
    for (const u of ["nancy", "harry", "randy", "alison", "greg", "", null, undefined]) expect(canEditWalls(u)).toBe(false);
  });
});
