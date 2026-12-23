// NON-REIMBURSABLE UTILITIES ARE THE VACANT SPACE'S (owner). A leased suite's
// utilities are the tenant's, so what the landlord pays on this line is the
// electric, gas and water for the space nobody is leasing — which makes it a
// RATE on vacant square feet, not last year's bill grown 3%:
//
//     month = vacant SF that month × $/SF/yr ÷ 12
//
// A suite is vacant in a month it pays no rent — the same rule occupancy uses —
// so a lease-up assumption starting in June takes that suite off the line from
// June. The rate is typed on the line (stored in the typed-month store under
// `<section>::<label>#@psf`, month 0, in CENTS — the store keeps whole numbers); until it is, it defaults to this year's
// line over today's vacant SF, so the line starts where this year runs.
//
// Pure — the draft passes the rent rows and the typed doc in — so it is tested
// directly.

import type { RentRow } from "./leaseRevenue";
import { snapshotMonthKey } from "@/lib/rentroll/snapshot";
import { lineKey, type LineOverrides } from "./lineOverrides";

/** The sub-key the rate is stored under, beside the line's own typed months. */
export const RATE_ACCOUNT = "@psf";

export const rateKey = (section: string, label: string) => `${lineKey(section, label)}#${RATE_ACCOUNT}`;

/** The one line this applies to: non-reimbursable Utilities (6110/6120/6130-8501). */
export function isVacancyUtilitiesLine(role: string, label: string): boolean {
  return role === "non-reimbursable-expense" && /^\s*utilities\b/i.test(label);
}

/** Each suite once — a suite can appear on more than one rent row. */
function suites(rows: RentRow[]): RentRow[] {
  const seen = new Map<string, RentRow>();
  for (const r of rows) {
    if (!(r.sqft > 0)) continue;
    const k = String(r.unitRef).trim().toUpperCase();
    const hit = seen.get(k);
    if (!hit) { seen.set(k, { ...r, months: r.months.slice() }); continue; }
    hit.months = hit.months.map((v, i) => v + (r.months[i] || 0));
  }
  return [...seen.values()];
}

/** Vacant SF in each month: every suite paying no rent that month — but not a
 *  free month inside a lease in place (K & G at 7300, January 2027): the
 *  tenant is there and pays its own utilities. */
export function vacantSfByMonth(rows: RentRow[]): number[] {
  const all = suites(rows);
  const freeMonth = (r: RentRow, i: number) => !!r.tenant && r.status === "contracted" && r.months.some((v, j) => j > i && (v || 0) > 0.5);
  return Array.from({ length: 12 }, (_, i) => all.reduce((a, r) => a + ((r.months[i] || 0) > 0.5 || freeMonth(r, i) ? 0 : r.sqft), 0));
}

/** Vacant SF on today's roll — what this year's utilities were paid on. */
export function vacantSfToday(rows: RentRow[]): number {
  return suites(rows).reduce((a, r) => a + (r.status === "vacant" || r.status === "lease-up" ? r.sqft : 0), 0);
}

/** Each budget month's occupancy (0–1) off the draft's rent rows: a suite is
 *  occupied in a month it pays rent, as Occupancy % reads. */
export function rowOccupancy(rows: RentRow[]): number[] {
  const by = new Map<string, { sqft: number; months: number[] }>();
  for (const r of rows) {
    if (!(r.sqft > 0) || r.rentOnly) continue;
    const k = String(r.unitRef).trim().toUpperCase(), hit = by.get(k);
    if (hit) hit.months = hit.months.map((v, i) => v + (r.months[i] || 0));
    else by.set(k, { sqft: r.sqft, months: r.months.slice() });
  }
  const all = [...by.values()], total = all.reduce((a, s) => a + s.sqft, 0);
  return total > 0 ? Array.from({ length: 12 }, (_, i) => all.reduce((a, s) => a + ((s.months[i] || 0) > 0.5 ? s.sqft : 0), 0) / total) : [];
}

/** The property's AVERAGE vacant SF over a year's months, read off the
 *  monthly rent-roll snapshots (each month the newest roll at or before it;
 *  a month before any roll is left out, never back-filled). The denominator
 *  of the actual $/SF (owner, 12/18/26: "figure out the actual $psf of vacant
 *  space"). Common area and amenities are never vacant. Null with no roll. */
export function averageVacantSf(
  snapshots: { properties?: any[]; reportTo?: string | null; uploadedAt?: string | null }[],
  code: string, year: number, throughMonth = 12,
): number | null {
  const want = String(code).toUpperCase();
  const keyed = snapshots
    .filter((s) => s && Array.isArray(s.properties))
    .map((s) => ({ key: snapshotMonthKey(s as any), props: s.properties as any[] }))
    .sort((a, b) => a.key.localeCompare(b.key));
  const vals: number[] = [];
  for (let m = 1; m <= Math.min(12, Math.max(1, throughMonth)); m++) {
    const month = `${year}-${String(m).padStart(2, "0")}`;
    let prop: any = null;
    for (const s of keyed) {
      if (s.key > month) break;
      const hit = s.props.find((p) => String(p?.propertyCode ?? "").toUpperCase() === want);
      if (hit) prop = hit;
    }
    if (!prop) continue;
    vals.push((prop.units ?? []).reduce((a: number, u: any) =>
      a + (u.isVacant && !u.amenity && !u.commonArea ? Number(u.sqft) || 0 : 0), 0));
  }
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}

