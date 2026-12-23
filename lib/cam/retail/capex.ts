// AMORTIZED CAPITAL PROJECTS RECOVERED THROUGH CAM — one list.
//
// A capital project (a parking-lot rebuild) is not an operating expense, so
// it is not in the GL's CAM lines; the lease lets the landlord recover it over
// years, as a fixed amount a year. Each entry here is one such amortization:
// the CAM line it appears as, the yearly amount, the years it is billed, and
// WHO pays it. A tenant who signed AFTER the project never pays it (owner:
// "it should only be applied to tenants who were occupying their space during
// the time of the project … dont apply the CAM to new tenants who have leased
// space after it"), judged by the rent roll's ORIGINAL lease-from date.
//
// Read by the reconciliation (a recon year inside the term gets the line,
// excluded for tenants who arrived later) and by the budget's CAM estimates (a
// FIXED amount for the budget year — never grown, never scaled by the pool).
// Pure, client-safe: the recon page's ⓘ draws the schedule from it.

export type CapexAmortization = {
  property: string;
  /** The CAM line it is billed as — the label exclusions are matched on. */
  label: string;
  /** What the project was, where known. */
  project?: string;
  /** The year the work was done; a tenant whose lease began after it is out. */
  projectYear?: number;
  /** Recovered each year of the term. */
  annual: number;
  /** First and last year recovered through CAM (null = not on file). */
  firstYear: number | null;
  lastYear: number | null;
  /** A lease beginning on or before this date shares it (ISO). */
  occupiedBy?: string;
  /** Tenants the lease itself excludes, by unit ref. */
  excludedUnits?: string[];
  /** The CAM line it was billed INSIDE before it had its own (2300: Parking
   *  Lot Maintenance, 2021–2024). A tenant excluded from that line never paid
   *  it, so it does not share it (`excludedByLease`). */
  billedInside?: string;
  /** The amortization schedule as kept by the team — each year's amount, the
   *  last one often a partial. Wins over `annual` for the years it lists. */
  schedule?: { year: number; amount: number }[];
  /** Left to recover at the start of the schedule's first year. */
  openingBalance?: number;
  /** The project's cost and how it came to the amortized figure. */
  cost?: { invoices: number; less?: { label: string; amount: number }; amortized: number; years: number };
  /** Recovered before the schedule starts. */
  billedBefore?: { year: number; amount: number }[];
  /** The first year tenants were billed for it, where that is earlier than
   *  the portal's own schedule (`firstYear`) — the year the tenant-facing
   *  explanation says it has been billed since. */
  recoveredSince?: number;
  /** Years it should have been billed and was not. */
  missedYears?: number[];
  note?: string;
  /** An email each year of the term, on this date (Eastern), asking for the
   *  year's journal entry (capexJeReminder.ts; owner, 11/2026: "an annual
   *  reminder for the length of the amortization schedule to not forget"). */
  jeReminder?: {
    to: string[]; month: number; day: number;
    /** The entry to book, each line for the year's full amount. */
    entry?: { side: "Dr" | "Cr"; account: string; name: string }[];
  };
};

export const CAPEX_AMORTIZATIONS: CapexAmortization[] = [
  {
    property: "9510",
    label: "Parking Lot Cap Ex",
    // The "2022 thru 2024 ADA Costs – FINAL" package (owner, 11/2026): the
    // parking lot / ADA work billed 2022–2024 — Associated Paving, Aarons
    // Asbestos (retaining wall), Belden — less the engineering and fence
    // invoices, over 15 years.
    project: "Parking lot & ADA improvements, 2022–2024",
    projectYear: 2024,
    cost: { invoices: 551188.28, less: { label: "Engineering fees & fence", amount: 17622.74 }, amortized: 533565.54, years: 15 },
    billedBefore: [{ year: 2023, amount: 8152 }, { year: 2024, amount: 35571 }],
    annual: 35571,
    firstYear: 2023,
    lastYear: 2038,
    excludedUnits: ["9510-406"],
    // The team's schedule: $489,842.54 left at the start of 2025, $35,571 a
    // year, the last $27,419.54 in 2038.
    openingBalance: 489842.54,
    schedule: [
      ...Array.from({ length: 13 }, (_, i) => ({ year: 2025 + i, amount: 35571 })),
      { year: 2038, amount: 27419.54 },
    ],
    note: "Wawa's lease excludes it.",
  },
  {
    property: "2300",
    label: "Cap Ex Amortization (2021 Project)",
    project: "Parking lot paving, completed 12/10/2021",
    projectYear: 2021,
    annual: 46353.44,
    firstYear: 2026,
    lastYear: 2031,
    occupiedBy: "2021-12-10",
    // Wawa (outparcel) is excluded from every CAM line — Parking Lot
    // Maintenance included, which is where this was billed 2021–2024 — so it
    // never paid it and does not share it now (owner, 12/17/26: its $3,764
    // share read as a gap between the estimates and the CAM recovery line).
    excludedUnits: ["2300-1883"],
    billedInside: "Parking Lot Maintenance",
    // The 2024 reconciliation billed it INSIDE Parking Lot Maintenance:
    // 6360-8502 read $55,597.44 = $46,353.44 of this + $9,244.00 of repairs
    // (owner's 2024 CAM Billings workbook). Owner confirmed it was billed the
    // same way every year 2021–2024; 2025 was missed. From 2026 it is its own
    // line, and the recon backs the booked entry out of 6360.
    billedBefore: [2021, 2022, 2023, 2024].map((year) => ({ year, amount: 46353.44 })),
    // Billed since 2021 inside Parking Lot Maintenance. 2025 was skipped and is
    // NOT billed late: the term was pushed to 2031 (from 2030) to add it on
    // at the end instead (owner, 12/2026).
    recoveredSince: 2021,
    missedYears: [2025],
    jeReminder: {
      to: ["rlee@kormancommercial.com", "mjaster@kormancommercial.com", "dwinig@kormancommercial.com"],
      month: 12,
      day: 1,
      // Owner, 11/20/26: into the CAM pool on the parking-lot line, offset by
      // its contra account so NOI is unchanged.
      entry: [
        { side: "Dr", account: "6360-8502", name: "Parking Lot Maintenance" },
        { side: "Cr", account: "6360-9999", name: "Parking Lot Maint-Contra" },
      ],
    },
    note: "Tenants in their space during the 2021 project share it; a lease that began after it does not.",
  },
];

