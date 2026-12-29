import { describe, expect, it } from "vitest";
import { portalEntityName, withPortalEntityName } from "./entityName";
import { PROPERTY_DEFS } from "@/lib/properties/data";

describe("a request reads the portal's own entity name", () => {
  it("replaces a typed name with the property's", () => {
    const p = PROPERTY_DEFS.find((d) => d.id === "4900")!;
    const r = withPortalEntityName({ entity: "4900", entityName: "OFFICE WORKS PARTNERSHIP" } as never);
    expect((r as { entityName: string }).entityName).toBe(p.name);
  });
  it("knows 2000, and leaves an unknown code as typed", () => {
    expect(portalEntityName("2000")).toBe("LIK Clearing");
    expect(portalEntityName("ZZZZ")).toBeNull();
    expect((withPortalEntityName({ entity: "ZZZZ", entityName: "Kept" } as never) as { entityName: string }).entityName).toBe("Kept");
  });
});
