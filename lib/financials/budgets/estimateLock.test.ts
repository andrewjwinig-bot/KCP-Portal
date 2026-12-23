import { describe, it, expect, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { addedSince, billedAtLock, driftOf, estimatesYear, layLock, lockTenants, lockTotals, newLock, withLock } from "./estimateLock";
import { PROPERTY_KEY, type EstimateReview } from "./estimateReview";
import { figuresOf } from "./signedFigures";
import { masterRows } from "./masterChargeImport";
import type { EstimateRow } from "./estimatesByTenant";
import type { KeptProperty, KeptTenant } from "./keptEstimates";

const money = (cam: number, ret = 0) => ({ cam, ins: 0, ret, total: cam + ret });
const kept = (unitRef: string, tenant: string, next: number, now = 500): KeptTenant => ({
  unitRef, tenant, sqft: 1000, now: money(now), next: money(next), change: next - now, changePct: null, why: ["locked why"], overridden: false,
  charges: [{ unit: `${unitRef}-CU`, seq: 2, chargeCode: "CAM", chargeDescription: "x", freq: "M", effectiveDate: "2027-01-01", endDate: "", amount: next }] as unknown as KeptTenant["charges"],
});
const prop = (tenants: KeptTenant[], fp = "now", exported?: KeptProperty["exported"]): KeptProperty =>
  ({ code: "4060", name: "Building 6", year: 2027, at: "2026-12-24T10:00:00Z", tenants, review: { tenants: [], tie: { parts: [], fp: "" }, fp } as unknown as EstimateReview, ...(exported ? { exported } : {}) });
const sign = (tenants: KeptTenant[], at: string, fp = "then") => ({ fp, by: "DREW", at, figures: figuresOf(tenants) });
const row = (unitRef: string, tenant: string, next: number): EstimateRow => ({
  unitRef, tenant, sqft: 1000, status: "contracted", now: money(500), recon: money(400), next: money(next), change: next - 500, changePct: null,
  why: [{ part: "cam", now: 500, recon: 400, next, catchUp: null, budgetChange: null, poolPct: null, overridden: false }], reason: "", jump: null, assumed: false, overridden: false,
});

describe("what a sign-off locks", () => {
  const was = [kept("4060-401", "Senior Care", 1110)];
  it("the Skyline import downloaded since — to the dollar, whatever the budget does after", () => {
    const p = prop([kept("4060-401", "Senior Care", 1400)], "now", { at: "2026-12-23T14:29:57Z", by: "DREW", tenants: was });
    expect(lockTenants(p, sign(was, "2026-12-23T14:29:37Z"))).toBe(was);
    expect(newLock(p, { [PROPERTY_KEY]: sign(was, "2026-12-23T14:29:37Z") })).toMatchObject({ by: "DREW", exported: { at: "2026-12-23T14:29:57Z" } });
  });
  it("an import from BEFORE the sign-off is not what was signed — the figures now are", () => {
    const now = [kept("4060-401", "Senior Care", 1150)];
    const p = prop(now, "now", { at: "2026-12-20T09:00:00Z", by: "DREW", tenants: was });
    expect(lockTenants(p, sign(now, "2026-12-23T14:29:37Z", "now"))).toBe(now);
  });
  it("nothing, once a tenant has moved from what was signed, or with no sign-off", () => {
    expect(lockTenants(prop([kept("4060-401", "Senior Care", 1400)]), sign(was, "2026-12-23T14:29:37Z"))).toBeNull();
    expect(lockTenants(prop(was), null)).toBeNull();
  });
});

describe("the pages read the lock, with the budget beside it", () => {
  const lock = { code: "4060", year: 2027, by: "DREW", at: "2026-12-23T14:29:37Z", tenants: [kept("4060-401", "Senior Care", 1110), kept("4060-207", "Gone LLC", 125)] };
  const live = prop([kept("4060-401", "Senior Care", 1200), kept("4060-300", "New Co", 300)]);
  it("the master import carries the locked charges only", () => {
    expect(masterRows([withLock(live, lock)]).map((r) => [r.unit, r.amount])).toEqual([["4060-401-CU", 1110], ["4060-207-CU", 125]]);
  });
  it("says what the budget has done since: moved, left, added", () => {
    const p = withLock(live, lock);
    expect(p.tenants.map((t) => driftOf(t, p.live!.tenants))).toEqual([1200, 0]);
    expect(addedSince(p.tenants, p.live!.tenants).map((a) => a.tenant)).toEqual(["New Co"]);
    expect(driftOf(lock.tenants[0], [{ unitRef: "4060-401", tenant: "Senior Care", total: 1110 }])).toBeNull();
  });
  it("the budget card's rows take the locked figure, reason and rows; no lock leaves them alone", () => {
    const rows = [row("4060-401", "Senior Care", 1200), row("4060-300", "New Co", 300)];
    const out = layLock(rows, lock);
    expect(out.map((e) => [e.tenant, e.next.total, e.drift ?? null, !!e.added])).toEqual([["Senior Care", 1110, 1200, false], ["Gone LLC", 125, 0, false], ["New Co", 300, null, true]]);
    expect(out[0].why[0].next).toBe(1110);
    expect(out[0].lockedWhy).toEqual(["locked why"]);
    expect(layLock(rows, null)).toBe(rows);
  });
  it("adds up for the roll-up", () => {
    expect(lockTotals(lock)).toEqual({ tenants: 2, now: 1000, next: 1235, jumps: 1 });
  });
});

describe("a tenant locked before it was known to start later in the year (Tropical Smoothie, 2300-1879)", () => {
  const zero = money(0);
  const lock = { code: "2300", year: 2027, by: "DREW", at: "2026-12-22T02:43:00Z", tenants: [kept("2300-1", "Acme", 600), kept("2300-1879", "Tropical Smoothie Cafe", 780, 0)] };
  const late: EstimateRow = { ...row("2300-1879", "Tropical Smoothie Cafe", 780), now: zero, assumed: true, starts: 7 };
  const notIn = { notIn: ["2300-1879"], notInNames: ["Tropical Smoothie Cafe"] };
  const live = prop([kept("2300-1", "Acme", 600)]);
  const p = { ...live, review: { ...live.review!, ...notIn } };

  it("comes off the page and the import; the lock and the sign-off stay", () => {
    const before = structuredClone(lock);
    const shown = withLock(p, lock);
    expect(masterRows([shown]).map((r) => r.unit)).toEqual(["2300-1-CU"]);
    expect(shown.locked).toMatchObject({ by: "DREW" });
    expect(addedSince(shown.tenants, shown.live!.tenants)).toEqual([]);
    expect(lock).toEqual(before);
  });
  it("comes off the budget's card, its import and the roll-up", () => {
    const rows = [row("2300-1", "Acme", 600), late];
    const out = layLock(rows, lock);
    expect(out.map((e) => [e.tenant, e.drift ?? null])).toEqual([["Acme", null], ["Tropical Smoothie Cafe", null]]);
    expect(out[1].starts).toBe(7);
    expect(lockTotals(lock, rows)).toMatchObject({ tenants: 1, next: 600 });
    expect(billedAtLock(lock.tenants, notIn).flatMap((t) => t.charges)).toHaveLength(1);
  });
  it("a DIFFERENT locked tenant in that suite is kept: the import still bills them", () => {
    const other = { ...lock, tenants: [kept("2300-1879", "Old Bagel Shop", 500)] };
    expect(withLock(p, other).tenants.map((t) => t.tenant)).toEqual(["Old Bagel Shop"]);
  });
});

it("stays on the year being imported through January's rent roll", () => {
  expect(estimatesYear(new Date(2026, 11, 23))).toBe(2027);
  expect(estimatesYear(new Date(2027, 0, 1))).toBe(2027);
  expect(estimatesYear(new Date(2027, 5, 30))).toBe(2027);
  expect(estimatesYear(new Date(2027, 6, 1))).toBe(2028);
});
