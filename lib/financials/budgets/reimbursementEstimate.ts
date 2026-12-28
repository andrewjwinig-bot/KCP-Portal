// CAM / INS / RET recoveries for the budget draft — the Recoveries step.
//
// Reuses the real reconciliation engine's last result, so every documented
// special case (PRS, admin fee, exclusions, gross leases, the property INS
// pool, Wawa@Brookwood, mixed centers) is already baked into each tenant's
// share. Two things move it to the budget year (see recoveryMath.ts):
//
//   • THE POOLS — the budget's own CAM, insurance and tax lines against this
//     year's, so the taxes and premium keyed in the Expenses step flow
//     straight through to what tenants are billed. Retail scales each share
//     by the pool change; office recomputes the increase over each tenant's
//     base year.
//   • THE TENANCY — the leasing assumptions: a vacate stops paying after its
//     term; a vacancy leasing up pays its pro-rata share from its start month
//     (retail — an office lease's base year is the budget year, so nothing in
//     year one); a suite the rent roll now shows vacant pays nothing.
//
// Without pools (no draft to read them from) it falls back to the old
// behaviour: last recon × the growth % for each year since.

import { MIXED_OFFICE_SUITES } from "./mixedPools";
export { MIXED_OFFICE_SUITES };
import "server-only";
import { getOrEmptyCamConfig } from "@/lib/cam/configStorage";
import { RETAIL_RECON_FIXTURES } from "@/lib/cam/retail/registry";
import { OFFICE_RECON_FIXTURES } from "@/lib/cam/office/registry";
import { loadRetailRecon } from "@/lib/cam/retail/loadResult";
import { loadOfficeRecon, loadBaseYearResets, loadSnowExclusions } from "@/lib/cam/office/loadResult";
import { snowExclusionFraction } from "@/lib/cam/office/compute";
import { scheduleAccounts } from "@/lib/cam/office/glYear";
import { resolveCurrentRentroll } from "@/lib/rentroll/current";
import { currentUnitRef } from "@/lib/cam/unitRenames";
import { getCategoryDenominator, isTenantExcluded } from "@/lib/cam/propertyRules";
import { withLeaseArea } from "@/lib/cam/leaseArea";
import { OFFICE_LEASE_TERMS } from "@/lib/cam/office/leaseTermsSeed";
import { getUnitConfig } from "@/lib/cam/office/unitConfig";
import { capexFor, capexAmountIn, capexByLabel, sharesCapex, excludedByLease } from "@/lib/cam/retail/capex";
import type { LeaseAssumption } from "./leasingAssumptions";
import {
  retailRecovery, officeRecovery, splitInsurance, retailLeaseUp, retailProRata, monthsBetween, totalRecoveries,
  type PoolRatios, type TenantRecovery,
} from "./recoveryMath";

import { snowEstimateShare } from "./snowAverage";
import { camLineBudgetResolver, retailCamBudget, insuranceBucketBudget, type BudgetLineRef, type RetailCamResult, type RetailCamLineOut } from "./retailCamBudget";

const r0 = (n: number) => Math.round(n);
const sum = (a: number[]) => a.reduce((s, n) => s + (n || 0), 0);
const canon = (ref: string) => String(ref ?? "").toUpperCase().replace(/-CU$/, "");

/** How a tenant's share is worked out — the reconciliation's methodology,
 *  carried into the budget so the figure can be traced back to it. */
export type ReimbMethod =
  | {
      kind: "retail";
      camPrs: number; insPrs: number; retPrs: number;
      adminFeePct: number;
      grossLease: boolean;
      /** The lease's controllable-CAM cap growth %, when it has one. */
      capPct: number | null;
      /** CAM expense lines the tenant is excluded from. */
      excludedLines: number;
      /** A partial recon-year occupancy scaled up to a full year (0–1), when < 1. */
      reconOcc: number | null;
      /** The recon's own dues, the starting point. */
      recon: { cam: number; ins: number; ret: number };
      /** What the recon year actually BILLED in escrow (annual). */
      escrow?: { cam: number; ins: number; ret: number };
      /** The recon year's working: its pools and the CAM share / admin fee. */
      reconCalc?: {
        camPool: number; camShare: number; camAdmin: number; insPool: number; retPool: number;
        retDiscountPct: number; flatRet: number | null; capped: boolean; occ: number;
      };
      /** The working, category by category: the budget pool this tenant
       *  shares in, the GLA it is divided over, the tenant's SF and PRS, and
       *  the year it comes to — so the hover can be followed line by line. */
      basis?: Partial<Record<"cam" | "ins" | "ret", RetailBasis>>;
    }
  | {
      kind: "office";
      proRataPct: number;
      baseYear: number | null;
      noBaseStop: boolean;
      recon: { cam: number; ins: number; ret: number };
      /** The Op Ex working, line by line: each line's budget against its base. */
      lines?: import("./recoveryMath").OfficeLineOut[];
      /** What the independent recompute needs (`estimateReview.ts`): the lease's
       *  stop on the TOTAL, a base year not known yet, the base total, and the
       *  RET budget and base the increase is figured on. */
      check?: { aggregate: boolean; baseUnknown: boolean; opexBaseTotal: number; ret?: { budget: number; base: number } };
      /** The base year the reconciliation used, when a base-year RESET since
       *  moved it (`baseYear` is then the new one the budget is figured on). */
      reset?: { date: string; from: number | null };
      /** The tenant's share of what THIS year is costing over the base in force
       *  this year, for the year (this year's reprojection by line, RET off this
       *  year's tax bills; snow included, as an office estimate carries it). */
      thisYear?: { cam: number; ret: number };
      /** Billed insurance as its own charge today, so its estimate is too: the
       *  insurance line is INS, not CAM. */
      insSeparate?: boolean;
      /** How much of the budget year's snow the lease bills STRAIGHT to the
       *  tenant at its share, outside Operating Costs (1 = all of it) — so it
       *  is in neither the base nor the monthly estimate. */
      snowOut?: number;
      /** A lease NEWER than the reconciliation whose terms are read from the
       *  lease itself (`OFFICE_LEASE_TERMS`) — no recon year of its own, so
       *  `recon` is zero and means nothing. */
      newLease?: { source: string };
    }
  | { kind: "leaseup"; sqft: number; startMonth: number }
  /** In place on the roll but on no reconciliation — a lease newer than it. */
  | { kind: "new"; sqft: number; assumption: "nnn" | "base-year" | "gross" | "held" | "lease";
      /** "lease": the unit page's shares, and the working on the budget year's
       *  pools (as a recon tenant's `basis`). */
      camPrs?: number; insPrs?: number; retPrs?: number; adminFeePct?: number;
      basis?: Partial<Record<"cam" | "ins" | "ret", RetailBasis>>;
      /** The rent roll's lease-from date (MM/DD/YYYY) — says whether the
       *  tenant is NEW since the reconciliation or was simply not on it. */
      leaseFrom?: string | null };

/** One category's working for a retail tenant on a reconciliation:
 *  expense × PRS (= tenant SF ÷ applicable GLA, or stipulated) + admin fee
 *  = the year's recovery. */
export type RetailBasis = {
  /** The budget-year pool this tenant shares in (after its exclusions and cap). */
  expense: number;
  /** The GLA the pool is divided over (0 when the PRS is stipulated / flat). */
  gla: number;
  sf: number;
  /** % of the pool. */
  prs: number;
  /** expense × PRS. */
  share: number;
  /** The admin fee on it (CAM only). */
  admin: number;
  adminPct: number;
  /** RET discount %, where the lease takes one. */
  discountPct: number;
  /** The year's recovery the engine carries (share + admin, less any discount). */
  year: number;
  /** A fixed RET (own parcel) — not a share of any pool. */
  flat?: boolean;
  /** The CAM cap bit this year. */
  capped?: boolean;
  /** CAM, line by line: each recon line's actual, projection and budget. */
  lines?: RetailCamLineOut[];
  /** The pool the admin fee is taken on. */
  adminBase?: number;
  /** A pool read straight off the budget: the recon year's figure and this
   *  year's projection beside it. */
  actual?: number;
  projected?: number;
  /** CAM estimated on the pool's change (a mixed centre): the snow inside it —
   *  the budget's snow the estimate carries (and the full budget), and the
   *  recon year's snow — so the breakdown can name it. */
  snow?: { budget: number; full: number; recon: number; adminExcluded: boolean; avg: boolean };
  /** A mixed centre's pool other than snow: this budget and this year's
   *  projection, so the rest of its CAM is compared with THIS year too. */
  other?: { budget: number; projected: number };
  /** The reconciled lines (snow aside) a pool-ratio CAM estimate is grown from
   *  — what its breakdown is split by (`estimateSplit.ts`). */
  reconLines?: { label: string; actual: number }[];
};

