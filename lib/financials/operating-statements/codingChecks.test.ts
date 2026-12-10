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
  it("an invoice already reclassed to capital — split in two — is not asked about", () => {
    const cy = { [REPAIRS]: [
      tx(1, "HDL Servicing LLC", 121_000, "Parking lot work", "HDL1"),
      tx(3, "", -60_500, "Reclass to 1430", "JE1"), tx(3, "", -60_500, "Reclass to 1440", "JE2"),
    ] };
    expect(codingChecks({ period: 10, lines, cy, py: null }).filter((f) => f.kind === "capitalize")).toHaveLength(0);
  });
  it("a contract that bills that much every month is not a project", () => {
    const cy = { [REPAIRS]: [1, 2, 3, 4].map((m) => tx(m, "Big Janitorial", 12_000, "Monthly service", `J${m}`)) };
    expect(codingChecks({ period: 4, lines, cy, py: null })).toHaveLength(0);
  });
});

describe("codingChecks — moves between recoverable and not", () => {
  it("says what the move does to the CAM pool", () => {
    const REC = "6220-8502", NON = "6220-8501";
    const lines = [
      line("Building Maintenance", REC, { ytdActual: 5_000 }),
      { ...line("Building Maintenance", NON, { ytdActual: 1_200 }), key: "Non-Reimbursable Expenses::Building Maintenance", section: "Non-Reimbursable Expenses", role: "non-reimbursable-expense" as const },
    ];
    const py = { [REC]: [1, 2, 3, 4, 5, 6].map((m) => tx(m, "Elevator Co", 600)) };
    const cy = { [NON]: [tx(1, "Elevator Co", 600), tx(2, "Elevator Co", 600)] };
    const feb = findingsForPeriod(codingChecks({ period: 2, lines, cy, py }), 2).find((f) => f.kind === "moved")!;
    expect(feb.reason).toMatch(/Building Maintenance \(Non-Reimbursable Expenses\)/);
    expect(feb.reason).toMatch(/keeps \$1,200 to date out of what tenants reimburse/);
    expect(feb.tier).toBe("fix");
  });
});