/** This year's line over today's vacant SF, to the cent — null with no vacancy. */
export function defaultRate(basisAnnual: number, sfToday: number): number | null {
  if (!(sfToday > 0)) return null;
  return Math.round((basisAnnual / sfToday) * 100) / 100;
}

export function monthsAt(rate: number, sf: number[]): number[] {
  return sf.map((s) => Math.round((s * rate) / 12));
}

/** The shopping centres share ONE rate (owner): typed on any centre, it is
 *  every centre's. Stored in the typed-month store under this pseudo property. */
export const SC_RATE_SCOPE = "book:shopping-centers";

/** The shopping centres' untyped rate: $1.00/SF/yr of vacant space (owner).
 *  A shut-down space draws minimal power; 1100's vacant bank bill (PECO,
 *  9/2026) puts that at ~$900/yr of fixed customer charge + ~250 kWh/mo at
 *  ~$0.205 — ~$1,500, ~$1.20/SF on ~1,250 SF, less on a larger space. "This
 *  year ÷ today's vacant SF" read $2.01 there because the empty bank was still
 *  drawing ~1,000 kWh a month, which is a thing to fix, not to budget. */
export const SC_DEFAULT_RATE_PSF = 1.0;

/** The business parks work the same way (owner): ONE shared rate, typed on
 *  any park building, under its own pseudo property; untyped, the same
 *  $1.00/SF — a vacant office/flex suite on its own meter draws the fixed
 *  charge and little else. */
export const BP_RATE_SCOPE = "book:business-parks";
export const BP_DEFAULT_RATE_PSF = 1.0;
/** The parks' untyped rate is each building's OWN 2026 actual ÷ its vacant SF
 *  (owner, 12/18/26), the $1.00 only as the fallback. The centres likewise. */
export const BP_RATE_FROM_ACTUALS = true;

/** The shared scope and default for a property's group, or null (a property
 *  outside both keeps its own rate and this year ÷ vacant SF). */
export function sharedRateFor(group: "SC" | "BP" | undefined): { scope: string; fixedDefault: number; label: string; fromActuals?: boolean } | null {
  // The centres too (owner, 12/18/26): each centre's own actual $/SF.
  if (group === "SC") return { scope: SC_RATE_SCOPE, fixedDefault: SC_DEFAULT_RATE_PSF, label: "shopping centres", fromActuals: true };
  if (group === "BP") return { scope: BP_RATE_SCOPE, fixedDefault: BP_DEFAULT_RATE_PSF, label: "business parks", fromActuals: BP_RATE_FROM_ACTUALS };
  return null;
}

export type VacancyUtilities = {
  /** $/SF/yr in use. */
  rate: number;
  rateTyped: boolean;
  /** What the rate defaults to (this year ÷ today's vacant SF, or a fixed rate). */
  defaultRate: number | null;
  /** True when the default is a fixed $/SF (a shared group's) rather than
   *  this year ÷ today's vacant SF. */
  fixedDefault?: boolean;
  /** The group sharing the rate ("shopping centres" / "business parks"). */
  groupLabel?: string;
  /** The vacant SF the actual $/SF was taken over (the year's average). */
  actualSf?: number;
  /** This year's line (the reprojection) — the default's numerator. */
  basisAnnual: number;
  /** Vacant SF by month. */
  sf: number[];
  sfToday: number;
  /** Where a typed rate saves: the book's shared key (every shopping centre),
   *  else the property's own. */
  scope?: string;
};

/** The rate for the line: typed (the shared book rate first, when there is
 *  one), else the default. Null when neither exists — the line then keeps its
 *  figure — unless `always` (the shopping centres), where it starts at $0 so
 *  the line is on the rate and ready to be typed. */
export function resolveRate(
  doc: LineOverrides, section: string, label: string, basisAnnual: number, rows: RentRow[],
  opts?: { bookDoc?: LineOverrides | null; scope?: string; always?: boolean; fixedDefault?: number; groupLabel?: string; fromActuals?: boolean; avgVacantSf?: number | null },
): VacancyUtilities | null {
  const key = rateKey(section, label);
  const typed = opts?.bookDoc?.[key]?.months?.[0] ?? (opts?.bookDoc ? null : doc[key]?.months?.[0]);
  const sfToday = vacantSfToday(rows);
  // FROM ACTUALS (the business parks; owner, 12/18/26: the fixed $1.00 read
  // "way higher than 2026"): this building's own year ÷ its vacant SF, the
  // fixed rate only where it had no vacancy or no charges.
  const actualSf = opts?.avgVacantSf != null && opts.avgVacantSf > 0 ? opts.avgVacantSf : sfToday;
  const actual = opts?.fromActuals && basisAnnual > 0 ? defaultRate(basisAnnual, actualSf) : null;
  const def = actual ?? opts?.fixedDefault ?? defaultRate(basisAnnual, sfToday);
  let rate = typed != null ? Number(typed) / 100 : def;
  if ((rate == null || !Number.isFinite(rate)) && opts?.always) rate = 0;
  if (rate == null || !Number.isFinite(rate)) return null;
  return { rate, rateTyped: typed != null, defaultRate: def, actualSf: actual != null ? Math.round(actualSf) : undefined, fixedDefault: actual == null && opts?.fixedDefault != null, groupLabel: opts?.groupLabel, basisAnnual, sf: vacantSfByMonth(rows), sfToday, scope: opts?.scope };
}
