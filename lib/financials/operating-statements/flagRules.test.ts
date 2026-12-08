import { describe, it, expect } from "vitest";
import { seasonalTrendFlags, meetsFlagFloor, flagFloorFor, postsRegularly, nothingPosted, FLAG_MIN_DOLLARS, LOOSE_FLAG_MIN_DOLLARS, marksPeriodUnposted, marksYtdUnposted, isDiscretionaryLine, isGroundsLine, isCapitalLine } from "./flagRules";

const line = (label: string, mask = "6500-*") => ({ label, mask });
const MOVED = ["amount differs sharply from recent months"];

describe("the variance floor on a '?'", () => {
  // 9510's July statement, which is what prompted the floor. Three lines
  // carried a "?" for having moved, while sitting on budget; the one line that
  // mattered carried the same mark and no more weight.
  const july9510 = [
    { name: "Maintenance Salaries", actual: 577, budget: 615 },
    { name: "Building Maintenance", actual: 422, budget: 500 },
    { name: "Landscaping", actual: 212, budget: 515 },
  ];

  it.each(july9510)("drops the '?' on $name ($actual vs $budget)", ({ name, actual, budget }) => {
    expect(seasonalTrendFlags("reimbursable-expense", line(name), 7, actual, MOVED, actual - budget)).toEqual([]);
  });

  it("keeps the '?' on the line that actually matters", () => {
    // Parking Lot Maintenance: 28,350 against a 592 budget.
    expect(seasonalTrendFlags("reimbursable-expense", line("Landscaping"), 7, 28_350, MOVED, 28_350 - 592))
      .toEqual(MOVED);
  });

  it("treats the floor as inclusive, and reads the variance either way round", () => {
    expect(seasonalTrendFlags("reimbursable-expense", line("X"), 7, 1000, MOVED, FLAG_MIN_DOLLARS)).toEqual(MOVED);
    expect(seasonalTrendFlags("reimbursable-expense", line("X"), 7, 1000, MOVED, -FLAG_MIN_DOLLARS)).toEqual(MOVED);
    expect(seasonalTrendFlags("reimbursable-expense", line("X"), 7, 1000, MOVED, FLAG_MIN_DOLLARS - 1)).toEqual([]);
    // Favourable is still a variance — a line $4,000 UNDER budget is worth a look.
    expect(seasonalTrendFlags("reimbursable-expense", line("X"), 7, 1000, MOVED, -4000)).toEqual(MOVED);
  });
});

describe("meetsFlagFloor", () => {
  it("lets an UNBUDGETED line through", () => {
    // There is no variance to measure, so the trend checks' own $500 floor is
    // the gate. Suppressing here instead would mean an unbudgeted line could
    // never be flagged at all — the opposite of what the floor is for.
    expect(meetsFlagFloor(null)).toBe(true);
    expect(meetsFlagFloor(undefined)).toBe(true);
    expect(meetsFlagFloor(NaN)).toBe(true);
  });

  it("measures the variance in dollars, not percent", () => {
    // 577 vs 615 is -6.2% and $38. The percentage is not the question.
    expect(meetsFlagFloor(-38)).toBe(false);
    expect(meetsFlagFloor(27_758)).toBe(true);
  });
});

describe("the seasonal rules still apply", () => {
  it("never flags capital, whatever the variance", () => {
    expect(seasonalTrendFlags("capital", line("Roof"), 7, 90_000, MOVED, 90_000)).toEqual([]);
  });

  it("ignores an off-season snow charge too small to chase", () => {
    // The rule is about mis-coding, but the floor is the floor: nobody opens
    // the GL over $200 of July snow.
    expect(seasonalTrendFlags("reimbursable-expense", line("Snow Removal", "6370-0000"), 7, 200, [], null)).toEqual([]);
  });

  it("still flags an off-season snow charge worth chasing", () => {
    expect(seasonalTrendFlags("reimbursable-expense", line("Snow Removal", "6370-0000"), 7, 5_000, [], null))
      .toEqual(["snow charge posted outside the Nov–Mar season — verify the GL coding"]);
  });

  it("expects a $0 RET month rather than flagging it", () => {
    expect(seasonalTrendFlags("reimbursable-expense", line("Real Estate Taxes", "6410-0000"), 7, 0, MOVED, null)).toEqual([]);
  });
});

