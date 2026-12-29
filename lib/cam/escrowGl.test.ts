import { describe, it, expect } from "vitest";
import { escrowFromTransactions, compareEscrow, leaseWindow, monthInYear, type EscrowTx, type EscrowCategory } from "./escrowGl";

const tx = (month: number, amount: number, description: string): EscrowTx => ({ month, date: null, description, ref: "", amount });
const categoryOf = (a: string): EscrowCategory | null => (a.startsWith("4910") ? "cam" : a.startsWith("4920") ? "ret" : a.startsWith("4930") ? "ins" : null);
const unitOf = (_a: string, t: EscrowTx) => t.description.match(/\b(9510-\d+)\b/)?.[1] ?? null;

describe("escrowFromTransactions", () => {
  const byAccount = {
    "4910-8502": [
      ...Array.from({ length: 12 }, (_, i) => tx(i + 1, -500, `CAM to 9510-406`)),
      tx(4, -1200, "Year End CAM Adjustment 9510-406"), // last year's true-up
      tx(3, -300, "CAM est — no suite"),
    ],
    "4920-0000": Array.from({ length: 12 }, (_, i) => tx(i + 1, -100, "RET to 9510-406")),
    "4930-0000": [tx(1, -25, "INS to 9510-412"), tx(8, -25, "INS to 9510-412")],
    "4230-0000": [tx(1, -9000, "RNT to 9510-406")], // rent — not escrow
  };
  const windows = { "9510-406": leaseWindow(null, null, 2025), "9510-412": leaseWindow(null, "2025-06-30", 2025) };
  const r = escrowFromTransactions(byAccount, categoryOf, unitOf, windows);

  it("sums the year's estimates by suite and category", () => {
    expect(r.byUnit["9510-406"]).toEqual({ cam: 6000, ins: 0, ret: 1200 });
  });
  it("leaves the year-end true-up out", () => {
    expect(r.trueUps.cam).toBe(1200);
  });
  it("reports a charge naming no suite rather than guessing", () => {
    expect(r.unplaced.amounts.cam).toBe(300);
    expect(r.unplaced.lines).toHaveLength(1);
  });
  it("keeps a charge after the tenant left out of their escrow", () => {
    expect(r.byUnit["9510-412"].ins).toBe(25);
    expect(r.outside["9510-412"].ins).toBe(25);
  });
});

describe("a bill sent straight to the tenant", () => {
  it("is not an estimate they paid — counted apart, never as escrow", () => {
    const by = { "4910-8502": [tx(11, -120, "CAM to 9510-406"), tx(12, -120, "CAM to 9510-406"), tx(12, -85, "SNO to 9510-406")] };
    const r = escrowFromTransactions(by, categoryOf, unitOf, { "9510-406": leaseWindow(null, null, 2026) }, (_u, t) => /^SNO/.test(t.description));
    expect(r.byUnit["9510-406"].cam).toBe(240);
    expect(r.direct).toEqual({ "9510-406": 85 });
  });
});

describe("compareEscrow", () => {
  const gl = escrowFromTransactions(
    { "4910-8502": [tx(1, -6000, "9510-406")], "4930-0000": [tx(1, -300, "9510-406")] },
    categoryOf, unitOf, { "9510-406": leaseWindow(null, null, 2025) },
  );
  it("ties within a dollar", () => {
    const [row] = compareEscrow([{ unitRef: "9510-406", name: "A", keyed: { cam: 6000.4, ins: 300, ret: 0 } }], gl);
    expect(row.ties).toBe(true);
  });
  it("names the difference", () => {
    const [row] = compareEscrow([{ unitRef: "9510-406", name: "A", keyed: { cam: 5500, ins: 300, ret: 0 } }], gl);
    expect(row.ties).toBe(false);
    expect(row.diff.cam).toBe(-500);
  });
  it("folds insurance into op ex for an office tenant", () => {
    const [row] = compareEscrow([{ unitRef: "9510-406", name: "A", keyed: { cam: 6300, ins: 0, ret: 0 } }], gl, { foldInsIntoCam: true });
    expect(row.ties).toBe(true);
    expect(row.gl.cam).toBe(6300);
  });
});

describe("monthInYear", () => {
  it("reads US and ISO dates and clamps to the year", () => {
    expect(monthInYear("3/15/2025", 2025, false)).toBe(3);
    expect(monthInYear("2025-09-30", 2025, true)).toBe(9);
    expect(monthInYear("1/1/2019", 2025, false)).toBe(1);
    expect(monthInYear("2027-01-31", 2025, true)).toBe(12);
  });
});
