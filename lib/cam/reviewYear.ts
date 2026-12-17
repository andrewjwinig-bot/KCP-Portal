// THE METHODOLOGY REVIEW for a reconciliation year still to come (owner,
// 12/17/26: "nancy asked if she could review the fixed items already to
// confirm base year resets, lease terms, the snow exclusions … at least we can
// begin the framework of 2026 cam recs"). Each building's tenants for the
// year, off every roll of the year (draftYear.ts), each with the methodology
// the recon will apply — read LIVE from the unit page (the source of truth) and
// last year's reconciliation — and what still needs a decision. Expenses and
// escrow are not here: they move until the year's GLs are in; the terms don't.
//
// Pure: the loader (reviewYearLoad.ts) hands it the inputs.

import type { DraftTenant } from "./draftYear";
import type { CamConfig } from "./config";
import type { OfficeLeaseConfig, ResetInfo, SnowExclusionInfo } from "./office/assemble";
import type { OfficeUnitConfig } from "./office/unitConfig";
import type { RetailRosterUnit } from "./retail/assemble";
import { getCategoryDenominator, isTenantExcluded } from "./propertyRules";
import { leaseAreaFor } from "./leaseArea";

export type ReviewKind = "office" | "retail";

/** One fact the recon will use, said in words. `flag` marks it for a look. */
export type ReviewTerm = { label: string; value: string; flag?: boolean; hint?: string };

export type ReviewTenant = {
  unitRef: string;
  name: string;
  sqft: number;
  status: DraftTenant["status"];
  /** "All year", "Moved in 7/15/2026 · 46%", "Moved out 6/30/2026 · 50%". */
  occupancy: string;
  occPct: number;
  leaseFrom: string | null;
  leaseTo: string | null;
  terms: ReviewTerm[];
  /** What must be settled before the recon — empty when nothing is. */
  todo: string[];
  /** A gross lease / excluded suite: listed, not reconciled. */
  notReconciled?: string;
};

export type ReviewBuilding = {
  code: string;
  name: string;
  kind: ReviewKind;
  year: number;
  /** Last month the year's rolls reach ("2026-12"). */
  rollThrough: string | null;
  tenants: ReviewTenant[];
  /** Last year's tenants not in this year's rolls (left before the year). */
  gone: { unitRef: string; name: string }[];
};

const pct = (n: number | null | undefined, dp = 2) => (n == null ? "—" : `${n.toFixed(dp)}%`);
const sf = (n: number) => `${Math.round(n).toLocaleString("en-US")} SF`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const isoToUS = (iso: string) => { const [y, m, d] = iso.split("-").map(Number); return `${m}/${d}/${y}`; };

export function occupancyText(t: DraftTenant): string {
  const share = `${Math.round(t.occPct * 1000) / 10}%`;
  const parts: string[] = [];
  if (t.movedInUS) parts.push(`In ${t.movedInUS}`);
  if (t.movedOutISO) parts.push(`out ${isoToUS(t.movedOutISO)}`);
  return parts.length ? `${parts.join(", ")} · ${share}` : "All year";
}

function common(t: DraftTenant, year: number): { todo: string[]; terms: ReviewTerm[] } {
  const todo: string[] = [];
  const terms: ReviewTerm[] = [];
  if (t.status === "new") {
    todo.push(t.priorTenant
      ? `New in the suite (was ${t.priorTenant}) — set its methodology from the lease`
      : "New tenant — set its methodology from the lease");
  }
  if (t.priorSqft != null) {
    const lease = leaseAreaFor(t.unitRef);
    terms.push({
      label: "SF",
      value: `${sf(t.priorSqft)} → ${sf(t.sqft)}`,
      flag: true,
      hint: lease ? `Lease: ${lease.source}` : `The ${year - 1} reconciliation used ${sf(t.priorSqft)}; the rent roll now shows ${sf(t.sqft)}. Confirm against the lease.`,
    });
  }
  return { todo, terms };
}

