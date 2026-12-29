import { beforeEach, describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
const store = new Map<string, unknown>();
let failReads = false;
vi.mock("@/lib/storage", () => ({
  getJSON: vi.fn(async (p: string, id: string) => { if (failReads) throw new Error("storage 403"); return store.get(`${p}/${id}`) ?? null; }),
  listJSON: vi.fn(async (p: string) => [...store].filter(([k]) => k.startsWith(`${p}/`)).map(([, v]) => v)),
  storeJSON: vi.fn(async (p: string, id: string, v: unknown) => { store.set(`${p}/${id}`, structuredClone(v)); }),
  deleteJSON: vi.fn(async (p: string, id: string) => store.delete(`${p}/${id}`)),
}));
import { ensureLock, getLocks, lockFor, markExported, markSeen, unlock, type KeptProperty, type KeptTenant } from "./keptEstimates";
import { PROPERTY_KEY, type EstimateReview } from "./estimateReview";
import { figuresOf } from "./signedFigures";

const money = (cam: number) => ({ cam, ins: 0, ret: 0, total: cam });
const tenant = (unitRef: string, next: number): KeptTenant => ({
  unitRef, tenant: `T ${unitRef}`, sqft: 1000, now: money(500), next: money(next), change: next - 500, changePct: null, why: [], overridden: false,
  charges: [{ unit: `${unitRef}-CU`, seq: 2, chargeCode: "CAM", chargeDescription: "2027 CAM Estimate", freq: "M", effectiveDate: "2027-01-01", endDate: "", amount: next }] as unknown as KeptTenant["charges"],
});
const review = (fp: string) => ({ tenants: [], tie: { parts: [], fp: "" }, fp }) as unknown as EstimateReview;
const prop = (fp: string, ...tenants: KeptTenant[]): KeptProperty => ({ code: "1100", name: "Parkwood Commons", year: 2027, at: "2026-12-23T14:00:00Z", tenants, review: review(fp) });
const signed = (p: KeptProperty, at = "2026-12-23T14:10:00Z") => ({ [PROPERTY_KEY]: { fp: p.review!.fp!, by: "DREW", at, figures: figuresOf(p.tenants) } });
const save = (p: KeptProperty) => store.set("budget-estimate-props/2027-1100", p);

beforeEach(() => { store.clear(); failReads = false; });

describe("a signed-off property is locked in a document of its own", () => {
  it("a budget rebuild after the lock never moves it", async () => {
    const p = prop("a", tenant("1100-34", 600)); save(p);
    await ensureLock(p, signed(p));
    const later = prop("b", tenant("1100-34", 900)); save(later);
    expect((await ensureLock(later, signed(p)))!.tenants[0].next.total).toBe(600);
    expect((await lockFor(2027, "1100", signed(p)))!.tenants[0].next.total).toBe(600);
  });

  it("a failed read throws — it never re-locks on figures that have moved", async () => {
    const p = prop("a", tenant("1100-34", 600)); save(p);
    await ensureLock(p, signed(p));
    failReads = true;
    await expect(ensureLock(prop("a", tenant("1100-34", 600)), signed(p))).rejects.toThrow("403");
    failReads = false;
    expect((await getLocks(2027))["1100"].tenants[0].next.total).toBe(600);
  });

  it("nothing is locked without a sign-off", async () => {
    const p = prop("a", tenant("1100-34", 600)); save(p);
    expect(await lockFor(2027, "1100", {})).toBeNull();
    expect(await getLocks(2027)).toEqual({});
  });

  it("unlock drops it and keeps a copy", async () => {
    const p = prop("a", tenant("1100-34", 600)); save(p);
    await ensureLock(p, signed(p));
    await unlock(2027, "1100");
    expect(await getLocks(2027)).toEqual({});
    expect([...store.keys()].filter((k) => k.startsWith("budget-estimate-locks-released/"))).toHaveLength(1);
  });

  it("notes the import, then the rent roll that bills it — at the locked figures", async () => {
    const p = prop("a", tenant("1100-34", 600)); save(p);
    await ensureLock(p, signed(p));
    expect((await markExported(2027, "1100", "DREW"))!.exported!.by).toBe("DREW");
    const roll = (cam: number) => () => ({ month: "2027-01", units: [{ unitRef: "1100-34", opexMonth: cam, reTaxMonth: 0 }] });
    expect(await markSeen(2027, await getLocks(2027), roll(500))).toEqual({});
    expect((await markSeen(2027, await getLocks(2027), roll(600)))["1100"].seen).toBe("Jan 2027 rent roll");
    expect((await getLocks(2027))["1100"].exported!.by).toBe("DREW");
  });
});
