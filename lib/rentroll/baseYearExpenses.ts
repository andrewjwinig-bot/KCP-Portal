// Base-year operating-expense history for the office buildings, plus the
// math Nancy uses to gauge the impact of resetting a tenant's base year.
//
// An office tenant on a base-year lease pays its pro-rata share of the
// amount by which a comparison year's operating expenses exceed the
// expenses of its locked base year. Resetting the base year forward
// raises that floor and reduces the landlord's expense recovery.
//
// Expense figures are seeded from the Korman base-year workbooks. Tenant
// base years themselves live in /api/tenant-meta (editable); square
// footage comes from the uploaded rent roll.

export const OFFICE_BUILDINGS: { code: string; name: string; fund: "JV III" | "NI LLC" }[] = [
  { code: "3610", name: "Building 1",   fund: "JV III" },
  { code: "3620", name: "Building 2",   fund: "JV III" },
  { code: "3640", name: "Building 4",   fund: "JV III" },
  { code: "4050", name: "Building 5",   fund: "NI LLC" },
  { code: "4060", name: "Building 6",   fund: "NI LLC" },
  { code: "4070", name: "Building 7",   fund: "NI LLC" },
  { code: "4080", name: "Building 8",   fund: "NI LLC" },
  { code: "40A0", name: "Kor Center A", fund: "NI LLC" },
  { code: "40B0", name: "Kor Center B", fund: "NI LLC" },
  { code: "40C0", name: "Kor Center C", fund: "NI LLC" },
];

/** A single GL line on the expense workbook (year → dollars). */
export type ExpenseLine = {
  glAccount: string;
  label: string;
  /** Whether this line is the 95%-occupancy grossed-up variant of another. */
  grossedUp?: boolean;
  /** Billed directly to tenants (e.g. electric) — not part of Op Ex. */
  separateCharge?: boolean;
  values: Record<string, number>;
};

export type PropertyExpenses = {
  propertyCode: string;
  rentableSqft: number;
  /** year → total operating expense as reported (not grossed up) */
  opEx: Record<string, number>;
  /** year → total operating expense grossed up to 95% occupancy */
  opExGrossedUp: Record<string, number>;
  /** year → real estate taxes */
  ret: Record<string, number>;
  /** year → average occupancy percent (0-100), where known */
  occupancyPct: Record<string, number>;
  /** year → 12 monthly occupied SF (Jan–Dec) from the workbook */
  occupancyMonthly: Record<string, number[]>;
  /** full GL detail, for the expandable breakdown */
  lines: ExpenseLine[];
  updatedAt: string;
};

export type BaseYearBasis = "opex" | "opexRet";

/** Sorted list of years for which a property has grossed-up Op Ex data. */
export function expenseYears(p: PropertyExpenses): number[] {
  return Object.keys(p.opExGrossedUp).map(Number).sort((a, b) => a - b);
}

/** Latest year with real (non-zero) grossed-up Op Ex — the default "current" year. */
export function latestExpenseYear(p: PropertyExpenses): number | null {
  const years = expenseYears(p).filter((y) => (p.opExGrossedUp[String(y)] ?? 0) > 0);
  return years.length ? years[years.length - 1] : null;
}

/** The expense floor a tenant locks in for a given year, on the chosen basis. */
export function expenseBaseFor(
  p: PropertyExpenses,
  year: number,
  basis: BaseYearBasis,
): number | null {
  const opex = p.opExGrossedUp[String(year)];
  if (opex == null) return null;
  if (basis === "opex") return opex;
  return opex + (p.ret[String(year)] ?? 0);
}

/**
 * The GL lines that compose the grossed-up Op Ex total: the 95%-occupancy
 * variants where they exist, the as-is line otherwise, and never a
 * separately-billed charge such as electric.
 */
export function grossedUpLines(p: PropertyExpenses): ExpenseLine[] {
  const superseded = new Set(
    p.lines
      .filter((l) => l.glAccount.endsWith("-95"))
      .map((l) => l.glAccount.slice(0, -3)),
  );
  return p.lines.filter((l) => {
    if (l.separateCharge) return false;
    if (l.glAccount.endsWith("-95")) return true;
    return !superseded.has(l.glAccount);
  });
}

/**
 * Annual expense reimbursement a tenant owes. Computed per GL line: for
 * each line the tenant owes its pro-rata share of any increase over that
 * line's base-year amount, and each line is floored at zero — a line that
 * fell below its base year does NOT offset increases on other lines. RE
 * taxes are treated as one additional line when the basis includes them.
 */
export function reimbursement(
  p: PropertyExpenses,
  tenantSqft: number,
  baseYear: number,
  compareYear: number,
  basis: BaseYearBasis,
): number | null {
  const baseYs = String(baseYear);
  const curYs = String(compareYear);
  if (
    p.rentableSqft <= 0 ||
    p.opExGrossedUp[baseYs] == null ||
    p.opExGrossedUp[curYs] == null
  ) {
    return null;
  }
  const share = tenantSqft / p.rentableSqft;
  let increase = 0;
  for (const line of grossedUpLines(p)) {
    const b = line.values[baseYs] ?? 0;
    const c = line.values[curYs] ?? 0;
    increase += Math.max(0, c - b);
  }
  if (basis === "opexRet") {
    increase += Math.max(0, (p.ret[curYs] ?? 0) - (p.ret[baseYs] ?? 0));
  }
  return increase * share;
}

// ── seed data ────────────────────────────────────────────────────────────────

const YEARS_3610 = [
  2005, 2010, 2011, 2012, 2013, 2014, 2015, 2016, 2017,
  2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025,
];

function zip(years: number[], vals: number[]): Record<string, number> {
  const out: Record<string, number> = {};
  years.forEach((y, i) => {
    if (vals[i] != null) out[String(y)] = vals[i];
  });
  return out;
}

