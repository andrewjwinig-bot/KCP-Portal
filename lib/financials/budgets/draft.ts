// Budget draft — auto-seed next year's budget from the data we already have,
// so Nancy/Harry adjust a draft instead of keying from scratch (budget season).
//
// Phase 1, expense baseline: each expense/capital line is seeded from the
// CURRENT year's Reprojection (actual-through blended with budget) grown by one
// editable % — carried month-by-month so seasonality (snow, etc.) is preserved,
// not flattened to an annual average. Debt service carries flat (contractual).
// Revenue + reimbursement lines are carried flat as PLACEHOLDERS here; the
// lease-based revenue projection and CAM/RET estimate sync replace them in the
// next Phase-1 increments.

import { SHARED_SQFT, LIK_OFFICE_UNIT } from "@/lib/allocated-invoicer/sharedOffice";
import { assessedTaxInput, insurancePassThrough, PASS_THROUGH_SINCE, reassessmentNote, taxBillsFor, taxPassThrough } from "./assessedTaxes";
import "server-only";
import { loadReprojection } from "@/lib/financials/reprojections/load";
import { loadT12 } from "@/lib/financials/t12/load";
import { t12Window } from "@/lib/financials/t12/window";
import { payrollDocForBudgets } from "./payrollFlowLoad";
import { AUTO_ALLOWANCE_LABEL, payrollBudgetBlocks, payrollTargetsOf } from "./payrollFlow";
import { getFeeRows, upsertFeeRow } from "./feeRollupStore";
import { feeGroups } from "./feeGroups";
import type { ReprojLine, Reprojection } from "@/lib/financials/reprojections/compute";
import { listLoans } from "@/lib/debt/storage";
import { budgetDebt, loansForStatement, FUND_SHELL, fundDebtShares, shareOfDebt, addDebt, renewalNote, type BudgetLoan } from "./debtBudget";
import { EXPENSE_ROLES, type SectionRole } from "@/lib/financials/operating-statements/types";
import { projectLeaseRevenue, type ExpiringLease, type VacantUnit, type RentRow, type ContractedLease } from "./leaseRevenue";
import { getLeasingAssumptions } from "./leasingAssumptions";
import { MIXED_OFFICE_SUITES } from "./mixedPools";
import { estimateReimbursements, type ReimbursementEstimate } from "./reimbursementEstimate";
import { isAllGross, ALL_GROSS_NOTE } from "./grossProperties";
import { expenseInputKindOf, resolveKind, splitAcrossLines, type ExpenseInputKind, type ExpenseInput } from "./expenseInputs";
import { basisForLine } from "@/lib/financials/operating-statements/rentCheck";
import { statementBillingFor } from "./statementBilling";
import { attachPools } from "./recoveryCheck";
import { landReconOnlyInMay } from "./reconOnly";
import type { StatementBilling } from "./statementBillingMath";
import { getExpenseInputs } from "./expenseInputStore";
import { getLineOverrides } from "./lineOverrideStore";
import { getInPlaceRevenue } from "./inPlaceStore";
import { lineKey, mergeMonths, type LineOverrides } from "./lineOverrides";
import { ownerFor } from "./contributors";
import { reviewGroupOf } from "./reviewGroups";
import { bucketsFor } from "./lineBuckets";
import { itemizedLines, priorLineFor, resolveBuckets, seedBuckets, type ItemVendorLearning, type ResolvedBucket, type SeedBucket } from "./lineItems";
import { learnedItemVendors, recordItemVendors } from "./itemVendorStore";
import { cleaningBudget, isCleaningLine, isCleaningProperty, type CleaningBudget } from "./cleaningRates";
import { getCleaningRateInputs } from "./cleaningRateStore";
import { electricRecoveryMonths, isElectricLine, occupancyByMonth } from "./electricRecovery";
import { PRIOR_BUDGET_ACCOUNTS, grownPrior, priorMonthsForGl } from "./priorBudgetBasis";
import { BPT_EXTRA_PROPERTIES, BPT_GL, BPT_MONTH, budgetRevenue, businessTax, type BusinessTax } from "./businessTax";
import { insuranceRenewalFor } from "./insuranceRenewal";
import { payrollBlocks, poolAnnual, allocatePool, type PoolBlock, type PoolEntries } from "./payrollPools";
import { getPoolEntries } from "./payrollPoolStore";
import { bookForProperty, bookCodeOf } from "./books";
import { accountMatchesMask } from "@/lib/financials/operating-statements/mask";
import { applyManagementFee, priorFeeRates } from "./managementFee";
import { loadInsuranceBill } from "./insuranceBillBackLoad";
import { allocatedPoliciesRow } from "./insuranceBillBack";
import { interestAccountFor, interestBudget, uoDiscountMonths, isInterestIncomeLine, type InterestBudget } from "./interestIncome";
import { SNOW_ON_LOT, hasOneOffWork, isOneOffWork, isSnowOnLot, oneOffWork, meterMovesFor, officeElectricRate, withoutSnowOnLot, withMetersMoved, withoutUnusedLines } from "./basisFixes";
import { budgetedIncomeOut, glIncomeOf, glIncomeSourcesFor } from "./glIncome";
/** Philadelphia's U&O discount income — shares the Interest Income line at a U&O property. */
const UO_DISCOUNT_ACCOUNT = "9190-8501";
import { loadBalances } from "@/lib/financials/bank-balances/store";
import { CONDO_KEY, CONDO_PAID_AT_BUILDINGS, computeCondoFees, condoPaidLabel, condoUnitOf, isCondoAssociation, isCondoFeeLine, mgmtFeeMonths, quarterMonths, snowInFee, type CondoFees } from "./condoFees";
import { getCondoFees, getCondoSettings, saveCondoFees } from "./condoFeeStore";
import { mixedCenterFor, splitLine } from "./mixedPools";
import { availableStatements } from "@/lib/financials/operating-statements/mappingStore";
import { glKeysFor } from "@/lib/financials/cash-analysis/funds";
import { averageSnow, isSnowLine, snowEstimateShare, spreadAnnualSnow, SNOW_YEARS, type SnowAverage, type SnowYear } from "./snowAverage";
import { reconSnowAnnual } from "./snowHistory";
import { lineMonthly } from "@/lib/financials/operating-statements/lineSeries";
import { groupOf } from "@/lib/reports/monthly";
import { listBudgets } from "./storage";
import { preferredWorkbooks } from "./inForce";
import { applyEstimateOverrides } from "./estimateOverrides";
import { getEstimateOverrides } from "./estimateOverrideStore";
import { PROPERTY_DEFS } from "@/lib/properties/data";
import { isVacancyUtilitiesLine, resolveRate, monthsAt, sharedRateFor, averageVacantSf, rowOccupancy, type VacancyUtilities } from "./vacancyUtilities";
import { OFFICE_RECON_FIXTURES } from "@/lib/cam/office/registry";
import { grossUpFactor } from "@/lib/cam/office/glYear";
import { monthlyOccupancy } from "@/lib/cam/office/glYearLoad";
import { assembledGl, assembledGlConsolidated, assembledTransactions } from "@/lib/financials/operating-statements/statementStore";
import { getJSON, listJSON } from "@/lib/storage";
import { ALLOC_PCT } from "@/lib/properties/data";
import { officeRentalFor } from "@/lib/allocated-invoicer/sharedOfficeLoad";
import { SHARED_OFFICE_FROM, TRUEUP_INTO } from "@/lib/allocated-invoicer/sharedOffice";
import { SHARED_OFFICE_GL, sharedOfficeMonths, withSharedOffice } from "./sharedOfficeBudget";
import { stablePricing, vendorPricing, vendorOfTx, ymOf, type ContractBill, type VendorPricing } from "./glContractPricing";
import type { GlTransaction } from "@/lib/financials/operating-statements/glParser";
import { bankCashFor } from "@/lib/financials/bank-balances/lineCashStore";
import { fundLineOf } from "@/lib/financials/bank-balances/lineCash";
import { budgetedDistributions, cashOnGl, distributionsOnGl, plannedDistributions, projectBalance, rollForward, rollFromDate, DISTRIBUTIONS_SECTION, DISTRIBUTIONS_LABEL, OPENING_LABEL, type DraftCash } from "./cashForecast";
import { capexFor, capexAmountIn } from "@/lib/cam/retail/capex";

/** The revenue line the lease projection replaces — base/rental income. */
const RENTAL_LINE_RE = /rental|rent income|base rent|minimum rent/i;

const EXPENSE_ROLE_SET = new Set<SectionRole>([...EXPENSE_ROLES, "capital"]);
const r0 = (n: number) => Math.round(n);
const sum = (a: number[]) => a.reduce((s, n) => s + (n || 0), 0);

/** How a drafted line's numbers were produced — shown as a badge so the source
 *  is transparent and the subjective bits are obvious. */
export type DraftSource = "reproj-growth" | "reproj-flat" | "leases" | "cam-estimate"
  /** Real estate taxes at their default: this year + 3%, same months. */
  | "ret-default"
  /** A figure someone keyed in the Expenses step (tax, insurance, maintenance). */
  | "entered"
  /** Debt service from the Debt Tracker's loan schedules. */
  | "loans"
  /** Built item by item from last year's budget (`lineItems.ts`). */
  | "items"
  /** This property's share of a payroll total entered once for the book. */
  | "pool"
  /** Capital Improvements / Extraordinary Expense: $0 until someone types it. */
  | "manual"
  /** The management fee: last year's rate × this budget's gross revenue. */
  | "fee"
  /** The JV III condo's assessments (`condoFees.ts`): on the condo, its fee
   *  revenue and 3% management fee; on Buildings 1 / 2 / 4, their quarterly
   *  Other-Condo Fee. Computed, never typed. */
  | "condo"
  /** LIK Management (2010)'s fee REVENUE: every building's budgeted fee. */
  | "fee-rollup"
  /** A line whose cost now posts elsewhere (the old Office Rent 8110-8501 → Other G&A). */
  | "replaced"
  /** A management-fee line carrying only a credit this year (a reclass): the
   *  fee is budgeted on the line the formula prices, so this one is $0. */
  | "fee-elsewhere"
  /** A money market's interest: balance × the bank's rate (interestIncome.ts). */
  | "interest"
  /** Non-reimbursable utilities: vacant SF × a $/SF rate (`vacancyUtilities.ts`). */
  | "vacancy"
  /** 2010's Office Rental: its own lease at Building 8 (suite 4080-400), off
   *  the rent schedule — fixed, not grown. */
  | "office-lease"
  /** A line budgeted as a fixed list of named payments (2010's Business
   *  Taxes — `LIK_BUSINESS_TAXES`), each a typeable row. */
  | "schedule"
  /** Snow: the trailing three-year average, month by month (`snowAverage.ts`). */
  | "snow-avg"
  /** Office Electric reimbursement: the Electric bill × occupancy (`electricRecovery.ts`). */
  | "electric-occ"
  /** Last year's BUDGETED months +3% — the office lines the 2026 workbooks set
   *  at "2025 Business Plan grown 3%" (`priorBudgetBasis.ts`). */
  | "prior-budget"
  /** Bensalem Business Privilege Tax, calculated on revenue (`businessTax.ts`). */
  | "bpt"
  /** A single tenant reimbursing the building's own tax bill or property
   *  premium (`taxPassThrough`, `insurancePassThrough`). */
  | "tax-pass";

export type BudgetDraftLine = {
  label: string;
  mask: string;
  /** A roll-up line's figure, property by property (`consolidate.ts`). */
  byProperty?: { code: string; name: string; months: number[]; total: number; basisTotal?: number }[];
  /** A management-fee line's rate, % of gross revenue (`managementFee.ts`). */
  feePct?: number;
  /** Where a keyed figure came from (the Budget Inputs note — e.g. the
   *  assessment notice behind a tax), shown on the line's pill. */
  inputSource?: ExpenseInput["source"];
  /** A real estate tax line whose property was reassessed UP for the year —
   *  said on the line and carried into the tenants' estimate why. */
  reassessment?: string;
  /** A debt line whose loan matures in the year: what it is assumed to renew
   *  at (`renewalNote`). */
  renewalNote?: string;
  /** Non-reimbursable utilities on vacant space: the rate and the SF by month. */
  vacancy?: VacancyUtilities;
  /** Business-park cleaning: occupied / vacant SF × the PBS rates + porter. */
  cleaning?: CleaningBudget;
  /** Office Electric reimbursement's working: occupancy and the bill, by month. */
  electricRecovery?: { occupancy: number[]; expense: number[]; paidBack?: number; occupancyToday?: number };
  /** This year's invoices behind each month of a figure grown off the GL. */
  behind?: Behind;
  /** The Bensalem Business Privilege Tax working, where calculated. */
  businessTax?: BusinessTax;
  /** The GL accounts the reprojection found on this line — what Publish to
   *  Budgets codes a single-account line to (`publish.ts`). */
  glAccounts?: string[];
  /** Drafted 12 monthly amounts (display orientation: positive). */
  months: number[];
  total: number;
  /** Prior-year reprojection full-year total this line was grown from. */
  basisTotal: number;
  source: DraftSource;
  /** Months typed straight into the grid (true = that month is typed). */
  typed?: boolean[];
  /** The whole line was typed over (`#@line` in the typed-month store): its
   *  typed months stand whatever its buckets / items / accounts add to. */
  lineOverride?: boolean;
  /** The GL accounts the line is built from — its SUB-LINES — when there is
   *  more than one. `typeable` sub-lines are budgeted one by one (the line is
   *  their sum); otherwise they show how a keyed/derived line splits. */
  subLines?: BudgetSubLine[];
  /** Priced off its vendors' GL bills (`applyStablePricing`) — how, in words. */
  glPriced?: string;
  /** Typed months saved before this give way to the GL figure (default GL_LINES_PRICED_SINCE). */
  glPricedSince?: string;
  /** A real-estate-tax line's comparison year read as that year's TAX BILLS
   *  (the assessed values × the adopted rates, less the discount), not the GL:
   *  Liberty pays the Bensalem bills from escrow and the books catch up only in
   *  December, so the reprojection under-reads the year (owner, 12/18/26:
   *  4080 read +225% on a tax that went DOWN). Set by `withPriorTaxBills`. */
  priorBills?: number;
  /** Set on a line the Budget Inputs page owns (taxes, insurance, building
   *  maintenance) — keyed there, by its owner, never typed into the grid. */
  inputKind?: ExpenseInputKind;
  /** Set on a line (or the part of it) that is this property's share of a
   *  payroll total entered once for the book (`payrollPools.ts`). */
  pool?: { key: string; label: string; gl: string; sharePct: number; annual: number; entered: boolean; amount: number; payrollBudget?: boolean }[];
  /** 2010's Office Rental: the lease it reads (source `office-lease`). */
  officeLease?: { unitRef: string; tenant: string; sqft: number; fromSchedule: boolean };
  /** 2010's Rent Reimbursement: the shared office's square feet billed back
   *  to the properties each month (`sharedOffice.ts`). */
  sharedOffice?: { sharedSqft: number; officeSqft: number };
  /** A building's Other-Condo Fee: its share of the JV III condo budget. */
  /** A JV III building's empty line the condo pays for — drawn under
   *  "INCLUDED IN CONDO DUES", not as a $0. */
  condoPaid?: boolean;
  condo?: { code: string; name: string; pct: number; quarterly: number; annual: number; prior: number | null;
    /** The building's share of the condo's snow inside the fee — eased into
     *  the tenants' estimates like any snow line (`accountBudgetsOf`). */
    snow?: number };
  /** Snow: the years averaged and the average (source `snow-avg`). */
  snowAverage?: Omit<SnowAverage, "months" | "accounts">;
  /** A money market's interest working (interestIncome.ts). */
  interest?: InterestBudget & { account: string; imported: boolean };
  /** Carries a GL-only income row (glIncome.ts) — e.g. Clear Channel's billboard rent. */
  glIncome?: string;
  /** How a tax pass-through was figured (source `tax-pass`). */
  taxPass?: string;
};

/** This year's invoices behind each month (largest first, then "n others"):
 *  what a row grown off the GL is made of. Months after `through` are not
 *  posted yet — this year's budget stands in. */
export type Behind = { through: number; months: { vendor: string; amount: number }[][] };

export type BudgetSubLine = {
  /** The GL account — or, on a bucketed line, the BUCKET name. */
  account: string;
  /** Set on a budget bucket (`lineBuckets.ts`): "base" carries the line's own
   *  figure and is typed as the line; "extra" adds to it. */
  bucket?: "base" | "extra" | "seeded";
  name?: string;
  /** What the row reads as, when it is not `account` (an item's own name —
   *  `account` carries its "bucket/item" key). */
  label?: string;
  /** Last year's budget for this bucket or item — shown for reference, not
   *  in the reprojection column (items have no actuals to reproject). */
  prior?: number;
  /** The budget workbook's own note on the row. */
  note?: string;
  /** A seeded bucket's items (Sprinkler Inspection, Backflow…). */
  items?: BudgetSubLine[];
  months: number[];
  total: number;
  basisTotal: number;
  typed?: boolean[];
  typeable: boolean;
  /** LIK's corporate policies allocated to this property (Allocated LIK
   *  Policies) — locked, out of every tenant pool. */
  allocated?: boolean;
  /** 2010's Management Fees: the book this row sums (`feeGroups.ts`) — it
   *  has no reprojection of its own and opens its buildings. */
  feeGroup?: string;
  /** A row that is PART of a GL account rather than an account of its own —
   *  the payroll budget's Auto Allowance, inside the salary account it is
   *  billed on. It publishes folded into that account. */
  partOf?: string;
  behind?: Behind;
  /** An item priced from a GL vendor's bills — clicking it opens that
   *  vendor's charges (glContractPricing.ts). */
  vendor?: string;
};

export type BudgetDraftSection = {
  name: string;
  role: SectionRole;
  lines: BudgetDraftLine[];
  subtotal: number[];
  total: number;
};

export type BudgetDraftRollup = { months: number[]; total: number };

export type BudgetDraft = {
  /** On a book's roll-up: each signed-off property's LOCKED tenant estimates
   *  added up (`estimateLock.ts`), set by the draft route. */
  estimateLocks?: Record<string, import("./estimateLock").LockTotals>;
  propertyCode: string;
  propertyName: string;
  budgetYear: number;
  /** The reprojection year the draft was grown from (budgetYear − 1). */
  basisYear: number;
  /** Set when the lines grow off the TRAILING TWELVE MONTHS of actuals
   *  rather than the reprojection (2010) — the window, e.g. "Sep 25 – Aug 26". */
  growthBasis?: { kind: "t12"; span: string };
  /** Growth % applied to expenses (e.g. 3 = 3%). */
  growthPct: number;
  sections: BudgetDraftSection[];
  rollups: {
    totalRevenues: BudgetDraftRollup;
    totalOperatingExpenses: BudgetDraftRollup;
    netOperatingIncome: BudgetDraftRollup;
  };
  /** Lease inputs behind the projected rental line — surfaced so leasing
   *  assumptions (renew / vacate / lease-up) are obvious and actionable. */
  leasing?: {
    inPlaceUnits: number;
    projectedRentalTotal: number;
    expiring: ExpiringLease[];
    vacant: VacantUnit[];
    /** Leases in place all year — any can be backed out. */
    contracted?: ContractedLease[];
    assumptionsApplied: number;
    /** The property code assumptions are saved under (for the save endpoint). */
    propertyCode: string;
    /** True when the rent and this list come from the imported schedule. */
    fromSchedule: boolean;
    /** Every suite's rent by month, contracted vs assumed — sums to the rent line. */
    rentRows: RentRow[];
    /** The TI and leasing commissions the deals carry, for the year. */
    dealCapital: { ti: number; lc: number };
    /** Who owns these calls — Harry (shopping centres) or Nancy (office parks). */
    owner: { id: string; label: string; group?: "SC" | "BP" | "KH" };
  };
  /** Per-tenant CAM/INS/RET recoveries — Step 3. Its monthly totals ARE the
   *  recovery income lines (source "cam-estimate"). */
  reimbursementEstimate?: ReimbursementEstimate;
  /** 2010 only: each building's budgeted management fee, which is 2010's
   *  fee revenue (4510) — the two sides of one intercompany entry. */
  feeRollup?: FeeRollupRow[];
  /** The JV III condo's assessments — on the condo's draft and its buildings'. */
  condoFees?: CondoFees;
  /** The tie-out: each recovery category's tenant total against the budget
   *  line(s) it lands on. */
  recoveryTie?: RecoveryTie[];
  /** Every suite's rent + recoveries, month by month (Step 1's master table). */
  tenantRevenue?: TenantRevenueRow[];
  /** Set on a BOOK's roll-up ("All Shopping Centers"): the sum of these
   *  properties' drafts (`consolidate.ts`) — read-only, and each line carries
   *  its per-property split in `byProperty`. */
  consolidated?: { properties: { code: string; name: string }[];
    /** One bank account for the whole book (JV III, NI LLC) — else no roll-up bank balance. */
    sharedBank?: boolean };
  /** A building whose fund banks through one account (JV III, NI LLC): the
   *  fund's name. It shows no Projected Bank Balance of its own. */
  bankAtFund?: string;
  /** The budget line base rent lands on. */
  rentLineLabel?: string;
  /** The loans behind the debt-service lines (Debt Tracker), when any. */
  debt?: { loans: BudgetLoan[]; interest: number; principal: number;
    /** A fund building's share of the fund's loans, and what set it. */
    fundShare?: { share: number; basis: "prior-budget" | "sqft" } };
  /** Set by the route: notes left on the lines, keyed `section::label`. */
  notes?: Record<string, { text: string; by: string; at: string }>;
  /** Set by the route: whether the viewer may type months into the grid. */
  canEditLines?: boolean;
  /** Set by the route: which lines the viewer may type ("all" / "expenses"). */
  lineEditScope?: "all" | "expenses" | null;
  /** True when the current-year reprojection couldn't be loaded (no draft). */
  missingBasis?: boolean;
  /** Below cash flow: distributions and the projected bank balance. */
  cash?: DraftCash;
  /** A book roll-up only: each property's recovery check (`recoveryCheck.ts`). */
  recoveryChecks?: { code: string; name: string; checks: import("./recoveryCheck").GroupCheck[] }[];
  /** Each leasing call's TI / outside LC / internal commission — who and
   *  when — behind the capital and commission lines (the grid's hover). */
  deals?: import("./leaseRevenue").DealCost[];
};