export type ReimbTenantEstimate = {
  unitRef: string;
  name: string;
  camAnnual: number; insAnnual: number; retAnnual: number;
  camMonthly: number; insMonthly: number; retMonthly: number;
  /** The budget year month by month — these add up to the recovery lines. */
  cam: number[]; ins: number[]; ret: number[];
  /** true = that month rests on a leasing ASSUMPTION (renewal, hold, lease-up),
   *  the same shading the rent-by-tenant table uses. */
  assumed: boolean[];
  /** Months of the budget year this tenant pays (12 unless a vacate/lease-up). */
  monthsActive: number;
  note?: string;
  leaseUp?: boolean;
  method?: ReimbMethod;
  /** A mixed centre's part this tenant is reconciled in (7010: retail / office). */
  portion?: "retail" | "office";
  /** Set when an estimate override replaced the engine's figure
   *  (`estimateOverrides.ts`): the engine's monthly figures, which parts were
   *  replaced, and why. */
  computed?: { cam: number; ins: number; ret: number };
  overridden?: Partial<Record<"cam" | "ins" | "ret", boolean>>;
overrideNote?: string;
  /** Recoveries collected ONLY at reconciliation, booked as one May amount
   *  (`reconOnly.ts`) — the year's figure for each such category. */
  atRecon?: Partial<Record<"cam" | "ins" | "ret", number>>;
};

/** A suite's months in the budget year, as the RENT projection has them — so
 *  recoveries start and stop exactly where rent does. */
export type SuiteTenancy = {
  unitRef: string;
  tenant: string;
  sqft: number;
  months: number[];
  assumed: boolean[];
  status: "contracted" | "expiring" | "holdover" | "vacant" | "lease-up";
  /** Billed a month today, off the rent roll (`RentRow.billing`). */
  billing?: { cam: number; ins: number; ret: number; uo?: number };
};

/**
 * The months a suite pays recoveries, read off its rent: from its first rent
 * month to its last (a free-rent month inside a lease still pays CAM), and
 * nothing once the rent stops — a lease that ends with no decision stops
 * paying recoveries when it stops paying rent, a renewal or hold carries on.
 * A month is ASSUMED where its rent is.
 */
export function tenancyMonths(t: SuiteTenancy): { months: boolean[]; assumed: boolean[] } {
  const on = t.months.map((v) => Math.abs(v) > 0.005);
  const first = on.indexOf(true);
  const last = on.lastIndexOf(true);
  const months = on.map((_, i) => first >= 0 && i >= first && i <= last);
  return { months, assumed: months.map((m, i) => m && !!t.assumed[i]) };
}

export type ReimbursementEstimate = {
  kind: "retail" | "office";
  propertyCode: string;
  /** The recon year the shares come from. */
  reconYear: number;
  budgetYear: number;
  growthPct: number;
  /** How the pools moved, recon year → budget year (1 = unchanged). */
  ratios: PoolRatios;
  /** True when the ratios came from the budget's own lines (not the growth %). */
  fromBudgetPools: boolean;
  /** Kept for the display: the CAM ratio. */
  factor: number;
  tenants: ReimbTenantEstimate[];
  totals: { camAnnual: number; insAnnual: number; retAnnual: number };
  /** The building's recovery income, month by month — what the draft carries. */
  monthly: { cam: number[]; ins: number[]; ret: number[] };
  /** The budget's own recoverable pools, in dollars (set by the draft). */
  pools?: Coverage3;
  /** The same pools on this year's REPROJECTION (actual to date + budget for
   *  the rest) — the draft's "basis" (set by the draft). */
  basisPools?: Coverage3;
  /** A MIXED centre (7010): the same pools split into the retail and office
   *  pots — the NNN Quote prices an office suite off the office pot. */
  poolParts?: { retail: { pools: Coverage3; basis: Coverage3 }; office: { pools: Coverage3; basis: Coverage3 } };
  /** The RECON year's own recovery: what tenants were due against the pool
   *  it was figured on — the ratio the budget's should resemble. */
  reconCoverage?: { due: Coverage3; pool: Coverage3 };
  /** Categories the recovery check scaled back to their ceiling (`recoveryCheck.ts`). */
  capped?: Partial<Record<"camIns" | "ret", { before: number; after: number; pool: number; ceiling: number }>>;
};
export type Coverage3 = { cam: number; ins: number; ret: number };

function latestYear(byYear: Record<number, unknown> | undefined): number | null {
  const ys = Object.keys(byYear ?? {}).map(Number).filter((n) => Number.isFinite(n));
  return ys.length ? Math.max(...ys) : null;
}

function parseMDY(s: string | null | undefined): { y: number; m: number } | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(s ?? "");
  if (!m) return null;
  const y = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
  return { y, m: Number(m[1]) };
}

export type EstimateOptions = {
  /** The budget's pools against this year's, per category (budget ÷ basis). */
  poolRatios?: PoolRatios | null;
  /** Leasing assumptions keyed by unit ref. */
  assumptions?: Record<string, LeaseAssumption>;
  /** Each suite's rent months from the lease projection. When given, a
   *  tenant pays recoveries in exactly the months it pays rent. */
  tenancy?: SuiteTenancy[];
  /** A MIXED centre (7010): the office pool's ratios, for the office tenants'
   *  own reconciliation (`mixedOfficeCode`). Absent → the retail ratios. */
  officePoolRatios?: PoolRatios | null;
  /** Internal — the suites the OTHER part of a mixed centre reconciles, so
   *  neither part lists them as a lease-up or a tenant "on no recon". */
  excludeUnits?: Set<string>;
  /** Internal — the office part of a mixed centre covers only its own suites. */
  onlyUnits?: Set<string>;
  /** The budget's RET pool in DOLLARS (the tax line, less any parcel not in
   *  CAM). With it, RET scales from the RECONCILED pool straight to the
   *  budget's — no assumed growth in between. A tax does not grow 3% a year:
   *  it moves when the assessment or the millage does, and the budget's tax
   *  line already says by how much (`assessedTaxes.ts`). */
  retBudgetPool?: number | null;
  /** A mixed centre's office RET pool, in dollars. */
  officeRetBudgetPool?: number | null;
  /** Each suite's charges on its latest monthly statement (`statementBilling.ts`),
   *  keyed by upper-case unit ref — what an existing tenant is billed today. */
  statementBilling?: Map<string, { cam?: number; ins?: number; ret?: number }> | null;
  /** The draft's budget-year total per GL account (expense lines and their GL
   *  sub-lines). An office tenant's Op Ex is budgeted LINE BY LINE off these —
   *  each recon line on its own account's budget, not one building-wide rate. */
  accountBudgets?: Map<string, number> | null;
  /** The same, for THIS year's reprojection — what an office tenant whose
   *  base year is this year is measured against, account by account. */
  accountBasis?: Map<string, number> | null;
  /** 95% ÷ average occupancy (`grossUpFactor`), the budget year's and this
   *  year's. A grossed-up line (management fee, cleaning) is its budget × THIS —
   *  never the recon year's factor: the budget already carries the year's own
   *  occupancy, so 2025's factor counted a fuller building twice (4080's 2027
   *  cleaning read $256K at 95% instead of $232K). */
  grossUp?: { budget: number | null; thisYear: number | null } | null;
  /** This year's reprojected RET pool — the RET base of such a tenant. */
  retBasisPool?: number | null;
  /** The draft's REIMBURSABLE expense lines. With them a retail tenant's CAM is
   *  budgeted LINE BY LINE — each recon line on its own budget line, through
   *  the recon's exclusions, cap, PRS and admin fee (`retailCamBudget.ts`). */
  camLines?: BudgetLineRef[] | null;
  /** A MIXED centre (7010) estimates its retail tenants on the pool's change,
   *  not line by line — this is the snow in that retail pool (the estimate's
   *  eased share and the full budget), so each tenant's snow can be NAMED in
   *  the why (owner, 12/2026: "surprised to see the addition of snow isnt one
   *  of the call outs"). */
  mixedSnow?: { budget: number; full: number; avg: boolean; other?: { budget: number; projected: number } } | null;
  /** The same for its OFFICE pool — handed to the office tenants' estimate. */
  officeMixedSnow?: EstimateOptions["mixedSnow"];
  /** THIS year's RET pool, off the year's tax bills (the GL can lag a bill a
   *  lender pays) — what the budget's taxes are compared with in the why. */
  retThisYear?: { retail: number; office?: number } | null;
};