const SEED_3610: PropertyExpenses = {
  propertyCode: "3610",
  rentableSqft: 41821,
  opEx: zip(YEARS_3610, [
    168897, 162154, 185603, 184739, 191958, 210297, 190955, 192330, 198637,
    223826, 211268, 191962, 210383, 210281, 202595, 204601, 187845,
  ]),
  opExGrossedUp: zip(YEARS_3610, [
    168897, 181509, 185603, 233926, 191958, 210297, 190955, 221374, 198637,
    237622, 224168, 209213, 246101, 240111, 231822, 256370, 241637,
  ]),
  ret: zip(YEARS_3610, [
    79878, 94858, 97381, 96613, 97025, 86988, 81969, 82806, 83642,
    84478, 86988, 88658, 89105, 89366, 89979, 94181, 106057,
  ]),
  occupancyPct: {
    "2010": 76, "2012": 55, "2016": 60, "2018": 80, "2019": 80,
    "2020": 75, "2021": 60, "2022": 67, "2023": 66, "2024": 50, "2025": 50,
  },
  occupancyMonthly: {
    "2010": [31205, 31205, 30371, 30371, 30371, 32209, 32209, 32821, 32821, 32821, 31784, 31784],
    "2012": [21747, 23585, 22583, 22583, 22583, 22583, 22583, 22583, 23728, 23728, 23728, 23728],
    "2016": [28053, 28053, 22631, 22631, 22631, 23776, 26170, 25168, 23806, 24953, 25565, 25565],
    "2018": [34346, 32917, 35439, 35439, 35439, 32069, 32069, 32069, 33498, 33498, 33498, 33498],
    "2019": [33498, 33498, 33498, 33498, 33498, 32886, 32358, 32358, 34609, 33298, 33298, 34438],
    "2020": [33818, 33818, 33818, 33818, 33818, 34438, 31266, 29428, 29428, 29428, 29428, 23367],
    "2021": [25141, 25141, 25141, 25141, 25141, 25141, 25141, 25141, 24529, 25141, 25141, 25141],
    "2022": [25141, 28511, 28511, 27911, 28511, 28511, 27417, 27417, 28511, 27899, 27899, 27899],
    "2023": [27899, 27899, 27899, 27899, 27899, 27899, 28511, 28511, 27899, 27899, 27899, 25535],
    "2024": [25535, 19931, 19931, 19931, 19931, 20543, 20543, 20543, 21637, 21018, 21018, 21018],
    "2025": [21428, 22522, 20684, 20684, 20684, 21995, 21995, 20435, 20435, 20435, 19006, 19006],
  },
  lines: [
    { glAccount: "6130-8502", label: "Water / Sewer", values: zip(YEARS_3610, [6077, 9708, 10890, 7165, 7638, 7085, 6712, 6524, 7440, 7425, 9136, 7026, 7529, 7934, 11502, 17670, 22714]) },
    { glAccount: "6220-8502", label: "Building Maintenance", values: zip(YEARS_3610, [31866, 33027, 37058, 30264, 38756, 40896, 44797, 50494, 51919, 51274, 53904, 31836, 49133, 45573, 38893, 41298, 32163]) },
    { glAccount: "6030-8502", label: "Maintenance Salaries", values: zip(YEARS_3610, [12989, 12263, 12210, 13815, 12929, 12310, 12833, 14048, 14504, 13884, 14274, 13725, 14723, 9804, 7080, 8040, 9492]) },
    { glAccount: "6270-8502", label: "Trash Removal", values: zip(YEARS_3610, [2226, 2884, 3944, 2077, 900, 1502, 1586, 435, 759, 1140, 546, 727, 194, 710, 139, 436, 264]) },
    { glAccount: "6330-8502", label: "Parking Lot Maint.", values: zip(YEARS_3610, [0, 0, 0, 1103, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) },
    { glAccount: "6350-8502", label: "Security", values: zip(YEARS_3610, [0, 0, 0, 876, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) },
    { glAccount: "6370-8502", label: "Snow Removal", values: zip(YEARS_3610, [0, 0, 0, 8707, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) },
    { glAccount: "6380-8502", label: "Landscaping", values: zip(YEARS_3610, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 510]) },
    { glAccount: "6510-8502", label: "Insurance", values: zip(YEARS_3610, [13021, 7414, 7991, 8717, 10235, 10635, 8453, 8888, 10286, 9792, 11135, 11291, 16547, 15330, 15795, 17880, 17956]) },
    { glAccount: "6990-8502", label: "Condo", values: zip(YEARS_3610, [30954, 20875, 43198, 44543, 47684, 63165, 48228, 63087, 46120, 63984, 54276, 63084, 61044, 61044, 61044, 61440, 45783]) },
    { glAccount: "6610-8502", label: "Management Fee", values: zip(YEARS_3610, [29517, 27867, 24383, 18969, 23846, 23877, 27712, 16864, 23618, 27588, 25755, 23329, 20121, 22200, 22232, 17250, 16876]) },
    { glAccount: "6250-8502", label: "Cleaning", values: zip(YEARS_3610, [42247, 48116, 45929, 48503, 49970, 50827, 40634, 31990, 43991, 48739, 42242, 40943, 41093, 47686, 45909, 40587, 42086]) },
    { glAccount: "6610-8502-95", label: "Management Fee (95%)", grossedUp: true, values: zip(YEARS_3610, [29517, 34965, 24383, 32798, 23846, 23877, 27712, 26890, 23618, 32574, 30641, 29591, 31861, 31676, 31768, 32690, 32273]) },
    { glAccount: "6250-8502-95", label: "Cleaning (95%)", grossedUp: true, values: zip(YEARS_3610, [42247, 60372, 45929, 83862, 49970, 50827, 40634, 51008, 43991, 57549, 50256, 51933, 65070, 68040, 65601, 76915, 80482]) },
    { glAccount: "6120-8502", label: "Electric", separateCharge: true, values: { "2021": 42984, "2022": 40821, "2023": 37268, "2024": 40821, "2025": 0 } },
  ],
  updatedAt: "2026-02-02",
};

// 3620 — Building 2. The workbook has no operating-expense data for 2010
// or 2013 (only RET), so those two years are omitted entirely.
const YEARS_3620 = [
  2005, 2011, 2012, 2014, 2015, 2016, 2017,
  2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025,
];

const SEED_3620: PropertyExpenses = {
  propertyCode: "3620",
  rentableSqft: 49020,
  opEx: zip(YEARS_3620, [
    189953, 203264, 208593, 223862, 196774, 176625, 176221, 226963,
    210186, 223883, 210232, 224828, 203170, 199581, 171681,
  ]),
  opExGrossedUp: zip(YEARS_3620, [
    228530, 246648, 208593, 261402, 196774, 176625, 243872, 284578,
    252592, 270117, 252884, 257361, 235137, 239635, 228251,
  ]),
  ret: zip(YEARS_3620, [
    94609, 115087, 117010, 100981, 91667, 93138, 94118, 95099,
    97550, 99559, 97550, 100355, 101043, 105762, 119095,
  ]),
  occupancyPct: {
    "2005": 62, "2011": 62, "2014": 62, "2017": 38, "2018": 55, "2019": 56,
    "2020": 54, "2021": 51, "2022": 61, "2023": 60, "2024": 54, "2025": 43,
  },
  occupancyMonthly: {
    "2005": [34255, 34255, 34255, 32984, 28150, 28150, 28150, 29152, 29152, 29152, 29152, 29152],
    "2011": [34255, 34255, 34255, 32984, 28150, 28150, 28150, 29152, 29152, 29152, 29152, 29152],
    "2014": [34255, 34255, 34255, 32984, 28150, 28150, 28150, 29152, 29152, 29152, 29152, 29152],
    "2017": [18652, 18652, 18652, 18652, 18652, 18652, 18652, 18652, 18652, 18652, 18652, 18652],
    "2018": [20719, 28204, 28204, 28204, 28204, 27202, 27202, 27202, 27202, 27202, 27202, 27202],
    "2019": [27202, 27202, 27202, 27759, 28204, 26933, 26933, 26933, 26933, 28204, 28204, 28204],
    "2020": [28204, 28204, 28204, 28204, 27155, 27155, 24610, 24610, 24610, 24610, 25055, 28204],
    "2021": [25141, 25141, 25141, 24610, 24610, 24610, 24610, 25055, 24529, 25141, 26513, 26513],
    "2022": [26513, 30302, 30302, 30302, 30302, 30302, 30302, 30302, 30302, 30302, 30302, 30302],
    "2023": [30302, 30302, 30302, 30302, 30302, 30302, 30302, 28273, 28273, 28273, 28273, 28273],
    "2024": [26513, 26513, 26513, 26513, 26513, 26513, 26513, 26513, 26513, 26513, 26513, 26513],
    "2025": [20913, 20913, 20913, 20913, 20913, 20913, 20913, 20913, 20913, 20913, 20913, 20913],
  },
  lines: [
    { glAccount: "6130-8502", label: "Water / Sewer", values: zip(YEARS_3620, [10878, 8847, 7833, 8183, 8214, 8746, 7460, 7425, 10807, 8478, 8015, 8283, 12650, 9208, 9121]) },
    { glAccount: "6220-8502", label: "Building Maintenance", values: zip(YEARS_3620, [39074, 31536, 29694, 46750, 39030, 34354, 41629, 51274, 46664, 52780, 45869, 55871, 39622, 37992, 31888]) },
    { glAccount: "6030-8502", label: "Maintenance Salaries", values: zip(YEARS_3620, [15365, 14424, 16169, 13953, 14546, 16390, 16923, 13884, 16653, 16013, 17176, 11438, 8160, 9300, 11076]) },
    { glAccount: "6270-8502", label: "Trash Removal", values: zip(YEARS_3620, [2631, 5140, 2224, 2171, 1649, 1363, 775, 1140, 480, 891, 715, 1185, 163, 168, 57]) },
    { glAccount: "6330-8502", label: "Parking Lot Maint.", values: zip(YEARS_3620, [0, 0, 1297, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) },
    { glAccount: "6350-8502", label: "Security", values: zip(YEARS_3620, [0, 0, 998, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) },
    { glAccount: "6370-8502", label: "Snow Removal", values: zip(YEARS_3620, [0, 0, 10318, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) },
    { glAccount: "6380-8502", label: "Landscaping", values: zip(YEARS_3620, [0, 0, 1078, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 597]) },
    { glAccount: "6510-8502", label: "Insurance", values: zip(YEARS_3620, [13021, 9442, 9884, 12059, 9585, 10090, 12034, 9792, 13027, 12904, 19359, 20138, 18466, 20880, 21017]) },
    { glAccount: "6990-8502", label: "Condo", values: zip(YEARS_3620, [35786, 51557, 21809, 69516, 66648, 71405, 52201, 63984, 61440, 71400, 69084, 69084, 69084, 69084, 51813]) },
    { glAccount: "6610-8502", label: "Management Fee", values: zip(YEARS_3620, [28693, 22076, 50357, 21290, 21511, 5332, 14258, 27588, 20046, 20475, 20305, 25345, 20838, 16922, 17726]) },
    { glAccount: "6250-8502", label: "Cleaning", values: zip(YEARS_3620, [44505, 60242, 56932, 49940, 35591, 28945, 30941, 51876, 41069, 40943, 29709, 33485, 34187, 36027, 28386]) },
    { glAccount: "6610-8502-95", label: "Management Fee (95%)", grossedUp: true, values: zip(YEARS_3620, [43815, 33711, 50357, 32510, 21511, 5332, 35598, 47591, 33955, 35888, 37621, 39360, 32944, 29723, 39472]) },
    { glAccount: "6250-8502-95", label: "Cleaning (95%)", grossedUp: true, values: zip(YEARS_3620, [67960, 91991, 56932, 76260, 35591, 28945, 77251, 89489, 69565, 71764, 55045, 52002, 54048, 63280, 63210]) },
    { glAccount: "6120-8502", label: "Electric", separateCharge: true, values: { "2021": 52180, "2022": 47373, "2023": 47373, "2024": 47373, "2025": 0 } },
  ],
  updatedAt: "2026-02-02",
};

// 3640 — Building 4. No operating-expense data for 2010, 2012 or 2013.
const YEARS_3640 = [
  2005, 2011, 2014, 2015, 2016, 2017, 2018,
  2019, 2020, 2021, 2022, 2023, 2024, 2025,
];

const SEED_3640: PropertyExpenses = {
  propertyCode: "3640",
  rentableSqft: 48794,
  opEx: zip(YEARS_3640, [
    204038, 189676, 304716, 183994, 186925, 205719, 226963,
    243000, 239316, 261943, 274896, 284876, 227889, 220973,
  ]),
  opExGrossedUp: zip(YEARS_3640, [
    204038, 189676, 363752, 339959, 247249, 233726, 264217,
    260807, 248061, 271186, 280956, 288189, 239207, 233557,
  ]),
  ret: zip(YEARS_3640, [
    94660, 115409, 101004, 91733, 93197, 94172, 94660,
    97100, 99100, 97100, 100355, 101043, 105762, 119057,
  ]),
  occupancyPct: {
    "2014": 55, "2015": 28, "2016": 38, "2017": 65, "2018": 65, "2019": 78,
    "2020": 87, "2021": 87, "2022": 90, "2023": 92, "2024": 85, "2025": 84,
  },
  occupancyMonthly: {
    "2014": [39105, 35427, 35427, 35427, 35427, 20224, 20224, 20224, 20224, 20224, 20224, 20224],
    "2015": [14357, 14357, 14357, 14357, 14357, 14357, 11222, 11222, 12257, 12257, 15569, 15569],
    "2016": [15569, 15569, 15569, 16563, 16563, 16563, 18323, 21458, 21458, 21458, 22615, 22615],
    "2017": [22307, 22307, 31868, 31868, 31868, 31868, 31868, 32790, 32790, 36130, 36130, 36912],
    "2018": [22307, 22307, 31868, 31868, 31868, 31868, 31868, 32790, 32790, 36130, 36130, 36912],
    "2019": [36912, 36912, 36912, 36912, 36912, 36117, 36117, 36912, 36912, 36912, 44312, 44312],
    "2020": [41331, 45009, 45009, 45009, 42219, 41437, 42219, 41297, 41297, 40502, 42219, 42219],
    "2021": [41331, 45009, 45009, 45009, 42219, 41437, 42219, 41297, 41297, 40502, 42219, 42219],
    "2022": [42219, 42219, 42219, 42219, 42219, 45009, 45009, 45009, 45009, 45009, 45009, 45009],
    "2023": [45009, 45009, 45009, 45009, 45009, 45009, 45009, 45009, 45009, 45009, 45009, 44214],
    "2024": [44214, 42926, 42926, 43721, 43721, 40043, 39008, 39008, 39008, 39008, 41331, 41331],
    "2025": [40536, 40536, 40536, 40536, 40536, 40536, 41331, 41331, 41331, 41331, 41331, 41331],
  },
  lines: [
    { glAccount: "6130-8502", label: "Water / Sewer", values: zip(YEARS_3640, [11663, 10523, 7248, 9380, 7682, 7542, 7425, 8753, 8221, 8584, 10000, 13803, 10368, 11242]) },
    { glAccount: "6220-8502", label: "Building Maintenance", values: zip(YEARS_3640, [32809, 29374, 38190, 26752, 40061, 56365, 51274, 61483, 34201, 46267, 59611, 69732, 41621, 30036]) },
    { glAccount: "6030-8502", label: "Maintenance Salaries", values: zip(YEARS_3640, [15365, 14424, 13953, 14546, 16390, 16923, 13884, 16653, 16013, 17176, 11438, 8160, 9300, 11076]) },
    { glAccount: "6270-8502", label: "Trash Removal", values: zip(YEARS_3640, [2631, 5165, 72324, 1325, 529, 983, 1140, 569, 696, 225, 963, 162, 311, 205]) },
    { glAccount: "6330-8502", label: "Parking Lot Maint.", values: zip(YEARS_3640, [10305, 7919, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) },
    { glAccount: "6350-8502", label: "Security", values: zip(YEARS_3640, [8336, 8647, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) },
    { glAccount: "6370-8502", label: "Snow Removal", values: zip(YEARS_3640, [14705, 5230, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]) },
    { glAccount: "6380-8502", label: "Landscaping", values: zip(YEARS_3640, [9916, 9768, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 594]) },
    { glAccount: "6510-8502", label: "Insurance", values: zip(YEARS_3640, [13021, 9442, 12059, 0, 10090, 11966, 9792, 12953, 12884, 19250, 17845, 18451, 20880, 20977]) },
    { glAccount: "6990-8502", label: "Condo", values: zip(YEARS_3640, [0, 0, 79563, 66648, 71405, 52201, 63984, 61440, 71400, 69084, 69084, 69084, 51813, 51813]) },
    { glAccount: "6610-8502", label: "Management Fee", values: zip(YEARS_3640, [35196, 30603, 23417, 10978, 14167, 19442, 27588, 28783, 31605, 34629, 33924, 35340, 31100, 31522]) },
    { glAccount: "6250-8502", label: "Cleaning", values: zip(YEARS_3640, [50091, 58581, 57962, 54365, 26601, 40297, 51876, 52366, 64297, 66728, 72031, 70145, 62497, 63508]) },
    { glAccount: "6610-8502-95", label: "Management Fee (95%)", grossedUp: true, values: zip(YEARS_3640, [35196, 30603, 40405, 37181, 35130, 28557, 40522, 35099, 34487, 37787, 35864, 36449, 34861, 35696]) },
    { glAccount: "6250-8502-95", label: "Cleaning (95%)", grossedUp: true, values: zip(YEARS_3640, [50091, 58581, 100010, 184127, 65962, 59189, 76197, 63857, 70160, 72813, 76150, 72348, 70054, 71918]) },
    { glAccount: "6120-8502", label: "Electric", separateCharge: true, values: { "2022": 39944, "2023": 39347, "2024": 31967, "2025": 0 } },
  ],
  updatedAt: "2026-02-02",
};

// 4050 — Building 5 (NI LLC). No operating-expense data for 2010, 2012 or
// 2013; updated 2/3/2026 with 2025 actuals. Occupancy known through 2025.
const YEARS_4050 = [
  2005, 2010, 2011, 2014, 2015, 2016, 2017,
  2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025,
];

const SEED_4050: PropertyExpenses = {
  propertyCode: "4050",
  rentableSqft: 54008,
  opEx: zip(YEARS_4050, [
    236015, 236077, 228772, 240136, 252015, 278160, 231492,
    263372, 280094, 228332, 238476, 306034, 234956, 275847, 283736,
  ]),
  opExGrossedUp: zip(YEARS_4050, [
    236015, 236077, 228772, 240136, 279427, 319568, 280216,
    302605, 304835, 263478, 292721, 358854, 286376, 333513, 347138,
  ]),
  ret: zip(YEARS_4050, [
    124758, 113471, 116490, 121518, 123678, 125839, 126919,
    129079, 111550, 100595, 101105, 101402, 115381, 106865, 119092,
  ]),
  occupancyPct: {
    "2015": 72, "2016": 67, "2017": 56, "2018": 62, "2019": 76, "2020": 65,
    "2021": 54, "2022": 56, "2023": 57, "2024": 54, "2025": 53,
  },
  occupancyMonthly: {
    "2015": [39946, 39946, 39946, 39946, 39946, 39946, 38096, 39219, 38096, 37618, 37618, 37618],
    "2016": [39219, 39219, 39219, 39219, 39219, 39219, 39219, 39219, 29785, 29785, 29785, 29785],
    "2017": [29785, 29785, 29785, 29785, 29785, 29785, 29785, 29785, 31635, 31635, 31635, 31635],
    "2018": [31635, 31635, 31635, 30512, 30512, 30512, 31635, 31635, 31635, 41069, 41069, 41069],
    "2019": [41069, 41069, 41069, 41069, 41069, 41069, 41069, 41069, 41069, 41069, 41069, 41069],
    "2020": [41069, 41069, 41069, 41069, 41069, 41069, 27998, 27998, 27998, 29931, 29931, 29931],
    "2021": [29931, 29931, 29931, 29931, 29931, 29931, 29931, 29931, 28808, 26958, 26958, 26958],
    "2022": [28665, 28665, 28665, 28665, 30515, 31638, 31186, 31186, 31186, 31186, 31186, 31186],
    "2023": [31186, 31638, 31638, 31638, 31638, 31638, 31638, 31638, 29931, 29931, 29931, 27997],
    "2024": [27997, 27997, 27997, 27997, 29931, 29931, 29931, 29931, 29931, 29931, 29931, 29931],
    "2025": [29931, 29931, 29931, 29931, 28081, 28081, 28081, 28081, 28081, 28081, 28081, 28081],
  },
  lines: [
    { glAccount: "6130-8502", label: "Water / Sewer", values: zip(YEARS_4050, [7704, 11400, 9883, 11334, 10715, 10977, 11224, 10774, 14542, 15450, 16511, 17175, 18153, 19824, 12528]) },
    { glAccount: "6220-8502", label: "Building Maintenance", values: zip(YEARS_4050, [41557, 64533, 43817, 56132, 63858, 84156, 71526, 86693, 68577, 64463, 67305, 77830, 68545, 88913, 86845]) },
    { glAccount: "6030-8502", label: "Maintenance Salaries", values: zip(YEARS_4050, [16880, 15561, 15909, 15596, 16260, 18195, 18786, 17979, 18486, 17775, 14495, 9695, 7320, 7680, 9312]) },
    { glAccount: "6270-8502", label: "Trash Removal", values: zip(YEARS_4050, [5239, 6584, 8491, 11474, 13278, 12650, 14020, 14950, 13181, 12734, 14111, 17190, 18718, 21653, 23444]) },
    { glAccount: "6360-8502", label: "Parking Lot Maint.", values: zip(YEARS_4050, [24023, 6968, 9023, 5766, 10286, 6485, 227, 7279, 25186, 6589, 2277, 61535, 4878, 7187, 8113]) },
    { glAccount: "6350-8502", label: "Security", values: zip(YEARS_4050, [9221, 9061, 9507, 9532, 10312, 11036, 11220, 10547, 8112, 9555, 10067, 6218, 3649, 2843, 4661]) },
    { glAccount: "6370-8502", label: "Snow Removal", values: zip(YEARS_4050, [10787, 11160, 17423, 20025, 17958, 14125, 11039, 13899, 10803, 3085, 8896, 6700, 0, 8719, 11455]) },
    { glAccount: "6380-8502", label: "Landscaping", values: zip(YEARS_4050, [10422, 7268, 8506, 8456, 9756, 11455, 9185, 15961, 8383, 9935, 14675, 13272, 9118, 12958, 16719]) },
    { glAccount: "6510-8502", label: "Insurance", values: zip(YEARS_4050, [15358, 9752, 10489, 16051, 12777, 11022, 13411, 10118, 13584, 13200, 19091, 20067, 26905, 29380, 30187]) },
    { glAccount: "6610-8502", label: "Management Fee", values: zip(YEARS_4050, [39736, 32190, 31443, 31662, 33372, 29397, 24538, 25341, 34438, 28124, 23502, 25242, 24627, 23365, 25675]) },
    { glAccount: "6250-8502", label: "Cleaning", values: zip(YEARS_4050, [55088, 61600, 64281, 54108, 53443, 68662, 46316, 49831, 64802, 47422, 47547, 51110, 53042, 53326, 54797]) },
    { glAccount: "6610-8502-95", label: "Management Fee (95%)", grossedUp: true, values: zip(YEARS_4050, [39736, 32190, 31443, 31662, 43909, 41811, 41412, 38567, 43023, 41208, 41446, 42704, 40931, 40934, 45903]) },
    { glAccount: "6250-8502-95", label: "Cleaning (95%)", grossedUp: true, values: zip(YEARS_4050, [55088, 61600, 64281, 54108, 70317, 97656, 78166, 75838, 80957, 69484, 83849, 86467, 88158, 93423, 97970]) },
    { glAccount: "6120-8501", label: "Electric", separateCharge: true, values: { "2019": 78690, "2020": 75005, "2021": 78019, "2024": 88139, "2025": 105306 } },
  ],
  updatedAt: "2026-02-03",
};

// 4060 — Building 6 (NI LLC). No operating-expense data for 2011 or 2014
// (RET is still on file for those years); updated 2/3/2026 with 2025
// actuals and 2025 electric. Occupancy through 2025. 2022 (every line) and
// 2023 (salaries, snow) are the year-end books, corrected 12/22/26 for 2026 on;
// the 2025 statements keep the old figures (`lib/cam/office/billedBases.ts`).
const YEARS_4060 = [
  2009, 2010, 2012, 2013, 2015, 2016, 2017,
  2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025,
];

const SEED_4060: PropertyExpenses = {
  propertyCode: "4060",
  rentableSqft: 107890,
  opEx: zip(YEARS_4060, [
    472477, 492653, 504873, 473863, 506628, 515550, 555772, 537561,
    508474, 478226, 559345, 597316, 543735, 572157, 618019,
  ]),
  opExGrossedUp: zip(YEARS_4060, [
    472477, 492653, 504873, 511679, 526089, 536819, 555772, 537561,
    534668, 496010, 574146, 613943, 582943, 639534, 671051,
  ]),
  ret: {
    "2009": 251384, "2010": 266488, "2011": 299934, "2012": 309644,
    "2013": 311802, "2014": 286987, "2015": 237358, "2016": 278356,
    "2017": 280514, "2018": 284830, "2019": 252599, "2020": 232114,
    "2021": 232115, "2022": 233285, "2023": 233969, "2024": 195511,
    "2025": 184967,
  },
  occupancyPct: {
    "2013": 80, "2015": 87, "2016": 87, "2019": 85, "2020": 87,
    "2021": 89, "2022": 89, "2023": 81, "2024": 73, "2025": 77,
  },
  occupancyMonthly: {
    "2013": [86312, 86312, 86312, 86312, 86312, 86312, 86312, 86312, 86312, 86312, 86312, 86312],
    "2015": [95567, 94444, 94444, 93025, 93618, 93618, 93618, 93618, 93618, 93618, 93618, 92226],
    "2016": [92226, 92226, 92226, 92226, 94388, 94388, 94388, 94388, 94388, 94388, 94388, 94388],
    "2019": [89976, 89976, 89976, 91074, 91074, 92677, 92677, 92677, 92677, 92677, 92677, 92677],
    "2020": [94669, 94699, 95541, 95541, 95541, 95541, 93983, 93983, 93983, 90875, 93390, 93390],
    "2021": [95975, 95975, 95975, 95975, 95975, 95975, 95975, 95975, 96905, 96905, 98003, 97046],
    "2022": [97046, 97046, 97046, 94364, 94364, 94364, 94364, 94364, 94364, 98003, 98003, 98003],
    "2023": [95451, 95451, 95451, 87005, 88171, 87214, 84532, 84532, 85755, 83193, 84065, 81864],
    "2024": [84065, 74279, 74279, 76271, 75302, 75302, 75302, 78941, 81526, 81526, 81526, 81526],
    "2025": [83355, 83355, 87073, 87073, 87073, 87073, 87073, 87073, 87073, 87073, 87073, 51202],
  },
  lines: [
    { glAccount: "6130-8502", label: "Water / Sewer", values: zip(YEARS_4060, [18870, 21511, 24353, 22088, 25814, 29973, 31287, 24612, 25267, 28806, 22775, 36471, 32569, 48470, 28834]) },
    { glAccount: "6220-8502", label: "Building Maintenance", values: zip(YEARS_4060, [104787, 94956, 94434, 93778, 100975, 117592, 166775, 124139, 117425, 117404, 135176, 137047, 135442, 145583, 168591]) },
    { glAccount: "6030-8502", label: "Maintenance Salaries", values: zip(YEARS_4060, [33418, 30973, 35647, 33533, 33019, 36204, 37379, 35776, 36777, 35363, 28347, 19181, 14520, 14760, 18600]) },
    { glAccount: "6270-8502", label: "Trash Removal", values: zip(YEARS_4060, [8137, 8100, 12432, 12239, 15080, 11454, 13373, 17065, 14927, 10337, 16217, 16254, 16585, 20138, 25494]) },
    { glAccount: "6360-8502", label: "Parking Lot Maint.", values: zip(YEARS_4060, [8303, 22717, 14958, 10797, 13111, 7789, 3251, 10833, 9553, 5126, 9179, 50500, 11990, 14384, 17074]) },
    { glAccount: "6350-8502", label: "Security", values: zip(YEARS_4060, [18649, 18755, 18666, 20680, 21190, 21350, 21688, 20388, 15597, 18427, 17465, 10793, 7038, 5483, 10540]) },
    { glAccount: "6370-8502", label: "Snow Removal", values: zip(YEARS_4060, [25145, 28762, 22358, 21025, 36903, 9216, 9568, 26805, 8850, 6166, 30174, 12921, 0, 16814, 22092]) },
    { glAccount: "6380-8502", label: "Landscaping", values: zip(YEARS_4060, [23448, 29325, 17810, 32747, 27759, 31209, 26286, 37013, 25238, 22441, 30501, 23403, 38043, 28514, 32876]) },
    { glAccount: "6510-8502", label: "Insurance", values: zip(YEARS_4060, [24606, 21881, 24601, 25286, 24090, 25094, 31109, 23788, 31547, 30576, 35916, 47244, 54714, 59730, 61341]) },
    { glAccount: "6610-8502", label: "Management Fee", values: zip(YEARS_4060, [84223, 89411, 106391, 81381, 83783, 84992, 85565, 88693, 89349, 76243, 84407, 87754, 88912, 78942, 82003]) },
    { glAccount: "6250-8502", label: "Cleaning", values: zip(YEARS_4060, [122891, 126262, 133223, 120309, 124904, 140677, 129491, 128449, 133944, 127338, 149188, 155748, 143922, 139339, 150573]) },
    { glAccount: "6610-8502-95", label: "Management Fee (95%)", grossedUp: true, values: zip(YEARS_4060, [84223, 89411, 106391, 96640, 91596, 93003, 85565, 88693, 99830, 82903, 89755, 93746, 103884, 103309, 100702]) },
    { glAccount: "6250-8502-95", label: "Cleaning (95%)", grossedUp: true, values: zip(YEARS_4060, [122891, 126262, 133223, 142867, 136552, 153936, 129491, 128449, 149656, 138462, 158641, 166383, 168158, 182349, 184907]) },
    { glAccount: "6120-8502", label: "Electric", separateCharge: true, values: { "2025": 323045 } },
  ],
  updatedAt: "2026-12-22",
};

// 4070 — Building 7 (NI LLC). Workbook only carries 2014, 2016 and
// 2018-2025; updated 2/3/2026 with 2025 actuals. No Condo line.
// Occupancy through 2025.
const YEARS_4070 = [2014, 2016, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];

const SEED_4070: PropertyExpenses = {
  propertyCode: "4070",
  rentableSqft: 61508,
  opEx: zip(YEARS_4070, [
    287388, 246459, 325443, 322698, 308242, 343463, 348227, 329075, 328357, 337851,
  ]),
  opExGrossedUp: zip(YEARS_4070, [
    287388, 246459, 337511, 342262, 320595, 349109, 362431, 355021, 369699, 386122,
  ]),
  ret: zip(YEARS_4070, [
    158076, 152540, 156230, 159853, 142457, 130169, 130551, 144882, 137584, 151204,
  ]),
  occupancyPct: {
    "2018": 86, "2019": 82, "2020": 87, "2021": 91, "2022": 86,
    "2023": 79, "2024": 70, "2025": 67,
  },
  occupancyMonthly: {
    "2018": [51571, 51571, 52823, 52823, 52823, 52823, 52823, 52823, 52823, 54499, 54499, 54499],
    "2019": [49336, 49336, 49336, 51143, 51143, 51143, 51143, 51143, 48431, 50156, 50156, 52823],
    "2020": [52823, 52823, 52823, 52823, 52823, 52823, 52823, 52823, 52823, 54499, 54499, 54499],
    "2021": [54499, 54499, 54499, 54499, 54499, 56192, 58196, 58196, 58196, 56548, 56548, 56548],
    "2022": [56548, 61508, 61508, 54717, 54717, 54713, 52942, 52942, 52942, 34998, 48167, 48167],
    "2023": [49938, 48290, 48290, 48290, 48290, 48290, 48290, 48290, 49938, 49938, 48213, 44352],
    "2024": [48213, 42581, 42581, 42581, 42581, 43272, 42581, 45043, 45043, 39227, 40952, 40952],
    "2025": [40952, 40952, 40952, 40952, 40952, 40952, 40952, 40952, 40952, 40952, 42645, 42645],
  },
  lines: [
    { glAccount: "6130-8502", label: "Water / Sewer", values: zip(YEARS_4070, [12548, 11604, 15067, 15805, 15875, 14312, 16445, 18155, 19544, 18116]) },
    { glAccount: "6220-8502", label: "Building Maintenance", values: zip(YEARS_4070, [68194, 25862, 83064, 73961, 73014, 88823, 77866, 84596, 84521, 87896]) },
    { glAccount: "6030-8502", label: "Maintenance Salaries", values: zip(YEARS_4070, [18048, 20711, 20475, 21047, 20238, 16380, 10959, 8280, 8280, 10608]) },
    { glAccount: "6270-8502", label: "Trash Removal", values: zip(YEARS_4070, [10565, 9410, 14078, 16535, 13532, 14211, 17738, 18730, 22078, 25699]) },
    { glAccount: "6360-8502", label: "Parking Lot Maint.", values: zip(YEARS_4070, [10193, 5493, 7090, 16186, 3010, 6459, 25304, 5794, 7505, 8269]) },
    { glAccount: "6350-8502", label: "Security", values: zip(YEARS_4070, [11103, 12693, 11346, 8645, 10237, 10774, 7580, 3910, 3046, 5856]) },
    { glAccount: "6370-8502", label: "Snow Removal", values: zip(YEARS_4070, [23415, 16261, 14892, 7957, 3436, 9531, 7178, 0, 9341, 12273]) },
    { glAccount: "6380-8502", label: "Landscaping", values: zip(YEARS_4070, [20817, 26802, 28024, 22167, 25698, 23964, 26046, 33766, 25160, 18482]) },
    { glAccount: "6510-8502", label: "Insurance", values: zip(YEARS_4070, [13569, 13105, 12870, 16916, 16488, 24640, 25371, 31164, 34023, 34920]) },
    { glAccount: "6610-8502", label: "Management Fee", values: zip(YEARS_4070, [30126, 28295, 42921, 43561, 48560, 48786, 50528, 43983, 38395, 39678]) },
    { glAccount: "6250-8502", label: "Cleaning", values: zip(YEARS_4070, [68810, 76223, 75616, 79918, 78156, 85581, 83211, 80696, 76464, 76054]) },
    { glAccount: "6610-8502-95", label: "Management Fee (95%)", grossedUp: true, values: zip(YEARS_4070, [30126, 28295, 47291, 50463, 53294, 50836, 55894, 53135, 52214, 56228]) },
    { glAccount: "6250-8502-95", label: "Cleaning (95%)", grossedUp: true, values: zip(YEARS_4070, [68810, 76223, 83314, 92580, 85775, 89177, 92049, 97489, 103986, 107775]) },
    { glAccount: "6120-8502", label: "Electric", separateCharge: true, values: { "2019": 107804, "2020": 80885, "2021": 85849, "2022": 109580, "2023": 85849, "2024": 125825, "2025": 134254 } },
  ],
  updatedAt: "2026-02-03",
};

// 4080 — Building 8 (NI LLC). No operating-expense data for 2016. RET
// history goes back to 2005 (2009 picked up from a separate pull;
// 2016 was a literal $0 in the source — treated as missing). No Condo
// line. Maintenance Salaries had no 2020 entry, seeded as $0.
// Occupancy through 2025.
// 2022 IS THE YEAR-END BOOKS (owner, 12/22/26: "Correct 2022 base year"): the
// workbook's 2022 column was a budget, the same figures as its 2023 one, and it
// is Reliant Care's and BEK Trans's base year. Each line is 4080's column of the
// 12/31/2022 trial balance (whose fund totals the final workpapers repeat); the
// occupancy is the twelve 2022 leasing status reports; the 95% lines are the
// books x 95% / that year's average occupancy (57.0%), as every other year's.
// 2023 IS THE BOOKS TOO, FOR 2026 ON (owner, 12/22/26): it was that same budget
// and is five tenants' base year. The 2025 statements keep the figures they were
// billed on (`lib/cam/office/billedBases.ts`).
const YEARS_4080 = [
  2005, 2010, 2011, 2012, 2013, 2014, 2015,
  2017, 2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025,
];

const SEED_4080: PropertyExpenses = {
  propertyCode: "4080",
  rentableSqft: 127848,
  opEx: zip(YEARS_4080, [
    571375, 601864, 674000, 627950, 598772, 604006, 631571, 642691,
    667644, 676252, 510144, 646121, 634258, 722518, 708018, 657621,
  ]),
  opExGrossedUp: zip(YEARS_4080, [
    571375, 652673, 674000, 627950, 646345, 651514, 631571, 642691,
    686112, 702250, 617730, 740222, 768853, 836964, 861396, 792122,
  ]),
  ret: {
    "2005": 322177,
    "2009": 294050,
    "2010": 311949,
    "2011": 349025,
    "2012": 363088,
    "2013": 365645,
    "2014": 337519,
    "2015": 323455,
    // 2016 intentionally omitted — source carried a literal $0 which
    // reads as "data missing" rather than a real $0 assessment.
    "2017": 332405,
    "2018": 337519,
    "2019": 342837,
    "2020": 348382,
    "2021": 320970,
    "2022": 321911,
    "2023": 262276,
    "2024": 233111,
    "2025": 257813,
  },
  occupancyPct: {
    "2010": 80, "2013": 80, "2014": 80, "2016": 95, "2018": 89, "2019": 86,
    "2020": 56, "2021": 65, "2022": 57, "2023": 59, "2024": 53, "2025": 58,
  },
  occupancyMonthly: {
    "2010": [102278, 102278, 102278, 102278, 102278, 102278, 102278, 102278, 102278, 102278, 102278, 102278],
    "2013": [102278, 102278, 102278, 102278, 102278, 102278, 102278, 102278, 102278, 102278, 102278, 102278],
    "2014": [102278, 102278, 102278, 102278, 102278, 102278, 102278, 102278, 102278, 102278, 102278, 102278],
    "2016": [121132, 121132, 121132, 121132, 121132, 121132, 121132, 122161, 121955, 121955, 121955, 121955],
    "2018": [115594, 115594, 115594, 115594, 112145, 112145, 112145, 114060, 114060, 114060, 114060, 114060],
    "2019": [114060, 115522, 115522, 108861, 108861, 107832, 107832, 107832, 105527, 105527, 108976],
    "2020": [113600, 113600, 113600, 49091, 49091, 49091, 49091, 49081, 49091, 67482, 67482, 82056],
    "2021": [82056, 83085, 83085, 79485, 79485, 79485, 83928, 83928, 83928, 83928, 83928, 83928],
    "2022": [77267, 72430, 72430, 72430, 71401, 68144, 68144, 71689, 75289, 75289, 75289, 75289],
    "2023": [75289, 85111, 85111, 86573, 86573, 86573, 65735, 65735, 65735, 65735, 70344, 65735],
    "2024": [65735, 65735, 65735, 68992, 68992, 68992, 68992, 68992, 68992, 68992, 65543, 65543],
    "2025": [74208, 74208, 74208, 74208, 74208, 74208, 74208, 73179, 73179, 73179, 73179, 76628],
  },
  lines: [
    { glAccount: "6130-8502", label: "Water / Sewer", values: zip(YEARS_4080, [16630, 26367, 25281, 31755, 28857, 27923, 26533, 22502, 20983, 15467, 20701, 15447, 24948, 28641, 23900, 19469]) },
    { glAccount: "6220-8502", label: "Building Maintenance", values: zip(YEARS_4080, [129696, 114791, 104550, 110164, 119519, 105895, 134234, 91923, 130855, 135560, 160180, 193088, 182900, 318708, 284987, 211156]) },
    { glAccount: "6030-8502", label: "Maintenance Salaries", values: zip(YEARS_4080, [40907, 37064, 37674, 42263, 39857, 37739, 39345, 44063, 42186, 43368, 0, 33502, 22668, 17160, 23476, 22044]) },
    { glAccount: "6270-8502", label: "Trash Removal", values: zip(YEARS_4080, [7040, 9954, 13331, 13457, 16438, 14692, 16580, 18593, 20820, 19606, 11890, 16365, 17810, 17724, 21197, 26691]) },
    { glAccount: "6360-8502", label: "Parking Lot Maint.", values: zip(YEARS_4080, [39274, 26636, 79819, 30643, 15315, 17493, 27434, 50022, 32219, 86034, 61688, 42149, 52481, 16529, 20322, 19749]) },
    { glAccount: "6350-8502", label: "Security", values: zip(YEARS_4080, [23860, 21623, 22686, 22231, 24321, 22939, 25216, 25696, 24156, 18493, 21840, 20610, 16995, 8341, 6499, 12492]) },
    { glAccount: "6370-8502", label: "Snow Removal", values: zip(YEARS_4080, [38601, 28495, 45229, 25991, 25241, 48229, 36848, 26009, 31769, 20311, 7146, 34919, 15314, 0, 19928, 26183]) },
    { glAccount: "6380-8502", label: "Landscaping", values: zip(YEARS_4080, [36795, 40479, 40865, 37329, 44912, 45289, 39810, 42802, 50659, 58990, 39826, 48581, 43963, 64403, 45377, 37882]) },
    { glAccount: "6510-8502", label: "Insurance", values: zip(YEARS_4080, [38831, 25480, 27117, 28656, 30598, 30435, 28388, 38540, 27826, 36539, 35328, 42016, 54933, 63947, 69791, 71737]) },
    { glAccount: "6610-8502", label: "Management Fee", values: zip(YEARS_4080, [72652, 120857, 133032, 129407, 94257, 114704, 112800, 117788, 120588, 107350, 59783, 74486, 79939, 63337, 62553, 67381]) },
    { glAccount: "6250-8502", label: "Cleaning", values: zip(YEARS_4080, [127089, 150118, 144416, 156054, 159457, 138668, 144383, 164753, 165583, 134534, 91762, 124958, 122307, 123728, 129988, 142838]) },
    { glAccount: "6610-8502-95", label: "Management Fee (95%)", grossedUp: true, values: zip(YEARS_4080, [72652, 143518, 133032, 129407, 111931, 136212, 112800, 117788, 128370, 118888, 102225, 109630, 133139, 102086, 112383, 110492]) },
    { glAccount: "6250-8502-95", label: "Cleaning (95%)", grossedUp: true, values: zip(YEARS_4080, [127089, 178266, 144416, 156054, 189356, 164669, 144383, 164753, 176269, 148994, 156906, 183916, 203702, 199425, 233536, 234228]) },
    { glAccount: "6120-8502", label: "Electric", separateCharge: true, values: { "2019": 294383, "2020": 226150, "2021": 223360, "2025": 366813 } },
  ],
  updatedAt: "2026-12-22",
};

// 40A0 — Kor Center A (NI LLC). Workbook carries 2017, 2021-2025. Occupancy
// runs in the high 90s; 2022 average not on file. RET on file for all years
// except 2022. 2023 is the year-end books, corrected 12/22/26 for 2026 on; the
// 2025 statements keep the old column (`lib/cam/office/billedBases.ts`).
const YEARS_40A0 = [2017, 2021, 2022, 2023, 2024, 2025];

const SEED_40A0: PropertyExpenses = {
  propertyCode: "40A0",
  rentableSqft: 15083,
  opEx: zip(YEARS_40A0, [61616, 89195, 95514, 93044, 108979, 105778]),
  opExGrossedUp: zip(YEARS_40A0, [60910, 88051, 95514, 91191, 107601, 104293]),
  ret: {
    "2017": 25038, "2021": 26600, "2023": 27000, "2024": 24756, "2025": 29026,
  },
  occupancyPct: { "2017": 98, "2021": 98, "2023": 99, "2024": 98, "2025": 98 },
  occupancyMonthly: {
    "2017": [14434, 14434, 14434, 14434, 14434, 14434, 15083, 15083, 15083, 15083, 15083, 15083],
    "2021": [14434, 14434, 14434, 14434, 14434, 14434, 15083, 15083, 15083, 15083, 15083, 15083],
    "2023": [15083, 15083, 15083, 15083, 15083, 15083, 15083, 14087, 15083, 15083, 15083, 15083],
    "2024": [15083, 15083, 15083, 15083, 15083, 15083, 15083, 14444, 14444, 14444, 14444, 14444],
    "2025": [14444, 14444, 14444, 14444, 14444, 15083, 15083, 15083, 15083, 15083, 15083, 15083],
  },
  lines: [
    { glAccount: "6130-8502", label: "Water / Sewer", values: zip(YEARS_40A0, [2745, 1148, 1312, 1577, 1556, 1840]) },
    { glAccount: "6220-8502", label: "Building Maintenance", values: zip(YEARS_40A0, [8618, 18314, 16950, 20556, 25462, 15108]) },
    { glAccount: "6030-8502", label: "Maintenance Salaries", values: zip(YEARS_40A0, [5207, 4160, 4069, 2040, 2160, 2604]) },
    { glAccount: "6270-8502", label: "Trash Removal", values: zip(YEARS_40A0, [8100, 11316, 14171, 15083, 18420, 21136]) },
    { glAccount: "6360-8502", label: "Parking Lot Maint.", values: zip(YEARS_40A0, [1179, 594, 3287, 1262, 1843, 2205]) },
    { glAccount: "6350-8502", label: "Security", values: zip(YEARS_40A0, [3203, 2830, 1412, 1043, 812, 1561]) },
    { glAccount: "6370-8502", label: "Snow Removal", values: zip(YEARS_40A0, [2323, 2541, 4374, 0, 2491, 3273]) },
    { glAccount: "6380-8502", label: "Landscaping", values: zip(YEARS_40A0, [2506, 3305, 2548, 2381, 6011, 4317]) },
    { glAccount: "6510-8502", label: "Insurance", values: zip(YEARS_40A0, [3500, 5678, 6480, 7682, 8387, 8619]) },
    { glAccount: "6610-8502", label: "Management Fee", values: zip(YEARS_40A0, [8006, 16121, 17643, 16482, 16332, 18644]) },
    { glAccount: "6250-8502", label: "Cleaning", values: zip(YEARS_40A0, [16229, 23188, 23268, 24938, 25503, 26471]) },
    { glAccount: "6610-8502-95", label: "Management Fee (95%)", grossedUp: true, values: zip(YEARS_40A0, [7773, 15652, 17643, 15745, 15794, 18030]) },
    { glAccount: "6250-8502-95", label: "Cleaning (95%)", grossedUp: true, values: zip(YEARS_40A0, [15757, 22513, 23268, 23822, 24663, 25599]) },
    { glAccount: "6120-8501", label: "Electric", separateCharge: true, values: { "2021": 22058, "2023": 24875, "2024": 27413, "2025": 31802 } },
  ],
  updatedAt: "2026-12-22",
};

// 40B0 — Kor Center B (NI LLC). Workbook carries 2018-2025. 2024 occupancy
// collapsed to ~1,063 SF (low-occupancy year), so the 95% gross-up of Mgmt
// Fee and Cleaning balloons — that's per the workbook, not a typo.
const YEARS_40B0 = [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];

const SEED_40B0: PropertyExpenses = {
  propertyCode: "40B0",
  rentableSqft: 12978,
  opEx: zip(YEARS_40B0, [59337, 52445, 55557, 58649, 64700, 39389, 55577, 50175]),
  opExGrossedUp: zip(YEARS_40B0, [59337, 52445, 55489, 60586, 64281, 40020, 194765, 49816]),
  ret: {
    "2020": 20744, "2021": 22570, "2022": 22636, "2023": 23300, "2024": 23856, "2025": 24934,
  },
  occupancyPct: { "2020": 95, "2021": 85, "2022": 97, "2023": 91, "2024": 11, "2025": 97 },
  occupancyMonthly: {
    "2020": [12978, 12978, 12978, 12978, 12978, 12978, 12978, 12978, 12978, 10584, 10584, 10584],
    "2021": [10584, 10584, 10584, 10584, 10584, 10584, 10584, 10584, 10584, 10584, 12978, 12978],
    "2022": [12978, 12978, 12978, 12978, 12978, 12978, 12978, 12978, 10584, 10584, 12978, 12978],
    "2023": [10584, 10584, 10584, 10584, 10584, 12978, 12978, 12978, 12978, 10584, 12978, 12978],
    "2024": [1063, 1063, 1063, 1063, 1063, 1063, 1063, 1063, 1063, 1063, 3457, 3457],
    "2025": [12978, 12978, 12978, 12978, 12978, 12978, 12978, 12978, 12978, 12978, 10584, 10584],
  },
  lines: [
    { glAccount: "6130-8502", label: "Water / Sewer", values: zip(YEARS_40B0, [5849, 4937, 8045, 11007, 20227, 4068, 8875, 4315]) },
    { glAccount: "6220-8502", label: "Building Maintenance", values: zip(YEARS_40B0, [16730, 15612, 16210, 11512, 7220, 10756, 5384, 3980]) },
    { glAccount: "6030-8502", label: "Maintenance Salaries", values: zip(YEARS_40B0, [4277, 4394, 4225, 3306, 2496, 1800, 2400, 2232]) },
    { glAccount: "6270-8502", label: "Trash Removal", values: zip(YEARS_40B0, [105, 254, 1466, 381, 47, 39, 28, 12]) },
    { glAccount: "6360-8502", label: "Parking Lot Maint.", values: zip(YEARS_40B0, [521, 390, 517, 663, 3518, 0, 8119, 7054]) },
    { glAccount: "6350-8502", label: "Security", values: zip(YEARS_40B0, [2279, 1719, 2048, 1982, 956, 782, 609, 1171]) },
    { glAccount: "6370-8502", label: "Snow Removal", values: zip(YEARS_40B0, [2978, 1904, 568, 4714, 1436, 0, 1868, 2455]) },
    { glAccount: "6380-8502", label: "Landscaping", values: zip(YEARS_40B0, [5481, 1217, 2601, 5612, 1898, 1761, 2336, 3429]) },
    { glAccount: "6510-8502", label: "Insurance", values: zip(YEARS_40B0, [2384, 3393, 3024, 3666, 5831, 6623, 7232, 7427]) },
    { glAccount: "6610-8502", label: "Management Fee", values: zip(YEARS_40B0, [13146, 12139, 12747, 13174, 13528, 12585, 12539, 13592]) },
    { glAccount: "6250-8502", label: "Cleaning", values: zip(YEARS_40B0, [5587, 6486, 4106, 2632, 7545, 975, 6187, 4509]) },
    { glAccount: "6610-8502-95", label: "Management Fee (95%)", grossedUp: true, values: zip(YEARS_40B0, [13146, 12139, 12695, 14789, 13259, 13170, 105741, 13322]) },
    { glAccount: "6250-8502-95", label: "Cleaning (95%)", grossedUp: true, values: zip(YEARS_40B0, [5587, 6486, 4089, 2955, 7395, 1021, 52173, 4419]) },
    { glAccount: "6120-8501", label: "Electric", separateCharge: true, values: { "2020": 70, "2021": 318, "2022": 0, "2023": 0, "2024": 0, "2025": 134 } },
  ],
  updatedAt: "2026-02-03",
};

// 40C0 — Kor Center C (NI LLC). Workbook carries 2018-2025; many lines are
// sparse so most amounts are seeded as zero where the workbook is blank.
// Average occupancy is not tracked on the workbook (no monthly SF rows).
// 2023 saw a one-time Condo charge ($10,512). RET only on file for 2025.
const YEARS_40C0 = [2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025];

const SEED_40C0: PropertyExpenses = {
  propertyCode: "40C0",
  rentableSqft: 18000,
  opEx: zip(YEARS_40C0, [21530, 35528, 34529, 39168, 37279, 33869, 35689, 44075]),
  opExGrossedUp: zip(YEARS_40C0, [21530, 35528, 34529, 39168, 37279, 33869, 35689, 44075]),
  ret: { "2025": 34210 },
  occupancyPct: {},
  occupancyMonthly: {},
  lines: [
    { glAccount: "6130-8502", label: "Water / Sewer", values: zip(YEARS_40C0, [0, 0, 0, 0, 0, 0, 0, 0]) },
    { glAccount: "6220-8502", label: "Building Maintenance", values: zip(YEARS_40C0, [5341, 7003, 6502, 9504, 5255, 0, 4070, 4644]) },
    { glAccount: "6030-8502", label: "Maintenance Salaries", values: zip(YEARS_40C0, [0, 6227, 5988, 1755, 1755, 10769, 0, 0]) },
    { glAccount: "6270-8502", label: "Trash Removal", values: zip(YEARS_40C0, [0, 105, 176, 0, 0, 0, 60, 0]) },
    { glAccount: "6360-8502", label: "Parking Lot Maint.", values: zip(YEARS_40C0, [761, 647, 989, 830, 2167, 0, 2269, 2756]) },
    { glAccount: "6350-8502", label: "Security", values: zip(YEARS_40C0, [3751, 2913, 3413, 3081, 1681, 0, 1015, 1952]) },
    { glAccount: "6370-8502", label: "Snow Removal", values: zip(YEARS_40C0, [4964, 3174, 698, 6385, 4799, 1303, 3114, 4091]) },
    { glAccount: "6380-8502", label: "Landscaping", values: zip(YEARS_40C0, [3154, 1653, 3547, 3565, 2549, 0, 3346, 8157]) },
    { glAccount: "6510-8502", label: "Insurance", values: zip(YEARS_40C0, [3559, 4672, 4212, 5012, 7188, 2372, 9731, 10005]) },
    { glAccount: "6610-8502", label: "Management Fee", values: zip(YEARS_40C0, [0, 8605, 9004, 9036, 11885, 8912, 12084, 12470]) },
    { glAccount: "6990-8502", label: "Condo", values: zip(YEARS_40C0, [0, 0, 0, 0, 0, 10512, 0, 0]) },
    { glAccount: "6250-8502", label: "Cleaning", values: zip(YEARS_40C0, [0, 529, 0, 0, 0, 0, 0, 0]) },
    { glAccount: "6610-8502-95", label: "Management Fee (95%)", grossedUp: true, values: zip(YEARS_40C0, [0, 8605, 9004, 9036, 11885, 8912, 12084, 12470]) },
    { glAccount: "6250-8502-95", label: "Cleaning (95%)", grossedUp: true, values: zip(YEARS_40C0, [0, 529, 0, 0, 0, 0, 0, 0]) },
  ],
  updatedAt: "2026-02-03",
};

/** Seeded expense history, keyed by property code. */
export const SEED_EXPENSES: Record<string, PropertyExpenses> = {
  "3610": SEED_3610,
  "3620": SEED_3620,
  "3640": SEED_3640,
  "4050": SEED_4050,
  "4060": SEED_4060,
  "4070": SEED_4070,
  "4080": SEED_4080,
  "40A0": SEED_40A0,
  "40B0": SEED_40B0,
  "40C0": SEED_40C0,
};