describe("codingChecks — missing bills, price changes, duplicates", () => {
  const ELEC = "6110-8502", SWEEP = "6340-8502";
  const lines = [line("Electric", ELEC, { ytdActual: 10_000 }), line("Parking Lot Cleaning", SWEEP, { ytdActual: 5_000 })];

  it("a vendor that bills every month and skipped one", () => {
    const py = { [ELEC]: Array.from({ length: 12 }, (_, i) => tx(i + 1, "PECO", 1_800 + i * 10)) };
    const cy = { [ELEC]: [1, 2, 3, 4, 5, 6, 7, 8, 9, 11].map((m) => tx(m, "PECO", 1_850)) };
    const res = codingChecks({ period: 11, lines, cy, py }).filter((f) => f.kind === "missing-bill");
    expect(res).toHaveLength(1);
    expect(res[0].month).toBe(10);
    expect(res[0].reason).toMatch(/^Missing bill\? PECO has billed Electric \(6110-8502\) every month \(~\$1,8\d\d\) — nothing from PECO in Oct\.$/);
  });
  it("a bill caught up the month after is not missing", () => {
    const cy = { [ELEC]: [...[1, 2, 3, 4, 5].map((m) => tx(m, "PECO", 1_850)), tx(7, "PECO", 1_850, "Jun", "a"), tx(7, "PECO", 1_850, "Jul", "b")] };
    expect(codingChecks({ period: 7, lines, cy, py: null }).filter((f) => f.kind === "missing-bill")).toHaveLength(0);
  });
  it("many vendors missing one month = the month isn't posted yet — no flags", () => {
    const cy: Record<string, GlTransaction[]> = {};
    cy[ELEC] = ["A Co", "B Co", "C Co", "D Co"].flatMap((v) => [1, 2, 3, 4].map((m) => tx(m, v, 500)));
    expect(codingChecks({ period: 5, lines, cy, py: null }).filter((f) => f.kind === "missing-bill")).toHaveLength(0);
  });
  it("a flat fee that changed — across the year boundary", () => {
    const py = { [SWEEP]: [9, 10, 11, 12].map((m) => tx(m, "Sharp Sweeping", 850)) };
    const cy = { [SWEEP]: [1, 2].map((m) => tx(m, "Sharp Sweeping", 1_020)) };
    const res = codingChecks({ period: 2, lines, cy, py }).filter((f) => f.kind === "price-change");
    expect(res).toHaveLength(1);
    expect(res[0].month).toBe(1);
    expect(res[0].reason).toMatch(/^Price change: Sharp Sweeping went from \$850 to \$1,020\/mo in Jan \(\+20%, ~\$2,040 a year\)/);
    expect(res[0].reason).toMatch(/flat \$850 for 4 months before \(since Sep last year\)/);
  });
  it("a utility that varies is not a price change", () => {
    const cy = { [ELEC]: [1, 2, 3, 4, 5].map((m) => tx(m, "PECO", 1_500 + m * 97)) };
    expect(codingChecks({ period: 5, lines, cy, py: null }).filter((f) => f.kind === "price-change")).toHaveLength(0);
  });
  it("the same invoice # twice is possibly paid twice; a reversal clears it", () => {
    const cy = { [SWEEP]: [tx(3, "Waste Management", 1_240, "Mar service", "4471"), { ...tx(3, "Waste Management", 1_240, "Mar service", "4471"), date: "2026-03-20" }] };
    const res = codingChecks({ period: 3, lines, cy, py: null }).filter((f) => f.kind === "duplicate");
    expect(res).toHaveLength(1);
    expect(res[0].tier).toBe("fix");
    expect(res[0].reason).toMatch(/^Possibly paid twice: Waste Management \$1,240 on 6340-8502 — Mar 15 and Mar 20, both invoice # 4471/);
    const reversed = { [SWEEP]: [...cy[SWEEP], { ...tx(3, "Waste Management", -1_240, "Reverse", "4471"), date: "2026-03-25" }] };
    expect(codingChecks({ period: 3, lines, cy: reversed, py: null }).filter((f) => f.kind === "duplicate")).toHaveLength(0);
  });
  it("the same amount every month is a schedule, not a repeat", () => {
    const cy = { [SWEEP]: [1, 2, 3].flatMap((m) => [tx(m, "Porter Co", 400, "Wk1", `${m}a`), { ...tx(m, "Porter Co", 400, "Wk2", `${m}b`), date: `2026-0${m}-17` }]) };
    expect(codingChecks({ period: 3, lines, cy, py: null }).filter((f) => f.kind === "duplicate")).toHaveLength(0);
  });
});

describe("codingChecks — a miscode already reclassed is not flagged (2300, owner 12/2026)", () => {
  const py = { [CLEAN]: Array.from({ length: 12 }, (_, i) => tx(i + 1, "Sharp Sweeping LLC", 850)) };
  const lines = [
    line("Parking Lot Cleaning", CLEAN, { budgetMonths: new Array(12).fill(875), ytdActual: 850 * 3 }),
    line("Parking Lot Maintenance", MAINT, { ytdActual: 0 }),
  ];
  const charges = [1, 2, 3].map((m) => tx(m, "Sharp Sweeping LLC", 850));
  it("one reclass entry for the total, in a later month, clears every month", () => {
    const cy = { [MAINT]: [...charges, tx(10, "Journal Entry", -2_550, "Reclass to PL cleaning", "JE10")], [CLEAN]: [tx(10, "Journal Entry", 2_550, "Reclass", "JE10")] };
    expect(codingChecks({ period: 10, lines, cy, py }).filter((f) => f.kind === "moved")).toHaveLength(0);
  });
  it("a credit per charge clears it too", () => {
    const cy = { [MAINT]: [...charges, ...[1, 2, 3].map((m) => tx(9, "Journal Entry", -850, "Reclass", `JE${m}`))] };
    expect(codingChecks({ period: 10, lines, cy, py }).filter((f) => f.kind === "moved")).toHaveLength(0);
  });
  it("an unrelated credit does not", () => {
    const cy = { [MAINT]: [...charges, tx(8, "JW Electrical", -8_835, "Reimb for damage repair", "C1")] };
    expect(codingChecks({ period: 10, lines, cy, py }).filter((f) => f.kind === "moved")).toHaveLength(3);
  });
});