/** RET from the reconciled pool to the budget's: budget ÷ recon. */
const retRatio = (budget: number | null | undefined, recon: number | null | undefined) =>
  budget != null && recon != null && recon > 0 && budget >= 0 ? budget / recon : null;

/** Estimate a property's tenant CAM/INS/RET recoveries for `budgetYear`, or null
 *  when the property has no recon fixture (recovery lines stay as forecast). */
export async function estimateReimbursements(
  code: string, budgetYear: number, growthPct: number, opts: EstimateOptions = {},
): Promise<ReimbursementEstimate | null> {
  const retail = RETAIL_RECON_FIXTURES[code];
  const office = OFFICE_RECON_FIXTURES[code];
  const kind: "retail" | "office" | null = retail ? "retail" : office ? "office" : null;
  if (!kind) return null;

  const reconYear = latestYear((retail ?? office)?.byYear as Record<number, unknown>);
  if (reconYear == null) return null;

  // A MIXED centre: the office tenants are reconciled separately, on the
  // office pool. Estimate them on their own (their own ratios, their own
  // suites) and keep their suites out of the retail estimate below — or an
  // office suite would ALSO be listed as a retail tenant "on no recon".
  const officeCode = !opts.onlyUnits ? retail?.mixedOfficeCode : undefined;
  // A mixed centre's OFFICE pot (Parkwood's second floor, 7010O): an office
  // suite there is a GROSS lease unless its unit page stipulates a share
  // (owner, 12/2026: "these are usually gross leases").
  const officePot = Object.values(RETAIL_RECON_FIXTURES).some((f) => f?.mixedOfficeCode === code);
  let officeEst: ReimbursementEstimate | null = null;
  let officeUnits: Set<string> | undefined;
  if (officeCode && RETAIL_RECON_FIXTURES[officeCode]) {
    const oYear = latestYear(RETAIL_RECON_FIXTURES[officeCode].byYear as Record<number, unknown>);
    const oLoaded = oYear != null ? await loadRetailRecon(officeCode, oYear).catch(() => null) : null;
    officeUnits = new Set((oLoaded?.result.tenants ?? []).map((t) => canon(t.unitRef)));
    // An office suite NOT on the office recon (a newer office lease, an office
    // lease-up) is still office: by its floor — Parkwood's second-floor suites
    // 201–218, the NNN Quote's own rule. Kept to the recon roster alone, such
    // a suite was priced as a RETAIL NNN share of the retail pool.
    const floor = MIXED_OFFICE_SUITES[code];
    if (floor) {
      for (const t of opts.tenancy ?? []) if (floor.test(canon(t.unitRef).slice(code.length + 1))) officeUnits.add(canon(t.unitRef));
      for (const a of Object.values(opts.assumptions ?? {})) if (floor.test(canon(a.unitRef).slice(code.length + 1))) officeUnits.add(canon(a.unitRef));
    }
    officeEst = await estimateReimbursements(officeCode, budgetYear, growthPct, {
      ...opts, poolRatios: opts.officePoolRatios ?? opts.poolRatios, onlyUnits: officeUnits,
      retBudgetPool: opts.officeRetBudgetPool ?? null,
      mixedSnow: opts.officeMixedSnow ?? null, officeMixedSnow: null,
      retThisYear: opts.retThisYear?.office ? { retail: opts.retThisYear.office } : null,
    });
  }
  const excluded = (ref: string) => (!!officeUnits && officeUnits.has(canon(ref))) || (!!opts.excludeUnits && opts.excludeUnits.has(canon(ref)))
    || (!!opts.onlyUnits && !opts.onlyUnits.has(canon(ref)));

  // Recon year → budget year. With the budget's pools: grow by the growth %
  // from the recon year to this year (the basis), then by the budget's own
  // pool change. Without them: the growth % all the way.
  const g = 1 + (growthPct || 0) / 100;
  const gap = Math.pow(g, Math.max(0, budgetYear - 1 - reconYear));
  const pr = opts.poolRatios;
  const ratios: PoolRatios = pr
    ? { cam: gap * pr.cam, ins: gap * pr.ins, ret: gap * pr.ret }
    : (() => { const f = Math.pow(g, Math.max(0, budgetYear - reconYear)); return { cam: f, ins: f, ret: f }; })();

  // Tenancy: who is there in the budget year, per the rent roll + assumptions.
  const assumptions = opts.assumptions ?? {};
  const aOf = (ref: string) => assumptions[ref] ?? assumptions[canon(ref)]
    ?? Object.values(assumptions).find((a) => canon(a.unitRef) === canon(ref));
  const roll = pr ? await resolveCurrentRentroll().catch(() => null) : null;
  // The office part of a mixed centre ("7010O") is on the roll as the building.
  const rollCode = String((retail as { pool?: { propertyCode?: string } } | undefined)?.pool?.propertyCode ?? code).toUpperCase();
  const rollUnits = new Map<string, { isVacant: boolean; leaseTo: string | null; leaseFrom: string | null; sqft: number; other: number }>();
  for (const p of roll?.properties ?? []) {
    if (String(p.propertyCode).toUpperCase() !== rollCode) continue;
    for (const u of p.units ?? []) {
      rollUnits.set(canon(u.unitRef), { isVacant: !!u.isVacant || !u.occupantName, leaseTo: u.leaseTo ?? null, leaseFrom: u.leaseFrom ?? null, sqft: u.sqft || 0, other: Number((u as { otherMonth?: number }).otherMonth) || 0 });
    }
  }
  const rows = new Map<string, SuiteTenancy>();
  // A rent-only row (a rent SET on a recovery-only recon tenant) says nothing
  // about when that tenant pays recoveries — leave it to the recon's tenancy.
  for (const t of opts.tenancy ?? []) if (!(t as { rentOnly?: boolean }).rentOnly) rows.set(canon(t.unitRef), t);
  const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  /** The months a tenant already in place pays, which of them are assumed,
   *  and why the year is short. */
  // A BACKED-OUT lease (Rite Aid at 7010, in bankruptcy) pays no recoveries
  // from its month whichever path found its tenancy — including the fallbacks
  // below that assume a full year when a recon tenant matches no rent row.
  const tenancy = (ref: string): { months: boolean[]; assumed: boolean[]; note?: string } => {
    const t = tenancyOf(ref);
    const a = aOf(ref);
    if (a?.kind !== "stop") return t;
    const from = Math.min(12, Math.max(1, a.startMonth ?? 1));
    const to = Math.min(12, Math.max(from, a.endMonth ?? 12));
    const months = t.months.map((on, i) => on && (i < from - 1 || i >= to));
    const span = to === 12 ? `from ${MONTH[from - 1]}` : from === to ? `in ${MONTH[from - 1]}` : `${MONTH[from - 1]}–${MONTH[to - 1]}`;
    return { months, assumed: t.assumed.map((x, i) => x && months[i]), note: `Backed out ${span} — no rent or recoveries` };
  };
  const tenancyOf = (ref: string): { months: boolean[]; assumed: boolean[]; note?: string } => {
    const none = new Array(12).fill(false) as boolean[];
    if (!pr) return { months: monthsBetween(1, 12), assumed: none };
    const row = rows.get(canon(ref));
    if (row) {
      if (row.status === "vacant" || row.status === "lease-up") {
        return { months: none, assumed: none, note: row.status === "lease-up" ? "Suite is vacant — the lease-up is below" : "Suite is vacant" };
      }
      const { months, assumed } = tenancyMonths(row);
      const n = months.filter(Boolean).length;
      const a = aOf(ref);
      let note: string | undefined;
      if (n === 0) note = row.status === "holdover" ? "Holdover — no decision yet, so no rent or recoveries" : "No rent this year";
      else if (months[11] === false) {
        const lastM = months.lastIndexOf(true);
        note = a?.kind === "vacate" ? `Vacates — pays through ${MONTH[lastM]}` : `Lease ends ${MONTH[lastM]} — no decision yet`;
      } else if (assumed.some(Boolean)) {
        const from = assumed.indexOf(true);
        note = `${a?.kind === "hold" || a?.kind === "renew" ? "Renews" : "Assumed"} from ${MONTH[from]}`;
      }
      return { months, assumed, note };
    }
    const u = rollUnits.get(canon(ref));
    if (u?.isVacant && aOf(ref)?.kind !== "leaseup") return { months: none, assumed: none, note: "Suite is vacant on the rent roll" };
    const a = aOf(ref);
    if (a?.kind === "vacate") {
      const end = parseMDY(u?.leaseTo);
      const last = !end ? 12 : end.y < budgetYear ? 0 : end.y > budgetYear ? 12 : end.m;
      return { months: monthsBetween(1, last), assumed: none, note: last < 12 ? `Vacates — pays through ${u?.leaseTo ?? "term end"}` : undefined };
    }
    return { months: monthsBetween(1, 12), assumed: none };
  };

  const recs: TenantRecovery[] = [];
  const extra = new Map<TenantRecovery, { assumed: boolean[]; method?: ReimbMethod }>();
  let reconCoverage: { due: Coverage3; pool: Coverage3 } | undefined;

  if (kind === "retail") {
    const loaded = await loadRetailRecon(code, reconYear);
    if (!loaded) return null;
    // A suite re-addressed since its recon was keyed (North Inc 7010-12349 →
    // 12347) is read under the rent roll's ref, so it meets its own suite.
    // A tenant whose recon was keyed on an area other than its LEASE's is
    // re-based on the lease's (`withLeaseArea` — North Inc: 3,839 SF, not the
    // 2025 recon's 3,845).
    const ts = loaded.result.tenants.map((t) => withLeaseArea(currentUnitRef(t.unitRef) !== t.unitRef ? { ...t, unitRef: currentUnitRef(t.unitRef) } : t));
    {
      const p0 = ts.find((t) => t.camDenom > 0) ?? ts[0];
      if (p0) reconCoverage = {
        due: { cam: sum(ts.map((t) => t.camDue)), ins: sum(ts.map((t) => t.insDue)), ret: sum(ts.map((t) => t.retDue)) },
        pool: { cam: p0.camPoolFull ?? 0, ins: p0.insPool ?? 0, ret: p0.retPool ?? 0 },
      };
    }
    if (pr) {
      const direct = retRatio(opts.retBudgetPool, ts.find((t) => t.retPool > 0)?.retPool);
      if (direct != null) ratios.ret = direct;
    }
    const resolveLine = opts.camLines?.length ? camLineBudgetResolver(opts.camLines, { snowShare: snowEstimateShare(budgetYear) }) : null;
    // An amortized capital project (capex.ts) is a FIXED amount in the budget
    // year — never grown, never read off a budget line.
    const resolveCam = resolveLine
      ? (rl: { glAccount: string; label: string }) => {
          const c = capexByLabel(code, rl.label);
          return c ? { budget: Math.round(capexAmountIn(c, budgetYear)), projected: Math.round(capexAmountIn(c, budgetYear - 1)), from: "capex" as const } : resolveLine(rl);
        }
      : null;
    // A project the reconciliation year did not bill yet joins each tenant's
    // schedule — billed only for a tenant in its space during the project.
    const capexDue = capexFor(code).filter((c) => capexAmountIn(c, budgetYear) > 0);
    const withCapex = <T extends { unitRef: string; grossLease?: boolean; camSchedule?: { glAccount: string; label: string; amount: number; billed: boolean; nonControllable: boolean }[] }>(t: T): T => {
      if (!t.camSchedule?.length) return t;
      const outLines = t.camSchedule.filter((l) => !l.billed).map((l) => l.label);
      const add = capexDue.filter((c) => !t.camSchedule!.some((l) => l.label === c.label))
        .map((c) => ({ glAccount: "—", label: c.label, amount: 0, nonControllable: true,
          billed: !t.grossLease && sharesCapex(c, t.unitRef, rollUnits.get(canon(t.unitRef))?.leaseFrom) && !excludedByLease(c, outLines) }));
      return add.length ? { ...t, camSchedule: [...t.camSchedule, ...add] } : t;
    };
    // INS off the budget's PROPERTY insurance (the pool tenants recover —
    // liability is a CAM line), not the whole Insurance line's change. A
    // tenant whose INS is the LIABILITY line (Wawa at 2300) reads that bucket.
    const insProperty = opts.camLines?.length ? insuranceBucketBudget(opts.camLines, "Property") : null;
    const insLiability = opts.camLines?.length ? insuranceBucketBudget(opts.camLines, "Liability") : null;
    const poolIns = (() => {
      const n = new Map<number, number>();
      for (const t of ts) if (t.insPool > 0) n.set(r0(t.insPool), (n.get(r0(t.insPool)) ?? 0) + 1);
      return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    })();
    const insBudgetFor = (t: { insPool: number; camSchedule?: { label: string; amount: number }[] }) => {
      if (!(t.insPool > 0)) return null;
      if (poolIns != null && Math.abs(r0(t.insPool) - poolIns) <= 1) return insProperty;
      const liab = t.camSchedule?.find((l) => /liab/i.test(l.label));
      if (liab && Math.abs(liab.amount - t.insPool) <= 1) return insLiability;
      return null;
    };
    for (const t0 of ts) {
      const t = withCapex(t0);
      // A tenant who left during the recon year is not in the budget year.
      if (t.vacatedISO && Number(String(t.vacatedISO).slice(0, 4)) <= reconYear) continue;
      const { months, assumed, note } = tenancy(t.unitRef);
      // A tenant in place for part of the recon year was billed a part-year
      // share; the budget year is a full one, so scale it back up (a fixed
      // RET is a fixed figure, not an occupancy share).
      const occ = t.occPct > 0 && t.occPct < 1 ? t.occPct : 1;
      // CAM line by line off the budget's own lines where the draft gave
      // them; the three categories are otherwise the recon due × the ratio.
      const cam = resolveCam && t.camSchedule?.length
        ? retailCamBudget(t, resolveCam, { cam: ratios.cam, ins: ratios.ins }, budgetYear - reconYear + 1)
        : null;
      const insB = t.grossLease || !(t.insPrs > 0) ? null : insBudgetFor(t);
      const insYear = insB ? r0((t.insPrs / 100) * insB.budget) : null;
      const rec = retailRecovery({
        unitRef: t.unitRef, name: t.name, sqft: t.sqft,
        camDue: cam ? cam.year : t.camDue / occ, insDue: insYear ?? t.insDue / occ, retDue: t.flatRet != null ? t.retDue : t.retDue / occ,
        capped: cam ? false : t.capped, capGrowthPct: t.camCap?.growthPct ?? null,
      }, { ...ratios, ...(cam ? { cam: 1 } : {}), ...(insYear != null ? { ins: 1 } : {}) }, months, note);
      recs.push(rec);
      extra.set(rec, {
        assumed,
        method: {
          kind: "retail", camPrs: t.camPrs, insPrs: t.insPrs, retPrs: t.retPrs, adminFeePct: t.adminFeePct,
          grossLease: !!t.grossLease, capPct: t.camCap?.growthPct ?? null,
          excludedLines: t.camExcludedLabels?.length ?? 0,
          reconOcc: occ < 1 ? occ : null,
          recon: { cam: r0(t.camDue), ins: r0(t.insDue), ret: r0(t.retDue) },
          escrow: { cam: r0(t.camEscrow), ins: r0(t.insEscrow), ret: r0(t.retEscrow) },
          // The recon year's own working, for the hover on its column.
          reconCalc: {
            camPool: r0(t.camPoolEffective), camShare: r0(t.camShare), camAdmin: r0(t.camAdmin),
            insPool: r0(t.insPool), retPool: r0(t.retPool), retDiscountPct: t.retDiscountPct || 0,
            flatRet: t.flatRet ?? null, capped: !!t.capped, occ: t.occPct > 0 && t.occPct < 1 ? t.occPct : 1,
          },
          ...(t.grossLease ? {} : { basis: withMixedSnow(retailBasis(t, ratios, rec, cam, insB, opts.retThisYear?.retail, pr ? gap : null), cam ? null : opts.mixedSnow, t) }),
        },
      });
    }
    // Vacancies leasing up, and tenants newer than the reconciliation: their
    // pro-rata share of each budget pool — assumed NNN.
    if (pr) {
      const first = ts.find((t) => t.camDenom > 0) ?? ts[0];
      const pools = {
        cam: resolveCam && first?.camSchedule?.length
          ? retailCamBudget({ ...first, camSchedule: first.camSchedule.filter((l) => !capexByLabel(code, l.label)).map((l) => ({ ...l, billed: true })), camCap: undefined, grossLease: false },
              resolveCam, { cam: ratios.cam, ins: ratios.ins }, 1).pool
          : (first?.camPoolFull ?? 0) * ratios.cam,
        ins: insProperty ? insProperty.budget : (first?.insPool ?? 0) * ratios.ins,
        ret: (first?.retPool ?? 0) * ratios.ret,
      };
      const denoms = { cam: first?.camDenom ?? 0, ins: first?.insDenom ?? 0, ret: first?.retDenom ?? 0 };
      for (const a of Object.values(assumptions)) {
        if (a.kind !== "leaseup" || excluded(a.unitRef)) continue;
        const row = rows.get(canon(a.unitRef));
        // Only a suite that is actually vacant leases up.
        if (row && row.status !== "lease-up" && row.status !== "vacant") continue;
        const sqft = rollUnits.get(canon(a.unitRef))?.sqft || row?.sqft || 0;
        if (!sqft) continue;
        const start = a.startMonth ?? 1;
        if (officePot) {
          // An office lease-up at a mixed centre is assumed gross, like the floor's leases.
          const on = Array.from({ length: 12 }, (_, i) => i + 1 >= start);
          const rec = retailRecovery({ unitRef: a.unitRef, name: "SPEC Tenant", sqft, camDue: 0, insDue: 0, retDue: 0 }, ratios, on,
            "Office suite — assumed gross, no recoveries");
          recs.push(rec);
          extra.set(rec, { assumed: rec.months.slice(), method: { kind: "new", sqft, assumption: "gross", leaseFrom: null } });
          continue;
        }
        const rec = retailLeaseUp(a.unitRef, sqft, start, pools, denoms);
        recs.push(rec);
        extra.set(rec, { assumed: rec.months.slice(), method: { kind: "leaseup", sqft, startMonth: start } });
      }
      const stipulatedBilled = new Map<string, string>();
      const onRecon = new Set(ts.filter((t) => !(t.vacatedISO && Number(String(t.vacatedISO).slice(0, 4)) <= reconYear)).map((t) => canon(t.unitRef)));
      for (const row of rows.values()) {
        if (row.status === "vacant" || row.status === "lease-up" || onRecon.has(canon(row.unitRef)) || excluded(row.unitRef)) continue;
        // `tenancy`, not the raw rent months: a back-out WINDOW (Jun–Aug) stops
        // recoveries too — the raw months fill the gap as "free rent".
        const { months, assumed } = tenancy(row.unitRef);
        if (!months.some(Boolean) || !(row.sqft > 0)) continue;
        // The UNIT PAGE is the source of truth for a tenant's methodology,
        // on a recon or not: a lease marked gross there pays no recoveries.
        // (PLCB at 4500 was billed $4,800/mo as "NNN" while its unit page
        // said gross — this path never read it.)
        const cfg = await getOrEmptyCamConfig(row.unitRef).catch(() => null);
        const stipulated = [cfg?.cam.stipulatedPrs, cfg?.ins.stipulatedPrs, cfg?.ret.stipulatedPrs].some((x) => x != null);
        if (cfg?.grossLease || (officePot && !stipulated)) {
          const rec = retailRecovery({ unitRef: row.unitRef, name: row.tenant || "Tenant", sqft: row.sqft, camDue: 0, insDue: 0, retDue: 0 }, ratios, months,
            cfg?.grossLease ? "Gross lease (unit page) — no recoveries" : "Office suite — gross unless its unit page sets a share");
          recs.push(rec);
          extra.set(rec, { assumed, method: { kind: "new", sqft: row.sqft, assumption: "gross", leaseFrom: rollUnits.get(canon(row.unitRef))?.leaseFrom ?? null } });
          continue;
        }
        // A TENANT NOT ON THE RECONCILIATION IS ESTIMATED FROM ITS LEASE
        // (owner, 12/2026: "compute it from the lease shares for any tenant
        // dont keep them flat … apply the methodology to the 2027 budgeted
        // expenses"). The unit page's methodology — a stipulated share, else
        // its SF over the category's GLA (the property's CAM rules), the
        // admin fee, the lines it is excluded from, the cap, the RET discount
        // — run on the budget year's own pools, CAM line by line, exactly as
        // a recon tenant's is. It replaced "held at what it is billed today".
        const leaseFrom = rollUnits.get(canon(row.unitRef))?.leaseFrom ?? null;
        const name = row.tenant || "Tenant";
        const gla = RETAIL_RECON_FIXTURES[code]?.gla ?? 0;
        const share = (cat: "cam" | "ins" | "ret") => {
          const stip = cfg?.[cat]?.stipulatedPrs;
          if (stip != null) return { prs: stip, gla: 0 };
          if (isTenantExcluded(code, cat, name)) return { prs: 0, gla: 0 };
          const d = getCategoryDenominator(code, cat, name, gla || denoms[cat]);
          return { prs: d > 0 ? (row.sqft / d) * 100 : 0, gla: d };
        };
        // A stipulated share describes the whole lease: a tenant drawn across
        // two suites (From The Boot at 9510, 400 + 404) is billed it once.
        const stipKey = [cfg?.cam.stipulatedPrs, cfg?.ins.stipulatedPrs, cfg?.ret.stipulatedPrs].some((x) => x != null)
          ? `${name.trim().toLowerCase()}|${cfg?.cam.stipulatedPrs}|${cfg?.ret.stipulatedPrs}` : null;
        const twin = stipKey ? stipulatedBilled.get(stipKey) : undefined;
        if (stipKey && !twin) stipulatedBilled.set(stipKey, row.unitRef);
        const cs0 = share("cam"), is0 = share("ins"), rs0 = share("ret");
        const none = { prs: 0, gla: 0 };
        // A centre with no INS pool (9510 — insurance is a CAM line) bills none.
        const insPool = (first?.insPool ?? 0) > 0;
        const cs = twin ? none : cs0, is = twin || !insPool ? none : is0, rs = twin ? none : rs0;
        const adminFeePct = cfg?.cam.adminFeePct ?? 0;
        const retDiscountPct = cfg?.retDiscountPct ?? 0;
        const excludedLines = new Set((cfg?.camExcludedLines ?? []).map((l) => l.trim().toLowerCase()));
        const camCap = cfg?.camCap ? { priorControllable: cfg.camCap.controllableAmount, growthPct: cfg.camCap.growthPct } : undefined;
        const schedule = withCapex({
          unitRef: row.unitRef,
          camSchedule: (first?.camSchedule ?? []).map((l) => {
            const c = capexByLabel(code, l.label);
            return { ...l, billed: c ? sharesCapex(c, row.unitRef, leaseFrom) && !excludedByLease(c, [...excludedLines] as string[]) : !excludedLines.has(l.label.trim().toLowerCase()) };
          }),
        }).camSchedule ?? [];
        const camB = resolveCam && schedule.length
          ? retailCamBudget({ camSchedule: schedule, adminExcludedLabels: cfg?.camAdminExcludedLines ?? [], camPrs: cs.prs, adminFeePct, camCap },
              resolveCam, { cam: ratios.cam, ins: ratios.ins }, cfg?.camCap ? Math.max(1, budgetYear - cfg.camCap.priorYear) : 1)
          : null;
        const camYear = camB ? camB.year : r0((cs.prs / 100) * pools.cam * (1 + adminFeePct / 100));
        const insYear = r0((is.prs / 100) * pools.ins);
        const retShare = r0((rs.prs / 100) * pools.ret);
        const retYear = r0(retShare * (1 - retDiscountPct / 100));
        const rec = retailRecovery({ unitRef: row.unitRef, name, sqft: row.sqft, camDue: camYear, insDue: insYear, retDue: retYear },
          { cam: 1, ins: 1, ret: 1 }, months,
          twin ? `Billed on ${twin} — one lease` : `New tenant — lease share of the ${budgetYear} budget`);
        recs.push(rec);
        const camShare = camB ? camB.share : r0((cs.prs / 100) * pools.cam);
        const basis: Partial<Record<"cam" | "ins" | "ret", RetailBasis>> = {};
        if (rec.camYear) basis.cam = {
          expense: camB ? camB.pool : r0(pools.cam), gla: r0(cs.gla), sf: r0(row.sqft), prs: cs.prs, share: camShare,
          admin: rec.camYear - camShare, adminPct: adminFeePct, discountPct: 0, year: rec.camYear,
          capped: camB?.capped || undefined, ...(camB ? { adminBase: camB.adminBase, lines: camB.lines } : {}),
        };
        if (rec.insYear) basis.ins = { expense: r0(pools.ins), gla: r0(is.gla), sf: r0(row.sqft), prs: is.prs, share: rec.insYear, admin: 0, adminPct: 0, discountPct: 0, year: rec.insYear, ...(pr && pr.ins > 0 ? { projected: r0(pools.ins / pr.ins) } : {}) };
        if (rec.retYear) basis.ret = { expense: r0(pools.ret), gla: r0(rs.gla), sf: r0(row.sqft), prs: rs.prs, share: retShare, admin: 0, adminPct: 0, discountPct: retDiscountPct, year: rec.retYear, ...(opts.retThisYear?.retail ? { projected: r0(opts.retThisYear.retail) } : {}) };
        extra.set(rec, { assumed, method: { kind: "new", sqft: row.sqft, assumption: "lease", leaseFrom,
          camPrs: cs.prs, insPrs: is.prs, retPrs: rs.prs, adminFeePct, basis } });
      }
    }
  } else {
    const loaded = await loadOfficeRecon(code, reconYear);
    if (!loaded) return null;
    {
      const live = loaded.result.tenants.filter((t) => !t.isVacant);
      const p0 = loaded.result.tenants.find((t) => (t.opexActualTotal ?? 0) > 0) ?? loaded.result.tenants[0];
      if (p0) reconCoverage = {
        due: { cam: sum(live.map((t) => t.opexAmountDue)), ins: 0, ret: sum(live.map((t) => t.retAmountDue)) },
        pool: { cam: p0.opexActualTotal ?? 0, ins: 0, ret: p0.retLine?.actual ?? 0 },
      };
    }
    if (pr) {
      const direct = retRatio(opts.retBudgetPool, loaded.result.tenants.find((t) => (t.retLine?.actual ?? 0) > 0)?.retLine?.actual);
      if (direct != null) ratios.ret = direct;
    }
    // Each tenant against ITS OWN base year in the budget year (owner, 12/2026:
    // "make sure you are accurately calculating the office tenants against
    // their stipulated base years"): a base-year RESET since the recon's
    // (renewals at 4070 / 3640 reset to 2025) moves the base; a base year of
    // THIS year is measured against this year's reprojection; the snow
    // exclusion is taken at the budget year's fraction.
    const fixtureResets = OFFICE_RECON_FIXTURES[code]?.byYear?.[reconYear]?.resets ?? {};
    const resets = { ...fixtureResets, ...(pr ? await loadBaseYearResets().catch(() => ({})) : {}) };
    const snowEx = pr ? await loadSnowExclusions().catch(() => ({} as Record<string, { effectiveMonth: number; effectiveYear: number }>)) : {};
    // A base year is measured on the BOOKS from 2026 on: the reconciliation's
    // own pool can carry the figures a closed year was billed on instead
    // (`lib/cam/office/billedBases.ts`).
    const poolVals: Record<string, Record<string, number>> = { ...(loaded.pool?.values ?? {}) };
    for (const [acct, byYear] of Object.entries(OFFICE_RECON_FIXTURES[code]?.pool?.values ?? {})) poolVals[acct] = { ...poolVals[acct], ...byYear };
    const retAccount = loaded.pool?.retAccount;
    const plainOf = (acct: string) => OFFICE_RECON_FIXTURES[code]?.pool?.values?.[acct]?.[String(reconYear)];
    // A lease NEWER than the reconciliation whose terms we read from the lease
    // (Salem Financial 4060-500, CIMPLIFI 4080-221 — base year 2026): priced
    // exactly as a reconciled tenant, on the building's own expense lines, at
    // the lease's share and base year. It was listed at $0 as "base year
    // 2027", while each owes 2027 over 2026.
    const onRecon0 = new Set(loaded.result.tenants.filter((t) => !t.isVacant).map((t) => canon(t.unitRef)));
    const leaseTenants: typeof loaded.result.tenants = [];
    if (pr) {
      for (const row of rows.values()) {
        const lease = OFFICE_LEASE_TERMS[row.unitRef] ?? OFFICE_LEASE_TERMS[canon(row.unitRef)];
        if (!lease || row.status === "vacant" || row.status === "lease-up" || onRecon0.has(canon(row.unitRef))) continue;
        const live = loaded.result.tenants.filter((t) => !t.isVacant && !t.noBaseStop && (t.opexLines?.length ?? 0) > 0);
        const tpl = [...live].sort((a, b) => Number(b.grossUp === lease.grossUp) - Number(a.grossUp === lease.grossUp)
          || (b.opexLines?.length ?? 0) - (a.opexLines?.length ?? 0))[0];
        if (!tpl) continue;
        // The UNIT PAGE wins over the lease file (share, gross-up, total stop).
        const unit = await getUnitConfig(row.unitRef).catch(() => ({} as Awaited<ReturnType<typeof getUnitConfig>>));
        leaseTenants.push({
          ...tpl, unitRef: row.unitRef, name: row.tenant || tpl.name, sqft: row.sqft,
          proRataPct: unit.proRataPct ?? lease.proRataPct, baseYear: lease.baseYear, grossUp: unit.grossUp ?? lease.grossUp,
          aggregateBaseYear: (unit.aggregateBaseYear ?? lease.aggregateBaseYear) || undefined, noBaseStop: undefined,
          baseYearResetISO: null, snowBaseExcluded: undefined,
          opexAmountDue: 0, retAmountDue: 0, opexEscrow: 0, retEscrow: 0,
        });
      }
    }
    const leaseSourced = new Set(leaseTenants.map((t) => canon(t.unitRef)));
    for (const t of [...loaded.result.tenants, ...leaseTenants]) {
      if (t.isVacant) continue;
      const { months, assumed, note } = tenancy(t.unitRef);
      const base = effectiveBase(t.baseYear ?? null, resets[t.unitRef], budgetYear);
      const method: ReimbMethod = {
        kind: "office", proRataPct: t.proRataPct, baseYear: base.year ?? t.baseYear ?? null, noBaseStop: !!t.noBaseStop,
        recon: { cam: r0(t.opexAmountDue), ins: 0, ret: r0(t.retAmountDue) },
        ...(base.reset ? { reset: base.reset } : {}),
        ...(leaseSourced.has(canon(t.unitRef)) ? { newLease: { source: (OFFICE_LEASE_TERMS[t.unitRef] ?? OFFICE_LEASE_TERMS[canon(t.unitRef)]).source } } : {}),
      };
      if (!pr) {
        // No budget pools to recompute the increase on: last bill × growth.
        const rec = retailRecovery({ unitRef: t.unitRef, name: t.name, sqft: t.sqft, camDue: t.opexAmountDue, insDue: 0, retDue: t.retAmountDue }, ratios, months, note);
        recs.push(rec); extra.set(rec, { assumed, method });
        continue;
      }
      // A base year the budget has no figure for yet (the budget year itself,
      // or later): nothing over it to recover.
      const baseUnknown = !t.noBaseStop && base.parts.length > 0 && base.parts.every((p) => p.year > reconYear + 1);
      const fraction = snowExclusionFraction(snowEx[t.unitRef], budgetYear);
      // SNOW TAKEN OUT OF OPERATING COSTS (Nancy's 2026 leases: "excluded from
      // the determination and calculation of Operating Costs … billed to Tenant
      // in the month following the Landlord's receipt of invoices"). The tenant
      // pays its share of the actual snow bills as they come, so the monthly
      // estimate carries NONE of it (owner, 12/28/26) — not the full share a
      // base of $0 used to put in, which would have billed it twice.
      const directSnow = t.noBaseStop ? 0 : fraction;
      if (directSnow > 0 && method.kind === "office") method.snowOut = directSnow;
      // One schedule line can be fed by two GL accounts (`scheduleAccounts`).
      const schedule = (t.opexLines ?? []).map((l) => String(l.glAccount).replace(/-95$/, ""));
      const amountOf = (map: Map<string, number> | null | undefined, acct: string): number | undefined => {
        const have = scheduleAccounts(acct, schedule).filter((a) => map?.has(a));
        return have.length ? have.reduce((a, k) => a + (map!.get(k) ?? 0), 0) : undefined;
      };
      // This year's cost of a line: its reprojection, on the tenant's basis.
      const lineThisYear = (account: string, actual: number) => {
        const acct = account.replace(/-95$/, "");
        const basis = amountOf(opts.accountBasis, acct), plain = plainOf(acct);
        if (basis != null && acct !== account && opts.grossUp?.thisYear) return basis * opts.grossUp.thisYear;
        return basis != null && plain != null && plain > 0 ? actual * (basis / plain)
          : basis != null && acct === account ? basis
          : actual * gap;
      };
      // One base-year figure for a line: the pool's own year where it has
      // closed, this year's reprojection (scaled onto the tenant's basis) for
      // a base year of this year.
      const lineBaseAt = (account: string, actual: number, label: string, year: number, budget: number, excluded = fraction) => {
        let v: number;
        // A base year of the budget year (the new half of a reset inside it):
        // the budget itself — nothing over it.
        if (year > reconYear + 1) return budget;
        // The pool's own year; the recon's figure where the pool does not
        // carry the account (its base for the recon's base year).
        if (year <= reconYear) v = poolVals[account] ? poolVals[account][String(year)] ?? 0 : year === t.baseYear ? reconBaseOf(account) : 0;
        else v = lineThisYear(account, actual);
        return isSnowLine(account, label) ? v * (1 - excluded) : v;
      };
      const reconBaseOf = (account: string) => (t.opexLines ?? []).find((l) => l.glAccount === account)?.baseCost ?? 0;
      const lineBase = (account: string, actual: number, label: string, budget: number) =>
        t.noBaseStop ? 0 : base.parts.reduce((a, p) => a + p.weight * lineBaseAt(account, actual, label, p.year, budget), 0);
      const retActual = t.retLine?.actual ?? 0;
      const retBaseAt = (year: number) => year <= reconYear
        ? (retAccount && poolVals[retAccount] ? poolVals[retAccount][String(year)] ?? 0 : year === t.baseYear ? t.retLine?.baseCost ?? 0 : 0)
        : year === reconYear + 1 ? opts.retBasisPool ?? retActual * gap
        : retActual * ratios.ret;
      const retBase = t.noBaseStop ? 0 : base.parts.reduce((a, p) => a + p.weight * retBaseAt(p.year), 0);
      const opexLines = (t.opexLines ?? []).map((l) => {
        // The line's own budget-year figure: the draft's budget for its GL
        // account; a grossed-up tenant's "-95" line is that budget taken to
        // 95% off the BUDGET year's own occupancy (`grossUp`).
        const acct = String(l.glAccount).replace(/-95$/, "");
        const budget = amountOf(opts.accountBudgets, acct);
        const plain = plainOf(acct);
        const grossedUp = acct !== l.glAccount;
        const full = budget == null ? undefined
          : grossedUp && opts.grossUp?.budget ? budget * opts.grossUp.budget
          : plain != null && plain > 0 ? l.actual * (budget / plain)
          : acct === l.glAccount ? budget : undefined;
        const lineBudget = directSnow > 0 && isSnowLine(String(l.glAccount), l.label) ? (full ?? l.actual * ratios.cam) * (1 - directSnow) : full;
        return { label: l.label, account: acct, actual: l.actual, baseCost: lineBase(String(l.glAccount), l.actual, l.label, lineBudget ?? l.actual * ratios.cam), budget: lineBudget, ...(grossedUp ? { grossedUp: true } : {}) };
      });
      const opexBaseTotal = opexLines.length ? opexLines.reduce((a, l) => a + l.baseCost, 0) : (t.opexBaseTotal ?? 0);
      const rec = officeRecovery({
        unitRef: t.unitRef, name: t.name, sqft: t.sqft,
        proRataPct: t.proRataPct,
        opexBaseTotal, opexActualTotal: t.opexActualTotal,
        retBase, retActual,
        noBaseStop: t.noBaseStop,
        opexLines,
        aggregateBaseYear: t.aggregateBaseYear,
        baseUnknown,
      }, ratios, months, baseUnknown && !note ? `Base year ${base.year} — nothing to recover until ${(base.year ?? budgetYear) + 1}` : note);
      // INSURANCE STAYS THE CHARGE IT IS TODAY (owner, 12/22/26: "not changing
      // the estimate categories when we shouldnt"). Office insurance is inside
      // CAM, except for a tenant billed it on its own line (Polymershapes,
      // 40C0-CP: $350/mo): its share of the insurance line comes out of CAM.
      const billsIns = (rollUnits.get(canon(t.unitRef))?.other ?? 0) > 0;
      const insLine = billsIns && !t.aggregateBaseYear ? (rec.opexDetail ?? []).filter((l) => /insurance/i.test(l.label)) : [];
      const insYear = Math.round(insLine.reduce((a, l) => a + l.over, 0) * (t.proRataPct || 0) / 100);
      if (insYear > 0) splitInsurance(rec, insYear);
      // What this year is costing the tenant, against the base in force THIS
      // year (a reset later than that has not moved it yet).
      const thisYear = opts.accountBasis && (t.opexLines?.length ?? 0) > 0 ? (() => {
        const now = effectiveBase(t.baseYear ?? null, resets[t.unitRef], budgetYear - 1);
        const ex = snowExclusionFraction(snowEx[t.unitRef], budgetYear - 1);
        const over = (t.opexLines ?? []).map((l) => {
          const account = String(l.glAccount);
          // Snow billed straight to the tenant is not a cost of the estimate.
          const cost = lineThisYear(account, l.actual) * (isSnowLine(account, l.label) && !t.noBaseStop ? 1 - ex : 1);
          const b = t.noBaseStop ? 0 : now.parts.reduce((a, p) => a + p.weight * lineBaseAt(account, l.actual, l.label, p.year, cost, ex), 0);
          return cost - b;
        });
        const cam = t.noBaseStop || t.aggregateBaseYear ? Math.max(0, sum(over)) : over.reduce((a, v) => a + Math.max(0, v), 0);
        const retNow = opts.retBasisPool ?? retActual * gap;
        const retB = t.noBaseStop ? 0 : now.parts.reduce((a, p) => a + p.weight * (p.year > budgetYear - 1 ? retNow : retBaseAt(p.year)), 0);
        const share = (t.proRataPct || 0) / 100;
        return { cam: r0(cam * share), ret: r0(Math.max(0, retNow - retB) * share) };
      })() : undefined;
      const check = {
        aggregate: !!t.aggregateBaseYear, baseUnknown,
        opexBaseTotal,
        ret: { budget: retActual * ratios.ret, base: retBase },
      };
      recs.push(rec); extra.set(rec, { assumed, method: { ...method, ...(rec.opexDetail ? { lines: rec.opexDetail } : {}), ...(thisYear ? { thisYear } : {}), ...(insYear > 0 ? { insSeparate: true } : {}), check } as ReimbMethod });
    }
    // A lease newer than the reconciliation — or an office lease-up — has the
    // budget year (or a year after the recon) as its base year: no increase to
    // recover yet. Listed with a zero so the table says why, rather than
    // leaving the suite silently blank.
    if (pr) {
      const onRecon = new Set(loaded.result.tenants.filter((t) => !t.isVacant).map((t) => canon(t.unitRef)));
      for (const row of rows.values()) {
        if (row.status === "vacant" || onRecon.has(canon(row.unitRef)) || leaseSourced.has(canon(row.unitRef))) continue;
        const { months } = tenancy(row.unitRef);
        if (!months.some(Boolean)) continue;
        const zero = new Array(12).fill(0);
        const rec: TenantRecovery = {
          unitRef: row.unitRef, name: row.tenant || "New tenant", months, camYear: 0, insYear: 0, retYear: 0,
          cam: zero.slice(), ins: zero.slice(), ret: zero.slice(),
          note: `Base year ${budgetYear} — nothing to recover until ${budgetYear + 1}`,
        };
        recs.push(rec);
        extra.set(rec, { assumed: row.assumed.slice(), method: { kind: "new", sqft: row.sqft, assumption: "base-year", leaseFrom: rollUnits.get(canon(row.unitRef))?.leaseFrom ?? null } });
      }
    }
  }

  const monthly = totalRecoveries(recs);
  if (officeEst) {
    for (const k of ["cam", "ins", "ret"] as const) officeEst.monthly[k].forEach((v, i) => { monthly[k][i] += v; });
  }
  const tenants: ReimbTenantEstimate[] = recs.map((t) => {
    const active = t.months.filter(Boolean).length;
    const x = extra.get(t);
    return {
      unitRef: t.unitRef, name: t.name,
      camAnnual: sum(t.cam), insAnnual: sum(t.ins), retAnnual: sum(t.ret),
      camMonthly: r0(t.camYear / 12), insMonthly: r0(t.insYear / 12), retMonthly: r0(t.retYear / 12),
      cam: t.cam, ins: t.ins, ret: t.ret,
      assumed: x?.assumed ?? new Array(12).fill(false),
      monthsActive: active, note: t.note, leaseUp: t.leaseUp, method: x?.method,
      ...(officeCode ? { portion: "retail" as const } : {}),
    };
  });
  if (officeEst) tenants.push(...officeEst.tenants.map((t) => ({ ...t, portion: "office" as const })));
  const totals = { camAnnual: sum(monthly.cam), insAnnual: sum(monthly.ins), retAnnual: sum(monthly.ret) };
  if (officeEst?.reconCoverage && reconCoverage) {
    for (const k of ["cam", "ins", "ret"] as const) {
      reconCoverage.due[k] += officeEst.reconCoverage.due[k];
      reconCoverage.pool[k] += officeEst.reconCoverage.pool[k];
    }
  }
  return {
    kind, propertyCode: code, reconYear, budgetYear, growthPct,
    ratios: { cam: round4(ratios.cam), ins: round4(ratios.ins), ret: round4(ratios.ret) },
    fromBudgetPools: !!pr,
    factor: round4(ratios.cam),
    tenants, totals, monthly,
    ...(reconCoverage ? { reconCoverage } : {}),
  };
}

