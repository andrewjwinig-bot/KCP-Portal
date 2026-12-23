import { describe, it, expect } from "vitest";
import { currentUnitRef } from "./unitRenames";

describe("a suite re-addressed after its recon was keyed", () => {
  it("North Inc's 2025 recon row (12349) is read as its rent-roll suite (12347)", () => {
    expect(currentUnitRef("7010-12349")).toBe("7010-12347");
    expect(currentUnitRef(" 7010-12349 ")).toBe("7010-12347");
    expect(currentUnitRef("7010-12347")).toBe("7010-12347");
    expect(currentUnitRef("9510-400")).toBe("9510-400");
  });
});
