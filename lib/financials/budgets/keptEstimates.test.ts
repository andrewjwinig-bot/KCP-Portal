import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("@/lib/storage", () => ({ getJSON: vi.fn(), listJSON: vi.fn(), storeJSON: vi.fn() }));
import { mergeKept, type KeptProperty, type KeptTenant } from "./keptEstimates";
import { liveDrift } from "./keptDrift";

const money = (total: number) => ({ cam: total, ins: 0, ret: 0, total });
const tenant = (unitRef: string, next: number): KeptTenant => ({
  unitRef, tenant: `T ${unitRef}`, sqft: 1000, now: money(500), next: money(next), change: next - 500, changePct: null,
  why: [], overridden: false, charges: [],
});
const prop = (tenants: KeptTenant[], locked?: KeptProperty["locked"]): KeptProperty =>
  ({ code: "1100", name: "Parkwood Commons", year: 2027, at: "2026-12-07T10:00:00Z", tenants, ...(locked ? { locked } : {}) });

describe("estimates follow the budget until locked as imported", () => {
  it("an unlocked property takes the fresh figures", () => {
    const fresh = prop([tenant("1100-34", 700)]);
    expect(mergeKept(prop([tenant("1100-34", 600)]), fresh)).toBe(fresh);
    expect(mergeKept(null, fresh)).toBe(fresh);
  });

  it("a locked property keeps what was imported and records the budget now", () => {
    const lock = { at: "2026-12-08T15:00:00Z", by: "DREW" };
    const kept = mergeKept(prop([tenant("1100-34", 600), tenant("1100-36", 400)], lock),
      { ...prop([tenant("1100-34", 650), tenant("1100-36", 400)]), at: "2026-12-10T09:00:00Z" });
    expect(kept.locked).toEqual(lock);
    expect(kept.tenants.map((t) => t.next.total)).toEqual([600, 400]);
    expect(kept.live?.at).toBe("2026-12-10T09:00:00Z");
    expect(liveDrift(kept, kept.tenants[0])).toBe(650);
    expect(liveDrift(kept, kept.tenants[1])).toBeNull();
  });

  it("no drift is read off an unlocked property", () => {
    const p = { ...prop([tenant("1100-34", 600)]), live: { at: "x", next: { "1100-34|T 1100-34": 900 } } };
    expect(liveDrift(p, p.tenants[0])).toBeNull();
  });
});