/** An office tenant's terms for the year. */
export function officeTenant(
  t: DraftTenant,
  year: number,
  o: {
    prior?: OfficeLeaseConfig;
    unit?: OfficeUnitConfig;
    metaBaseYear?: number | null;
    reset?: ResetInfo;
    snow?: SnowExclusionInfo;
    excluded?: string;
    /** Terms read from the lease (leaseTermsSeed.ts) — a tenant with no recon yet. */
    lease?: import("./office/leaseTermsSeed").OfficeLeaseTerms;
  },
): ReviewTenant {
  const { todo, terms } = common(t, year);
  const base: ReviewTenant = {
    unitRef: t.unitRef, name: t.name, sqft: t.sqft, status: t.status,
    occupancy: occupancyText(t), occPct: t.occPct, leaseFrom: t.leaseFrom, leaseTo: t.leaseTo, terms, todo,
  };
  if (o.excluded) return { ...base, notReconciled: o.excluded, todo: t.status === "new" ? todo : [] };
  // A tenant new to the suite takes nothing from the last tenant's config.
  const prior = t.status === "continuing" ? o.prior : undefined;
  const share = o.unit?.proRataPct ?? prior?.proRataPct ?? o.lease?.proRataPct ?? null;
  const noStop = !!prior?.noBaseStop;
  terms.unshift({ label: "Share", value: pct(share), flag: share == null, hint: !prior && o.lease ? o.lease.source : undefined });
  if (share == null) todo.push("Pro-rata share not set");

  // The base year in force for the year: a reset already in effect by Jan 1
  // moves it; one dated inside the year splits it.
  let baseYear = prior?.baseYear ?? o.lease?.baseYear ?? (o.metaBaseYear ?? null);
  let baseText: string;
  if (noStop) baseText = "None — full NNN";
  else if (o.reset && o.reset.resetDate <= `${year}-01-01`) {
    baseYear = o.reset.newBaseYear;
    baseText = `${baseYear} (reset ${isoToUS(o.reset.resetDate)} from ${o.reset.originalBaseYear ?? "—"})`;
  } else if (o.reset && o.reset.resetDate.startsWith(String(year))) {
    baseText = `${o.reset.originalBaseYear ?? baseYear ?? "—"} → ${o.reset.newBaseYear} from ${isoToUS(o.reset.resetDate)}`;
  } else baseText = baseYear != null ? String(baseYear) : "—";
  terms.splice(1, 0, { label: "Base year", value: baseText, flag: !noStop && baseYear == null || (o.reset?.resetDate.startsWith(String(year)) ?? false) });
  if (!noStop && baseYear == null) todo.push("Base year not set");
  if (!noStop && baseYear != null && baseYear >= year) todo.push(`Base year ${baseYear} — nothing to recover for ${year}`);

  const aggregate = o.unit?.aggregateBaseYear ?? prior?.aggregateBaseYear ?? o.lease?.aggregateBaseYear ?? false;
  terms.splice(2, 0, { label: "Stop", value: noStop ? "—" : aggregate ? "Total Op Ex" : "Line by line" });
  const grossUp = o.unit?.grossUp ?? prior?.grossUp ?? o.lease?.grossUp ?? null;
  terms.push({ label: "Gross-up", value: grossUp == null ? "—" : grossUp ? "95%" : "No" });
  terms.push({
    label: "Snow",
    value: o.snow
      ? (o.snow.effectiveYear > year ? `Excluded from ${MONTHS[o.snow.effectiveMonth - 1]} ${o.snow.effectiveYear}` : `Excluded from base since ${MONTHS[o.snow.effectiveMonth - 1]} ${o.snow.effectiveYear}`)
      : "In base",
  });
  // What the lease says that no field carries, and where it came from.
  if (!prior && o.lease) {
    for (const n of o.lease.notes) terms.push({ label: "Lease", value: n, flag: true });
    const i = todo.findIndex((x) => x.startsWith("New"));
    if (i >= 0) todo[i] = `New for ${year} — terms read from the lease (${o.lease.source}); confirm, then the ${year} recon uses them`;
  }
  return base;
}