const round4 = (n: number) => Math.round(n * 10000) / 10000;

/** The working behind a retail tenant's three recoveries. The engine budgets
 *  recon due × the pool's ratio; that is the SAME as the recon's own formula
 *  run on the budget pool (recon pool × ratio), which is what this lays out:
 *  the share is PRS × that pool, and the admin fee is the rest of the year, so
 *  the rows add to the figure the budget carries to the dollar. */
/** The snow inside a pool-ratio CAM estimate (a mixed centre), for a tenant
 *  billed for snow on its reconciliation. */
function withMixedSnow(
  b: Partial<Record<"cam" | "ins" | "ret", RetailBasis>>,
  snow: EstimateOptions["mixedSnow"] | undefined,
  t: { camSchedule?: { label: string; amount: number; billed: boolean }[]; adminExcludedLabels?: string[] },
): Partial<Record<"cam" | "ins" | "ret", RetailBasis>> {
  if (!snow || !(snow.full > 0) || !b.cam) return b;
  const line = t.camSchedule?.find((l) => /snow/i.test(l.label));
  if (line && !line.billed) return b;
  const adminExcluded = !!line && (t.adminExcludedLabels ?? []).some((x) => x.trim().toLowerCase() === line.label.trim().toLowerCase());
  return { ...b, cam: { ...b.cam, snow: { budget: r0(snow.budget), full: r0(snow.full), recon: r0(line?.amount ?? 0), adminExcluded, avg: snow.avg }, ...(snow.other ? { other: snow.other } : {}),
    reconLines: (t.camSchedule ?? []).filter((l) => l.billed && l !== line && l.amount > 0).map((l) => ({ label: l.label, actual: r0(l.amount) })) } };
}