describe("the floor is ONE number across the feature", () => {
  it("is what auto-explain uses too", async () => {
    // The "?" and the note must agree on what is too small to chase. Auto-explain
    // used to run on the RAW trend signal, so it would spend a note explaining a
    // line the statement had already decided not to mark.
    const src = await import("node:fs").then((fs) =>
      fs.readFileSync("app/api/financials/operating-statements/analyze/route.ts", "utf8"));
    expect(src).toContain("FLAG_MIN_DOLLARS");
    expect(src).toContain("seasonalTrendFlags(");
    // …and it passes the line's variance in, or the floor would never bite.
    expect(src).toMatch(/l\.periodVariance,/);
  });
});

describe("where the ⚠ 'not posted' mark belongs", () => {
  const ytd = { scope: "ytd" as const };
  const debt = { scope: "period" as const };

  it("does NOT mark a month that budgeted nothing", () => {
    // Parking Lot Maintenance, July: ⚠ | 0. Nothing was expected that month,
    // nothing was posted, and the row carried a warning. The finding is about
    // the YEAR ($2,500 budgeted YTD), not about July.
    expect(marksPeriodUnposted(ytd, 0, 0)).toBe(false);
    expect(marksPeriodUnposted(ytd, 0, null)).toBe(false);
  });

  it("DOES mark a month that budgeted something and posted nothing", () => {
    expect(marksPeriodUnposted(ytd, 0, 1_391)).toBe(true);
  });

  it("marks the month for a DEBT signal regardless — that is about this month", () => {
    // The Debt Tracker schedules P&I for this month specifically.
    expect(marksPeriodUnposted(debt, 0, 0)).toBe(true);
  });

  it("never marks a month that actually posted something", () => {
    expect(marksPeriodUnposted(ytd, 1_155, 479)).toBe(false);
    expect(marksPeriodUnposted(debt, 4_200, 4_200)).toBe(false);
  });

  it("marks YTD only on a year with nothing posted at all", () => {
    expect(marksYtdUnposted(ytd, 0)).toBe(true);
    expect(marksYtdUnposted(ytd, 2_567)).toBe(false);
    expect(marksYtdUnposted(debt, 0)).toBe(false); // a debt signal is per-month
    expect(marksYtdUnposted(null, 0)).toBe(false);
  });
});

describe("a provision is not a commitment", () => {
  const L = (label: string) => ({ label, mask: "6500-*" });

  it.each([
    "Parking Lot Maintenance", "Building Maintenance", "General Repairs",
    "Plumbing Repairs", "Repaving", "Painting", "Signage",
    "Legal & Professional", "Bad Debt", "Misc Expense", "Roof Repairs",
  ])("treats %s as as-needed — a $0 year is a good year", (label) => {
    expect(isDiscretionaryLine(L(label))).toBe(true);
  });

  it.each([
    // These were going to be spent either way, so a $0 IS worth a look.
    "Electric", "Gas", "Water & Sewer", "Trash Removal", "Security",
    "Parking Lot Cleaning", "Insurance", "Real Estate Taxes",
    "Management Fee", "Elevator Service Contract", "Snow Removal",
  ])("keeps %s contractual", (label) => {
    expect(isDiscretionaryLine(L(label))).toBe(false);
  });

  it("lets CONTRACTUAL win where the words overlap", () => {
    // The difference between these three is one word.
    expect(isDiscretionaryLine(L("Maintenance Salaries"))).toBe(false); // payroll
    expect(isDiscretionaryLine(L("Parking Lot Cleaning"))).toBe(false); // a contract
    expect(isDiscretionaryLine(L("Parking Lot Maintenance"))).toBe(true); // as-needed
  });
});

