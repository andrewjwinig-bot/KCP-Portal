// Operating-statement model — the actuals twin of the operating budget.
//
// A statement is a Comparative Income Statement for one property + period:
// the same section ladder as the budget (Revenues → Reimbursements → Total
// Revenues → expenses → NOI → capital → Cash Flow), but with Actual / Budget /
// Variance columns for the current period and YTD.
//
// Source of truth split (mirrors the CAM config pattern):
//   • LINE STRUCTURE + ACCOUNT MASKS live in the per-property mapping seed
//     (data/operating-statements/line-mappings.json). Masks are per-property
//     customizations, not one-per-type — captured from the Skyline workbook.
//   • ACTUALS come from the uploaded GL/Trial-Balance (mapped via the masks).
//   • BUDGET columns read the portal's Operating Budgets — one source, so the
//     statement ties to the Budgets page automatically.

/** Role drives the rollup math (Total Revenues / NOI / Cash Flow) generically,
 *  so SC (reimbursable + non-reimbursable), Office, and Residential (single
 *  expense block) all compute the same way. */
export type SectionRole =
  | "revenue"
  | "reimbursement"
  | "reimbursable-expense"
  | "non-reimbursable-expense"
  | "residential-expense"
  | "capital"
  | "debt-service";

/** Expense roles roll into Total Operating Expenses; capital + debt sit below
 *  NOI. Revenue + reimbursement roll into Total Revenues. */
export const EXPENSE_ROLES: SectionRole[] = [
  "reimbursable-expense",
  "non-reimbursable-expense",
  "residential-expense",
];

/** One mapped statement line in the seed — a label + the GL account mask that
 *  aggregates into it. Masks support exact (`6030-8502`), comma-lists,
 *  wildcards (`4230-*`, `6*-8503`, `7*-*`), and numeric ranges (`4980..4999-*`).
 *  See mask.ts for the grammar. */
export type MappingLine = {
  label: string;
  /** Raw mask string straight from column A of the workbook. */
  mask: string;
};

export type MappingSection = {
  name: string;
  role: SectionRole;
  lines: MappingLine[];
};

/** Per-property line mapping — the canonical structure + masks for one
 *  property's statement. Keyed by propertyCode in the seed. */
export type StatementMapping = {
  propertyCode: string;
  entityName: string;
  sections: MappingSection[];
};

/** A single GL/TB summary row fed to the compute — one account with its
 *  current-period and YTD actuals. Derived at import from the detailed GL
 *  (sum of transactions in the period / YTD) or read straight from a TB. */
export type GlSummaryRow = {
  /** Full account, e.g. "4230-8501". */
  account: string;
  /** Current-period (single-month) actual. Revenues are stored as written
   *  in Skyline (credits negative); the compute normalizes sign per role. */
  periodActual: number;
  /** Year-to-date actual through the period. */
  ytdActual: number;
};

/** Budget figures for one statement line, looked up from the portal budget.
 *  Any missing piece renders blank — a statement never blocks on a budget. */
export type LineBudget = {
  periodBudget: number | null;
  ytdBudget: number | null;
  annualBudget: number | null;
};

/** A computed statement line — actuals mapped in, budget lined up, variances
 *  derived. `accounts` records which GL accounts matched (drill-down + audit). */