/** One suite's whole revenue for the budget year — base rent plus its CAM,
 *  insurance and tax recoveries — the Step 1 "Revenue by tenant" table. Every
 *  suite on the rent side is here (vacancies and gross leases included, so a
 *  suite paying nothing is visible), in the rent table's order. */
export type TenantRevenueRow = {
  unitRef: string;
  tenant: string;
  sqft: number;
  status: RentRow["status"];
  rent: number[]; cam: number[]; ins: number[]; ret: number[];
  /** true = that month rests on a leasing assumption. */
  assumed: boolean[];
  note?: string;
  method?: ReimbursementEstimate["tenants"][number]["method"];
  /** A mixed centre's part the suite is reconciled in (7010: retail / office). */
  portion?: "retail" | "office";
  /** A recovery row with no rent-side suite (a unit ref that did not match). */
  recoveryOnly?: boolean;
  /** Today's monthly recovery billing, off the rent roll. */
  billing?: RentRow["billing"];
  /** An estimate override on this suite (`estimateOverrides.ts`). */
  computed?: { cam: number; ins: number; ret: number };
  overridden?: Partial<Record<"cam" | "ins" | "ret", boolean>>;
  overrideNote?: string;
  /** Recoveries collected only at reconciliation, booked in May (`reconOnly.ts`). */
  atRecon?: Partial<Record<"cam" | "ins" | "ret", number>>;
  /** A leasing call backed the lease out (`RentRow.stopped`). */
  stopped?: RentRow["stopped"];
  /** The rent roll's Lease To (`RentRow.leaseTo`). */
  leaseTo?: string | null;
};

const canonRef = (ref: string) => String(ref ?? "").trim().toUpperCase().replace(/-CU$/, "");

/** Join the rent rows and the recovery estimate, suite by suite. A suite with
 *  two recovery entries (a recon tenant and a lease-up) sums them. */
/** The draft's budget-year total per GL account, off every expense line: its
 *  GL sub-lines where it has them, else the one account it posts to. A line
 *  spread over several accounts with no split is left out (no guessing) — an
 *  office tenant's line with no account budget falls back to the building
 *  rate. */
export function accountBudgetsOf(sections: BudgetDraftSection[], snowShare = 1, field: "total" | "basisTotal" = "total", oneRecoverable = false): Map<string, number> {
  const out = new Map<string, number>();
  const add = (a: string, v: number) => out.set(a, (out.get(a) ?? 0) + (v || 0));
  // The basis (this year's reprojection) is what a base year of this year
  // COSTS — never eased.
  const basis = field === "basisTotal";
  for (const sec of sections) {
    if (!EXPENSE_ROLE_SET.has(sec.role) && sec.role !== "reimbursable-expense") continue;
    for (const l of sec.lines) {
      // Snow eased into the estimates (`snowEstimateShare`): an office
      // tenant's snow line is figured on the share, not the full average.
      const f = !basis && /snow/i.test(l.label) ? snowShare : 1;
      // JV III's snow is the CONDO'S (owner): it rides in the building's
      // condo fee, so the fee's snow part is eased the same way.
      const total = basis ? (l.basisTotal ?? 0) : l.total * f - (l.condo?.snow ? l.condo.snow * (1 - snowShare) : 0);
      const subs = (l.subLines ?? []).filter((x) => /^\d{4}-\d{4}$/.test(x.account));
      if (subs.length) { for (const x of subs) add(x.account, (basis ? (x.basisTotal ?? 0) : x.total) * f); continue; }
      const accts = (l.glAccounts ?? []).filter((a) => /^\d{4}-\d{4}$/.test(a));
      if (accts.length === 1) add(accts[0], total);
      else if (!accts.length && /^\d{4}-\d{4}$/.test(l.mask.trim())) add(l.mask.trim(), total);
      // A reimbursable line budgeted by BUCKET (Insurance: Liability / Property /
      // Other) over 6510-8501 and -8502 belongs whole to the recoverable one.
      // Left out, the estimate fell back to last year's premium × the building's
      // CAM change: 4070 carried $39,838 of insurance against a $28,476 budget.
      // Its cost THIS year is the policies' 2026 budget, as the grid compares it.
      else if (oneRecoverable && sec.role === "reimbursable-expense") {
        const rec = accts.filter((a) => /-8502$/.test(a));
        const seeded = (l.subLines ?? []).filter((x) => x.bucket === "seeded");
        const prior = basis && /insurance/i.test(l.label) && seeded.length ? seeded.reduce((a, x) => a + (x.prior ?? 0), 0) : 0;
        if (rec.length === 1) add(rec[0], prior > 0 ? prior : total);
      }
    }
  }
  return out;
}

/** Lay each suite's latest statement month onto its billing. */
function withStatementBilling(rows: TenantRevenueRow[], stmt: Map<string, StatementBilling> | null): TenantRevenueRow[] {
  if (!stmt?.size) return rows;
  return rows.map((r) => {
    const s = stmt.get(String(r.unitRef).toUpperCase());
    if (!s?.month) return r;
    return { ...r, billing: { ...(r.billing ?? { cam: 0, ins: 0, ret: 0 }), stmt: s } };
  });
}

export function combineTenantRevenue(rentRows: RentRow[], est: ReimbursementEstimate | null | undefined): TenantRevenueRow[] {
  const zero = () => new Array(12).fill(0) as number[];
  const byUnit = new Map<string, ReimbursementEstimate["tenants"]>();
  for (const t of est?.tenants ?? []) {
    const k = canonRef(t.unitRef);
    byUnit.set(k, [...(byUnit.get(k) ?? []), t]);
  }
  const add = (a: number[], b: number[]) => a.map((v, i) => v + (b[i] || 0));
  const fill = (row: TenantRevenueRow, ts: ReimbursementEstimate["tenants"]) => {
    for (const t of ts) {
      row.cam = add(row.cam, t.cam); row.ins = add(row.ins, t.ins); row.ret = add(row.ret, t.ret);
      row.assumed = row.assumed.map((a, i) => a || !!t.assumed[i]);
    }
    // The note and method of the tenant actually paying — else the first.
    const lead = ts.find((t) => t.monthsActive > 0) ?? ts[0];
    if (lead) {
      row.note = lead.note; row.method = lead.method; row.portion = lead.portion;
      if (lead.overridden) { row.computed = lead.computed; row.overridden = lead.overridden; row.overrideNote = lead.overrideNote; }
      if (lead.atRecon) row.atRecon = lead.atRecon;
    }
  };
  const out: TenantRevenueRow[] = rentRows.map((r) => {
    const row: TenantRevenueRow = {
      unitRef: r.unitRef, tenant: r.tenant, sqft: r.sqft, status: r.status,
      rent: r.months.slice(), cam: zero(), ins: zero(), ret: zero(), assumed: r.assumed.slice(),
      billing: r.billing,
      ...(r.stopped ? { stopped: r.stopped } : {}),
      ...(r.leaseTo ? { leaseTo: r.leaseTo } : {}),
      // A rent set on a recovery-only recon tenant: still that tenant's row.
      ...(r.rentOnly ? { recoveryOnly: true } : {}),
    };
    const ts = byUnit.get(canonRef(r.unitRef));
    if (ts && !row.tenant) row.tenant = ts[0].name;
    if (ts) { fill(row, ts); byUnit.delete(canonRef(r.unitRef)); }
    return row;
  });
  for (const ts of byUnit.values()) {
    const t = ts[0];
    const row: TenantRevenueRow = {
      unitRef: t.unitRef, tenant: t.name, sqft: 0, status: "contracted",
      rent: zero(), cam: zero(), ins: zero(), ret: zero(), assumed: zero().map(() => false), recoveryOnly: true,
    };
    fill(row, ts);
    out.push(row);
  }
  return out;
}

/** Recon tenants on no rent-roll suite, as leases in place — so the table
 *  offers them "Back out" (a back-out stops their recoveries; `tenancy` in
 *  reimbursementEstimate reads the same assumption by unit ref). */
export function recoveryOnlyLeases(
  rows: TenantRevenueRow[] | undefined,
  assumptions: Record<string, { kind: string } & Record<string, unknown>>,
  already: ContractedLease[],
): ContractedLease[] {
  const have = new Set(already.map((c) => canonRef(c.unitRef)));
  return (rows ?? [])
    .filter((r) => r.recoveryOnly && r.tenant && !have.has(canonRef(r.unitRef)))
    .map((r) => {
      const a = assumptions[r.unitRef] ?? assumptions[r.unitRef.trim().toUpperCase()];
      return { unitRef: r.unitRef, tenant: r.tenant, sqft: 0, monthlyRent: 0, assumption: a?.kind === "stop" || a?.kind === "rent" ? (a as unknown as ContractedLease["assumption"]) : undefined };
    });
}

export type RecoveryTie = {
  basis: "cam" | "ins" | "ret";
  /** The tenants' total, month by month. */
  estimate: number[];
  estimateTotal: number;
  /** The budget lines carrying it (more than one when a category is split). */
  lines: { section: string; label: string; mask: string; months: number[]; total: number }[];
  linesTotal: number;
  ties: boolean;
};

/** Compare each category's tenant total with the lines it was written to. A
 *  category with money and no line to land on is the one way it can fail. */
export function tieRecoveries(
  est: { kind: "retail" | "office"; monthly: { cam: number[]; ins: number[]; ret: number[] } },
  sections: BudgetDraftSection[],
): RecoveryTie[] {
  const out: RecoveryTie[] = [];
  const cats: ("cam" | "ins" | "ret")[] = est.kind === "retail" ? ["cam", "ins", "ret"] : ["cam", "ret"];
  for (const basis of cats) {
    const estimate = est.monthly[basis].map(r0);
    const lines: RecoveryTie["lines"] = [];
    for (const sec of sections) {
      if (sec.role !== "revenue" && sec.role !== "reimbursement") continue;
      for (const l of sec.lines) {
        if (l.source !== "cam-estimate") continue;
        const b = basisForLine(l.label, l.mask);
        if ((b === "other" ? "ins" : b) !== basis) continue;
        lines.push({ section: sec.name, label: l.label, mask: l.mask, months: l.months, total: l.total });
      }
    }
    const estimateTotal = r0(sum(estimate));
    if (!lines.length && !estimateTotal) continue;
    const linesTotal = r0(lines.reduce((a, l) => a + l.total, 0));
    const byMonth = estimate.every((v, i) => Math.abs(v - lines.reduce((a, l) => a + (l.months[i] || 0), 0)) < 1);
    out.push({ basis, estimate, estimateTotal, lines, linesTotal, ties: lines.length > 0 && byMonth && Math.abs(linesTotal - estimateTotal) < 1 });
  }
  return out;
}

const isCondoAssnLine = (label: string) => /^\s*condo\s+ass(n|oc|ociation)\b/i.test(label);
const isShoppingCenter = (code: string) => PROPERTY_DEFS.find((d) => d.id === String(code).toUpperCase())?.allocGroup === "SC";

function grow(months: number[], factor: number): number[] {
  return months.map((m) => r0((m || 0) * factor));
}
function addInto(acc: number[], add: number[]) {
  for (let i = 0; i < 12; i++) acc[i] += add[i] ?? 0;
}

/** A line's sub-lines, one per GL account, when it has more than one. A line
 *  grown from the forecast is budgeted sub-line by sub-line (each account
 *  grown on its own months); a line whose figure comes from elsewhere (a
 *  lease, a keyed input) is split across its accounts in proportion, for
 *  reading only. */
/** Accounts the GL export leaves unnamed, named as the owner's chart does. */
const ACCOUNT_NAME_FALLBACK: Record<string, string> = {
  "6620-8501": "Commissions-Internal Broker",
  "1940-8501": "Outside Leasing Commissions",
};
/** Capital accounts the owner never budgets — dropped from the split while
 *  they are empty (budget and this year both $0), so no money is hidden. */
const HIDE_WHEN_EMPTY = new Set(["1410-0000", "1470-0000"]); // Land, Appliances
/** Lines that open into their GL accounts even with only one. */
const ALWAYS_SPLIT = /^general\s*(?:&|and)\s*administrative$/i;

function withSubLines(
  line: BudgetDraftLine, accounts: ReprojLine["accounts"], names0: Record<string, string>, factor: number | null, role: SectionRole,
): BudgetDraftLine {
  // A bucketed line (maintenance, insurance, cleaning) is split by KIND of
  // spend instead — the buckets replace the account split.
  if (bucketsFor(role, line.label)) return line;
  const names = { ...ACCOUNT_NAME_FALLBACK, ...Object.fromEntries(Object.entries(names0).filter(([, v]) => !!v)) };
  const accts = (accounts ?? []).filter((a) => !(HIDE_WHEN_EMPTY.has(a.account) && a.blended.every((v) => Math.abs(v || 0) < 0.5)));
  // General & Administrative always opens into its accounts, even when only
  // one posts (owner: it was collapsible at some Korman Homes properties and
  // not others — the difference was only how many accounts each had used).
  // Every other line splits only when there is more than one account.
  if (accts.length < (ALWAYS_SPLIT.test(line.label.trim()) ? 1 : 2)) return line;
  const computed = line.source === "reproj-growth" || line.source === "reproj-flat" || line.source === "snow-avg";
  if (computed) {
    const subLines: BudgetSubLine[] = accts.map((a) => {
      const months = factor != null ? grow(a.blended, factor) : a.blended.map(r0);
      // `reprojTotal` is carried where the growth basis is NOT the
      // reprojection (2010's trailing twelve months) — the "26 Reproj" column
      // still reads the reprojection.
      return { account: a.account, name: names[a.account], months, total: r0(sum(months)), basisTotal: r0((a as { reprojTotal?: number }).reprojTotal ?? sum(a.blended)), typeable: true };
    });
    const months = new Array(12).fill(0);
    for (const s of subLines) addInto(months, s.months);
    return { ...line, months: months.map(r0), total: r0(sum(months)), subLines };
  }
  const parts = splitAcrossLines(line.months, accts.map((a) => a.blended));
  return {
    ...line,
    subLines: accts.map((a, i) => ({
      account: a.account, name: names[a.account], months: parts[i].map(r0), total: r0(sum(parts[i])), basisTotal: r0(sum(a.blended)), typeable: false,
    })),
  };
}

/** Lay typed months over the computed ones and re-total each section. A line
 *  the Budget Inputs page owns is marked and never takes a typed month. A line
 *  with typeable sub-lines is typed THROUGH them — its months are their sum. */
function applyTyped(sections: BudgetDraftSection[], doc: LineOverrides, itemized?: Map<string, ResolvedBucket[]>) {
  for (const sec of sections) {
    sec.lines = sec.lines.map((l0) => {
      if (l0.condoPaid) return l0; // in the condo dues — $0 here, never typed over
      // Runs twice (before and after the recovery pools are read), so a
      // bucketed line is first taken back to its BASE figure — otherwise the
      // second pass would add its extra buckets on again.
      const base = l0.subLines?.find((s) => s.bucket === "base");
      const l = base ? { ...l0, months: base.months, total: base.total, typed: base.typed, subLines: undefined } : l0;
      // An ITEMIZED line is the sum of its items, whatever else produced it.
      const items = itemized?.get(lineKey(sec.name, l0.label));
      const built = items
        ? fromItems({ ...l0, subLines: undefined }, items, expenseInputKindOf(sec.role, l0.label) ?? undefined)
        : withBuckets(sec, typedLine(sec, l, doc), doc);
      return withLineOverride(sec, built, doc);
    });
    const subtotal = new Array(12).fill(0);
    for (const l of sec.lines) addInto(subtotal, l.months);
    sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
  }
}

/** JV III and its condo — the only properties with condo lines. */
const JV3_CONDO_CODES = new Set(["3610", "3620", "3630", "3640", "PJV3", "PIIICO", "3610A", "CONDO"]);

/** The key a WHOLE-LINE override is stored under. */
export const LINE_OVERRIDE = "@line";

/** A line typed over AS A WHOLE — the easy override (owner: "needs to be
 *  easier to override and enter data"). A line built from buckets, items or
 *  GL accounts was only typeable through them (open ▸, find the right row);
 *  typing the line itself now replaces that month outright, whatever its
 *  parts add to. The parts stay below for reference; ↺ hands the line back
 *  to them. Only lines WITH parts take it — a plain line is typed directly. */
export function withLineOverride(sec: BudgetDraftSection, l: BudgetDraftLine, doc: LineOverrides): BudgetDraftLine {
  if (!l.subLines?.length) return l;
  if (l.source === "cam-estimate" || l.source === "leases" || l.source === "office-lease" || l.source === "fee" || l.source === "fee-rollup" || l.source === "vacancy" || l.source === "electric-occ" || l.source === "loans" || l.source === "condo" || l.source === "interest") return l;
  const ov = doc[`${lineKey(sec.name, l.label)}#${LINE_OVERRIDE}`];
  if (!ov?.months?.some((v) => v != null) || staleOnGl(l, ov)) return l;
  const { months, typed } = mergeMonths(l.months, ov);
  return { ...l, months, total: r0(sum(months)), typed, lineOverride: true };
}

/** One line with its typed months laid over. */
/** A LINE PRICED OFF THE GL drops what was typed on it BEFORE the GL pricing
 *  reached it (owner, 12/18/26: Parking Lot Cleaning still read "Typed" after
 *  the Wrightstown move — the figure was typed as a stand-in while the line
 *  was +3%; "i only typed it because it was wrong before"). Typed after this
 *  still wins. Seeds (a cited source) are never dropped. */
export const GL_LINES_PRICED_SINCE = "2026-12-18T20:30:00Z";
const staleOnGl = (l: BudgetDraftLine, ov: LineOverrides[string] | undefined | null) =>
  !!l.glPriced && !!ov && !ov.source && (!ov.at || ov.at < (l.glPricedSince ?? GL_LINES_PRICED_SINCE));
/** When GL-only income (glIncome.ts) began pricing Miscellaneous. */
export const GL_INCOME_SINCE = "2026-12-22T02:00:00Z";

export function typedLine(sec: BudgetDraftSection, l: BudgetDraftLine, doc: LineOverrides): BudgetDraftLine {
  const inputKind = expenseInputKindOf(sec.role, l.label) ?? undefined;
  if (inputKind) {
    // A keyed line's figure is its share of the kind (Budget Inputs). Where
    // the kind sits on more than one line (9860's two Insurance lines), a
    // figure typed on ONE of them is stored as that line's own months and
    // wins over its share — saving the kind would re-split it.
    const ov = doc[lineKey(sec.name, l.label)];
    if (!ov?.months?.some((v) => v != null)) return { ...l, inputKind };
    const { months, typed } = mergeMonths(l.months, ov);
    return { ...l, inputKind, months, total: r0(sum(months)), typed };
  }
  // A recovery line IS the Step 3 estimate — each tenant's share under
  // their own CAM methodology. A typed month would break that tie, so a
  // recovery line never takes one (and any stored before the lock is
  // ignored rather than left to drift the line away from its tenants).
  if (l.source === "cam-estimate") return l;
  // Likewise rent, and the TI / commissions the deals carry: they are
  // Step 1 — the schedule and the leasing decisions — and change there.
  if (l.source === "leases") return l;
  // 2010's Office Rental: the lease's base rent is locked; its Electric row
  // is typed like any sub-line (below).
  if (l.source === "office-lease" && !l.subLines?.some((s) => s.typeable)) return l;
  // The management fee is a formula on revenue — typed revenue moves it.
  if (l.source === "fee" || l.source === "fee-rollup" || l.source === "vacancy" || l.source === "electric-occ") return l;
  // The condo's assessments are computed from its expenses (condoFees.ts).
  if (l.source === "condo") return l;
  // Debt service is the lender's schedule (Debt Tracker) — change the loan's
  // terms there; a typed month would let the budget drift off the note.
  if (l.source === "loans") return l;
  // A money market's interest is its balance × the rate (interestIncome.ts).
  if (l.source === "interest") return l;
  // A payroll share is the book's total × this property's share — changed by
  // the total, never typed here (other accounts on the line still are).
  if (l.source === "pool" && !l.subLines?.some((s) => s.typeable)) return l;
  if (l.subLines?.some((s) => s.typeable)) {
    const subLines = l.subLines.map((s) => {
      const ov = doc[`${lineKey(sec.name, l.label)}#${s.account}`];
      // A derived sub-line (commissions, a payroll share) takes no typed month.
      if (!ov || !s.typeable || staleOnGl(l, ov)) return s;
      const { months, typed } = mergeMonths(s.months, ov);
      return { ...s, months, typed, total: r0(sum(months)) };
    });
    const months = new Array(12).fill(0);
    for (const s of subLines) addInto(months, s.months);
    const typed = months.map((_, i) => subLines.some((s) => s.typed?.[i]));
    return { ...l, subLines, months: months.map(r0), total: r0(sum(months)), typed: typed.some(Boolean) ? typed : undefined };
  }
  const ov = doc[lineKey(sec.name, l.label)];
  if (!ov || staleOnGl(l, ov)) return l;
  const { months, typed } = mergeMonths(l.months, ov);
  return { ...l, months, total: r0(sum(months)), typed, source: typed.every(Boolean) ? "entered" : l.source };
}