/** A retail tenant's terms for the year. */
export function retailTenant(
  t: DraftTenant,
  year: number,
  r: {
    code: string;
    gla: number;
    config: CamConfig | null;
    prior?: RetailRosterUnit;
    quarterly?: boolean;
  },
): ReviewTenant {
  const { todo, terms } = common(t, year);
  const base: ReviewTenant = {
    unitRef: t.unitRef, name: t.name, sqft: t.sqft, status: t.status,
    occupancy: occupancyText(t), occPct: t.occPct, leaseFrom: t.leaseFrom, leaseTo: t.leaseTo, terms, todo,
  };
  const cfg = r.config;
  if (cfg?.grossLease) return { ...base, notReconciled: "Gross lease — not reconciled" };
  // A new tenant's unit-page config may be the LAST tenant's (it is keyed by
  // suite): say so rather than present it as theirs.
  const inherited = t.status === "new" && !!t.priorTenant && !!cfg;
  const prior = t.status === "continuing" ? r.prior : undefined;
  const share = (cat: "cam" | "ins" | "ret") => {
    const stip = cfg?.[cat]?.stipulatedPrs ?? null;
    const explicit = prior?.[`${cat}Prs` as "camPrs"] ?? null;
    if (stip != null) return { v: stip, how: "per lease" };
    if (explicit != null) {
      // A share keyed on last year's SF moves with the SF.
      const scaled = r.prior && r.prior.sqft > 0 ? explicit * (t.sqft / r.prior.sqft) : explicit;
      return { v: scaled, how: "last year's share" };
    }
    if (isTenantExcluded(r.code, cat, t.name)) return { v: 0, how: "not in the pool" };
    const denom = getCategoryDenominator(r.code, cat, t.name, r.gla);
    return { v: denom > 0 ? (t.sqft / denom) * 100 : null, how: denom > 0 ? `${sf(t.sqft)} ÷ ${sf(denom)}` : "no GLA" };
  };
  for (const [cat, label] of [["cam", "CAM share"], ["ins", "INS share"], ["ret", "RET share"]] as const) {
    const s = share(cat);
    terms.push({ label, value: pct(s.v), hint: s.how, flag: s.v == null });
  }
  const admin = cfg?.cam?.adminFeePct ?? prior?.adminFeePct ?? null;
  terms.push({ label: "Admin fee", value: admin == null ? "None" : `${admin}%` });
  const ex = cfg?.camExcludedLines ?? [];
  terms.push({ label: "Excluded lines", value: ex.length ? ex.join(", ") : "None" });
  const aex = cfg?.camAdminExcludedLines ?? [];
  if (aex.length) terms.push({ label: "No admin fee on", value: aex.join(", ") });
  if (cfg?.camCap) terms.push({ label: "CAM cap", value: `${cfg.camCap.growthPct}% a year over ${cfg.camCap.priorYear}'s $${Math.round(cfg.camCap.controllableAmount).toLocaleString("en-US")}`, flag: true, hint: cfg.camCap.notes || undefined });
  const disc = cfg?.retDiscountPct ?? prior?.retDiscountPct ?? null;
  if (disc) terms.push({ label: "RET discount", value: `${disc}%` });
  if (prior?.flatRet) terms.push({ label: "RET", value: `Flat $${prior.flatRet.toLocaleString("en-US")} (own parcel)` });
  if (r.quarterly) terms.push({ label: "Billing", value: "Quarterly — own quarterly CAM" });
  if (inherited) todo.push(`The unit page still carries ${t.priorTenant}'s settings — confirm or replace from the new lease`);
  else if (t.status === "new" && !cfg) todo.push("No CAM settings on the unit page — the recon would use the SF share with no admin fee");
  return base;
}

/** Order: what needs work first, then by suite. */
export function sortForReview(ts: ReviewTenant[]): ReviewTenant[] {
  return [...ts].sort((a, b) =>
    Number(b.todo.length > 0) - Number(a.todo.length > 0) ||
    a.unitRef.localeCompare(b.unitRef, undefined, { numeric: true }));
}

/** A fingerprint of every term, so a sign-off reopens when a term changes. */
export function reviewFingerprint(b: ReviewBuilding): string {
  const s = b.tenants.map((t) => [t.unitRef, t.name, t.sqft, t.occupancy, t.notReconciled ?? "", ...t.terms.map((x) => `${x.label}=${x.value}`)].join("|")).join("\n");
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