describe("the looser floor for lines that swing by nature", () => {
  const L = (label: string) => ({ label, mask: "6500-*" });
  const MOVED2 = ["amount differs sharply from recent months"];

  it("holds the two as-needed lines the owner named to the loose floor", () => {
    for (const n of ["Building Maintenance", "Parking Lot Maintenance"]) {
      expect(meetsFlagFloor(LOOSE_FLAG_MIN_DOLLARS - 1, L(n))).toBe(false);
      expect(meetsFlagFloor(LOOSE_FLAG_MIN_DOLLARS, L(n))).toBe(true);
    }
  });

  it("leaves a fixed line on the tight floor", () => {
    expect(meetsFlagFloor(FLAG_MIN_DOLLARS, L("Security"))).toBe(true);
    expect(meetsFlagFloor(FLAG_MIN_DOLLARS - 1, L("Security"))).toBe(false);
  });

  it("still flags an as-needed overrun that is genuinely large", () => {
    expect(seasonalTrendFlags("reimbursable-expense", L("Paving"), 7, 28_350, MOVED2, 27_758)).toEqual(MOVED2);
  });

  it("falls back to the tight floor when the caller has no line", () => {
    // An unknown line is held to the stricter bar — under-flagging a fixed cost
    // is the worse error.
    expect(meetsFlagFloor(FLAG_MIN_DOLLARS)).toBe(true);
  });
});

describe("landscaping depends on the property, so the ledger decides", () => {
  const LAND = { label: "Landscaping" };
  // A contract: posted every month.
  const CONTRACT = [1_143, 1_147, 1_155, 1_158, 1_150, 1_146, 1_155];
  // Call-someone-when-it-needs-cutting: three months out of seven.
  const AS_NEEDED = [0, 2_100, 0, 0, 1_800, 0, 1_155];

  it("holds a contracted landscaping line to the TIGHT floor", () => {
    expect(postsRegularly(CONTRACT)).toBe(true);
    expect(flagFloorFor(LAND, CONTRACT)).toBe(FLAG_MIN_DOLLARS);
  });

  it("holds an as-needed landscaping line to the LOOSE floor", () => {
    expect(postsRegularly(AS_NEEDED)).toBe(false);
    expect(flagFloorFor(LAND, AS_NEEDED)).toBe(LOOSE_FLAG_MIN_DOLLARS);
  });

  it("says it cannot tell from fewer than three months", () => {
    expect(postsRegularly([1_150, 1_155])).toBeNull();
    expect(postsRegularly(undefined)).toBeNull();
    // …and falls to the loose floor, because the direction here is less noise.
    expect(flagFloorFor(LAND, [1_150, 1_155])).toBe(LOOSE_FLAG_MIN_DOLLARS);
  });

  it("never lets history loosen an unambiguously fixed line", () => {
    // Electric is a bill whatever its posting pattern looks like.
    expect(flagFloorFor({ label: "Electric" }, AS_NEEDED)).toBe(FLAG_MIN_DOLLARS);
  });

  it("never lets history tighten an unambiguously as-needed line", () => {
    expect(flagFloorFor({ label: "Parking Lot Maintenance" }, CONTRACT)).toBe(LOOSE_FLAG_MIN_DOLLARS);
  });
});

describe("nothing posted is not a favorable variance", () => {
  it("catches a $0 actual against a real budget", () => {
    // 9510's July: Insurance 0 vs 653 and Real Estate Taxes 0 vs 1,391 both
    // read "+100.0%" in green — money saved, except nothing was spent.
    expect(nothingPosted(0, 653)).toBe(true);
    expect(nothingPosted(0, 1_391)).toBe(true);
  });

  it("leaves a line that actually posted alone", () => {
    expect(nothingPosted(1_155, 479)).toBe(false);
    // $1 posted against a $200 budget is 99.5% "favorable" — but something DID
    // post, so it is a real (if tiny) variance rather than an arithmetic one.
    expect(nothingPosted(1, 200)).toBe(false);
  });

  it("is not triggered by a line with no budget to be under", () => {
    // 0 against 0 is the ordinary state of an unused line.
    expect(nothingPosted(0, 0)).toBe(false);
    expect(nothingPosted(0, null)).toBe(false);
    expect(nothingPosted(null, 653)).toBe(false);
  });
});