function retailBasis(
  t: { sqft: number; camPrs: number; insPrs: number; retPrs: number; adminFeePct: number; retDiscountPct?: number;
    camDenom: number; insDenom: number; retDenom: number; camPoolEffective: number; insPool: number; retPool: number;
    flatRet?: number; capped?: boolean; camCap?: { growthPct: number } },
  ratios: PoolRatios, rec: TenantRecovery, cam?: RetailCamResult | null,
  ins?: { budget: number; projected: number } | null,
  retThisYear?: number | null,
  /** Recon year → this year, where the ratios run on budget pools. */
  toThisYear?: number | null,
): Partial<Record<"cam" | "ins" | "ret", RetailBasis>> {
  let camRatio = ratios.cam;
  const capBites = !!t.capped && t.camCap?.growthPct != null && 1 + t.camCap.growthPct / 100 < camRatio;
  if (capBites) camRatio = 1 + t.camCap!.growthPct / 100;
  const cat = (pool: number, ratio: number, gla: number, prs: number, year: number, extra: Partial<RetailBasis> = {}): RetailBasis => {
    const expense = r0(pool * ratio);
    const share = r0((expense * prs) / 100);
    return { expense, gla: r0(gla), sf: r0(t.sqft), prs, share, admin: 0, adminPct: 0, discountPct: 0, year, ...extra };
  };
  const out: Partial<Record<"cam" | "ins" | "ret", RetailBasis>> = {};
  if (rec.camYear && cam) {
    out.cam = {
      expense: cam.pool, gla: r0(t.camDenom), sf: r0(t.sqft), prs: t.camPrs, share: cam.share, admin: rec.camYear - cam.share,
      adminPct: t.adminFeePct || 0, discountPct: 0, year: rec.camYear, capped: cam.capped || undefined,
      adminBase: cam.adminBase, lines: cam.lines,
    };
  } else if (rec.camYear) {
    const b = cat(t.camPoolEffective, camRatio, t.camDenom, t.camPrs, rec.camYear, { adminPct: t.adminFeePct || 0, capped: capBites || undefined });
    b.admin = rec.camYear - b.share;
    out.cam = b;
  }
  if (rec.insYear && ins) out.ins = {
    expense: ins.budget, projected: ins.projected, actual: r0(t.insPool), gla: r0(t.insDenom), sf: r0(t.sqft), prs: t.insPrs,
    share: rec.insYear, admin: 0, adminPct: 0, discountPct: 0, year: rec.insYear,
  };
  // No insurance line of its own this year: the pool the ratio grows from.
  else if (rec.insYear) out.ins = cat(t.insPool, ratios.ins, t.insDenom, t.insPrs, rec.insYear, toThisYear ? { projected: r0(t.insPool * toThisYear) } : {});
  if (rec.retYear) {
    if (t.flatRet != null) out.ret = { expense: 0, gla: 0, sf: r0(t.sqft), prs: 0, share: rec.retYear, admin: 0, adminPct: 0, discountPct: 0, year: rec.retYear, flat: true };
    else {
      const b = cat(t.retPool, ratios.ret, t.retDenom, t.retPrs, rec.retYear, { discountPct: t.retDiscountPct || 0, ...(retThisYear ? { projected: r0(retThisYear) } : {}) });
      out.ret = b;
    }
  }
  return out;
}