export type StatementLine = {
  label: string;
  mask: string;
  periodActual: number;
  periodBudget: number | null;
  periodVariance: number | null;
  ytdActual: number;
  ytdBudget: number | null;
  ytdVariance: number | null;
  annualBudget: number | null;
  /** GL accounts that matched this line's mask (for the click-through). */
  accounts: string[];
  /** "Looks off this month" reasons (month-over-month / YoY trend signals).
   *  Drives a "?" investigate marker on the line. */
  flags?: string[];
  /** Set when a line we have positive evidence SHOULD carry a figure reads ~$0
   *  — i.e. it looks like nothing has been posted to the GL yet (a same-year
   *  budget expects it but nothing is posted YTD, or the Debt Tracker schedules
   *  debt this month but none posted). Highlights the actual cell(s) so an
   *  unposted line isn't mistaken for a complete $0. Not a trend "?" flag. */
  expectedMissing?: ExpectedMissing | null;
  /** What the prepaid account (1910 / 1920) says about an insurance / RET
   *  line this month (`applyPrepaidCheck`): amortized but expensed elsewhere,
   *  not amortized, or the prepaid in credit. */
  prepaid?: PrepaidFinding | null;
  /** The reassurance counterpart: this month reads ~$0 (so it looks short vs an
   *  evenly-spread monthly budget), but the FULL-YEAR budget is already booked
   *  year-to-date — e.g. real-estate taxes or insurance paid up front. Marks the
   *  month green ("already paid") so the budget shortfall reads as expected, not
   *  an error. */
  fullyFundedYtd?: FullyFundedYtd | null;
};

/** Evidence that a $0 month is a prepaid/front-loaded line, not a shortfall. */
export type FullyFundedYtd = {
  ytdActual: number;
  annualBudget: number;
  /** The month (1–12) the bulk of the year's cost posted — so the reader can
   *  reference "paid in March". Filled in post-compute from the monthly series. */
  paidPeriod?: number | null;
};

/** Evidence that a $0 line is unposted rather than genuinely zero. */
export type PrepaidFinding = {
  kind: "elsewhere" | "not-amortized" | "negative" | "bill-missing";
  text: string;
  /** The dollars: the amortization, the month expected, or the credit balance. */
  amount: number;
};

export type ExpectedMissing = {
  /** Roughly how much is expected (budgeted YTD, or scheduled debt). */
  expected: number;
  /** Where the expectation comes from. */
  basis: "budget" | "debt";
  /** Which column(s) the zero appears in / should be highlighted. */
  scope: "ytd" | "period";
  /** The scheduled amount FILLED IN on this line (debt only): the Debt
   *  Tracker's P&I for the month, carried in the line's actuals and every total
   *  above it, so cash flow after debt service is not overstated by a payment
   *  that simply has not been keyed. Still not posted — the cell says so. */
  anticipated?: number;
};

/** A section with its lines + a subtotal row (e.g. "Total Reimbursements"). */
export type StatementSection = {
  name: string;
  role: SectionRole;
  lines: StatementLine[];
  subtotal: StatementTotals;
};

/** The Actual/Budget/Variance figure-set shared by lines, subtotals, and
 *  rollups. */
export type StatementTotals = {
  periodActual: number;
  periodBudget: number | null;
  periodVariance: number | null;
  ytdActual: number;
  ytdBudget: number | null;
  ytdVariance: number | null;
  annualBudget: number | null;
};

/** Cross-section rollups — the bold lines that tie the statement together. */
export type StatementRollups = {
  totalRevenues: StatementTotals;
  totalOperatingExpenses: StatementTotals;
  netOperatingIncome: StatementTotals;
  cashFlowBeforeDebtService: StatementTotals;
  totalDebtService: StatementTotals;
  cashFlowAfterDebtService: StatementTotals;
};

export type PropertyStatement = {
  propertyCode: string;
  propertyName: string;
  entityName: string;
  year: number;
  /** Reporting period 1–12 (the "Current Period" / month). */
  period: number;
  sections: StatementSection[];
  rollups: StatementRollups;
  /** Trial-balance tie-out: accounts present in the GL/TB but NOT mapped into
   *  any statement line (Depreciation, Interest, Deferred costs, Rounding…).
   *  A non-zero leftover is surfaced as a tie-out warning. */
  /** GL accounts no line claims. `pl` = a revenue / expense account (4000 up),
   *  which is therefore NOT in NOI — the one kind worth acting on. */
  unmappedAccounts: { account: string; ytdActual: number; periodActual?: number; pl?: boolean; name?: string | null }[];
};