describe("grounds work is seasonal, the mirror of snow", () => {
  const LAND = { label: "Landscaping", mask: "6380-*" };
  const MOVED3 = ["amount differs sharply from recent months"];

  it.each([12, 1, 2, 3])("expects a $0 landscaping month in month %i", (m) => {
    // "No grounds spend at all Jan–Apr … chase the landscaper for missing
    // invoices" counted winter as evidence. Nothing grows in January.
    expect(seasonalTrendFlags("reimbursable-expense", LAND, m, 0, MOVED3, null)).toEqual([]);
  });

  it("still flags a growing-season month", () => {
    expect(seasonalTrendFlags("reimbursable-expense", LAND, 7, 0, MOVED3, null)).toEqual(MOVED3);
  });

  it("still flags a real off-season charge", () => {
    // A $6,000 January landscaping bill is worth a question.
    expect(seasonalTrendFlags("reimbursable-expense", LAND, 1, 6_000, MOVED3, null)).toEqual(MOVED3);
  });

  it("recognises the grounds lines by name", () => {
    for (const n of ["Landscaping", "Grounds Maintenance", "Lawn Care", "Tree Removal", "Irrigation"]) {
      expect(isGroundsLine({ label: n })).toBe(true);
    }
    for (const n of ["Electric", "Snow Removal", "Parking Lot Cleaning"]) {
      expect(isGroundsLine({ label: n })).toBe(false);
    }
  });
});

describe("a capital / tenant-improvement line", () => {
  // The whole point: on these lines the note must not make the $0 budget the
  // finding. TI is spent because a lease was signed; a budget set a year
  // earlier could not have known which suites would lease.
  it("recognises TI by its capital ACCOUNT, whatever the section is called", () => {
    expect(isCapitalLine({ label: "Tenant Improvements", mask: "1440-*" })).toBe(true);
    expect(isCapitalLine({ label: "Suite Fit-Out", mask: "*", accounts: ["1440-0000"] })).toBe(true);
    expect(isCapitalLine({ label: "Building Improvements", mask: "1430-0000" })).toBe(true);
  });

  it("recognises it by name and by section role", () => {
    expect(isCapitalLine({ label: "Tenant Improvement Allowance", mask: "6500-*" })).toBe(true);
    expect(isCapitalLine({ label: "Leasing Commissions", mask: "6500-*" })).toBe(true);
    expect(isCapitalLine({ label: "Roof Replacement", mask: "6500-*" }, "capital")).toBe(true);
  });

  it("leaves ordinary operating lines alone", () => {
    for (const n of ["Electric", "Landscaping", "Parking Lot Maintenance", "Building Maintenance", "Snow Removal"]) {
      expect(isCapitalLine({ label: n, mask: "6300-*" })).toBe(false);
    }
  });
});

import { negativeFeeReason } from "./flagRules";
describe("negativeFeeReason — a management fee month below zero is a look, with what to check", () => {
  it("flags a negative fee month, never another line or a small credit", () => {
    expect(negativeFeeReason("non-reimbursable-expense", { label: "Management Fee" }, -6550)).toContain("-$6,550");
    expect(negativeFeeReason("non-reimbursable-expense", { label: "Management Fee" }, -40)).toBeNull();
    expect(negativeFeeReason("non-reimbursable-expense", { label: "Management Fee" }, 378)).toBeNull();
    expect(negativeFeeReason("non-reimbursable-expense", { label: "Legal & Accounting" }, -7878)).toBeNull();
    expect(negativeFeeReason("revenue", { label: "Management Fees" }, -6550)).toBeNull();
  });
});