/** Snow Removal is GL 6370 (any suffix); the label is the fallback — the
 *  recon's own rule (`lib/cam/office/compute.ts`). */
function isSnowLine(account: string, label: string): boolean {
  return /^6370\b/.test(account) || /snow/i.test(label);
}

/** The base year a tenant is measured against in the budget year. A reset
 *  that took effect BEFORE the budget year moves it whole; one inside the
 *  budget year blends the old and new bases by month (the old one through the
 *  month before). `parts` weight each base year; `reset` says what moved. */
export function effectiveBase(
  reconBase: number | null,
  reset: { resetDate: string; newBaseYear: number; originalBaseYear?: number | null } | undefined,
  budgetYear: number,
): { year: number | null; parts: { year: number; weight: number }[]; reset?: { date: string; from: number | null } } {
  const one = (y: number | null) => ({ year: y, parts: y != null ? [{ year: y, weight: 1 }] : [] });
  if (!reset || !/^\d{4}-\d{2}/.test(reset.resetDate) || reconBase == null || reset.newBaseYear <= reconBase) return one(reconBase);
  const ry = Number(reset.resetDate.slice(0, 4));
  if (ry > budgetYear) return one(reconBase);
  const moved = { date: reset.resetDate, from: reconBase };
  if (ry < budgetYear) return { ...one(reset.newBaseYear), reset: moved };
  const old = (Math.min(12, Math.max(1, Number(reset.resetDate.slice(5, 7)))) - 1) / 12;
  return {
    year: reset.newBaseYear, reset: moved,
    parts: [{ year: reconBase, weight: old }, { year: reset.newBaseYear, weight: 1 - old }].filter((p) => p.weight > 0),
  };
}