const round2 = (n: number) => Math.round(n * 100) / 100;

export function capexFor(property: string): CapexAmortization[] {
  return CAPEX_AMORTIZATIONS.filter((c) => c.property === property);
}

/** The amount recovered in `year`: the annual inside the term, 0 outside it.
 *  An entry with no term on file is treated as running. */
export function capexAmountIn(c: CapexAmortization, year: number): number {
  const listed = c.schedule?.find((r) => r.year === year) ?? c.billedBefore?.find((r) => r.year === year);
  if (listed) return listed.amount;
  if (c.firstYear != null && year < c.firstYear) return 0;
  if (c.lastYear != null && year > c.lastYear) return 0;
  return c.annual;
}

/** By the CAM line's label alone (labels are distinct across properties). */
export function capexByLabelAny(label: string): CapexAmortization | null {
  const k = label.trim().toLowerCase();
  return CAPEX_AMORTIZATIONS.find((c) => c.label.toLowerCase() === k) ?? null;
}

export function capexByLabel(property: string, label: string): CapexAmortization | null {
  const k = label.trim().toLowerCase();
  return capexFor(property).find((c) => c.label.toLowerCase() === k) ?? null;
}

/** "MM/DD/YY" or ISO → ISO, else null. */
function toIso(s: string | null | undefined): string | null {
  if (!s) return null;
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) return iso[0];
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/);
  if (!m) return null;
  let y = Number(m[3]);
  if (m[3].length === 2) y += y > 50 ? 1900 : 2000;
  return `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

/** Does this tenant share the project? Its lease excludes it → no; a lease
 *  beginning after `occupiedBy` → no; no lease date on file → yes (an
 *  existing tenant on the reconciliation). */
export function sharesCapex(c: CapexAmortization, unitRef: string, leaseFrom?: string | null): boolean {
  if (c.excludedUnits?.includes(unitRef)) return false;
  if (!c.occupiedBy) return true;
  const from = toIso(leaseFrom);
  return !from || from <= c.occupiedBy;
}

/** Does the tenant's lease exclude it — the project's own line, or the line
 *  it was billed inside before (a tenant out of Parking Lot Maintenance never
 *  paid the 2021 paving, so it does not pay it now)? */
export function excludedByLease(c: CapexAmortization, excludedLabels: string[]): boolean {
  const ex = new Set(excludedLabels.map((l) => l.trim().toLowerCase()));
  return ex.has(c.label.toLowerCase()) || (!!c.billedInside && ex.has(c.billedInside.toLowerCase()));
}

/** Year-by-year schedule for the ⓘ: each year's amount and what is left. */
export type CapexScheduleRow = { year: number; amount: number; remaining: number; missed?: boolean };

export function capexSchedule(c: CapexAmortization): CapexScheduleRow[] {
  // Billed since a year before the portal's own term (2300: since 2021, inside
  // Parking Lot Maintenance), so the schedule reads from that year — a missed
  // year at $0, its amount added on at the end (owner, 12/2026: "you have the
  // cap ex amort schedule for 2300 starting at 2026").
  if (!c.schedule?.length && c.recoveredSince != null && c.lastYear != null && (c.firstYear == null || c.recoveredSince < c.firstYear)) {
    const years = Array.from({ length: c.lastYear - c.recoveredSince + 1 }, (_, i) => c.recoveredSince! + i);
    const missed = new Set(c.missedYears ?? []);
    let left = round2(c.annual * years.filter((y) => !missed.has(y)).length);
    return years.map((year) => {
      if (missed.has(year)) return { year, amount: 0, remaining: Math.max(0, left), missed: true };
      left = round2(left - c.annual);
      return { year, amount: c.annual, remaining: Math.max(0, left) };
    });
  }
  if (c.schedule?.length) {
    let left = round2(c.openingBalance ?? c.schedule.reduce((a, r) => a + r.amount, 0));
    return c.schedule.map((r) => {
      left = round2(left - r.amount);
      return { year: r.year, amount: r.amount, remaining: Math.max(0, left) };
    });
  }
  if (c.firstYear == null || c.lastYear == null) return [];
  const years = Array.from({ length: c.lastYear - c.firstYear + 1 }, (_, i) => c.firstYear! + i);
  let left = round2(c.annual * years.length);
  return years.map((year) => {
    left = round2(left - c.annual);
    return { year, amount: c.annual, remaining: Math.max(0, left) };
  });
}

export function capexTotal(c: CapexAmortization): number | null {
  if (!c.schedule?.length && c.recoveredSince != null && c.lastYear != null && (c.firstYear == null || c.recoveredSince < c.firstYear))
    return round2(capexSchedule(c).reduce((a, r) => a + r.amount, 0));
  if (c.schedule?.length) return round2(c.openingBalance ?? c.schedule.reduce((a, r) => a + r.amount, 0));
  if (c.firstYear == null || c.lastYear == null) return null;
  return round2(c.annual * (c.lastYear - c.firstYear + 1));
}
