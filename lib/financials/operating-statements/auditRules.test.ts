// The 12/9/26 audit of the Flags rules — each a class of wrong flag.
import { describe, it, expect } from "vitest";
import { checkableProperties, YEAR_END_ADJUSTMENT } from "./rentCheckRun";
import { codingChecks } from "./codingChecks";

const snap = (month: string, codes: string[]) => ({ reportTo: `${month}-28`, reportMonth: month, uploadedAt: `${month}-28T00:00:00Z`, properties: codes.map((c) => ({ propertyCode: c, units: [] })) }) as any;

describe("billing check — a roll only judges a month it is close to", () => {
  it("a month before any roll, or two months older, is not judged", () => {
    const snaps = [snap("2026-09", ["4080"]), snap("2026-10", ["4080", "2300"])];
    expect([...checkableProperties(snaps, "2026-03")]).toEqual([]);
    expect(checkableProperties(snaps, "2026-10").has("4080")).toBe(true);
    expect(checkableProperties(snaps, "2026-11").has("2300")).toBe(true); // October's roll judges November
    expect(checkableProperties(snaps, "2026-12").has("2300")).toBe(false);
  });
  it("January needs a roll of that January", () => {
    expect(checkableProperties([snap("2026-12", ["4080"])], "2027-01").size).toBe(0);
  });
  it("year-end recon true-ups are not monthly billing", () => {
    expect(YEAR_END_ADJUSTMENT.test("Year End CAM Adjustment 2025")).toBe(true);
    expect(YEAR_END_ADJUSTMENT.test("YEC")).toBe(true);
    expect(YEAR_END_ADJUSTMENT.test("Base Rent")).toBe(false);
  });
});

describe("paid twice — two bills that say different things are two bills", () => {
  const line = { key: "R::Electric", section: "R", label: "Electric", role: "reimbursable-expense" as const, mask: "6110-*", accounts: ["6110-8502"], ytdActual: 1000 };
  const tx = (date: string, description: string) => ({ month: 3, date, vendor: "PECO", description: `PECO — ${description}`, ref: "CK1234", amount: 500 });
  it("same check, different bills → not flagged", () => {
    const f = codingChecks({ period: 4, lines: [line], cy: { "6110-8502": [tx("2026-03-02", "Jan service"), tx("2026-03-02", "Feb service")] } as any });
    expect(f.filter((x) => x.kind === "duplicate")).toHaveLength(0);
  });
  it("same bill twice → flagged", () => {
    const f = codingChecks({ period: 4, lines: [line], cy: { "6110-8502": [tx("2026-03-02", "Feb service"), tx("2026-03-03", "Feb service")] } as any });
    expect(f.filter((x) => x.kind === "duplicate")).toHaveLength(1);
  });
});