/** A line built from its seeded buckets and items (`lineItems.ts`). */
function fromItems(l: BudgetDraftLine, buckets: ResolvedBucket[], inputKind?: ExpenseInputKind): BudgetDraftLine {
  const tot = (m: number[]) => r0(sum(m));
  const subLines: BudgetSubLine[] = buckets.map((b) => ({
    account: b.key, label: b.name, bucket: "seeded", months: b.months, total: tot(b.months), basisTotal: 0,
    typed: b.typed, typeable: b.items.length === 0, prior: tot(b.prior), note: b.note,
    items: b.items.length ? b.items.map((it) => ({
      account: it.key, label: it.name, months: it.months, total: tot(it.months), basisTotal: 0,
      typed: it.typed, typeable: true, prior: tot(it.prior), note: it.note, vendor: it.vendor,
    })) : undefined,
  }));
  const months = new Array(12).fill(0);
  for (const x of subLines) addInto(months, x.months);
  const typed = months.map((_, i) => subLines.some((x) => x.typed?.[i]));
  return { ...l, inputKind, subLines, months: months.map(r0), total: r0(sum(months)), typed: typed.some(Boolean) ? typed : undefined, source: "items" };
}

/** Split a bucketed line into its buckets (`lineBuckets.ts`): the base bucket
 *  is the line's own figure; each other bucket is its typed months (zero until
 *  typed) and adds to the line. */
function withBuckets(sec: BudgetDraftSection, l: BudgetDraftLine, doc: LineOverrides): BudgetDraftLine {
  const set = bucketsFor(sec.role, l.label);
  if (!set) return l;
  const subLines: BudgetSubLine[] = set.buckets.map((name) => {
    if (name === set.base) {
      return { account: name, bucket: "base", months: l.months, total: l.total, basisTotal: l.basisTotal, typed: l.typed, typeable: true };
    }
    const { months, typed } = mergeMonths(new Array(12).fill(0), doc[`${lineKey(sec.name, l.label)}#${name}`]);
    return { account: name, bucket: "extra", months, total: r0(sum(months)), basisTotal: 0, typed: typed.some(Boolean) ? typed : undefined, typeable: true };
  });
  const months = new Array(12).fill(0);
  for (const x of subLines) addInto(months, x.months);
  return { ...l, subLines, months: months.map(r0), total: r0(sum(months)) };
}


/** Each Contractual-bucketed line's vendors, priced off their GL bills over
 *  the twelve posted months ending at the basis year's last (glContractPricing.ts). */
/** Every GL charge on a property's accounts over this year and last, as
 *  vendor bills — read ONCE for the contract items and the plain lines. */
export type ContractBills = { billsFor: (accts: Iterable<string>) => ContractBill[]; throughYm: number; anyAccount?: (vendor: RegExp) => ContractBill[] } | null;

/** THE PROPERTY'S KNOWN CONTRACTS (owner, 12/18/26: "i specifically told you
 *  sharps is our landscaping contract"): wherever its bills post on the
 *  property's GL, the vendor is that line's contract — found on ANY account,
 *  not only the line's own. */
