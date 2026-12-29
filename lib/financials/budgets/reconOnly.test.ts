import { describe, it, expect } from "vitest";
import { landReconOnlyInMay, RECON_COLLECTED_MONTH } from "./reconOnly";

const m = (v: number) => new Array(12).fill(v);
const retail = (recon: any, escrow: any) => ({ kind: "retail", camPrs: 5, insPrs: 0, retPrs: 5, adminFeePct: 15, grossLease: false, capPct: null, excludedLines: 0, reconOcc: null, recon, escrow });

describe("at-recon recoveries land in May", () => {
  const est = (): any => ({
    reconYear: 2025, budgetYear: 2027, ratios: { cam: 1, ins: 1, ret: 1 },
    tenants: [
      // McDonald's at 4500: CAM billed monthly, RET collected only at reconciliation.
      { unitRef: "4500-2851", name: "McDonald's", cam: m(1600), ins: m(0), ret: m(693), method: retail({ cam: 20956, ins: 0, ret: 7074 }, { cam: 26568, ins: 0, ret: 0 }) },
      // JP Morgan: every category billed monthly — untouched.
      { unitRef: "4500-2891", name: "JP Morgan", cam: m(1090), ins: m(42), ret: m(460), method: retail({ cam: 14258, ins: 366, ret: 4785 }, { cam: 18996, ins: 348, ret: 4824 }) },
    ],
    monthly: { cam: m(2690), ins: m(42), ret: m(1153) }, totals: {},
  });
  const rows: any = [
    { unitRef: "4500-2851", billing: { cam: 1550, ins: 0, ret: 0 } },
    { unitRef: "4500-2891", billing: { cam: 1070, ins: 30, ret: 480 } },
  ];
  it("McDonald's RET year is one May amount — the total unchanged", () => {
    const e = landReconOnlyInMay(est(), rows, null);
    const mc = e.tenants[0];
    expect(mc.ret).toEqual(m(0).map((_, i) => (i === RECON_COLLECTED_MONTH ? 693 * 12 : 0)));
    expect(mc.cam).toEqual(m(1600)); // billed monthly, stays monthly
    expect(mc.atRecon).toEqual({ ret: 693 * 12 });
    expect(e.monthly.ret[RECON_COLLECTED_MONTH]).toBe(693 * 12 + 460);
    expect(e.monthly.ret[0]).toBe(460);
    expect(e.monthly.ret.reduce((a: number, b: number) => a + b, 0)).toBe((693 + 460) * 12);
  });
  it("a tenant billed every category monthly is untouched", () => {
    const e = landReconOnlyInMay(est(), rows, null);
    expect(e.tenants[1].ret).toEqual(m(460));
    expect(e.tenants[1].atRecon).toBeUndefined();
  });
  it("a hand-set estimate is a monthly charge, not at recon", () => {
    const x = est(); x.tenants[0].overridden = { ret: true };
    expect(landReconOnlyInMay(x, rows, null).tenants[0].ret).toEqual(m(693));
  });
});

describe("Wawa at 9510 is billed by the QUARTER, not at recon", () => {
  it("its year lands a quarter at a time in Mar / Jun / Sep / Dec, not in May", () => {
    const e: any = {
      reconYear: 2025, budgetYear: 2027, ratios: { cam: 1, ins: 1, ret: 1 },
      tenants: [{ unitRef: "9510-406", name: "Wawa", cam: m(2000), ins: m(0), ret: m(402.5), method: retail({ cam: 24000, ins: 0, ret: 4830 }, { cam: 0, ins: 0, ret: 0 }) }],
      monthly: { cam: m(2000), ins: m(0), ret: m(402.5) }, totals: {},
    };
    const out = landReconOnlyInMay(e, [{ unitRef: "9510-406", billing: { cam: 0, ins: 0, ret: 0 } }] as any, null);
    const w = out.tenants[0];
    expect(w.cam).toEqual(m(0).map((_, i) => ([2, 5, 8, 11].includes(i) ? 6000 : 0)));
    expect(w.ret.reduce((a: number, b: number) => a + b, 0)).toBe(4830);
    expect(w.ret[RECON_COLLECTED_MONTH]).toBe(0);
    expect(w.atRecon).toBeUndefined();
  });
});

describe("a tenant billed by the quarter never takes a monthly estimate", () => {
  it("Wawa at 9510 is settled quarterly whatever the rent roll bills today", async () => {
    const { reconOnlyParts } = await import("./estimatesByTenant");
    const { QUARTERLY_BILLINGS } = await import("@/lib/cam/retail/quarterly");
    const unitRef = Object.values(QUARTERLY_BILLINGS)[0].unitRef;
    const parts = reconOnlyParts({ unitRef, method: { kind: "retail" } as any, overridden: undefined }, { cam: 500, ins: 50, ret: 300 });
    expect(parts.sort()).toEqual(["cam", "ins", "ret"]);
  });
});

describe("a new tenant moving into a reconciled suite (Tropical Smoothie, 2300-1879)", () => {
  it("is billed monthly from its start, not settled at reconciliation", async () => {
    const { reconOnlyParts } = await import("./estimatesByTenant");
    const m = (from: number) => Array.from({ length: 12 }, (_, i) => (i >= from ? 100 : 0));
    const base = { method: { kind: "retail" }, unitRef: "2300-1879", cam: m(7), ins: m(7), ret: m(7) };
    expect(reconOnlyParts({ ...base, assumed: m(7).map((v) => v > 0) } as never, null)).toEqual([]);
    // USPS: here today, renewing — still settled at reconciliation.
    expect(reconOnlyParts({ ...base, cam: m(0), assumed: m(1).map((v) => v > 0) } as never, null)).toHaveLength(3);
    // …and once its year sits on the one May entry, or a renewal from January.
    const may = Array.from({ length: 12 }, (_, i) => (i === 4 ? 3_619 : 0)), none = new Array(12).fill(0);
    expect(reconOnlyParts({ ...base, cam: none, ins: none, ret: may, assumed: m(1).map((v) => v > 0) } as never, null)).toHaveLength(3);
    expect(reconOnlyParts({ ...base, cam: none, ins: none, ret: m(0), assumed: m(0).map((v) => v > 0) } as never, null)).toHaveLength(3);
  });
});
