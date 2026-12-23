import { describe, it, expect } from "vitest";
import { lastTenantOf, listingForUnit } from "./vacancy";

const roll = (reportTo: string, unit: Record<string, unknown>) => ({
  reportTo, properties: [{ propertyCode: "4080", units: [{ unitRef: "4080-208", ...unit }] }],
});

describe("vacancy leasing", () => {
  it("the last tenant is the newest roll that showed the suite occupied", () => {
    const t = lastTenantOf([
      roll("11/30/2026", { isVacant: true, occupantName: "VACANT" }),
      roll("09/30/2026", { occupantName: "Acme Co", sqft: 4342, baseRent: 7237, leaseFrom: "01/01/2021", leaseTo: "09/30/2026" }),
      roll("08/31/2026", { occupantName: "Acme Co", sqft: 4342, baseRent: 7000 }),
      roll("10/31/2026", { isVacant: true, occupantName: "" }),
    ], "4080-208");
    expect(t).toMatchObject({ name: "Acme Co", lastSeen: "2026-09", leaseTo: "09/30/2026" });
    expect(t!.rentPsf).toBeCloseTo(20, 0);
    expect(lastTenantOf([roll("11/30/2026", { isVacant: true })], "4080-208")).toBeNull();
  });

  it("a roll listing and a designed centre's listing are both found", () => {
    const ls = [{ id: "interplex-4080-208" }, { id: "lafayette-hill-416" }, { id: "interplex-4080-2080" }];
    expect(listingForUnit(ls, "4080-208", null)?.id).toBe("interplex-4080-208");
    expect(listingForUnit(ls, "9510-416", "lafayette-hill")?.id).toBe("lafayette-hill-416");
    expect(listingForUnit(ls, "9510-500", "lafayette-hill")).toBeNull();
  });
});