export const KNOWN_CONTRACTS: { vendor: RegExp; line: RegExp }[] = [
  { vendor: /\bsharp'?s?\b/i, line: /^landscap/i },
];
/** NOT A CONTRACTOR (owner, 12/18/26: "Blank Rome LLP is a law firm they
 *  should not be in building maintenance"): a law firm, accountant, bank,
 *  insurer or appraiser posted to a maintenance / landscaping / parking-lot
 *  line is a miscode, never a service contract — it is left out of that
 *  line's Contractual / Recurring items (its dollars stay in the line's
 *  reprojection; reclass it in Skyline). */
export const NOT_A_CONTRACTOR = /\b(llp|law|lawyers?|legal|attorneys?|esq(uire)?|cpas?|accountants?|accounting|eisner\w*|insurance|bank|appraisal)\b/i;
async function loadContractBills(key: string, basisYear: number, closed?: number): Promise<ContractBills> {
  const [cur, prev] = await Promise.all([
    assembledTransactions(key, basisYear).catch(() => ({} as Record<string, GlTransaction[]>)),
    assembledTransactions(key, basisYear - 1).catch(() => ({} as Record<string, GlTransaction[]>)),
  ]);
  let through = 0;
  for (const txs of Object.values(cur)) for (const t of txs) through = Math.max(through, t.month);
  // A month holding only stray entries is not a month billed (lastFullMonth).
  if (closed) through = Math.min(through, closed);
  if (!through) return null;
  const billsFor = (accts: Iterable<string>) => {
    const bills: ContractBill[] = [];
    for (const [year, byAcct] of [[basisYear, cur], [basisYear - 1, prev]] as const) {
      for (const a of accts) for (const t of byAcct[a] ?? []) {
        const vendor = vendorOfTx(t);
        if (vendor && t.month >= 1) bills.push({ ym: ymOf(year, t.month), vendor, amount: t.amount });
      }
    }
    return bills;
  };
  const anyAccount = (re: RegExp) => {
    const bills: ContractBill[] = [];
    for (const [year, byAcct] of [[basisYear, cur], [basisYear - 1, prev]] as const) {
      for (const txs of Object.values(byAcct)) for (const t of txs) {
        const vendor = vendorOfTx(t);
        if (vendor && re.test(vendor) && t.month >= 1) bills.push({ ym: ymOf(year, t.month), vendor, amount: t.amount });
      }
    }
    return bills;
  };
  return { billsFor, throughYm: ymOf(basisYear, through), anyAccount };
}

/** A VENDOR POSTED TO THE WRONG LINE is budgeted on the line it belongs to
 *  (owner, 12/18/26: "Wrightstown General Contractor … its really the parking
 *  lot cleaning but its been miscoded to parking lot maintenance … GL pull the
 *  parking lot cleaning from this vendor and pull it out of the parking lot
 *  maintenance line"). Until the GLs are reclassed, its bills on the `from`
 *  line's accounts price the `to` line and come OFF the `from` line (its
 *  figure and its vendor pricing), so nothing is counted twice. After the
 *  reclass the bills sit on `to` already and this finds nothing to move. */
export const MISCODED_VENDORS: { vendor: RegExp; name: string; from: RegExp; to: RegExp; why: string }[] = [
  { vendor: /wrightstown|roma power/i, name: "Wrightstown / Roma Power Sweeping", from: /parking lot maint/i, to: /parking lot clean/i, why: "parking lot sweeping posted to Parking Lot Maintenance" },
];

export function applyVendorMoves(sections: BudgetDraftSection[], data: ContractBills): ContractBills {
  if (!data) return data;
  const expense = sections.filter((s) => EXPENSE_ROLE_SET.has(s.role) && s.role !== "capital");
  const hidden: { vendor: RegExp; accts: Set<string> }[] = [];
  const accts = (l: BudgetDraftLine) => (l.glAccounts ?? []).filter((a) => /^\d{4}-\d{4}$/.test(a));
  for (const rule of MISCODED_VENDORS) {
    const from = expense.flatMap((sec) => sec.lines.map((l) => ({ sec, l }))).find((x) => rule.from.test(x.l.label));
    const to = expense.flatMap((sec) => sec.lines.map((l) => ({ sec, l }))).find((x) => rule.to.test(x.l.label));
    if (!from || !to || !accts(from.l).length) continue;
    const moved = data.billsFor(accts(from.l)).filter((b) => rule.vendor.test(b.vendor));
    const win = moved.filter((b) => b.ym >= data.throughYm - 11 && b.ym <= data.throughYm);
    if (!win.length || win.reduce((a, b) => a + b.amount, 0) <= 0) continue;
    hidden.push({ vendor: rule.vendor, accts: new Set(accts(from.l)) });
    // OFF the line it was posted to: its last twelve months, by calendar
    // month, grown 3% — what the line's grown figure carries of it.
    const out = new Array(12).fill(0) as number[];
    for (const b of win) out[b.ym % 12] += b.amount * 1.03;
    const take = (months: number[]) => months.map((v, i) => Math.max(0, Math.round((v || 0) - out[i])));
    from.l.months = take(from.l.months);
    from.l.total = r0(sum(from.l.months));
    if (from.l.subLines?.length) {
      // Take it off the sub-line(s) carrying the most, so the rows still add up.
      const rows = from.l.subLines.filter((x) => /^\d{4}-\d{4}$/.test(x.account));
      let left = out.slice();
      for (const x of [...rows].sort((a, b) => (b.total || 0) - (a.total || 0))) {
        x.months = x.months.map((v, i) => { const t = Math.min(Math.max(0, v || 0), left[i]); left[i] -= t; return Math.round((v || 0) - t); });
        x.total = r0(sum(x.months));
      }
    }
    from.l.glPriced = undefined;
    // ON the line it belongs to: that line's own bills plus these, priced as
    // any plain line (a steady vendor held flat, the rest +3%).
    const own = data.billsFor(accts(to.l));
    const all = [...own, ...moved];
    const p = stablePricing(all, data.throughYm);
    const months = p ? p.months : (() => {
      const m = new Array(12).fill(0) as number[];
      for (const b of all) if (b.ym >= data.throughYm - 11 && b.ym <= data.throughYm) m[b.ym % 12] += b.amount * 1.03;
      return m.map((x) => Math.round(x));
    })();
    const note = `${p ? p.note : "From the GL: the last 12 months of bills, +3%"} · includes ${MISCODED_LABEL(rule)}`;
    if (to.l.subLines?.length) {
      const rows = to.l.subLines.filter((x) => /^\d{4}-\d{4}$/.test(x.account));
      const main = [...rows].sort((a, b) => (b.total || 0) - (a.total || 0))[0];
      for (const x of rows) { x.months = x === main ? months.slice() : new Array(12).fill(0); x.total = r0(sum(x.months)); x.note = x === main ? note : x.note; }
    }
    to.l.months = months;
    to.l.total = r0(sum(months));
    to.l.glPriced = note;
    for (const x of [from.sec, to.sec]) {
      const subtotal = new Array(12).fill(0);
      for (const l of x.lines) addInto(subtotal, l.months);
      x.subtotal = subtotal.map(r0); x.total = r0(sum(subtotal));
    }
  }
  if (!hidden.length) return data;
  // The line it came off never prices it as one of ITS vendors.
  return {
    throughYm: data.throughYm,
    anyAccount: data.anyAccount,
    billsFor: (a: Iterable<string>) => {
      const list = [...a];
      return list.flatMap((acct) => data.billsFor([acct]).filter((b) => !hidden.some((h) => h.accts.has(acct) && h.vendor.test(b.vendor))));
    },
  };
}
const MISCODED_LABEL = (rule: { name: string; why: string }) => `${rule.name}'s bills (${rule.why})`;

export function contractVendors(sections: BudgetDraftSection[], data: ContractBills): Map<string, VendorPricing[]> {
  const out = new Map<string, VendorPricing[]>();
  if (!data) return out;
  for (const sec of sections) for (const l of sec.lines) {
    if (!bucketsFor(sec.role, l.label)?.buckets.includes("Contractual") || !(l.glAccounts ?? []).length) continue;
    let bills = data.billsFor(new Set(l.glAccounts)).filter((b) => !NOT_A_CONTRACTOR.test(b.vendor));
    for (const k of KNOWN_CONTRACTS) {
      if (!k.line.test(l.label) || !data.anyAccount || bills.some((b) => k.vendor.test(b.vendor))) continue;
      bills = [...bills, ...data.anyAccount(k.vendor)];
    }
    const v = vendorPricing(bills, data.throughYm);
    if (v.length) out.set(lineKey(sec.name, l.label), v);
  }
  return out;
}

/** PLAIN LINES WITH A STEADY VENDOR ARE PRICED OFF THE GL (owner, 12/18/26:
 *  "anything thats like stable we should utilize"; `stablePricing`). A line
 *  still on a blanket +3% (this year's reprojection or last year's budget)
 *  — trash, parking lot sweeping, alarm monitoring, a security patrol — is
 *  priced account by account where a flat contract carries most of it. Never
 *  a bucketed / keyed / formula line, snow, taxes, insurance or the fee. */
const STABLE_SOURCES = new Set<DraftSource>(["reproj-growth", "prior-budget"]);
const NOT_STABLE = /snow|real estate tax|insurance|management fee|salar|wage|payroll|electric|gas|water|utilit|interest|depreciat|amortiz/i;
function applyStablePricing(sections: BudgetDraftSection[], data: ContractBills) {
  if (!data) return;
  for (const sec of sections) {
    if (!EXPENSE_ROLE_SET.has(sec.role) || sec.role === "capital") continue;
    let moved = false;
    sec.lines = sec.lines.map((l) => {
      if (!STABLE_SOURCES.has(l.source) || l.glPriced || bucketsFor(sec.role, l.label) || expenseInputKindOf(sec.role, l.label) || NOT_STABLE.test(l.label)) return l;
      if (l.subLines?.length) {
        let hit = false;
        const subLines = l.subLines.map((x) => {
          if (!/^\d{4}-\d{4}$/.test(x.account) || x.typed?.some(Boolean)) return x;
          const p = stablePricing(data.billsFor([x.account]), data.throughYm);
          if (!p) return x;
          hit = true;
          return { ...x, months: p.months, total: r0(sum(p.months)), note: p.note };
        });
        if (!hit) return l;
        moved = true;
        const months = new Array(12).fill(0);
        for (const x of subLines) addInto(months, x.months);
        return { ...l, subLines, months: months.map(r0), total: r0(sum(months)), glPriced: "Accounts priced from their vendors' GL bills — open the line for each" };
      }
      const accts = (l.glAccounts ?? []).filter((a) => /^\d{4}-\d{4}$/.test(a));
      if (!accts.length) return l;
      const p = stablePricing(data.billsFor(accts), data.throughYm);
      if (!p) return l;
      moved = true;
      return { ...l, months: p.months, total: r0(sum(p.months)), glPriced: p.note };
    });
    if (moved) {
      const subtotal = new Array(12).fill(0);
      for (const x of sec.lines) addInto(subtotal, x.months);
      sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
    }
  }
}

/** A property's budget of record for `year` — a final (or uploaded) workbook
 *  before a draft one. Null when there is none, or the draft is a fund. */
export async function priorBudgetProperty(propertyCode: string, year: number) {
  return (await priorBudgetProperties([propertyCode], year))[0] ?? null;
}

/** Last year's budget of record per property code — what Publish codes a
 *  line's GL account from. The draft PDF and Skyline import pass the SAME
 *  prior, so they code every line exactly as Publish would. */
export async function priorBudgetMap(codes: string[], year: number) {
  const out: Record<string, Awaited<ReturnType<typeof priorBudgetProperties>>[number]> = {};
  for (const p of await priorBudgetProperties(codes, year)) out[String(p.propertyCode).toUpperCase()] = p;
  return (code: string) => out[String(code).toUpperCase()] ?? null;
}

/** Every property of a book in the budget of record for `year`. */
export async function priorBudgetProperties(codes: string[], year: number) {
  const wbs = (await listBudgets().catch(() => [])).filter((w) => w.year === year);
  const ranked = preferredWorkbooks(wbs);
  wbs.splice(0, wbs.length, ...ranked);
  const out: NonNullable<(typeof wbs)[number]["properties"][number]>[] = [];
  for (const c of codes) {
    const code = String(c ?? "").toUpperCase();
    for (const w of wbs) {
      const p = w.properties.find((x) => String(x.propertyCode ?? "").toUpperCase() === code);
      if (p) { out.push(p); break; }
    }
  }
  return out;
}

/** Lay the book's payroll shares onto this property's lines: each block goes
 *  to the first expense line whose mask takes its GL — onto that account's
 *  sub-line where the line has one, else onto the line. */
function applyPools(sections: BudgetDraftSection[], code: string, blocks: PoolBlock[], entries: PoolEntries) {
  const claimed = new Map<string, BudgetDraftLine>();
  for (const b of blocks) {
    const { annual, entered } = poolAnnual(b, entries[b.key]);
    const months = allocatePool(b, annual, code);
    if (!months) continue;
    let target: { sec: BudgetDraftSection; idx: number } | null = null;
    for (const sec of sections) {
      if (!EXPENSE_ROLE_SET.has(sec.role) || sec.role === "capital") continue;
      const idx = sec.lines.findIndex((l) => l.mask && accountMatchesMask(l.mask, b.gl));
      if (idx >= 0) { target = { sec, idx }; break; }
    }
    if (!target) continue;
    const l0 = target.sec.lines[target.idx];
    const first = !claimed.has(l0.label + l0.mask);
    // AUTO ALLOWANCE: its own row under the salary line, inside the same
    // account (it is billed and booked with payroll), so the salary figure
    // reads as pay. The salary blocks were laid first (`payrollBudgetBlocks`).
    if (b.label === AUTO_ALLOWANCE_LABEL) {
      const l0 = target.sec.lines[target.idx];
      const autoRow: BudgetSubLine = { account: AUTO_ALLOWANCE_LABEL, label: AUTO_ALLOWANCE_LABEL, partOf: b.gl, months, total: r0(sum(months)), basisTotal: 0, typeable: false };
      const subs = l0.subLines?.length
        ? l0.subLines
        : [{ account: b.gl, months: l0.months, total: l0.total, basisTotal: l0.basisTotal, typeable: false } as BudgetSubLine];
      const existing = subs.find((x) => x.account === AUTO_ALLOWANCE_LABEL);
      const subLines = existing
        ? subs.map((x) => x !== existing ? x : { ...x, months: x.months.map((v, i) => v + months[i]), total: r0(x.total + sum(months)) })
        : [...subs, autoRow];
      const lm = l0.months.map((v, i) => v + months[i]);
      const info = { key: b.key, label: b.label, gl: b.gl, sharePct: b.shares[code.toUpperCase()] ?? 0, annual, entered, amount: r0(sum(months)), payrollBudget: true };
      target.sec.lines[target.idx] = { ...l0, subLines, months: lm.map(r0), total: r0(sum(lm)), source: "pool", pool: [...(l0.pool ?? []), info] };
      claimed.set(l0.label + l0.mask, target.sec.lines[target.idx]);
      continue;
    }
    const info = { key: b.key, label: b.label, gl: b.gl, sharePct: b.shares[code.toUpperCase()] ?? 0, annual, entered, amount: r0(sum(months)), ...(b.key.startsWith("pb:") ? { payrollBudget: true } : {}) };
    let line: BudgetDraftLine;
    const sub = l0.subLines?.find((x) => x.account === b.gl);
    if (sub) {
      // The pooled account's months are the blocks' sum; the line's other
      // accounts keep their own figures.
      const subLines = l0.subLines!.map((x) => x !== sub ? x : {
        ...x, months: first ? months : x.months.map((v, i) => v + months[i]), typed: undefined, typeable: false,
      });
      subLines.forEach((x) => { x.total = r0(sum(x.months)); });
      const lm = new Array(12).fill(0);
      for (const x of subLines) addInto(lm, x.months);
      line = { ...l0, subLines, months: lm.map(r0), total: r0(sum(lm)), source: "pool", pool: [...(first ? [] : l0.pool ?? []), info] };
    } else {
      const lm = first ? months : l0.months.map((v, i) => v + months[i]);
      line = { ...l0, subLines: undefined, months: lm, total: r0(sum(lm)), source: "pool", pool: [...(first ? [] : l0.pool ?? []), info] };
    }
    target.sec.lines[target.idx] = line;
    claimed.set(line.label + line.mask, line);
  }
  for (const sec of sections) {
    const subtotal = new Array(12).fill(0);
    for (const l of sec.lines) addInto(subtotal, l.months);
    sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
  }
}

/** 2010's BUSINESS TAXES, as the LIK budget workbook lists them (owner:
 *  "need to roll up into Business Taxes for 2010"): each filing in the month
 *  it is paid. E-collect is Philadelphia's BPT — current rates × the prior
 *  year's revenue, paid in April. Each is a typeable row under the line. */
export const LIK_BUSINESS_TAXES: { name: string; month: number; amount: number }[] = [
  { name: "E-collect", month: 4, amount: 1600 },
  { name: "N.J. Div of Revenue", month: 4, amount: 500 },
  { name: "PA Dept of State", month: 8, amount: 50 },
  { name: "NJ Div of Taxation", month: 12, amount: 100 },
];

/** 2010's ROCKWOOD WEALTH MANAGEMENT fee (owner, 12/7/26: "add quarterly
 *  expense of 5000 for Rockwood Wealth Management under Accounting"): $5,000
 *  a quarter, billed at the start of each quarter, as its own typeable row on
 *  Legal & Accounting (8310) — ADDED to the line's figure off the GL. */
export const LIK_ROCKWOOD = { name: "Rockwood Wealth Management", months: [1, 4, 7, 10], amount: 5000 };

/** LIK's own office: suite 4080-400 at Building 8. */
export const LIK_OFFICE_SUITE = LIK_OFFICE_UNIT;
/** Its electric, a month — the 2026 workbook's input (rates fixed for three years). */
export const LIK_OFFICE_ELECTRIC = 500;
/** The 2026 workbook's May bump on the office's base rent ($13,724 in May
 *  against $5,924 every other month) — kept, owner 10/2026, as its own
 *  typeable row so it can be changed or zeroed. */
export const LIK_OFFICE_MAY = { month: 5, amount: 7800, name: "May Rent Adjustment" };

/** 2010's Office Rental for the budget year: suite 4080-400's rent, month by
 *  month, off Building 8's rent schedule (else the rent roll held flat) and
 *  any leasing call made on it — exactly what 4080's draft budgets. */
async function likOfficeRent(budgetYear: number) {
  const assumptions = await getLeasingAssumptions(budgetYear, ["4080"]).catch(() => ({}));
  const sched = await getInPlaceRevenue(budgetYear, "Office").catch(() => null);
  const p = await projectLeaseRevenue(["4080"], budgetYear, assumptions, sched?.charges ?? null);
  const row = p.rows?.find((r) => r.unitRef.trim().toUpperCase() === LIK_OFFICE_SUITE);
  if (!row || !row.months.some((v) => Math.abs(v) > 0.5)) return null;
  return {
    months: row.months.map(r0),
    lease: { unitRef: row.unitRef, tenant: row.tenant, sqft: row.sqft, fromSchedule: !!p.fromSchedule },
  };
}

/** A snow line's accounts with their AVERAGED months as the basis, so its
 *  sub-lines add to the averaged line (the "26 Reproj" column keeps the
 *  reprojection). */
function snowAccounts(l: ReprojLine, avg: SnowAverage | undefined): ReprojLine["accounts"] {
  if (!avg) return l.accounts;
  return (l.accounts ?? []).map((a) => ({
    ...a, blended: avg.accounts[a.account] ?? a.blended, reprojTotal: sum(a.blended),
  } as NonNullable<ReprojLine["accounts"]>[number] & { reprojTotal: number }));
}

/** What the shared office in every property's Other G&A is priced from
 *  (sharedOfficeBudget.ts): 2010's budgeted Office Rental for the budget year
 *  (the 4080-400 lease + the May adjustment + electric, as 2010's draft lays
 *  it) and the Office Rental the basis year actually billed, by the calendar
 *  month it was billed in (the true-up's months all in its month). Kept a few
 *  minutes; every building's draft asks. */
type SharedOfficeInputs = { rental: number[]; officeSqft: number; billedRental: number[] };
const sharedOfficeMemo = new Map<number, { at: number; v: Promise<SharedOfficeInputs | null> }>();
function sharedOfficeInputs(budgetYear: number): Promise<SharedOfficeInputs | null> {
  const hit = sharedOfficeMemo.get(budgetYear);
  if (hit && Date.now() - hit.at < 60_000) return hit.v; // a minute: a typed change on 2010 shows soon
  const v = (async () => {
    const office = await likOfficeRent(budgetYear).catch(() => null);
    const officeSqft = Number(office?.lease.sqft) || 0;
    if (!office || !(officeSqft > 0)) return null;
    // 2010's Office Rental AS 2010's DRAFT HAS IT: a typed May adjustment or
    // Electric, or the whole line typed over, is read here too, so the
    // properties' share and 2010's Rent Reimbursement never part.
    const doc = await getLineOverrides(budgetYear, LIK_MANAGEMENT).catch(() => ({} as LineOverrides));
    const base = lineKey("Expenses", "Office Rental");
    const may = new Array(12).fill(0) as number[];
    may[LIK_OFFICE_MAY.month - 1] = LIK_OFFICE_MAY.amount;
    const mayM = mergeMonths(may, doc[`${base}#${LIK_OFFICE_MAY.name}`]).months;
    const elecM = mergeMonths(new Array(12).fill(LIK_OFFICE_ELECTRIC), doc[`${base}#Electric`]).months;
    const parts = office.months.map((x, i) => x + mayM[i] + elecM[i]);
    const rental = mergeMonths(parts, doc[`${base}#${LINE_OVERRIDE}`]).months;
    const basisYear = budgetYear - 1;
    const billedRental = new Array(12).fill(0) as number[];
    const gl = await assembledGl("2010", basisYear).catch(() => null);
    const startYear = Number(SHARED_OFFICE_FROM.slice(0, 4));
    if (gl && basisYear >= startYear) {
      const plan = basisYear === startYear
        ? ((await getJSON("alloc-repairs", "shared-office-trueup-2026").catch(() => null)) as { intoMonth?: string; months?: string[] } | null)
        : null;
      const inPlan = new Set(plan?.months ?? []);
      for (let m = 1; m <= 12; m++) {
        const ym = `${basisYear}-${String(m).padStart(2, "0")}`;
        if (ym < SHARED_OFFICE_FROM || inPlan.has(ym)) continue;
        billedRental[m - 1] += officeRentalFor(gl, m) ?? 0;
      }
      if (plan?.months?.length) {
        const into = Number((plan.intoMonth ?? TRUEUP_INTO).slice(5, 7)) - 1;
        for (const ym of plan.months) billedRental[into] += officeRentalFor(gl, Number(ym.slice(5, 7))) ?? 0;
      }
    }
    return { rental, officeSqft, billedRental };
  })();
  sharedOfficeMemo.set(budgetYear, { at: Date.now(), v });
  return v;
}

/** Lay the shared office into the property's Other G&A (8990-8501) row. A row
 *  grown off the basis year's actuals has the basis year's billed shared
 *  office (grown) taken out of the months it posted in; a row on last year's
 *  budget never carried it. A typed figure still wins (laid on later). */
export const OLD_OFFICE_RENT_GL = "8110-8501";
export function applySharedOfficeBudget(sections: BudgetDraftSection[], code: string, inputs: SharedOfficeInputs | null, factor: number, actualThrough: number) {
  const c = String(code).toUpperCase();
  if (!inputs || !ALLOC_PCT[c]) return;
  const share = sharedOfficeMonths(c, inputs.rental, inputs.officeSqft);
  if (!share.some((v) => v > 0.5)) return;
  const billed = sharedOfficeMonths(c, inputs.billedRental, inputs.officeSqft).map((v, i) => (i < actualThrough ? v : 0));
  const perMonth = Math.round(sum(share) / 12);
  // THE OLD "OFFICE RENT" LINE (8110-8501) at a property was LIK's office
  // billed the old way, once a year (owner, 12/18/26: "if nothing then lets
  // delete it"). The same space is billed monthly on Other G&A now (below), so
  // the line is REMOVED from the draft and its 2026 figure moves onto Other
  // G&A, where that cost now sits — the 26 Reproj totals still tie.
  let oldRentBasis = 0;
  for (const sec of sections) {
    if (!EXPENSE_ROLE_SET.has(sec.role)) continue;
    const kept = sec.lines.filter((l) => {
      if (l.mask !== OLD_OFFICE_RENT_GL) return true;
      oldRentBasis += l.basisTotal ?? 0;
      return false;
    });
    if (kept.length !== sec.lines.length) { sec.lines = kept; resum(sec); }
  }
  const label = `Shared Leasing & Maintenance Office ~$${perMonth.toLocaleString("en-US")}/mo (2010's budgeted 4080-400 rent, its 602 shared SF, this property's allocation %)`;
  for (const sec of sections) {
    if (!EXPENSE_ROLE_SET.has(sec.role) || sec.role === "capital") continue;
    const idx = sec.lines.findIndex((l) => l.mask && accountMatchesMask(l.mask, SHARED_OFFICE_GL));
    if (idx < 0) continue;
    const l = sec.lines[idx];
    if (l.lineOverride) return;
    if (l.subLines?.length) {
      const sub = l.subLines.find((x) => x.account === SHARED_OFFICE_GL);
      const grown = !!sub && !sub.note;
      const months = withSharedOffice(sub?.months ?? new Array(12).fill(0), grown ? billed : null, factor, share);
      const note = grown && billed.some((v) => v > 0.5)
        ? `${label}. Last year's shared office (incl. the year-to-date catch-up) is taken out of the +3% growth`
        : sub?.note ? `${sub.note} + ${label}` : label;
      const row = { account: SHARED_OFFICE_GL, months, total: r0(sum(months)), basisTotal: sub?.basisTotal ?? 0, typeable: true, note };
      const subLines = sub ? l.subLines.map((x) => (x === sub ? { ...x, ...row } : x)) : [...l.subLines, row];
      const lm = new Array(12).fill(0);
      for (const x of subLines) addInto(lm, x.months);
      sec.lines[idx] = { ...l, subLines, months: lm.map(r0), total: r0(sum(lm)) };
    } else if (l.mask === SHARED_OFFICE_GL) {
      const grown = l.source === "reproj-growth";
      const months = withSharedOffice(l.months, grown ? billed : null, factor, share);
      sec.lines[idx] = { ...l, months, total: r0(sum(months)) };
    } else {
      // A line spanning several accounts with no split: the shared office is its own row.
      const rest = { account: "Other accounts", months: l.months, total: l.total, basisTotal: l.basisTotal ?? 0, typeable: false };
      const row = { account: SHARED_OFFICE_GL, months: share.map(r0), total: r0(sum(share)), basisTotal: 0, typeable: true, note: label };
      const lm = l.months.map((v, i) => r0(v + share[i]));
      sec.lines[idx] = { ...l, subLines: [rest, row], months: lm, total: r0(sum(lm)) };
    }
    if (oldRentBasis) {
      const g = sec.lines[idx];
      const subLines = g.subLines?.map((x) => (x.account === SHARED_OFFICE_GL ? { ...x, basisTotal: (x.basisTotal ?? 0) + oldRentBasis } : x));
      sec.lines[idx] = { ...g, subLines, basisTotal: (g.basisTotal ?? 0) + oldRentBasis };
    }
    resum(sec);
    return;
  }
}

/** WATER & SEWER OFF THE GL (owner, 12/2026: "can water and sewer come from
 *  GL? … extract some budgets from that"). Water bills move with usage and
 *  the season, so the line is the last twelve months of what was actually
 *  billed, laid by calendar month (each budget month off the same month of the
 *  trailing year), +3% for the rate increase. Account by account where the
 *  line splits; only when all twelve months are in the GL; typed months still
 *  win (laid on later). */
export const isWaterLine = (label: string) => /water|sewer/i.test(label);
type T12Data = NonNullable<Awaited<ReturnType<typeof t12Basis>>>;
/** Lays the comparison year's tax bills on the property's real-estate-tax
 *  line(s) — split as the budget year splits them — for the grid's change %.
 *  Only where the bill calendar knows the property; otherwise the line keeps
 *  its reprojection. Exported for the test. */
export function withPriorTaxBills(sections: BudgetDraftSection[], code: string, basisYear: number) {
  const bills = taxBillsFor(code, basisYear).reduce((s, b) => s + b.amount, 0);
  if (bills <= 0) return;
  const lines = sections.flatMap((s) => s.lines.filter((l) => l.inputKind === "ret"));
  if (!lines.length) return;
  const total = lines.reduce((s, l) => s + Math.max(0, l.total || 0), 0);
  lines.forEach((l, i) => {
    l.priorBills = r0(total > 0 ? bills * Math.max(0, l.total || 0) / total : i === 0 ? bills : 0);
  });
}

export function applyWaterT12(sections: BudgetDraftSection[], t12: T12Data | null, factor: number) {
  if (!t12 || !t12.covered.every(Boolean)) return;
  const grow = (m: (number | null)[]) => m.map((v) => r0((v || 0) * factor));
  const note = `Last 12 months of GL water bills (${t12.span}) by month, +${Math.round((factor - 1) * 100)}% for rates`;
  for (const sec of sections) {
    if (!EXPENSE_ROLE_SET.has(sec.role) || sec.role === "capital") continue;
    let hit = false;
    sec.lines = sec.lines.map((l) => {
      if (!isWaterLine(l.label) || l.lineOverride) return l;
      const k = `${sec.name}::${l.label}`;
      const line = t12.lines.get(k);
      const accts = t12.accounts.get(k);
      if (!line || !line.some((v) => Math.abs(v || 0) >= 0.5)) return l;
      hit = true;
      if (l.subLines?.length && accts) {
        const subLines = l.subLines.map((x) => {
          const a = accts.get(x.account);
          if (!a) return x;
          const months = grow(a);
          return { ...x, months, total: r0(sum(months)), note };
        });
        const months = new Array(12).fill(0);
        for (const x of subLines) addInto(months, x.months);
        return { ...l, subLines, months: months.map(r0), total: r0(sum(months)), glPriced: note };
      }
      const months = grow(line);
      return { ...l, months, total: r0(sum(months)), glPriced: note };
    });
    if (hit) resum(sec);
  }
}

/** Properties whose growth basis is the trailing twelve months of actuals. */
export const T12_BASIS = new Set(["2010"]);

/** The trailing twelve months ending at the basis year's last posted month,
 *  laid out by CALENDAR month (Jan–Dec) — each budget month grows off the same
 *  month of the trailing year. `null` where no GL covers that month. */
async function t12Basis(key: string, basisYear: number, through: number) {
  if (!(through >= 1)) return null;
  const t = await loadT12(key, basisYear, Math.min(12, through));
  if (!t) return null;
  const win = t12Window(basisYear, Math.min(12, through));
  const missing = new Set(t.missing);
  const covered = new Array(12).fill(false) as boolean[];
  const calOf = (vals: number[]) => {
    const out: (number | null)[] = new Array(12).fill(null);
    win.forEach((w, i) => { if (!missing.has(t.labels[i])) out[w.month - 1] = vals[i] || 0; });
    return out;
  };
  win.forEach((w, i) => { if (!missing.has(t.labels[i])) covered[w.month - 1] = true; });
  const lines = new Map<string, (number | null)[]>();
  const accounts = new Map<string, Map<string, (number | null)[]>>();
  for (const sec of t.reprojection.sections) for (const l of sec.lines) {
    const k = `${sec.name}::${l.label}`;
    lines.set(k, calOf(l.blended));
    accounts.set(k, new Map((l.accounts ?? []).map((a) => [a.account, calOf(a.blended)])));
  }
  return { lines, accounts, covered, span: t.span };
}

/** Build a draft FY budget for one property/fund, growing the current-year
 *  reprojection's expense forecast by `growthPct`. Returns `missingBasis` when
 *  there's no reprojection to seed from. */
const LIK_MANAGEMENT = "2010";

export type FeeRollupRow = { code: string; name: string; months: number[]; total: number; feePct?: number };

/** Every fee-paying building's budgeted management fee — the buildings the
 *  Management Fees page lists: not LIK itself (2000 / 2010), and not a fund,
 *  whose draft consolidates buildings already counted. Four at a time; a
 *  building whose draft cannot be built is left out rather than failing 2010. */
async function managementFeeRollup(budgetYear: number, growthPct: number): Promise<FeeRollupRow[]> {
  // Kept rows first (feeRollupStore.ts) — rebuilding every building's draft on
  // each open of 2010 took minutes. Only a building with NO row is built: it
  // used to build none once any row existed, so a building never opened
  // before 2010 was simply missing from 4510 (12/2026 audit).
  const list = (await availableStatements()).filter((m) => paysFee(m.key, m.propertyCode));
  const kept = await getFeeRows(budgetYear).catch(() => new Map<string, FeeRollupRow>());
  const out: FeeRollupRow[] = [];
  const queue: typeof list = [];
  for (const m of list) {
    const row = kept.get(m.propertyCode.toUpperCase());
    if (row) { if (row.total) out.push(row); } else queue.push(m);
  }
  const worker = async () => {
    for (let m = queue.shift(); m; m = queue.shift()) {
      const d = await buildDraftCore(m.key, budgetYear, growthPct).catch(() => null);
      // A building that will not build is kept at $0, so 2010 does not try it
      // again on every open; its own draft writes its real row once it builds.
      if (!d) { await upsertFeeRow(budgetYear, { code: m.propertyCode, name: m.propertyCode, months: new Array(12).fill(0), total: 0 }).catch(() => {}); continue; }
      const row = feeRowOf(d);
      await upsertFeeRow(budgetYear, row).catch(() => {});
      if (row.total) out.push(row);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  return out.sort((a, b) => b.total - a.total);
}

/** A building that pays LIK a fee: not LIK itself, and not a fund (a fund's
 *  draft consolidates buildings already counted). */
function paysFee(key: string, propertyCode: string): boolean {
  // A BUDGETED building only — the Korman Homes roll-up (PHOMES) and the
  // unbudgeted land (0800) have no draft of their own to bill a fee from, and
  // PHOMES would count the homes' fees a second time.
  return groupOf(propertyCode) !== "lik" && glKeysFor(key).length === 1 && !!bookForProperty(bookCodeOf(propertyCode));
}

/** A draft's budgeted management fee (its 6610 expense lines). */
function feeRowOf(d: BudgetDraft): FeeRollupRow {
  const months = new Array(12).fill(0);
  let feePct: number | undefined;
  for (const sec of d.sections) {
    if (sec.role === "revenue" || sec.role === "reimbursement") continue;
    for (const l of sec.lines) {
      if (!/management fee/i.test(l.label) || !l.mask.split(",").some((a) => a.trim().startsWith("6610"))) continue;
      addInto(months, l.months);
      feePct ??= l.feePct;
    }
  }
  return { code: d.propertyCode, name: d.propertyName, months: months.map(r0), total: r0(sum(months)), feePct };
}

/** A Korman Homes (residential) property or the PHOMES roll-up. */
function isKormanHomes(code: string, key: string): boolean {
  if (String(key).toUpperCase() === "PHOMES") return true;
  return PROPERTY_DEFS.find((d) => d.id.toUpperCase() === String(code ?? "").toUpperCase())?.type === "Residential";
}

/** Korman Homes' reimbursements as ONE blanket line (owner: "for korman homes
 *  the only reimbursement should be MISC … let user just have it as a blanket
 *  line for any" — tenants reimburse odd items such as landscaping). The
 *  mapping carries the commercial set (Electric, Common Area, RET, Insurance,
 *  Condo Assn), none of which a house bills; their accounts fold into
 *  "Miscellaneous Reimbursements", carried flat from this year and typed
 *  straight onto the line. It matches no recovery category (`basisForLine`),
 *  so the CAM engine never writes over it. The line keeps ONE account — the
 *  one that carried the most — so publishing has a GL to put it on. */
export const BLANKET_REIMBURSEMENT = "Miscellaneous Reimbursements";
function blanketReimbursements(r: Reprojection): Reprojection {
  return {
    ...r,
    sections: r.sections.map((sec) => {
      if (sec.role !== "reimbursement" || sec.lines.length === 0) return sec;
      const add = (xs: number[][]) => Array.from({ length: 12 }, (_, i) => xs.reduce((a, x) => a + (x[i] ?? 0), 0));
      const actual = add(sec.lines.map((l) => l.actual));
      const budget = add(sec.lines.map((l) => l.budget));
      const blended = add(sec.lines.map((l) => l.blended));
      const accts = sec.lines.flatMap((l) => l.accounts ?? []);
      const top = [...accts].sort((a, b) => Math.abs(sum(b.blended)) - Math.abs(sum(a.blended)))[0];
      const line: ReprojLine = {
        label: BLANKET_REIMBURSEMENT,
        mask: sec.lines.map((l) => l.mask).filter(Boolean).join(","),
        actual, budget, blended,
        reprojTotal: sum(blended), budgetTotal: sum(budget),
        variance: sum(budget) ? sum(blended) - sum(budget) : null,
        accounts: top ? [{ account: top.account, actual, budget, blended }] : [],
      };
      return { ...sec, lines: [line] };
    }),
  };
}

/** 2010's Rent Reimbursement is the shared office's SF of the FINAL Office
 *  Rental — after a typed Electric or May adjustment — so the two sides of
 *  the rent never part. No-op unless the office lease was laid on. */
function syncRentReimbursement(sections: BudgetDraftSection[], officeSqft: number) {
  if (!(officeSqft > 0)) return;
  const rent = sections.filter((s) => EXPENSE_ROLE_SET.has(s.role)).flatMap((s) => s.lines)
    .find((l) => l.source === "office-lease" && /office\s*rent/i.test(l.label));
  if (!rent) return;
  for (const rs of sections) {
    if (rs.role !== "revenue") continue;
    const ri = rs.lines.findIndex((x) => /rent\s*reimbursement/i.test(x.label) && x.source === "office-lease");
    if (ri < 0) continue;
    const rm = rent.months.map((v) => r0(v * SHARED_SQFT / officeSqft));
    rs.lines[ri] = { ...rs.lines[ri], months: rm, total: r0(sum(rm)) };
    resum(rs);
    return;
  }
}

function resum(sec: BudgetDraftSection) {
  const subtotal = new Array(12).fill(0);
  for (const x of sec.lines) addInto(subtotal, x.months);
  sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
}

const OPEX_ROLES = new Set(["reimbursable-expense", "non-reimbursable-expense"]);

/** The condo's assessments, as its draft last computed them — else built now. */
async function condoFeesFor(budgetYear: number, growthPct: number): Promise<CondoFees | null> {
  const kept = await getCondoFees(budgetYear).catch(() => null);
  // Kept before the condo's snow / paid lines were recorded → build it once more.
  if (kept && kept.snow != null && kept.paidLines) return kept;
  const d = await buildBudgetDraft(CONDO_KEY, budgetYear, growthPct).catch(() => null);
  return d?.condoFees ?? null;
}

/** On the condo: assessments = its expenses + reserve + 3%; the fee revenue
 *  and the management fee set from them, and the result kept for the
 *  buildings. On Buildings 1 / 2 / 4: their quarterly share on Other-Condo
 *  Fee. Anything else: nothing. */
async function applyCondo(sections: BudgetDraftSection[], key: string, propertyCode: string, budgetYear: number, growthPct: number): Promise<CondoFees | undefined> {
  if (isCondoAssociation(key) || isCondoAssociation(propertyCode)) {
    let expenses = 0;
    for (const sec of sections) {
      if (!OPEX_ROLES.has(sec.role)) continue;
      for (const l of sec.lines) if (!/management\s+fee/i.test(l.label) && !isCondoFeeLine(l.label, l.mask)) expenses += l.total;
    }
    const settings = await getCondoSettings(budgetYear).catch(() => ({ reserve: 0 }));
    const fees: CondoFees = { ...computeCondoFees(budgetYear, expenses, settings.reserve), snow: 0 };
    for (const sec of sections) {
      if (!OPEX_ROLES.has(sec.role)) continue;
      for (const l of sec.lines) if (/snow/i.test(l.label)) fees.snow! += l.total;
    }
    fees.snow = r0(fees.snow!);
    fees.paidLines = [...new Set(sections.flatMap((sec) => OPEX_ROLES.has(sec.role)
      ? sec.lines.filter((l) => l.total > 0 && !/management\s+fee/i.test(l.label) && !isCondoFeeLine(l.label, l.mask)).map((l) => condoPaidLabel(l.label))
      : []))];
    // The condo's assessments are the four buildings' monthly fees ADDED
    // (each laid by `quarterMonths` on its own quarterly figure), so the
    // condo's 4970 and each building's 6990 / Skyline sheet tie every month.
    const assessMonths = fees.units.reduce((a, u) => a.map((v, i) => v + quarterMonths(u.quarterly)[i]), new Array(12).fill(0) as number[]);
    let feeSet = false;
    for (const sec of sections) {
      sec.lines = sec.lines.map((l) => {
        if ((sec.role === "reimbursement" || sec.role === "revenue") && /4970-/.test(l.mask)) {
          // The assessments on 4970-8502; a year-end true-up is not budgeted.
          const months = /4970-8502/.test(l.mask) ? assessMonths.slice() : new Array(12).fill(0);
          return { ...l, months, total: r0(sum(months)), source: "condo" as DraftSource, subLines: undefined, typed: undefined };
        }
        if (OPEX_ROLES.has(sec.role) && /management\s+fee/i.test(l.label)) {
          // One fee, on the reimbursable line (6610-8502) as the workbook books it.
          const months = !feeSet && sec.role === "reimbursable-expense" ? mgmtFeeMonths(fees.mgmtFee) : new Array(12).fill(0);
          if (sec.role === "reimbursable-expense") feeSet = true;
          return { ...l, months, total: r0(sum(months)), source: "condo" as DraftSource, subLines: undefined, typed: undefined, feePct: fees.mgmtPct };
        }
        return l;
      });
      resum(sec);
    }
    await saveCondoFees(fees).catch(() => {});
    return fees;
  }
  const unit = condoUnitOf(propertyCode);
  if (!unit) return undefined;
  const fees = await condoFeesFor(budgetYear, growthPct);
  const mine = fees?.units.find((u) => u.code === unit.code);
  if (!fees || !mine) return undefined;
  // The lines the condo pays: $0 on the building, before the recovery pools
  // are read, so neither the budget nor the tenants' CAM counts them twice.
  for (const sec of sections) {
    if (!OPEX_ROLES.has(sec.role)) continue;
    let changed = false;
    sec.lines = sec.lines.map((l) => {
      if (!CONDO_PAID_AT_BUILDINGS.test(l.label) || isCondoFeeLine(l.label, l.mask)) return l;
      changed = true;
      return { ...l, months: new Array(12).fill(0), total: 0, source: "condo" as DraftSource, subLines: undefined, typed: undefined, lineOverride: undefined, glPriced: undefined, condoPaid: true };
    });
    if (changed) resum(sec);
  }
  for (const sec of sections) {
    if (!OPEX_ROLES.has(sec.role)) continue;
    const idx = sec.lines.findIndex((l) => isCondoFeeLine(l.label, l.mask));
    if (idx < 0) continue;
    const months = quarterMonths(mine.quarterly);
    sec.lines[idx] = {
      ...sec.lines[idx], months, total: r0(sum(months)), source: "condo", subLines: undefined, typed: undefined,
      condo: { code: mine.code, name: mine.name, pct: mine.pct, quarterly: mine.quarterly, annual: mine.annual, prior: mine.prior, snow: snowInFee(fees, mine.code) },
    };
    resum(sec);
    break;
  }
  return fees;
}

/** WHAT IS IN A ROW GROWN OFF THE GL (owner, 12/22/26: "is there a way to know
 *  what is in the recurring hardcoded numbers? … in 7010 for february parking
 *  lot maint recurring is 35K with no info"). Each month's invoices this year,
 *  the four largest and the rest, on every expense row that is "this year
 *  +3%": the base bucket (less the vendors budgeted on rows above it), a plain
 *  line, a GL-account sub-line. */
function attachInvoices(sections: BudgetDraftSection[], data: ContractBills, basisYear: number, through: number, code: string, notes: Record<string, string>) {
  if (!data || !through) return;
  const TOP = 4;
  const of = (accts: string[], skip: Set<string>): Behind | undefined => {
    const months: Behind["months"] = Array.from({ length: 12 }, () => []);
    for (const b of data.billsFor(accts)) {
      if (Math.floor(b.ym / 12) !== basisYear || skip.has(b.vendor)) continue;
      const m = b.ym % 12;
      if (m >= through || accts.some((a) => isSnowOnLot(code, a, m + 1, b.vendor) || isOneOffWork(code, basisYear, a, m + 1, b.vendor))) continue;
      const hit = months[m].find((x) => x.vendor === b.vendor);
      if (hit) hit.amount += b.amount; else months[m].push({ vendor: b.vendor, amount: b.amount });
    }
    if (!months.some((x) => x.length)) return undefined;
    return { through, months: months.map((list) => {
      const s = list.sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount)).map((x) => ({ ...x, amount: r0(x.amount) }));
      if (s.length <= TOP + 1) return s;
      const rest = s.slice(TOP);
      return [...s.slice(0, TOP), { vendor: `${rest.length} others`, amount: r0(rest.reduce((a, x) => a + x.amount, 0)) }];
    }) };
  };
  const GL = /^\d{4}-\d{4}$/;
  for (const sec of sections) {
    if (!EXPENSE_ROLE_SET.has(sec.role) || sec.role === "capital") continue;
    sec.lines = sec.lines.map((l) => {
      const accts = (l.glAccounts ?? []).filter((a) => GL.test(a));
      if (!l.subLines?.length) return l.source === "reproj-growth" && accts.length && !l.glPriced ? { ...l, behind: of(accts, new Set()) } : l;
      const priced = new Set(l.subLines.flatMap((x) => [x.vendor, ...(x.items ?? []).map((i) => i.vendor)]).filter(Boolean) as string[]);
      return { ...l, subLines: l.subLines.map((x) => {
        if (/^The (line's|rest of the line)/.test(x.note ?? "")) {
          const said = accts.map((a) => notes[a]).filter(Boolean);
          return { ...x, behind: of(accts, priced), ...(said.length ? { note: [x.note, ...said].join(" · ") } : {}) };
        }
        if (GL.test(x.account) && l.source === "reproj-growth" && !x.note) return { ...x, behind: of([x.account], new Set()) };
        return x;
      }) };
    });
  }
}

export async function buildBudgetDraft(key: string, budgetYear: number, growthPct: number): Promise<BudgetDraft | null> {
  const d = await buildDraftCore(key, budgetYear, growthPct);
  // Keep this building's fee for 2010's roll-up, which reads the kept rows.
  if (d && paysFee(key, d.propertyCode)) await upsertFeeRow(budgetYear, feeRowOf(d)).catch(() => {});
  return d;
}

async function buildDraftCore(key: string, budgetYear: number, growthPct: number): Promise<BudgetDraft | null> {
  const basisYear = budgetYear - 1;
  const loaded = await loadReprojection(key, basisYear);
  if (!loaded) return null;
  const { meta } = loaded;
  const r0Basis = isKormanHomes(meta.propertyCode, key) ? blanketReimbursements(loaded.reprojection) : loaded.reprojection;
  // This year as it really ran (basisFixes.ts): a meter coded to the wrong
  // account read where it belongs, and no leftover budget nobody has spent.
  const meters = meterMovesFor(String(meta.propertyCode));
  const noTx = () => ({} as Record<string, GlTransaction[]>);
  const fixTx = meters.length || hasOneOffWork(String(meta.propertyCode), basisYear) || SNOW_ON_LOT.some((x) => x.code === String(meta.propertyCode))
    ? await Promise.all([assembledTransactions(key, basisYear).catch(noTx), assembledTransactions(key, basisYear - 1).catch(noTx)]) : null;
  const r = withoutUnusedLines(fixTx
    ? withoutSnowOnLot(withMetersMoved(r0Basis, meters, fixTx[0], fixTx[1]), String(meta.propertyCode), fixTx[0])
    : r0Basis);
  // …and a project done this year that the new year does not repeat: off the
  // growth basis only, so this year's column still shows what was spent.
  const oneOff = oneOffWork(String(meta.propertyCode), basisYear, r.actualThroughMonth, fixTx?.[0] ?? {});

  const factor = 1 + (growthPct || 0) / 100;
  // THE GROWTH BASIS. Every property grows off this year's reprojection
  // (actual to date + this year's budget for the rest) — except where that
  // just carries last year's budget forward: 2010 grows off the LAST TWELVE
  // MONTHS OF ACTUALS instead (owner: "a lot of 2010 budget is just carrying
  // over last years budget"). Each budget month takes the same calendar month
  // of the trailing year, so seasonality and real spend carry; a month no GL
  // covers keeps the reprojection's figure.
  const t12 = T12_BASIS.has(String(meta.propertyCode).toUpperCase())
    ? await t12Basis(key, basisYear, r.actualThroughMonth).catch(() => null) : null;
  const basisOf = (secName: string, l: ReprojLine): number[] => {
    const b = t12?.lines.get(`${secName}::${l.label}`);
    if (b) return b.map((v, i) => (v == null ? l.blended[i] || 0 : v));
    const off = (l.accounts ?? []).map((a) => oneOff.off[a.account]).filter(Boolean);
    return off.length ? l.blended.map((v, i) => (v || 0) - off.reduce((s, o) => s + o[i], 0)) : l.blended;
  };
  const accountsOf = (secName: string, l: ReprojLine): ReprojLine["accounts"] => {
    const tAccts = t12?.accounts.get(`${secName}::${l.label}`);
    if (!t12 || !tAccts) return !l.accounts?.some((a) => oneOff.off[a.account]) ? l.accounts
      : l.accounts.map((a) => (!oneOff.off[a.account] ? a : { ...a, blended: a.blended.map((v, i) => (v || 0) - oneOff.off[a.account][i]), reprojTotal: sum(a.blended) }));
    const out = (l.accounts ?? []).map((a) => {
      const b = tAccts.get(a.account);
      // An account with no actuals in the trailing year is $0 in the months
      // the trailing year covers.
      const blended = b ? b.map((v, i) => (v == null ? a.blended[i] || 0 : v)) : a.blended.map((v, i) => (t12.covered[i] ? 0 : v));
      return { ...a, blended, reprojTotal: sum(a.blended) } as NonNullable<ReprojLine["accounts"]>[number] & { reprojTotal: number };
    });
    // …and one that posted only in the trailing year's earlier months (last
    // fall) still belongs on the line, or its sub-lines would not add up.
    for (const [account, b] of tAccts) {
      if (out.some((a) => a.account === account)) continue;
      const blended = b.map((v) => v ?? 0);
      out.push({ account, actual: blended, budget: new Array(12).fill(0), blended, reprojTotal: 0 });
    }
    return out;
  };
  const revMonths = new Array(12).fill(0);
  const expMonths = new Array(12).fill(0);

  // Lease-based rental projection for this property (funds fall back to flat),
  // shaped by any saved leasing assumptions (renew / vacate / lease-up).
  const assumptions = await getLeasingAssumptions(budgetYear, [meta.propertyCode]);
  // The imported rent schedule (Step 1), when there is one for this property's
  // group — it replaces "today's rent roll held flat" with every contracted
  // charge, month by month, and drives the expiring / vacancy list.
  const group = PROPERTY_DEFS.find((d) => d.id === String(meta.propertyCode).toUpperCase())?.allocGroup;
  const scheduleCategory = group === "SC" ? "Shopping Centers" : group === "BP" ? "Office" : null;
  const scheduleRec = scheduleCategory ? await getInPlaceRevenue(budgetYear, scheduleCategory).catch(() => null) : null;
  const lease = await projectLeaseRevenue([meta.propertyCode], budgetYear, assumptions, scheduleRec?.charges ?? null);
  // GL-ONLY INCOME IS MISCELLANEOUS, NEVER RENT (owner, 12/22/26: Clear
  // Channel's billboard — "i want it in miscellaneous only … its not a retail
  // tenant"; glIncome.ts). A source the rent schedule / roll carries (by unit or
  // by name) comes OFF Rental Income here, before that line is built; its
  // months are laid on Miscellaneous below, so it is counted once.
  const movedToMisc = new Map<string, number[]>();
  for (const src of glIncomeSourcesFor(String(meta.propertyCode))) {
    const hit = (lease.rows ?? []).filter((row) => row.unitRef === src.unitRef || src.payer.test(row.tenant ?? ""));
    if (!hit.length) continue;
    const months = new Array(12).fill(0);
    for (const row of hit) addInto(months, row.months);
    lease.rows = lease.rows.filter((row) => !hit.includes(row));
    lease.rentalMonthly = lease.rentalMonthly.map((v, i) => v - months[i]);
    if (months.some((v) => Math.abs(v) >= 1)) movedToMisc.set(src.name, months.map(r0));
  }
  let rentalReplaced = false;

  // THE EXPENSES STEP. Real estate taxes, insurance and building maintenance
  // take the figure their owner keyed (or, for taxes, this year + 3%) rather
  // than the book's growth %. A kind can sit on more than one line, so each
  // kind is resolved ONCE across all its lines and then split between them.
  const inputs = await getExpenseInputs(budgetYear, meta.propertyCode).catch(() => ({}));
  const kindLines = new Map<ExpenseInputKind, { key: string; basis: number[] }[]>();
  for (const sec of r.sections) {
    for (const l of sec.lines) {
      const k = expenseInputKindOf(sec.role, l.label);
      if (!k) continue;
      const arr = kindLines.get(k) ?? [];
      arr.push({ key: `${sec.name}::${l.label}`, basis: basisOf(sec.name, l) });
      kindLines.set(k, arr);
    }
  }
  const keyedMonths = new Map<string, { months: number[]; source: DraftSource; from?: ExpenseInput["source"] }>();
  const retReassessed = reassessmentNote(meta.propertyCode, budgetYear);
  for (const [k, lines] of kindLines) {
    const basis = new Array(12).fill(0);
    for (const x of lines) addInto(basis, x.basis);
    const res = resolveKind(k, basis, growthPct, inputs[k]);
    const parts = splitAcrossLines(res.months, lines.map((x) => x.basis));
    const source: DraftSource = res.entered ? "entered" : k === "ret" ? "ret-default" : "reproj-growth";
    const from = res.entered ? inputs[k]?.source : undefined;
    lines.forEach((x, i) => keyedMonths.set(x.key, { months: parts[i], source, from }));
  }

  const typedDoc = await getLineOverrides(budgetYear, meta.propertyCode).catch(() => ({} as LineOverrides));

  // SNOW: the trailing three-year average (`snowAverage.ts`) — the two
  // complete years before this one from their GLs, this year from its
  // reprojection, averaged month by month with no growth.
  const snowAvg = new Map<string, SnowAverage>();
  const snowLines = r.sections.flatMap((sec) => sec.lines.filter((l) => isSnowLine(sec.role, l.label)).map((l) => ({ sec, l })));
  if (snowLines.length) {
    const priorGls = await Promise.all(
      Array.from({ length: SNOW_YEARS - 1 }, (_, i) => basisYear - (SNOW_YEARS - 1) + i)
        .map(async (y) => ({ y, gl: await assembledGlConsolidated(key, y).catch(() => null) })),
    );
    // One snow line per property in practice; its reconciled years are read once.
    const reconYears = new Map<number, number | null>();
    for (const { y, gl } of priorGls) {
      if (!gl || (gl.maxPeriodInFile ?? 0) < 12) reconYears.set(y, await reconSnowAnnual(meta.propertyCode, y).catch(() => null));
    }
    const onlyLine = snowLines.length === 1;
    for (const { sec, l } of snowLines) {
      const accts = (l.accounts ?? []).map((a) => a.account);
      const years: SnowYear[] = [];
      const reproj: SnowYear = {
        year: basisYear, from: "reprojection", months: l.blended.map((v) => v || 0), total: sum(l.blended),
        accounts: Object.fromEntries((l.accounts ?? []).map((a) => [a.account, a.blended])),
      };
      const missing: number[] = [];
      for (const { y, gl } of priorGls) {
        if (!gl || (gl.maxPeriodInFile ?? 0) < 12) { missing.push(y); continue; }
        const months = lineMonthly(gl.monthly, l.mask, 1, 12);
        const accounts = Object.fromEntries(accts.map((a) => [a, lineMonthly(gl.monthly, a, 1, 12)]));
        years.push({ year: y, from: "actual", months, total: sum(months), accounts });
      }
      // A year with no GL here takes its RECONCILED snow (`snowHistory.ts`),
      // on the season the other years show — so every property's snow is a
      // 3-year average (owner: "3 year average and 50% for all properties").
      if (onlyLine) {
        const shape = Array.from({ length: 12 }, (_, i) => [...years, reproj].reduce((a, yr) => a + (yr.months[i] || 0), 0));
        const acctTot = accts.reduce((a, k) => a + sum(reproj.accounts?.[k] ?? []), 0);
        for (const y of missing) {
          const annual = reconYears.get(y);
          if (annual == null) continue;
          const months = spreadAnnualSnow(annual, shape);
          // Split across the line's accounts as this year splits them.
          const accounts = Object.fromEntries(accts.map((a, i) => {
            const f = acctTot > 0 ? sum(reproj.accounts?.[a] ?? []) / acctTot : i === 0 ? 1 : 0;
            return [a, months.map((v) => v * f)];
          }));
          years.push({ year: y, from: "reconciliation", months, total: sum(months), accounts });
        }
      }
      years.push(reproj);
      const avg = averageSnow(years);
      if (avg) snowAvg.set(`${sec.name}::${l.label}`, avg);
    }
  }
  const estimateOverrides = await getEstimateOverrides(budgetYear, meta.propertyCode).catch(() => ({}));

  const sections: BudgetDraftSection[] = r.sections.map((sec) => {
    const isExpense = EXPENSE_ROLE_SET.has(sec.role);
    const built: BudgetDraftLine[] = sec.lines.map((l) => {
      // The primary rental line on a revenue section is projected from the
      // rent roll's in-place leases; the first such line wins (avoids catching
      // "rent reimbursement" etc.).
      if (!rentalReplaced && sec.role === "revenue" && lease.hasData && RENTAL_LINE_RE.test(l.label)) {
        rentalReplaced = true;
        return {
          label: l.label, mask: l.mask,
          months: lease.rentalMonthly.map(r0),
          total: r0(sum(lease.rentalMonthly)),
          basisTotal: r0(l.reprojTotal),
          source: "leases",
        };
      }
      const keyed = keyedMonths.get(`${sec.name}::${l.label}`);
      if (keyed) {
        return {
          label: l.label, mask: l.mask,
          months: keyed.months.map(r0),
          total: r0(sum(keyed.months)),
          basisTotal: r0(l.reprojTotal),
          source: keyed.source,
          ...(keyed.from ? { inputSource: keyed.from } : {}),
          ...(retReassessed && /real estate tax/i.test(l.label) ? { reassessment: retReassessed } : {}),
        };
      }
      const snow = snowAvg.get(`${sec.name}::${l.label}`);
      if (snow) {
        const { months: sm, accounts: _a, ...info } = snow;
        return {
          label: l.label, mask: l.mask, months: sm, total: r0(sum(sm)),
          basisTotal: r0(l.reprojTotal), source: "snow-avg" as DraftSource, snowAverage: info,
        };
      }
      // Expenses/capital grow by the assumption; debt + other revenue/
      // reimbursement carry flat (CAM/RET reimbursements refined in Phase 3).
      const grown = isExpense;
      const basis = basisOf(sec.name, l);
      const months = grown ? grow(basis, factor) : basis.map(r0);
      return {
        label: l.label,
        mask: l.mask,
        months,
        total: r0(sum(months)),
        basisTotal: r0(l.reprojTotal),
        source: grown ? "reproj-growth" : "reproj-flat",
      };
    });
    const lines = built.map((b, i) => ({
      ...(b.source === "snow-avg"
        ? withSubLines(b, snowAccounts(sec.lines[i], snowAvg.get(`${sec.name}::${b.label}`)), r.accountNames ?? {}, 1, sec.role)
        : withSubLines(b, accountsOf(sec.name, sec.lines[i]), r.accountNames ?? {}, isExpense ? factor : null, sec.role)),
      glAccounts: (sec.lines[i].accounts ?? []).map((x) => x.account),
    }));
    const subtotal = new Array(12).fill(0);
    for (const l of lines) addInto(subtotal, l.months);
    return { name: sec.name, role: sec.role, lines, subtotal: subtotal.map(r0), total: r0(sum(subtotal)) };
  });

  // THE DEALS' CAPITAL. A renewal or lease-up that carries TI $/sf or a
  // commission $/sf puts those dollars on the Capital section's Tenant
  // improvements (1440) and Outside Leasing Commissions (1940-8501) lines, in the
  // month its new rent starts. The line IS the deals — $0 until the leasing
  // owner keys TI or an LC % on a call. It is NEVER this year's figure grown:
  // TI is spent because a lease was signed, so growing 2026's by 3% budgets
  // last year's leases a second time (9510 did exactly that while no call
  // carried TI yet). Only a property with no leasing data at all keeps it.
  const dealLine = (re: RegExp, months: number[] | undefined) => {
    if (!lease.hasData) return;
    months = months ?? new Array(12).fill(0);
    const sec = sections.find((x) => x.role === "capital" && x.lines.some((l) => re.test(l.label) || re.test(l.mask)));
    const idx = sec?.lines.findIndex((l) => re.test(l.label) || re.test(l.mask)) ?? -1;
    if (!sec || idx < 0) return;
    const l = sec.lines[idx];
    sec.lines[idx] = { ...l, months: months.map(r0), total: r0(sum(months)), source: "leases", subLines: undefined };
  };
  dealLine(/tenant improvement|^1440/i, lease.tiMonthly);
  dealLine(/lease cost|leasing commission|1940-8501/i, lease.lcMonthly);
  // CAPITAL IMPROVEMENTS AND EXTRAORDINARY EXPENSE ARE TYPED, NEVER GROWN
  // (owner, 12/18/26: "capital improvements doesnt need to be +3% its manually
  // typed"). A year's capital is decided project by project, so 2026's spend
  // grown 3% would budget last year's projects again. They start at $0; the
  // typed months are laid on after (applyTyped), account rows included.
  for (const sec of sections) {
    if (sec.role !== "capital") continue;
    sec.lines = sec.lines.map((l) => {
      if (l.source !== "reproj-growth" && l.source !== "reproj-flat" && l.source !== "prior-budget") return l;
      if (/tenant improvement|^1440|lease cost|leasing commission|1940-8501/i.test(l.label + " " + (l.mask ?? ""))) return l;
      const zero = new Array(12).fill(0);
      return { ...l, months: zero, total: 0, source: "manual" as DraftSource,
        subLines: l.subLines?.map((x) => ({ ...x, months: [...zero], total: 0, note: undefined })) };
    });
    resum(sec);
  }
  // The INTERNAL broker's commissions on those same deals (Harry $1/SF, Nancy
  // by term) → Commissions-Internal Broker (6620-8501). That account rides on
  // the salaries line with 6010-8501, so the commissions become its sub-line.
  // Like TI and the outside LC, it is ONLY the deals Harry / Nancy key — $0
  // until they do — never this year's commissions grown.
  const COMMISSION_ACCT = "6620-8501";
  const cm = lease.hasData ? (lease.commissionMonthly ?? new Array(12).fill(0)) : undefined;
  if (cm) {
    for (const sec of sections) {
      if (!EXPENSE_ROLE_SET.has(sec.role) || sec.role === "capital") continue;
      const idx = sec.lines.findIndex((l) => l.mask && accountMatchesMask(l.mask, COMMISSION_ACCT));
      if (idx < 0) continue;
      const l = sec.lines[idx];
      const sub: BudgetSubLine = { account: COMMISSION_ACCT, name: "Commissions-Internal Broker", months: cm.map(r0), total: r0(sum(cm)), basisTotal: l.subLines?.find((x) => x.account === COMMISSION_ACCT)?.basisTotal ?? 0, typeable: false };
      const others: BudgetSubLine[] = l.subLines?.length
        ? l.subLines.filter((x) => x.account !== COMMISSION_ACCT)
        // A line with no split yet: what it carried is the other account(s).
        : [{ account: l.mask.split(",").filter((a) => a.trim() !== COMMISSION_ACCT).join(",") || l.label, months: l.months, total: l.total, basisTotal: l.basisTotal, typeable: true }];
      const subLines = [...others, sub];
      const months = new Array(12).fill(0);
      for (const x of subLines) addInto(months, x.months);
      sec.lines[idx] = { ...l, subLines, months: months.map(r0), total: r0(sum(months)) };
      break;
    }
  }

  // DEBT SERVICE from the loans themselves (Debt Tracker): each month's
  // interest and principal off the lender's schedule, rather than this year's
  // figure carried flat — a loan amortizes, so principal rises and interest
  // falls through the year, and a maturity or a rate reset is in the schedule.
  const allLoans = await listLoans().catch(() => []);
  let debt = budgetDebt(loansForStatement(allLoans, key, meta.propertyCode), budgetYear);
  // A FUND building (JV III, NI LLC) also carries its share of the fund's
  // loans — booked on the holding entity (3600 / 4000), budgeted on the
  // buildings in the proportions last year's budget of record used.
  let debtShare: { share: number; basis: "prior-budget" | "sqft" } | undefined;
  const def = PROPERTY_DEFS.find((d) => d.id === String(meta.propertyCode).toUpperCase());
  const shell = def && !def.entityKind && def.fundGroup ? FUND_SHELL[def.fundGroup] : undefined;
  if (shell) {
    const fundDebt = budgetDebt(allLoans.filter((l) => String(l.property ?? "").toUpperCase() === shell), budgetYear);
    if (fundDebt) {
      const siblings = PROPERTY_DEFS.filter((d) => d.fundGroup === def!.fundGroup && !d.entityKind).map((d) => d.id);
      const prior = await priorBudgetProperties(siblings, basisYear);
      const priorDebt = (code: string) => {
        const p = prior.find((x) => String(x.propertyCode).toUpperCase() === code);
        let t = 0;
        for (const sec of p?.sections ?? []) for (const l of sec.lines) {
          if (l.isSubtotal || !l.glAccount) continue;
          if (/^(9210-\d{4}|9430-8501|2720-8501|2740-8501)$/.test(l.glAccount)) t += Math.abs(l.total || 0);
        }
        return t;
      };
      const { shares, basis } = fundDebtShares(siblings.map((c) => ({ code: c, priorDebt: priorDebt(c), sqft: PROPERTY_DEFS.find((d) => d.id === c)?.sqft ?? 0 })));
      const share = shares[def!.id] ?? 0;
      if (share > 0) {
        debt = addDebt(debt, shareOfDebt(fundDebt, share));
        debtShare = { share, basis };
      }
    }
  }
  if (debt) {
    const note = renewalNote(debt.loans);
    const debtLine = (re: RegExp, months: number[]) => {
      for (const sec of sections) {
        if (sec.role !== "debt-service") continue;
        const idx = sec.lines.findIndex((l) => re.test(l.label));
        if (idx < 0) continue;
        const l = sec.lines[idx];
        sec.lines[idx] = { ...l, months: months.map(r0), total: r0(sum(months)), source: "loans", subLines: undefined, ...(note ? { renewalNote: note } : {}) };
        return;
      }
    };
    debtLine(/interest/i, debt.interest);
    debtLine(/amorti[sz]ation|principal/i, debt.principal);
  }

  // TYPED MONTHS win over whatever computed them — applied BEFORE the pools
  // are read, so a CAM expense typed into the grid moves what tenants are
  // billed, and again after the recoveries replace their income lines.
  // LAST YEAR'S BUDGET OF RECORD, for the itemized lines (Building
  // Maintenance's contracts and recurring items, the insurance policies…):
  // the workbook for the basis year that carries this property.
  // 2010'S OFFICE RENTAL IS ITS OWN LEASE — suite 4080-400 at Building 8 —
  // off the same rent schedule Building 8's draft budgets as revenue (owner:
  // "office rental is actually our office space in the rent roll 4080-400 so
  // that should be locked from the rent escalation report for building 8.
  // thats a fixed amount"). Not grown, not typeable: both sides of the rent
  // read one schedule.
  let likOfficeSqft = 0;
  if (String(meta.propertyCode).toUpperCase() === LIK_MANAGEMENT) {
    const office = await likOfficeRent(budgetYear).catch(() => null);
    if (office) {
      for (const sec of sections) {
        const idx = sec.lines.findIndex((l) => /office\s*rent/i.test(l.label));
        if (idx < 0 || !EXPENSE_ROLE_SET.has(sec.role)) continue;
        const l = sec.lines[idx];
        // Office Rent is the lease's BASE RENT (locked) plus ELECTRIC, which
        // the GL cannot tell apart from rent (both post to 8110). Electric is
        // the 2026 workbook's input — $500 a month, "rates set for three
        // years" — and a typeable row, so a new rate is one figure to change.
        const electric = new Array(12).fill(LIK_OFFICE_ELECTRIC) as number[];
        const may = new Array(12).fill(0) as number[];
        may[LIK_OFFICE_MAY.month - 1] = LIK_OFFICE_MAY.amount;
        const months = office.months.map((v, i) => v + electric[i] + may[i]);
        sec.lines[idx] = {
          ...l, months, total: r0(sum(months)), source: "office-lease", officeLease: office.lease,
          subLines: [
            { account: `Base Rent · ${office.lease.unitRef}`, months: office.months, total: r0(sum(office.months)), basisTotal: 0, typeable: false },
            { account: LIK_OFFICE_MAY.name, months: may, total: r0(sum(may)), basisTotal: 0, typeable: true },
            { account: "Electric", months: electric, total: r0(sum(electric)), basisTotal: 0, typeable: true },
          ],
        };
        const subtotal = new Array(12).fill(0);
        for (const x of sec.lines) addInto(subtotal, x.months);
        sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
        // RENT REIMBURSEMENT is the Shared Leasing & Maintenance Office billed
        // back each month (owner, 11/2026: "replace it as a monthly
        // reimbursement") — its 602 SF of the office's Office Rental, the same
        // figure the Allocated Expenses bill the properties. It replaced the
        // once-a-year December reimbursement.
        const officeSqft = office.lease.sqft;
        likOfficeSqft = officeSqft;
        if (officeSqft > 0) {
          for (const rs of sections) {
            if (rs.role !== "revenue") continue;
            const ri = rs.lines.findIndex((x) => /rent\s*reimbursement/i.test(x.label));
            if (ri < 0) continue;
            const rm = months.map((v) => r0(v * SHARED_SQFT / officeSqft));
            rs.lines[ri] = { ...rs.lines[ri], months: rm, total: r0(sum(rm)), source: "office-lease", officeLease: office.lease, sharedOffice: { sharedSqft: SHARED_SQFT, officeSqft }, subLines: undefined };
            const st = new Array(12).fill(0);
            for (const x of rs.lines) addInto(st, x.months);
            rs.subtotal = st.map(r0); rs.total = r0(sum(st));
            break;
          }
        }
        break;
      }
    }
  }
  if (String(meta.propertyCode).toUpperCase() === LIK_MANAGEMENT) {
    for (const sec of sections) {
      if (!EXPENSE_ROLE_SET.has(sec.role)) continue;
      const idx = sec.lines.findIndex((l) => /^business\s*taxes$/i.test(l.label.trim()));
      if (idx < 0) continue;
      const subLines: BudgetSubLine[] = LIK_BUSINESS_TAXES.map((t) => {
        const months = new Array(12).fill(0) as number[];
        months[t.month - 1] = t.amount;
        return { account: t.name, months, total: t.amount, basisTotal: 0, typeable: true };
      });
      const months = new Array(12).fill(0) as number[];
      for (const x of subLines) addInto(months, x.months);
      sec.lines[idx] = { ...sec.lines[idx], months, total: r0(sum(months)), source: "schedule", subLines };
      const subtotal = new Array(12).fill(0);
      for (const x of sec.lines) addInto(subtotal, x.months);
      sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
      break;
    }
  }
  if (String(meta.propertyCode).toUpperCase() === LIK_MANAGEMENT) {
    // Rockwood rides on Legal & Accounting as its own row, beside the line's
    // GL accounts (or the line's own figure, as one row, where it has none).
    for (const sec of sections) {
      if (!EXPENSE_ROLE_SET.has(sec.role)) continue;
      const idx = sec.lines.findIndex((l) => /^legal\s*&\s*accounting$/i.test(l.label.trim()));
      if (idx < 0) continue;
      const l = sec.lines[idx];
      const own: BudgetSubLine[] = l.subLines?.length ? l.subLines : [{
        account: (l.glAccounts ?? [])[0] ?? "8310-9800", months: l.months, total: l.total, basisTotal: l.basisTotal ?? 0, typeable: true,
      }];
      const rw = new Array(12).fill(0) as number[];
      for (const m of LIK_ROCKWOOD.months) rw[m - 1] = LIK_ROCKWOOD.amount;
      const subLines: BudgetSubLine[] = [...own, { account: LIK_ROCKWOOD.name, months: rw, total: r0(sum(rw)), basisTotal: 0, typeable: true }];
      const months = new Array(12).fill(0) as number[];
      for (const x of subLines) addInto(months, x.months);
      sec.lines[idx] = { ...l, months: months.map(r0), total: r0(sum(months)), subLines };
      const subtotal = new Array(12).fill(0);
      for (const x of sec.lines) addInto(subtotal, x.months);
      sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
      break;
    }
  }
  // PAYROLL comes from the 2010 LIK PAYROLL BUDGET (payrollFlow.ts): every
  // employee's gross worked down to the building, landed on the property's
  // own salary accounts — 2010's on 8000-9900 Payroll & Benefits. Only with no
  // payroll budget to read does a book fall back to last year's blocks +3%.
  const payroll = await payrollDocForBudgets(budgetYear).catch(() => null);
  if (payroll?.doc?.employees?.length) {
    const { blocks, entries } = payrollBudgetBlocks(payrollTargetsOf(payroll.doc), budgetYear);
    applyPools(sections, meta.propertyCode, blocks, entries);
  } else {
    const book = bookForProperty(meta.propertyCode);
    if (book?.properties.length) {
      const blocks = payrollBlocks(await priorBudgetProperties(book.properties, basisYear));
      if (blocks.length) applyPools(sections, meta.propertyCode, blocks, await getPoolEntries(budgetYear, book.id).catch(() => ({})));
    }
  }
  const priorProperty = await priorBudgetProperty(meta.propertyCode, basisYear);
  // OFFICE LINES ON LAST YEAR'S BUDGET +3% (priorBudgetBasis.ts): Water &
  // Sewer, Trash, Security and the G&A accounts the 2026 workbooks grew from
  // the prior business plan — their budgeted months +3%, not the reprojection.
  if (isCleaningProperty(meta.propertyCode) && priorProperty) {
    const note = `+3% over the ${basisYear} budget`;
    for (const sec of sections) {
      if (!EXPENSE_ROLE_SET.has(sec.role) || sec.role === "capital") continue;
      sec.lines = sec.lines.map((l) => {
        if (l.subLines?.length) {
          let hit = false;
          const subLines = l.subLines.map((x) => {
            if (!(x.account in PRIOR_BUDGET_ACCOUNTS)) return x;
            const pm = priorMonthsForGl(priorProperty, x.account);
            if (!pm || !pm.some((v) => Math.abs(v) >= 0.5)) return x;
            hit = true;
            const months = grownPrior(pm);
            return { ...x, months, total: r0(sum(months)), note };
          });
          // An account last year's budget carried that this year's GL has
          // not posted to yet still gets its row.
          if (l.mask) for (const gl of Object.keys(PRIOR_BUDGET_ACCOUNTS)) {
            if (subLines.some((x) => x.account === gl) || !accountMatchesMask(l.mask, gl)) continue;
            const pm = priorMonthsForGl(priorProperty, gl);
            if (!pm || !pm.some((v) => Math.abs(v) >= 0.5)) continue;
            hit = true;
            const months = grownPrior(pm);
            subLines.push({ account: gl, months, total: r0(sum(months)), basisTotal: 0, typeable: true, note });
          }
          if (!hit) return l;
          const months = new Array(12).fill(0);
          for (const x of subLines) addInto(months, x.months);
          return { ...l, subLines, months: months.map(r0), total: r0(sum(months)) };
        }
        const gl = Object.keys(PRIOR_BUDGET_ACCOUNTS).find((a) => l.mask === a);
        if (!gl) return l;
        const pm = priorMonthsForGl(priorProperty, gl);
        if (!pm || !pm.some((v) => Math.abs(v) >= 0.5)) return l;
        const months = grownPrior(pm);
        return { ...l, months, total: r0(sum(months)), source: "prior-budget" as DraftSource };
      });
    }
  }
  // INSURANCE: the bound renewal (insuranceRenewal.ts) seeds the Insurance
  // line where the broker's allocation carries the property.
  if (sections.some((sec) => sec.lines.some((l) => isWaterLine(l.label)))) {
    applyWaterT12(sections, await t12Basis(key, basisYear, r.actualThroughMonth).catch(() => null), factor);
  }
  const contractBills = applyVendorMoves(sections, await loadContractBills(key, basisYear, r.actualThroughMonth).catch(() => null));
  applyStablePricing(sections, contractBills);
  // THE SHARED LEASING & MAINTENANCE OFFICE (sharedOfficeBudget.ts): billed to
  // every property's Other G&A by the Allocated Expenses each month, so it is
  // budgeted that way, off 2010's budgeted office lease, never last year's
  // catch-up grown 3%.
  if (meta.propertyCode !== LIK_MANAGEMENT && String(meta.propertyCode) !== "2000") {
    applySharedOfficeBudget(sections, meta.propertyCode, await sharedOfficeInputs(budgetYear).catch(() => null), factor, r.actualThroughMonth ?? 0);
  }
  // The buildings share their vendors (owner, 12/21/26): an item matched by
  // name at one building of the group is matched to the same vendor at the
  // others, and this building's own matches are kept for them.
  const vendorGroup = PROPERTY_DEFS.find((p) => p.id === String(meta.propertyCode))?.allocGroup ?? null;
  const learn: ItemVendorLearning | undefined = vendorGroup
    ? { known: await learnedItemVendors(vendorGroup).catch(() => ({})), seen: {} } : undefined;
  const itemized = itemizedLines(priorProperty, sections, typedDoc, insuranceRenewalFor(budgetYear, meta.propertyCode),
    contractVendors(sections, contractBills), learn);
  if (vendorGroup && learn) await recordItemVendors(vendorGroup, String(meta.propertyCode), learn.seen).catch(() => {});
  // OFFICE CLEANING is a formula on occupancy (cleaningRates.ts): occupied SF
  // × the PBS rate + the porter share, vacant SF × the vacant rate — month by
  // month off the leasing calls, never last year's budget +3%.
  const cleaning = lease.hasData && isCleaningProperty(meta.propertyCode)
    ? cleaningBudget(meta.propertyCode, budgetYear, lease.rows ?? [], await getCleaningRateInputs(budgetYear).catch(() => null))
    : null;
  if (cleaning) {
    const rate = (n: number) => "$" + n.toFixed(4);
    for (const sec of sections) for (const l of sec.lines) {
      const set = bucketsFor(sec.role, l.label);
      if (!set || !isCleaningLine(l.label)) continue;
      const prior = seedBuckets(set, priorLineFor(priorProperty, sec.name, l.label));
      const seeds: SeedBucket[] = set.buckets.map((b) => ({
        name: b,
        prior: prior?.find((x) => x.name === b)?.prior ?? new Array(12).fill(0),
        items: [],
        seed: b === "Vacancies" ? cleaning.vacancies : cleaning.cleaning,
        note: b === "Vacancies"
          ? `Vacant SF × ${rate(cleaning.rates.vacant)}/SF/mo`
          : `Occupied SF × ${rate(cleaning.rates.occupied)}/SF/mo + porter $${Math.round(cleaning.porterMonthly).toLocaleString("en-US")}/mo`
            + (cleaning.selfCleaningSf > 0 ? ` · ${Math.round(cleaning.selfCleaningSf).toLocaleString("en-US")} SF never cleaned left out` : ""),
      }));
      itemized.set(lineKey(sec.name, l.label), resolveBuckets(sec.name, l.label, seeds, typedDoc));
    }
  }
  // Set BEFORE the typed months are laid on: a figure typed on the line before
  // this shipped (GL_INCOME_SINCE) was a stand-in and gives way; one typed
  // after still wins.
  // INCOME THE RENT ROLL DOES NOT CARRY (glIncome.ts): Clear Channel's
  // billboard rent at Gray's Ferry, read off the GL's last twelve months and
  // carried flat on Miscellaneous as its own row. What it posted to the line's
  // own accounts this year comes off the line, so it is counted once; if the
  // rent projection already carries the unit's rent, it is left there.
  const glSources = glIncomeSourcesFor(String(meta.propertyCode));
  if (glSources.length) {
    const [cur, prev] = await Promise.all([
      assembledTransactions(key, basisYear).catch(() => ({} as Record<string, GlTransaction[]>)),
      assembledTransactions(key, basisYear - 1).catch(() => ({} as Record<string, GlTransaction[]>)),
    ]);
    let through = 0;
    for (const txs of Object.values(cur)) for (const t of txs) through = Math.max(through, t.month);
    for (const src of glSources) {
      const inc = glIncomeOf(src, cur, prev, basisYear, Math.min(r.actualThroughMonth || 12, through));
      const moved = movedToMisc.get(src.name);
      if (!inc && !moved) continue;
      const sec = sections.find((x) => x.role === "revenue" && x.lines.some((l) => src.line.test(l.label)));
      const idx = sec?.lines.findIndex((l) => src.line.test(l.label)) ?? -1;
      if (!sec || idx < 0) continue;
      const l = sec.lines[idx];
      const posted = inc?.postedByAccount ?? {};
      // What it posted this year on Rental Income's accounts moves with it, so
      // the 26 Reproj column compares like with like on both lines.
      let fromRent = 0;
      if (moved) {
        const rent = sections.flatMap((x) => x.role === "revenue" ? x.lines : []).find((x) => x.source === "leases");
        if (rent) {
          for (const a of rent.glAccounts ?? []) fromRent += sum(posted[a] ?? []);
          rent.basisTotal = r0((rent.basisTotal ?? 0) - fromRent);
        }
      }
      const own = (l.glAccounts ?? []).filter((a) => /^\d{4}-\d{4}$/.test(a));
      // Take this year's posted charges on the line's own accounts out of it.
      const out = new Array(12).fill(0);
      const host = (inc?.account && own.includes(inc.account)) ? inc.account : own[0];
      const rowMonths = moved ?? inc!.months.slice();
      // A month not posted yet is this year's budget, which already carries it.
      const budgeted = budgetedIncomeOut(l.months, rowMonths, r.actualThroughMonth ?? 0);
      addInto(out, budgeted);
      let left = budgeted.slice();
      const subs = (l.subLines?.length ? l.subLines : own.length === 1 ? [{ account: own[0], months: l.months.slice(), total: l.total, basisTotal: l.basisTotal ?? 0, typeable: false } as BudgetSubLine] : []).map((y) => {
        if (y.bucket) return y;
        const p = posted[y.account] ?? new Array(12).fill(0);
        addInto(out, p);
        const b = left.map((v, i) => Math.min(v, Math.max(0, y.months[i])));
        left = left.map((v, i) => v - b[i]);
        const months = y.months.map((v, i) => r0(v - p[i] - b[i]));
        return { ...y, months, total: r0(sum(months)), basisTotal: r0((y.basisTotal ?? 0) - sum(p) - sum(b)) };
      });
      if (!subs.length) for (const a of own) if (posted[a]) addInto(out, posted[a]);
      const ownPosted = own.reduce((t, a) => t + sum(posted[a] ?? []), 0);
      const row: BudgetSubLine = {
        account: src.name, label: src.name, partOf: host, months: rowMonths, total: r0(sum(rowMonths)),
        basisTotal: r0(fromRent + ownPosted + sum(budgeted)), typeable: false,
        note: moved
          ? `From the GL: ${src.name}'s rent as the rent schedule budgets it for ${src.unitRef}, carried here instead of Rental Income — not a retail tenant`
          : `From the GL: ${src.name}'s charges, ${inc!.window} (${inc!.charges} posted${inc!.account ? `, on ${inc!.account}` : ""}), held flat — the rent roll carries no rent for ${src.unitRef}`,
      };
      const months = l.months.map((v, i) => r0(v - out[i] + row.months[i]));
      sec.lines[idx] = { ...l, months, total: r0(sum(months)), basisTotal: r0((l.basisTotal ?? 0) + fromRent), subLines: [...subs, row], glIncome: src.name, glPriced: row.note, glPricedSince: GL_INCOME_SINCE };
      // Rental Income lost the moved months: re-total it and its section.
      if (moved) for (const x of sections) {
        if (x.role !== "revenue") continue;
        const st = new Array(12).fill(0);
        for (const y of x.lines) addInto(st, y.months);
        x.subtotal = st.map(r0); x.total = r0(sum(st));
      }
      const subtotal = new Array(12).fill(0);
      for (const x of sec.lines) addInto(subtotal, x.months);
      sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
    }
  }
  applyTyped(sections, typedDoc, itemized);
  // A SINGLE TENANT WHO PAYS THE BUILDING'S BILLS reimburses THIS budget's: 100%
  // of the Real Estate Taxes expense, and at 7200 the Insurance line's Property
  // bucket (liability is a CAM cost). Read once the expenses are laid out and
  // typed; a reimbursement typed before the rule went in gives way to it.
  const passThrough = (label: RegExp, pass: { months: number[]; total: number; note: string } | null) => {
    if (!pass) return;
    for (const sec of sections) {
      if (sec.role !== "reimbursement") continue;
      const i = sec.lines.findIndex((l) => label.test(l.label));
      if (i < 0) continue;
      sec.lines[i] = typedLine(sec, { ...sec.lines[i], months: pass.months.slice(), total: pass.total, source: "tax-pass", taxPass: pass.note,
        glPriced: pass.note, glPricedSince: PASS_THROUGH_SINCE, typed: undefined, subLines: undefined }, typedDoc);
      resum(sec);
      return;
    }
  };
  const reimbursable = sections.filter((s) => s.role === "reimbursable-expense").flatMap((s) => s.lines);
  passThrough(/^\s*real\s+estate\s+tax/i, taxPassThrough(meta.propertyCode, sum(reimbursable.filter((l) => l.inputKind === "ret").map((l) => l.total))));
  passThrough(/^\s*insurance\s*$/i, insurancePassThrough(meta.propertyCode, sum(reimbursable.filter((l) => l.inputKind === "insurance")
    .flatMap((l) => l.subLines ?? []).filter((x) => x.label === "Property").map((x) => x.total))));
  if (cleaning) for (const sec of sections) sec.lines = sec.lines.map((l) => (isCleaningLine(l.label) && bucketsFor(sec.role, l.label) ? { ...l, cleaning } : l));
  syncRentReimbursement(sections, likOfficeSqft);
  // THE JV III CONDO (condoFees.ts). The association's expenses — Greg's, typed
  // on its own draft — set the year's assessments; each building's quarterly
  // share lands on its Other-Condo Fee in Jan / Apr / Jul / Oct, before the
  // recoveries read the CAM pool (the fee is reimbursable).
  const condoFees = await applyCondo(sections, key, meta.propertyCode, budgetYear, growthPct);
  // NON-REIMBURSABLE UTILITIES are the vacant space's: vacant SF by month ×
  // a $/SF rate, so a lease-up takes its suite off the line from its start.
  // Every shopping centre shares ONE typed rate (the book's key).
  if (lease.hasData) {
    // Shopping centres and business parks each share ONE rate (their book's
    // key) with a $1.00/SF default; anything else keeps its own.
    const shared = sharedRateFor(PROPERTY_DEFS.find((d) => d.id === String(meta.propertyCode).toUpperCase())?.allocGroup);
    const bookDoc = shared ? await getLineOverrides(budgetYear, shared.scope).catch(() => ({} as LineOverrides)) : null;
    // The actual $/SF divides by the year's AVERAGE vacant SF off the monthly rolls.
    const avgVacantSf = shared?.fromActuals
      ? await listJSON("rentroll-history", { fresh: true })
          .then((snaps) => averageVacantSf(snaps as any[], meta.propertyCode, basisYear, r.actualThroughMonth || 12))
          .catch(() => null)
      : null;
    for (const sec of sections) {
      sec.lines = sec.lines.map((l) => {
        if (!isVacancyUtilitiesLine(sec.role, l.label)) return l;
        const v = resolveRate(typedDoc, sec.name, l.label, l.basisTotal, lease.rows ?? [], shared ? { bookDoc, scope: shared.scope, always: true, fixedDefault: shared.fixedDefault, groupLabel: shared.label, fromActuals: shared.fromActuals, avgVacantSf } : undefined);
        if (!v) return l;
        const months = monthsAt(v.rate, v.sf);
        return { ...l, months, total: r0(sum(months)), source: "vacancy" as DraftSource, subLines: undefined, typed: undefined, vacancy: v };
      });
      const subtotal = new Array(12).fill(0);
      for (const l of sec.lines) addInto(subtotal, l.months);
      sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
    }
  }
  // PARKWOOD'S OFFICE TENANTS pay back the OFFICE electric (6120-8503), so
  // their reimbursement is a function of it (owner, 12/22/26: "shouldnt be hard
  // coded"): the month's budgeted bill × the share they pay back this year ×
  // the office occupancy against today's. They are sub-metered, so the share
  // is measured, not their square footage — vacant suites draw little.
  const officeFloor = MIXED_OFFICE_SUITES[String(meta.propertyCode)];
  const officeRows = officeFloor ? (lease.rows ?? []).filter((x) => officeFloor.test(String(x.unitRef).split("-").slice(1).join("-"))) : [];
  const officeRate = officeRows.length ? officeElectricRate(r, "6120-8503", (l) => /electric.*office/i.test(l)) : null;
  if (officeRate != null) {
    const bill = sections.flatMap((s) => s.lines).flatMap((l) => l.subLines ?? []).find((x) => x.account === "6120-8503")?.months;
    const occ = occupancyByMonth(officeRows);
    const sf = officeRows.reduce((a, x) => a + (x.sqft || 0), 0);
    const today = sf > 0 ? officeRows.filter((x) => x.status !== "vacant" && x.status !== "lease-up").reduce((a, x) => a + (x.sqft || 0), 0) / sf : 0;
    if (bill && today > 0) for (const sec of sections) {
      if (sec.role !== "reimbursement") continue;
      sec.lines = sec.lines.map((l) => {
        if (!/electric.*office/i.test(l.label)) return l;
        const months = bill.map((v, i) => r0((v || 0) * Math.min(1, officeRate * occ[i] / today)));
        return { ...l, months, total: r0(sum(months)), source: "electric-occ" as DraftSource, subLines: undefined, typed: undefined,
          electricRecovery: { occupancy: occ, expense: bill.slice(), paidBack: officeRate, occupancyToday: today } };
      });
      const subtotal = new Array(12).fill(0);
      for (const l of sec.lines) addInto(subtotal, l.months);
      sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
    }
  }
  // OFFICE ELECTRIC REIMBURSEMENT = the Electric bill × occupancy, month by
  // month (electricRecovery.ts — the 2026 workbooks' "Set to occupancy").
  if (lease.hasData && isCleaningProperty(meta.propertyCode)) {
    const occ = occupancyByMonth(lease.rows ?? []);
    const bill = sections.filter((s) => s.role === "reimbursable-expense").flatMap((s) => s.lines).find((l) => isElectricLine(l.label));
    if (bill) for (const sec of sections) {
      if (sec.role !== "reimbursement") continue;
      sec.lines = sec.lines.map((l) => {
        if (!isElectricLine(l.label)) return l;
        const months = electricRecoveryMonths(bill.months, occ);
        return { ...l, months, total: r0(sum(months)), source: "electric-occ" as DraftSource, subLines: undefined, typed: undefined, electricRecovery: { occupancy: occ, expense: bill.months.slice() } };
      });
      const subtotal = new Array(12).fill(0);
      for (const l of sec.lines) addInto(subtotal, l.months);
      sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
    }
  }
  // INTEREST INCOME off the money market (interestIncome.ts): the account's
  // latest imported balance rolled to Jan 1, compounded at the bank's rate.
  const ia = interestAccountFor(String(meta.propertyCode));
  if (ia) {
    const bal = await loadBalances().then((d) => Object.values(d.accounts).find((a) => a.last4 === ia.last4 && a.bank === ia.bank)).catch(() => undefined);
    const uoNow = uoDiscountMonths((await assembledTransactions(key, basisYear).catch(() => ({} as Record<string, GlTransaction[]>)))[UO_DISCOUNT_ACCOUNT] ?? []);
    const ib = interestBudget(bal?.balance ?? ia.fallback.balance, bal?.asOf ?? ia.fallback.asOf, budgetYear, ia.rate);
    for (const sec of sections) {
      if (sec.role !== "revenue" || !sec.lines.some((l) => isInterestIncomeLine(l.label))) continue;
      sec.lines = sec.lines.map((l) => {
        if (!isInterestIncomeLine(l.label)) return l;
        const interest = { ...ib, account: ia.name, imported: !!bal };
        // Philadelphia's U&O DISCOUNT income (9190-8501) shares the line at a
        // U&O property (4500): it is not the money market's, so it stays as
        // its own row and the interest goes on the line's other account.
        const uo = !ia.interestOnly && uoNow.months.some((v) => v)
          ? { account: UO_DISCOUNT_ACCOUNT, months: uoNow.months, total: r0(sum(uoNow.months)), basisTotal: uoNow.posted, typeable: false } as BudgetSubLine : undefined;
        if (!uo || !(uo.months ?? []).some((v) => Math.abs(v) >= 1)) {
          return { ...l, months: ib.months.slice(), total: r0(sum(ib.months)), source: "interest" as DraftSource, subLines: undefined, typed: undefined, interest };
        }
        const acct = (l.glAccounts ?? []).find((a) => /^9190-/.test(a) && a !== UO_DISCOUNT_ACCOUNT) ?? "9190-0000";
        const own = (l.subLines ?? []).find((y) => y.account === acct);
        const intRow: BudgetSubLine = {
          account: acct, label: `Interest (${ia.bank.replace(/ Bank$/, "")} ${ia.last4})`, name: own?.name,
          months: ib.months.slice(), total: r0(sum(ib.months)), basisTotal: r0((l.basisTotal ?? 0) - uoNow.posted), typeable: false,
          note: `Calculated: the money market at ${(ia.rate * 100).toFixed(2)}%`,
        };
        const uoRow: BudgetSubLine = { ...uo, label: uo.label ?? "U&O Discount Income", typeable: false, typed: undefined };
        const months = ib.months.map((v, i) => r0(v + (uoRow.months[i] || 0)));
        return { ...l, months, total: r0(sum(months)), source: "interest" as DraftSource, subLines: [intRow, uoRow], typed: undefined, interest };
      });
      const subtotal = new Array(12).fill(0);
      for (const l of sec.lines) addInto(subtotal, l.months);
      sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
    }
  }
  // The fee on revenue as it stands, so the CAM pool carries it (a business
  // park's fee is recoverable); set again once the recoveries are in.
  // The condo's fee is its own: 3% of the assessments, set by applyCondo.
  const feeRates = isCondoAssociation(key) ? [] : priorFeeRates(priorProperty);
  let fee = applyManagementFee(sections, feeRates);

  // What each tenant is billed TODAY, off their monthly statements' dated
  // charge lines (`statementBilling.ts`) — the CAM estimates table's baseline,
  // and what an existing tenant not on a reconciliation is held at.
  const stmtBilling = lease.hasData ? await statementBillingFor(meta.propertyCode).catch(() => null) : null;
  let reimbursementEstimate: ReimbursementEstimate | undefined;
  // A RECOVERABLE fee is in the pool the recoveries are figured on, and the
  // recoveries are in the revenue the fee is figured on — one more pass once
  // the fee has settled makes the two agree.
  for (let pass = 0; pass < 2; pass++) {
  // RECOVERIES. The budget's CAM, insurance and tax pools against this year's,
  // read off the draft's own expense lines — so the taxes and premium keyed in
  // the Expenses step move what tenants are billed. Then each tenant's share
  // from the last reconciliation, cut to the months the leasing assumptions
  // say they are there (recoveryMath.ts), replaces the recovery income lines.
  const pool = { cam: [0, 0], ins: [0, 0], ret: [0, 0] }; // [budget, basis]
  // A MIXED centre (7010) keeps a second, office pool: the office tenants are
  // reconciled on it, and the retail tenants on what is left (mixedPools.ts).
  const mixed = mixedCenterFor(meta.propertyCode);
  const officePool = { cam: [0, 0], ins: [0, 0], ret: [0, 0] };
  const snowShare = snowEstimateShare(budgetYear);
  const snowOut = { retail: 0, office: 0 };
  // The snow in EACH of a mixed centre's pools, so its tenants' snow is named
  // — an office suite was handed the retail pool's (7010-203 read $299 a month
  // of new snow on an office pool that carries a fraction of it).
  const newSnow = () => ({ budget: 0, full: 0, avg: false, thisYear: 0 });
  const mixedSnow = { retail: newSnow(), office: newSnow() };
  for (const sec of sections) {
    for (const l of sec.lines) {
      // A recovery pool is REIMBURSABLE expenses only: the business parks'
      // and condo's Non-Reimbursable "Insurance" (6510-8501) is never billed.
      if (sec.role !== "reimbursable-expense") continue;
      const k = expenseInputKindOf(sec.role, l.label);
      const kind = k === "ret" ? "ret" as const : k === "insurance" ? "ins" as const : "cam" as const;
      if (!kind) continue;
      if (mixed) {
        const sp = splitLine(mixed, kind, l);
        pool[kind][0] += sp.retail[0]; pool[kind][1] += sp.retail[1];
        officePool[kind][0] += sp.office[0]; officePool[kind][1] += sp.office[1];
        // Snow eased into the estimates (`snowEstimateShare`): a mixed
        // centre's tenants are estimated on a pool RATIO, not line by line,
        // so the part left out comes off the budget pool the ratio reads.
        if (kind === "cam" && /snow/i.test(l.label)) {
          snowOut.retail += sp.retail[0] * (1 - snowShare);
          snowOut.office += sp.office[0] * (1 - snowShare);
          for (const [m, v] of [[mixedSnow.retail, sp.retail], [mixedSnow.office, sp.office]] as const) {
            m.full += v[0];
            m.budget += v[0] * snowShare;
            m.thisYear += v[1];
            m.avg ||= l.source === "snow-avg";
          }
        }
      } else {
        pool[kind][0] += l.total; pool[kind][1] += l.basisTotal;
      }
    }
  }
  // A parcel NOT in CAM (Gray's Ferry's billboard) is on the tax line but not
  // in the pool tenants' RET is figured on — out of both years, so the ratio
  // compares like with like. Held whether or not someone has since typed the
  // taxes: the parcel is still there (assessedTaxes.ts).
  const offPool = assessedTaxInput(budgetYear, meta.propertyCode)?.nonRecoverable;
  if (offPool) {
    pool.ret[0] = Math.max(0, pool.ret[0] - offPool.budget);
    pool.ret[1] = Math.max(0, pool.ret[1] - offPool.basis);
  }
  // This year's taxes as BILLED, in the pool tenants share: the estimates' why
  // compares 2027 with them, not with a GL that lags a lender-paid bill.
  const taxBills = taxBillsFor(meta.propertyCode, basisYear).reduce((s, b) => s + b.amount, 0) - (offPool?.basis ?? 0);
  const retAll = pool.ret[0] + officePool.ret[0];
  const retThisYear = taxBills > 0 && retAll > 0 ? taxBills * pool.ret[0] / retAll : pool.ret[1];
  const ratioOf = ([budget, basis]: number[]) => (basis > 0 ? budget / basis : 1);
  const snowOf = (m: ReturnType<typeof newSnow>, cam: number[]) => m.full > 0
    ? { budget: m.budget, full: m.full, avg: m.avg, other: { budget: r0(cam[0] - m.full), projected: r0(cam[1] - m.thisYear) } } : null;
  // OFFICE lines grossed up to 95%: the budget year's factor off the leasing
  // calls' own occupancy, this year's off its monthly rent rolls.
  const officeGross = OFFICE_RECON_FIXTURES[String(meta.propertyCode).toUpperCase()];
  const grossUp = officeGross ? {
    budget: lease.hasData ? grossUpFactor(String(meta.propertyCode).toUpperCase(), rowOccupancy(lease.rows ?? [])) : null,
    thisYear: grossUpFactor(String(meta.propertyCode).toUpperCase(), await monthlyOccupancy(String(meta.propertyCode), basisYear).catch(() => [])),
  } : null;
  // An ALL-GROSS property (9000) recovers nothing — no estimate is run.
  reimbursementEstimate = isAllGross(meta.propertyCode) ? undefined : (await estimateReimbursements(meta.propertyCode, budgetYear, growthPct, {
    poolRatios: { cam: ratioOf([pool.cam[0] - snowOut.retail, pool.cam[1]]), ins: ratioOf(pool.ins), ret: ratioOf(pool.ret) },
    officePoolRatios: mixed ? { cam: ratioOf([officePool.cam[0] - snowOut.office, officePool.cam[1]]), ins: ratioOf(officePool.ins), ret: ratioOf(officePool.ret) } : undefined,
    retBudgetPool: pool.ret[0],
    officeRetBudgetPool: mixed ? officePool.ret[0] : undefined,
    assumptions,
    // Recoveries start and stop where RENT does — the same leasing decisions.
    tenancy: lease.hasData ? lease.rows : undefined,
    statementBilling: stmtBilling,
    // Only the ESTIMATE reads these; the budget's lines stay the full figure.
    accountBudgets: accountBudgetsOf(sections, snowShare, "total", !mixed),
    // An office tenant whose base year is THIS year is measured against its
    // reprojection, account by account — and RET off this year's tax BILLS:
    // Liberty pays the Bensalem bills from escrow and the books catch up only in
    // December, so the GL read 4080's 2026 taxes as $33,005 against $157,657 of
    // bills and billed CIMPLIFI (base year 2026) for a tax that is going DOWN.
    accountBasis: accountBudgetsOf(sections, 1, "basisTotal", !mixed),
    grossUp,
    retBasisPool: mixed ? undefined : retThisYear,
    // Retail CAM line by line off the reimbursable lines — not at a mixed
    // centre, whose retail pool is an allocation of each line (mixedPools.ts).
    mixedSnow: mixed ? snowOf(mixedSnow.retail, pool.cam) : null,
    officeMixedSnow: mixed ? snowOf(mixedSnow.office, officePool.cam) : null,
    retThisYear: retThisYear > 0 ? { retail: retThisYear, ...(mixed ? { office: taxBills > 0 && retAll > 0 ? taxBills * officePool.ret[0] / retAll : officePool.ret[1] } : {}) } : null,
    camLines: mixed ? null : sections.filter((sec) => sec.role === "reimbursable-expense").flatMap((sec) => sec.lines.map((l) => ({
      label: l.label, mask: l.mask, glAccounts: l.glAccounts, total: l.total, basisTotal: l.basisTotal,
      snowAvg: l.source === "snow-avg" && !l.typed?.some(Boolean),
      subLines: l.subLines?.map((x) => ({ account: x.account, total: x.total, basisTotal: x.basisTotal })),
    }))),
  }).catch(() => null)) ?? undefined;
  // A tenant's estimate set by hand on the CAM estimates table IS the budget:
  // laid over before the recovery lines are read, so they carry it.
  // THE RECOVERY CHECK reads the budget's pools against the recoveries — a
  // review flag only; nothing is scaled back (owner: admin fees take a fully
  // leased NNN centre past 100%).
  // An amortized capital project (capex.ts) is recovered as its own CAM line
  // but is NOT a budget line (its December entry nets against a contra), so
  // the pool the check reads must carry it — without it, Brookwood's $46,353
  // of tenant capex recoveries read as CAM over-recovery (owner, 12/2026).
  const capexPool = (y: number) => capexFor(meta.propertyCode).reduce((a, c) => a + capexAmountIn(c, y), 0);
  if (reimbursementEstimate) attachPools(reimbursementEstimate, {
    cam: pool.cam[0] + officePool.cam[0] + capexPool(budgetYear), ins: pool.ins[0] + officePool.ins[0], ret: pool.ret[0] + officePool.ret[0],
  }, {
    // The same pools on THIS year's reprojection (actual to date + budget for
    // the rest) — the NNN Quote's current-year figure (owner: "for 2026 can
    // you pull reprojections").
    cam: pool.cam[1] + officePool.cam[1] + capexPool(basisYear), ins: pool.ins[1] + officePool.ins[1], ret: pool.ret[1] + officePool.ret[1],
  });
  if (reimbursementEstimate && mixed) reimbursementEstimate.poolParts = {
    retail: { pools: { cam: pool.cam[0], ins: pool.ins[0], ret: pool.ret[0] }, basis: { cam: pool.cam[1], ins: pool.ins[1], ret: pool.ret[1] } },
    office: { pools: { cam: officePool.cam[0], ins: officePool.ins[0], ret: officePool.ret[0] }, basis: { cam: officePool.cam[1], ins: officePool.ins[1], ret: officePool.ret[1] } },
  };
  if (reimbursementEstimate) applyEstimateOverrides(reimbursementEstimate, estimateOverrides);
  // A charge collected only at reconciliation lands in MAY, when it is
  // collected — not spread over twelve months it is never billed in.
  if (reimbursementEstimate) landReconOnlyInMay(reimbursementEstimate, lease.rows, stmtBilling);

  if (reimbursementEstimate) {
    const est = reimbursementEstimate;
    // Each recovery income line takes the category the rent roll bills it
    // under (`basisForLine`: CAM, RE tax, and insurance on "other"). Office
    // recovers insurance inside CAM, so its insurance line takes the tenants'
    // INS estimates too, which is $0 unless one bills it (owner, 12/2026:
    // "i see $0 in the tenant estimates … shouldnt it pull $0 from there").
    const byBasis: Record<string, { sec: BudgetDraftSection; idx: number }[]> = {};
    for (const sec of sections) {
      if (sec.role !== "revenue" && sec.role !== "reimbursement") continue;
      sec.lines.forEach((l, idx) => {
        const b = basisForLine(l.label, l.mask);
        if (b === "cam" || b === "ret" || b === "other") (byBasis[b] ??= []).push({ sec, idx });
      });
    }
    const monthsFor: Record<string, number[]> = { cam: est.monthly.cam, ret: est.monthly.ret, other: est.monthly.ins };
    for (const [b, targets] of Object.entries(byBasis)) {
      const parts = splitAcrossLines(monthsFor[b], targets.map((t) => t.sec.lines[t.idx].months));
      targets.forEach((t, i) => {
        const l = t.sec.lines[t.idx];
        t.sec.lines[t.idx] = { ...l, months: parts[i].map(r0), total: r0(sum(parts[i])), source: "cam-estimate", subLines: undefined };
      });
    }
    applyTyped(sections, typedDoc, itemized);
    syncRentReimbursement(sections, likOfficeSqft);
  }
  const before = fee.total;
  fee = applyManagementFee(sections, feeRates);
  if (!fee.reimbursable || Math.abs(fee.total - before) < 1) break;
  }
  // ALL-GROSS: the CAM / RE tax / insurance recovery lines are $0 and derived
  // (not typeable), whatever this year's GL carried.
  if (isAllGross(meta.propertyCode)) {
    for (const sec of sections) {
      if (sec.role !== "revenue" && sec.role !== "reimbursement") continue;
      sec.lines = sec.lines.map((l) => {
        const b = basisForLine(l.label, l.mask);
        if (b !== "cam" && b !== "ret" && b !== "other") return l;
        return { ...l, months: new Array(12).fill(0), total: 0, source: "cam-estimate" as DraftSource, subLines: undefined };
      });
      resum(sec);
    }
    // The fee is a % of revenue — figure it again on the revenue left.
    fee = applyManagementFee(sections, feeRates);
  }
  const recoveryTie = reimbursementEstimate ? tieRecoveries(reimbursementEstimate, sections) : undefined;
  const rentLineLabel = sections.flatMap((sec) => sec.role === "revenue" ? sec.lines : []).find((l) => l.source === "leases")?.label;

  // SHOPPING CENTERS HAVE NO CONDO ASSOCIATION. The statement mapping gives
  // every property a "Condo Assn" recovery line (4970-*), which on a shopping
  // centre is always empty — so it is dropped from their budgets. Only while
  // it IS empty: a centre that ever posts to it keeps the line, so money is
  // never hidden.
  if (isShoppingCenter(meta.propertyCode)) {
    for (const sec of sections) {
      // Cleaning & Supplies is a business-park line: on a centre it is empty,
      // and its buckets (Cleaning / Vacancies) would be two rows of nothing.
      const before = sec.lines.length;
      // The management fee is NON-reimbursable at the centres (6610-8501); the
      // reimbursable section's Management Fee (6610-8502) is always empty there.
      // Cleaning & Supplies and Office Center/Other (6*-8503, the OFFICE part
      // of a building) belong to Parkwood (7010), the one centre with an
      // office centre upstairs — at the others they are empty rows (owner).
      const officeCentre = !!mixedCenterFor(meta.propertyCode);
      // Electric REIMBURSEMENT (4710-*) is billed back only where a tenant is
      // sub-metered — at the centres it is $0 everywhere (owner), so the
      // recovery row goes too; 7010's "Electric - Office Tenants" stays the
      // moment it carries a figure.
      const hidden = (l: BudgetDraftLine) => isCondoAssnLine(l.label)
        || (sec.role === "reimbursement" && /^\s*electric/i.test(l.label))
        // Bad Debt is $0 at every centre too (owner).
        || /^\s*bad\s+debt/i.test(l.label)
        || (sec.role === "reimbursable-expense" && /^\s*management\s+fee/i.test(l.label))
        || (!officeCentre && (/^\s*cleaning\s*&\s*supplies/i.test(l.label) || /^\s*office\s+center/i.test(l.label)));
      sec.lines = sec.lines.filter((l) => !(hidden(l) && l.total === 0 && l.basisTotal === 0));
      if (sec.lines.length !== before) {
        const subtotal = new Array(12).fill(0);
        for (const l of sec.lines) addInto(subtotal, l.months);
        sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
      }
    }
  }

  // OFFICE CENTER/OTHER (6*-8503, the office part of a building) is Parkwood's
  // alone — empty everywhere else, so it goes while empty (owner, 12/21/26:
  // "Office Center/Other for JV III we can remove if nobody has any values").
  if (!mixedCenterFor(meta.propertyCode)) {
    for (const sec of sections) {
      const before = sec.lines.length;
      sec.lines = sec.lines.filter((l) => !(/^\s*office\s+center/i.test(l.label) && l.total === 0 && (l.basisTotal || 0) === 0));
      if (sec.lines.length !== before) resum(sec);
    }
  }

  // LIK'S CORPORATE POLICIES, ALLOCATED (insuranceBillBack.ts; owner, 12/21/26:
  // "put it in their insurance line … call it allocated … easy to find and
  // follow"). Each property's share of LIK's professional liability, EPL,
  // cyber and fiduciary — the same split as the bill-back invoice — +3% for
  // the next renewal, billed once in November. A row of its own on the
  // property's Insurance line (the non-recoverable one where there is one), set
  // AFTER the recoveries so no tenant pool carries it. Workers comp is not
  // here: it rides the salaries through the payroll budget.
  {
    const bill = await loadInsuranceBill(budgetYear).catch(() => null);
    const row = bill ? allocatedPoliciesRow(bill.split, bill.bill, String(meta.propertyCode)) : null;
    if (row) {
      const isIns = (l: BudgetDraftLine) => /^\s*insurance\s*$/i.test(l.label);
      const target = ["non-reimbursable-expense", "residential-expense", "reimbursable-expense"]
        .map((role) => sections.find((s) => s.role === role && s.lines.some(isIns))).find(Boolean);
      if (target) {
        const idx = target.lines.findIndex(isIns);
        const l = target.lines[idx];
        const sub: BudgetSubLine = { account: "Allocated LIK Policies", label: "Allocated LIK Policies", bucket: "extra", allocated: true,
          months: row.months, total: r0(sum(row.months)), basisTotal: 0, typeable: false, note: row.note };
        const own: BudgetSubLine[] = l.subLines?.length ? l.subLines
          : [{ account: l.glAccounts?.[0] ?? "Insurance", label: "Property insurance", bucket: "base", months: l.months.slice(), total: l.total, basisTotal: l.basisTotal ?? 0, typeable: false }];
        const months = l.months.map((v, i) => r0((v || 0) + row.months[i]));
        target.lines[idx] = { ...l, subLines: [...own, sub], months, total: r0(sum(months)) };
        resum(target);
      }
    }
  }

  // BENSALEM BUSINESS PRIVILEGE TAX (businessTax.ts): calculated on revenue
  // and paid in April — last year's tax less the estimate paid, plus this
  // year's estimate — at every NI LLC / JV III building, as the 2026
  // workbooks did, and at Brookwood (also in Bensalem). A month typed on the
  // account still wins.
  if (isCleaningProperty(meta.propertyCode) || BPT_EXTRA_PROPERTIES.has(String(meta.propertyCode))) {
    const revSecs = sections.filter((s) => s.role === "revenue" || s.role === "reimbursement");
    const revenue = revSecs.reduce((a, s) => a + s.lines.reduce((b, l) => b + (l.total || 0), 0), 0);
    const priorRevenue = revSecs.reduce((a, s) => a + s.lines.reduce((b, l) => b + (l.basisTotal || 0), 0), 0);
    const priorBudget = budgetRevenue(priorProperty);
    if (revenue > 0 && priorBudget != null) {
      const bpt = businessTax(priorRevenue, priorBudget, revenue);
      const months = new Array(12).fill(0);
      months[BPT_MONTH] = bpt.payment;
      for (const sec of sections) {
        if (!EXPENSE_ROLE_SET.has(sec.role) || sec.role === "capital") continue;
        const idx = sec.lines.findIndex((l) => l.mask && accountMatchesMask(l.mask, BPT_GL));
        if (idx < 0) continue;
        const l = sec.lines[idx];
        if (l.lineOverride) break;
        const sub = l.subLines?.find((x) => x.account === BPT_GL);
        if (sub?.typed?.some(Boolean)) break;
        if (!l.subLines?.length && l.typed?.some(Boolean)) break;
        const row = { account: BPT_GL, months, total: r0(sum(months)), basisTotal: sub?.basisTotal ?? l.basisTotal, typeable: true, note: "Bensalem BPT, 2.25 mills on revenue, paid in April" };
        const subLines = l.subLines?.length
          ? (sub ? l.subLines.map((x) => (x === sub ? { ...x, ...row, basisTotal: x.basisTotal } : x)) : [...l.subLines, { ...row, basisTotal: 0 }])
          : undefined;
        const lm = new Array(12).fill(0);
        if (subLines) for (const x of subLines) addInto(lm, x.months); else addInto(lm, months);
        sec.lines[idx] = { ...l, subLines, months: lm.map(r0), total: r0(sum(lm)), businessTax: bpt, ...(subLines ? {} : { source: "bpt" as DraftSource }) };
        const subtotal = new Array(12).fill(0);
        for (const x of sec.lines) addInto(subtotal, x.months);
        sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
        break;
      }
    }
  }

  // ONLY JV III HAS A CONDO (owner, 12/2026: "nothing but JVIII should have
  // condo related lines on the budget … hide these from any other
  // properties"). The statement mapping gives NI LLC its Condo Expense
  // Reimbursement / True up / Other-Condo Fee and everyone else a Condo Assn
  // line; outside JV III and the condo itself they are dropped while empty
  // (budget AND this year $0), so money that ever posts there still shows.
  if (!JV3_CONDO_CODES.has(String(meta.propertyCode).toUpperCase()) && !isCondoAssociation(key)) {
    for (const sec of sections) {
      const before = sec.lines.length;
      sec.lines = sec.lines.filter((l) => !(/condo/i.test(l.label) && l.total === 0 && l.basisTotal === 0));
      if (sec.lines.length !== before) {
        const subtotal = new Array(12).fill(0);
        for (const l of sec.lines) addInto(subtotal, l.months);
        sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
      }
    }
  }

  // THE BUSINESS PARKS' NON-RECOVERABLE INSURANCE LINE (owner, 12/2026: "do
  // we need the non-recoverable insurance lines? … if so i think we can
  // hide"). A park carries two Insurance lines and the premium sits WHOLE on
  // the reimbursable one, so the non-reimbursable one is an empty row — dropped
  // while empty (budget AND this year $0); money that ever posts there shows.
  if (isCleaningProperty(meta.propertyCode)) {
    for (const sec of sections) {
      if (sec.role !== "non-reimbursable-expense") continue;
      const before = sec.lines.length;
      sec.lines = sec.lines.filter((l) => !(/^\s*insurance\s*$/i.test(l.label) && l.total === 0 && l.basisTotal === 0));
      if (sec.lines.length !== before) {
        const subtotal = new Array(12).fill(0);
        for (const l of sec.lines) addInto(subtotal, l.months);
        sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
      }
    }
  }

  // LIK MANAGEMENT (2010) EARNS EVERY BUILDING'S FEE. Its 4510 revenue and the
  // buildings' 6610 expense are one intercompany entry and must tie, so 2010's
  // budget does not grow its own figure — it is the sum of the buildings'
  // drafts, each fee a formula on that building's own revenue.
  let feeRollup: FeeRollupRow[] | undefined;
  if (String(meta.propertyCode).toUpperCase() === LIK_MANAGEMENT) {
    feeRollup = await managementFeeRollup(budgetYear, growthPct);
    const months = new Array(12).fill(0);
    for (const b of feeRollup) addInto(months, b.months);
    for (const sec of sections) {
      if (sec.role !== "revenue") continue;
      const idx = sec.lines.findIndex((l) => l.mask && accountMatchesMask(l.mask, "4510-0000"));
      if (idx < 0) continue;
      // Opened by BOOK, as the LIK workbook lays its revenue out — JV III,
      // NI LLC, Shopping Centers, Residential — each opening its buildings.
      const subLines: BudgetSubLine[] = feeGroups(feeRollup).map((g) => ({
        account: g.group, months: g.months, total: g.total, basisTotal: 0, typeable: false, feeGroup: g.group,
      }));
      sec.lines[idx] = { ...sec.lines[idx], months: months.map(r0), total: r0(sum(months)), source: "fee-rollup", subLines };
      const subtotal = new Array(12).fill(0);
      for (const l of sec.lines) addInto(subtotal, l.months);
      sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
      break;
    }
  }

  // 2010 IS THE MANAGEMENT COMPANY — IT BUDGETS NO CAPITAL OR DEBT (owner: "delete
  // Capital section from 2010 budget"). The statement mapping keeps the
  // section, so anything that posts there still shows on the statement.
  if (String(meta.propertyCode).toUpperCase() === LIK_MANAGEMENT) {
    // Nor any debt (owner: "there is no mortgage or interest expense"): the
    // Debt Service section and the Expenses' Interest Expense line go too.
    for (let i = sections.length - 1; i >= 0; i--) if (sections[i].role === "capital" || sections[i].role === "debt-service") sections.splice(i, 1);
    for (const sec of sections) {
      const before = sec.lines.length;
      sec.lines = sec.lines.filter((l) => !/^\s*interest\s+expense\b/i.test(l.label));
      if (sec.lines.length !== before) {
        const subtotal = new Array(12).fill(0);
        for (const l of sec.lines) addInto(subtotal, l.months);
        sec.subtotal = subtotal.map(r0); sec.total = r0(sum(subtotal));
      }
    }
  }

  // NOI is revenue less OPERATING expenses. Capital sits BELOW it (the grid
  // takes it off NOI on the way to cash flow), and so does debt service —
  // counting capital here understated NOI by the year's TI and improvements
  // and then took it off a second time for cash flow.
  const OPERATING = new Set<SectionRole>(EXPENSE_ROLES);
  for (const sec of sections) {
    if (OPERATING.has(sec.role)) addInto(expMonths, sec.subtotal);
    else if (sec.role === "revenue" || sec.role === "reimbursement") addInto(revMonths, sec.subtotal);
  }

  const noiMonths = revMonths.map((v, i) => r0(v - expMonths[i]));

  // DISTRIBUTIONS AND THE BANK BALANCE (`cashForecast.ts`). Cash flow after
  // capital and debt, less the partners' distributions, rolled forward from
  // the cash on the GL today.
  const cash = await (async (): Promise<DraftCash> => {
    const below = new Array(12).fill(0);
    for (const sec of sections) if (sec.role === "capital" || sec.role === "debt-service") addInto(below, sec.subtotal);
    const cashFlow = noiMonths.map((v, i) => v - below[i]);
    // This year's cash flow by month, off the reprojection it is grown from.
    const basisFlow = new Array(12).fill(0);
    for (const sec of r.sections) {
      const sign = sec.role === "revenue" || sec.role === "reimbursement" ? 1 : -1;
      for (const l of sec.lines) for (let i = 0; i < 12; i++) basisFlow[i] += sign * (l.blended?.[i] || 0);
    }
    const gl = await assembledGlConsolidated(key, basisYear).catch(() => null);
    const onGl = cashOnGl(gl);
    const plan = plannedDistributions(meta.propertyCode);
    const glYearEnd = onGl ? rollForward(onGl.balance, onGl.month, basisFlow, plan) : null;
    // THIS year's plan rolls the balance to Dec 31; the BUDGET year starts
    // from the budgeted plan (a property can be dropped from it).
    const budgetPlan = budgetedDistributions(meta.propertyCode);
    const dist = mergeMonths(budgetPlan, typedDoc[lineKey(DISTRIBUTIONS_SECTION, DISTRIBUTIONS_LABEL)]);
    const anyTyped = dist.typed.some(Boolean);
    const openTyped = typedDoc[lineKey(DISTRIBUTIONS_SECTION, OPENING_LABEL)]?.months?.[0];
    // THE BANK FIRST (owner: "using current balance plus reprojections"): the
    // imported balance on the Cash Analysis line, rolled to Dec 31 on the
    // reprojection. A building in a fund carries the roll only — the fund's
    // roll-up adds it to the FUND's account.
    const onGlDist = distributionsOnGl(gl);
    const ownBank = await bankCashFor(meta.propertyCode).catch(() => null);
    const fundKey = ownBank ? null : fundLineOf(meta.propertyCode);
    const fundBank = fundKey ? await bankCashFor(fundKey).catch(() => null) : null;
    const rollAsOf = ownBank?.asOf ?? fundBank?.asOf ?? null;
    const rolled = rollAsOf ? rollFromDate(ownBank?.balance ?? 0, rollAsOf, basisYear, basisFlow, plan, onGlDist) : null;
    const bankYearEnd = ownBank && rolled ? rolled.yearEnd : null;
    const projectedYearEnd = bankYearEnd ?? glYearEnd;
    const opening = openTyped != null ? r0(openTyped) : projectedYearEnd ?? 0;
    return {
      gl: onGl ? { balance: onGl.balance, year: basisYear, month: onGl.month, accounts: onGl.accounts } : null,
      bank: ownBank && rolled ? { balance: r0(ownBank.balance), asOf: ownBank.asOf, accounts: ownBank.accounts.map((x) => ({ bank: x.bank, last4: x.last4, name: x.name, balance: r0(x.balance) })) } : null,
      bankRoll: rolled && rollAsOf ? { asOf: rollAsOf, remainder: rolled.remainder } : null,
      projectedYearEnd,
      opening,
      openingTyped: openTyped != null,
      distributions: {
        months: dist.months, total: r0(sum(dist.months)), typed: anyTyped ? dist.typed : undefined,
        source: anyTyped ? "entered" : sum(budgetPlan) ? "plan" : "none",
        basisYearActual: onGlDist,
      },
      balance: projectBalance(opening, cashFlow, dist.months),
    };
  })();


  withPriorTaxBills(sections, meta.propertyCode, basisYear);

  // INCLUDED IN CONDO DUES: a JV III building's empty expense line the condo
  // pays for (trash, landscaping, snow …) is marked, so the grid draws it under
  // that band rather than as a $0 nobody budgeted.
  if (condoFees?.paidLines && condoUnitOf(meta.propertyCode) && !isCondoAssociation(key)) {
    const paid = new Set(condoFees.paidLines);
    for (const sec of sections) {
      if (!OPEX_ROLES.has(sec.role)) continue;
      for (const l of sec.lines) {
        if (l.total === 0 && (l.basisTotal || 0) === 0 && !isCondoFeeLine(l.label, l.mask) && paid.has(condoPaidLabel(l.label))) l.condoPaid = true;
      }
    }
  }

  attachInvoices(sections, contractBills, basisYear, r.actualThroughMonth ?? 0, String(meta.propertyCode), oneOff.notes);
  // A MIXED centre's suites, office or retail, vacant ones too — the grid
  // splits Occupancy % and Rental income by it (owner, 12/22/26).
  const portionOf = (ref: string) => (officeFloor ? (officeFloor.test(String(ref).split("-").slice(1).join("-")) ? "office" as const : "retail" as const) : undefined);
  const tenantRevenue0 = lease.hasData ? withStatementBilling(combineTenantRevenue(lease.rows ?? [], reimbursementEstimate), stmtBilling) : undefined;
  // ALL-GROSS: no tenant is billed — or estimated — any recovery, so CAM
  // Estimates by Tenant lists none (today's CAM / INS / RET read $0; rent kept).
  const tenantRevenue = tenantRevenue0 && isAllGross(meta.propertyCode)
    ? tenantRevenue0.map((r) => r.tenant ? {
        ...r, cam: new Array(12).fill(0), ins: new Array(12).fill(0), ret: new Array(12).fill(0),
        note: ALL_GROSS_NOTE, method: { kind: "new" as const, sqft: r.sqft ?? 0, assumption: "gross" as const },
        billing: r.billing ? { ...r.billing, cam: 0, ins: 0, ret: 0, stmt: undefined } : r.billing,
        computed: undefined, overridden: undefined, atRecon: undefined,
      } : r)
    : officeFloor ? tenantRevenue0?.map((x) => ({ ...x, portion: portionOf(x.unitRef) })) : tenantRevenue0;
  return {
    cash,
    propertyCode: meta.propertyCode,
    propertyName: meta.propertyName,
    budgetYear,
    basisYear,
    ...(t12 ? { growthBasis: { kind: "t12" as const, span: t12.span } } : {}),
    growthPct,
    sections,
    rollups: {
      totalRevenues: { months: revMonths.map(r0), total: r0(sum(revMonths)) },
      totalOperatingExpenses: { months: expMonths.map(r0), total: r0(sum(expMonths)) },
      netOperatingIncome: { months: noiMonths, total: r0(sum(noiMonths)) },
    },
    leasing: lease.hasData ? {
      inPlaceUnits: lease.inPlaceUnits,
      projectedRentalTotal: lease.rentalTotal,
      expiring: lease.expiring,
      vacant: lease.vacant,
      // A recon tenant matching NO rent-roll suite (its recon unit ref is not
      // on the roll — North Inc at 7010) is a lease in place too: it pays
      // recoveries, so it must be backable-out like any other.
      contracted: [
        ...(lease.contracted ?? []),
        ...recoveryOnlyLeases(tenantRevenue, assumptions, lease.contracted ?? []),
      ],
      assumptionsApplied: lease.assumptionsApplied,
      propertyCode: meta.propertyCode,
      fromSchedule: !!lease.fromSchedule,
      rentRows: lease.rows ?? [],
      dealCapital: { ti: r0(sum(lease.tiMonthly ?? [])), lc: r0(sum(lease.lcMonthly ?? [])) },
      owner: (() => {
        const def = PROPERTY_DEFS.find((d) => d.id === String(meta.propertyCode).toUpperCase());
        const id = ownerFor("renewal", def?.allocGroup);
        // The property's commission plan (SC $1/SF, BP by term, KH none) —
        // the OWNER no longer says it, since Harry makes both SC and KH calls.
        return { id, label: id.charAt(0).toUpperCase() + id.slice(1), group: reviewGroupOf(String(meta.propertyCode)) ?? undefined };
      })(),
    } : undefined,
    reimbursementEstimate,
    feeRollup,
    ...(condoFees ? { condoFees } : {}),
    recoveryTie,
    deals: lease.hasData ? lease.deals : undefined,
    tenantRevenue,
    rentLineLabel,
    debt: debt ? { loans: debt.loans, interest: r0(sum(debt.interest)), principal: r0(sum(debt.principal)), fundShare: debtShare } : undefined,
  };
}