describe("rent is judged by the rent roll, not last year", () => {
  it("a rent-roll-billed line gets no trend '?'", () => {
    expect(seasonalTrendFlags("revenue", { label: "Rental Income", mask: "4230-*" }, 7, 50_000, ["$50,000 vs $45,000 the same month last year", "Jumped: $50,000 vs ~$45,000 a month before"], -5_000)).toEqual([]);
    expect(seasonalTrendFlags("reimbursement", { label: "Common Area", mask: "4910-*" }, 7, 9_000, ["jumped vs recent months"], -2_000)).toEqual([]);
  });
  it("a line the rent roll bills is never compared to last year — not even an extreme swing (1500 leased up)", () => {
    expect(seasonalTrendFlags("revenue", { label: "Rental Income", mask: "4230-*" }, 7, 20_000, ["Dropped: $20,000 vs ~$48,000 a month before"], -28_000, null, 48_000)).toEqual([]);
    expect(seasonalTrendFlags("revenue", { label: "Rental income", mask: "4230-*" }, 1, 5_000, [], 5_000, null, 0)).toEqual([]);
  });
  it("a revenue line the rent roll does NOT bill still shows an extreme swing", () => {
    expect(seasonalTrendFlags("revenue", { label: "Interest Income", mask: "4810-*" }, 7, 20_000, [], null, null, 48_000)[0]).toMatch(/^Extreme swing/);
  });
  it("no revenue line is flagged for differing from last year", () => {
    expect(seasonalTrendFlags("revenue", { label: "Percentage Rent", mask: "4250-*" }, 7, 3_000, ["$3,000 vs $1,500 the same month last year"], -2_000)).toEqual([]);
  });
});

describe("lines left to fluctuate (owner, 12/2026)", () => {
  const jump = ["Jumped: $4,680 vs ~$462 a month before", "$4,680 vs $280 the same month last year"];
  for (const label of ["Legal & Accounting", "Utilities", "Electric", "Water & Sewer", "General & Administrative", "Other G&A Expense", "Marketing"]) {
    it(`${label}: no comparison flags`, () => {
      expect(seasonalTrendFlags("non-reimbursable-expense", { label, mask: "8*-*" }, 6, 4_680, jump, 4_000)).toEqual([]);
    });
  }
  it("building / parking lot maintenance: no comparison flags, whatever the size", () => {
    for (const label of ["Building Maintenance", "Bldg Maint. - Non Reimb", "Parking Lot Maintenance"]) {
      expect(seasonalTrendFlags("reimbursable-expense", { label, mask: "6220-*" }, 6, 6_924, ["Jumped: $6,924 vs ~$447 a month before", "$6,924 vs $0 the same month last year"], 6_000)).toEqual([]);
      expect(seasonalTrendFlags("reimbursable-expense", { label, mask: "6220-*" }, 6, 40_000, ["Jumped: $40,000 vs ~$447 a month before"], -39_000)).toEqual([]);
    }
  });
  it("snow in season: no comparison flags; off season a charge is still a miscode", () => {
    const snow = { label: "Snow Removal", mask: "6370-*" };
    expect(seasonalTrendFlags("reimbursable-expense", snow, 1, 24_000, ["Jumped: $24,000 vs ~$3,000 a month before", "$24,000 vs $2,000 the same month last year"], 20_000)).toEqual([]);
    expect(seasonalTrendFlags("reimbursable-expense", snow, 7, 2_400, ["Jumped: $2,400 vs ~$0 a month before"], 2_400)).toHaveLength(1);
  });
  it("other maintenance keeps the jump but is never held to the same month last year", () => {
    expect(seasonalTrendFlags("reimbursable-expense", { label: "Maintenance Salaries", mask: "6030-*" }, 6, 6_924, ["Jumped: $6,924 vs ~$447 a month before", "$6,924 vs $0 the same month last year"], 6_000))
      .toEqual(["Jumped: $6,924 vs ~$447 a month before"]);
    expect(seasonalTrendFlags("reimbursable-expense", { label: "Parking Lot Maintenance", mask: "6360-*" }, 9, 430, ["$430 vs $2,699 the same month last year"], -2_000)).toEqual([]);
  });
});
