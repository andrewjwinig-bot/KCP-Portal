import { describe, it, expect } from "vitest";
import { codingChecks, findingsForPeriod, type CodingLine } from "./codingChecks";
import type { GlTransaction } from "./glParser";

// A synthetic 2300: last year Sharp Sweeping billed Parking Lot Cleaning every
// month; this year every invoice was coded to Parking Lot Maintenance.
const CLEAN = "6340-8502", MAINT = "6360-8502", LAND = "6380-8502", REPAIRS = "6220-8502";
const line = (label: string, acct: string, extra: Partial<CodingLine> = {}): CodingLine => ({
  key: `Reimbursable Expenses::${label}`, section: "Reimbursable Expenses", label, role: "reimbursable-expense",
  mask: acct, accounts: [acct], budgetMonths: null, ytdActual: 0, ...extra,
});
const tx = (month: number, vendor: string, amount: number, description = "Monthly service", ref = `R${month}`): GlTransaction =>
  ({ month, date: `2026-${String(month).padStart(2, "0")}-15`, vendor, description, ref, amount });

describe("codingChecks — a vendor's usual charge on another line", () => {
  const py = { [CLEAN]: Array.from({ length: 12 }, (_, i) => tx(i + 1, "Sharp Sweeping LLC", 850)) };
  const cy = { [MAINT]: Array.from({ length: 11 }, (_, i) => tx(i + 1, "Sharp Sweeping LLC", 850)) };
  const lines = [
    line("Parking Lot Cleaning", CLEAN, { budgetMonths: new Array(12).fill(875), ytdActual: 0 }),
    line("Parking Lot Maintenance", MAINT, { ytdActual: 850 * 11 }),
  ];
  const all = codingChecks({ period: 11, lines, cy, py });

  it("flags the destination line from the FIRST month — not in November", () => {
    const jan = findingsForPeriod(all, 1).filter((f) => f.kind === "moved");
    expect(jan).toHaveLength(1);
    expect(jan[0].lineKey).toBe("Reimbursable Expenses::Parking Lot Maintenance");
    expect(jan[0].reason).toMatch(/Sharp Sweeping LLC \$850 posted to 6360-8502 Parking Lot Maintenance/);
    expect(jan[0].reason).toMatch(/last year it billed Parking Lot Cleaning every month/);
    // The line it belongs on is empty all year → a known error.
    expect(jan[0].tier).toBe("fix");
  });

  it("names where the empty line's charges went", () => {
    const u = all.find((f) => f.kind === "unposted")!;
    expect(u.lineKey).toBe("Reimbursable Expenses::Parking Lot Cleaning");
    expect(u.tier).toBe("fix");
    expect(u.reason).toMatch(/Nothing posted this year against a monthly budget \(~\$875\/mo/);
    expect(u.reason).toMatch(/Sharp Sweeping LLC \(~\$850\/mo\).*posting to 6360-8502 Parking Lot Maintenance instead \(Jan–Nov\)/);
  });

  it("an extra charge billed alongside the usual one is not a move", () => {
    const cy2 = { [CLEAN]: [tx(3, "Sharp Sweeping LLC", 850)], [MAINT]: [tx(3, "Sharp Sweeping LLC", 900, "Pothole patch", "X1")] };
    const res = codingChecks({ period: 3, lines, cy: cy2, py });
    expect(res.filter((f) => f.kind === "moved")).toHaveLength(0);
  });

  it("a different amount on another line is different work, not a move", () => {
    const cy3 = { [MAINT]: [tx(2, "Sharp Sweeping LLC", 4_200, "Restripe lot", "X2")] };
    expect(codingChecks({ period: 2, lines, cy: cy3, py }).filter((f) => f.kind === "moved")).toHaveLength(0);
  });

  it("a vendor new this year is judged on its own earlier months", () => {
    const cy4 = {
      [LAND]: [1, 2, 3, 4].map((m) => tx(m, "Green Acres", 600)),
      [MAINT]: [tx(5, "Green Acres", 610)],
    };
    const ls = [...lines, line("Landscaping", LAND, { ytdActual: 2400 })];
    const may = findingsForPeriod(codingChecks({ period: 5, lines: ls, cy: cy4, py: null }), 5).filter((f) => f.kind === "moved");
    expect(may).toHaveLength(1);
    expect(may[0].tier).toBe("look"); // Landscaping is not empty — worth a look
    expect(may[0].reason).toMatch(/earlier this year it billed Landscaping/);
  });
});

describe("codingChecks — nothing posted against a recurring budget", () => {
  it("says when last year's vendor posted nowhere this year", () => {
    const py = { [CLEAN]: [1, 2, 3, 4, 5].map((m) => tx(m, "Sharp Sweeping LLC", 850)) };
    const res = codingChecks({ period: 6, lines: [line("Parking Lot Cleaning", CLEAN, { budgetMonths: new Array(12).fill(850) })], cy: {}, py });
    expect(res[0].kind).toBe("unposted");
    expect(res[0].tier).toBe("look");
    expect(res[0].reason).toMatch(/no Sharp Sweeping LLC charges anywhere this year/);
  });
  it("a provision budgeted in a month or two is not recurring", () => {
    const b = new Array(12).fill(0); b[5] = 2500;
    expect(codingChecks({ period: 8, lines: [line("Parking Lot Cleaning", CLEAN, { budgetMonths: b })], cy: {}, py: null })).toHaveLength(0);
  });
  it("taxes / insurance / the fee carry their own not-posted finding", () => {
    expect(codingChecks({ period: 6, lines: [line("Insurance", "6510-8502", { budgetMonths: new Array(12).fill(900) })], cy: {}, py: null })).toHaveLength(0);
  });
});

describe("codingChecks — should this be capitalized?", () => {
  const lines = [line("Building Maintenance", REPAIRS, { ytdActual: 30_000 })];
  it("asks about a big invoice on a repair line", () => {
    const cy = { [REPAIRS]: [tx(7, "Acme Roofing", 21_750, "Replace roof section over 112–116", "INV9")] };
    const res = codingChecks({ period: 7, lines, cy, py: null });
    expect(res).toHaveLength(1);
    expect(res[0].kind).toBe("capitalize");
    expect(res[0].month).toBe(7);
    expect(res[0].reason).toMatch(/^Should this be capitalized\? Acme Roofing \$21,750/);
    expect(res[0].reason).toMatch(/inflates the tenants' CAM/);
  });
  it("$5,000 is enough when it reads like a replacement; a plain repair needs $10,000", () => {
    const cy = { [REPAIRS]: [tx(4, "Cool Air", 6_400, "Install new RTU compressor", "A"), tx(5, "Handy Co", 6_400, "Repair door closers", "B")] };
    const res = codingChecks({ period: 5, lines, cy, py: null });
    expect(res.map((f) => f.month)).toEqual([4]);
  });
  it("a contract that bills that much every month is not a project", () => {
    const cy = { [REPAIRS]: [1, 2, 3, 4].map((m) => tx(m, "Big Janitorial", 12_000, "Monthly service", `J${m}`)) };
    expect(codingChecks({ period: 4, lines, cy, py: null })).toHaveLength(0);
  });
});
