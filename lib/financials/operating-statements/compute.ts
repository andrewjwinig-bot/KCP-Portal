// Operating-statement compute — the pure engine.
//
//   mapping (lines + masks) + GL/TB summary + budget lookup → PropertyStatement
//
// Mirrors the CAM recon engine: a dependency-free function so it's trivially
// testable (compute.test.ts) and reused by the API + any export. The page,
// importer, and budget wiring all layer on top.

import { claimMapping } from "./mask";
import { isDiscretionaryLine, isKnownObligation, isMonthlyBookedLine, isPrepaidMonthlyLine } from "./flagRules";
import {
  EXPENSE_ROLES,
  type GlSummaryRow,
  type LineBudget,
  type MappingSection,
  type PropertyStatement,
  type SectionRole,
  type StatementLine,
  type StatementMapping,
  type StatementRollups,
  type StatementSection,
  type StatementTotals,
} from "./types";

/** Skyline stores revenue as credits (negative). The statement shows revenue
 *  as positive, so revenue/reimbursement raw sums are negated; expenses (debits)
 *  pass through. Flip this if a given GL export already presents revenue
 *  positive. */
const REVENUE_STORED_AS_CREDIT = true;

/** Sign applied to raw GL sums so the statement reads positive revenue +
 *  positive expense. */
function roleSign(role: SectionRole): 1 | -1 {
  if (!REVENUE_STORED_AS_CREDIT) return 1;
  return role === "revenue" || role === "reimbursement" ? -1 : 1;
}

/** Favorability sign for variance: revenue-like lines are favorable when
 *  actual exceeds budget (+1); expense-like lines are favorable when actual is
 *  under budget (−1). Variance = fav × (actual − budget). */
function favorability(role: SectionRole): 1 | -1 {
  return role === "revenue" || role === "reimbursement" ? 1 : -1;
}

const isExpenseRole = (r: SectionRole) => EXPENSE_ROLES.includes(r);

/** Build a totals row, deriving period/YTD variance from the favorability sign.
 *  A null budget (no portal budget loaded) yields null variance — blank, never
 *  blocking. */
function mkTotals(
  periodActual: number,
  periodBudget: number | null,
  ytdActual: number,
  ytdBudget: number | null,
  annualBudget: number | null,
  fav: 1 | -1
): StatementTotals {
  return {
    periodActual,
    periodBudget,
    periodVariance: periodBudget == null ? null : fav * (periodActual - periodBudget),
    ytdActual,
    ytdBudget,
    ytdVariance: ytdBudget == null ? null : fav * (ytdActual - ytdBudget),
    annualBudget,
  };
}

/** Sum a list of totals into one (used for section subtotals and rollups).
 *  Budgets sum as numbers when present; if none of the parts carry a budget
 *  the result budget is null. Variance is recomputed from the summed figures
 *  under the supplied favorability so a subtotal's variance always ties to its
 *  own actual/budget. */
function sumTotals(parts: StatementTotals[], fav: 1 | -1): StatementTotals {
  const anyP = parts.some((p) => p.periodBudget != null);
  const anyY = parts.some((p) => p.ytdBudget != null);
  const anyA = parts.some((p) => p.annualBudget != null);
  const pa = parts.reduce((a, p) => a + p.periodActual, 0);
  const ya = parts.reduce((a, p) => a + p.ytdActual, 0);
  const pb = anyP ? parts.reduce((a, p) => a + (p.periodBudget ?? 0), 0) : null;
  const yb = anyY ? parts.reduce((a, p) => a + (p.ytdBudget ?? 0), 0) : null;
  const ab = anyA ? parts.reduce((a, p) => a + (p.annualBudget ?? 0), 0) : null;
  return mkTotals(pa, pb, ya, yb, ab, fav);
}

/** Combine two totals as `a − b` (NOI = Revenues − OpEx, etc.), recomputing
 *  variance under `fav`. */
function diffTotals(a: StatementTotals, b: StatementTotals, fav: 1 | -1): StatementTotals {
  const sub = (x: number | null, y: number | null) =>
    x == null && y == null ? null : (x ?? 0) - (y ?? 0);
  return mkTotals(
    a.periodActual - b.periodActual,
    sub(a.periodBudget, b.periodBudget),
    a.ytdActual - b.ytdActual,
    sub(a.ytdBudget, b.ytdBudget),
    sub(a.annualBudget, b.annualBudget),
    fav
  );
}

/** Where a line sits in its mapping: every section's masks, and its indices. */
export type MappingPosition = { masks: string[][]; section: number; line: number };

export type ComputeInput = {
  mapping: StatementMapping;
  propertyName: string;
  year: number;
  period: number;
  gl: GlSummaryRow[];
  /** Budget figures for a line, by (section name, line mask, sibling masks).
   *  The mask lets a crosswalk match the line to budget GL accounts; the sibling
   *  masks let it claim each budget account to its most-specific line (so a
   *  catch-all doesn't double-count budget the way it must not for actuals).
   *  Return null for no-budget — the column renders blank. */
  budgetLookup?: (sectionName: string, lineMask: string, sectionMasks: string[], at?: MappingPosition) => LineBudget | null;
};

function computeLine(
  line: { label: string; mask: string },
  role: SectionRole,
  gl: GlSummaryRow[],
  matched: string[],          // accounts CLAIMED by this line within its section
  sectionMasks: string[],
  budgetLookup?: ComputeInput["budgetLookup"],
  sectionName?: string,
  at?: MappingPosition,
): StatementLine {
  const sign = roleSign(role);
  const set = new Set(matched);
  let periodActual = 0;
  let ytdActual = 0;
  for (const row of gl) {
    if (!set.has(row.account)) continue;
    periodActual += row.periodActual;
    ytdActual += row.ytdActual;
  }
  periodActual *= sign;
  ytdActual *= sign;
  const b = budgetLookup?.(sectionName ?? "", line.mask, sectionMasks, at) ?? null;
  const t = mkTotals(
    periodActual,
    b?.periodBudget ?? null,
    ytdActual,
    b?.ytdBudget ?? null,
    b?.annualBudget ?? null,
    favorability(role)
  );
  const expectedMissing =
    budgetExpectedMissing(role, line, ytdActual, b?.ytdBudget ?? null, sectionName) ??
    monthlyEntryMissing(role, line, periodActual, ytdActual, b?.periodBudget ?? null, b?.annualBudget ?? null);
  return {
    label: line.label,
    mask: line.mask,
    accounts: matched,
    ...t,
    expectedMissing,
    // No "✓ paid <month>" on insurance / RET: they are prepaid and expensed
    // monthly, so a lump that "funded the year" is itself the error.
    fullyFundedYtd: expectedMissing || isPrepaidMonthlyLine(line.label)
      ? null
      : fullyFundedYtd(role, line, periodActual, b?.periodBudget ?? null, ytdActual, b?.annualBudget ?? null),
  };
}

// The reassurance signal. A line reads ~$0 this month and looks short against an
// evenly-spread monthly budget, BUT year-to-date it has already booked its whole
// annual budget — a front-loaded / prepaid obligation (real-estate taxes paid in
// one shot, an annual insurance premium, etc.). Not an error: the $0 month is
// expected. Requires an even-spread monthly budget (so there's an apparent
// shortfall to reassure about) and the YTD actual to have essentially met the
// annual budget. Expense-like lines only.
const FULLY_FUNDED_FRACTION = 0.98;
/**
 * How far over the annual budget a line can run and still read as "prepaid".
 *
 * The marker's claim is that the obligation for the year has ALREADY BEEN MET —
 * the insurance premium was paid in one shot, the taxes went out in June. A
 * figure that lands near the annual budget supports that. A figure several
 * times the budget does not: it is an overrun, and "✓ paid Jun" is reassurance
 * on the one line that wanted a question. A renewal can jump 30–40%, so the
 * band has to be generous; 1.5× leaves that room and still rejects 8×.
 */
const FULLY_FUNDED_MAX_MULTIPLE = 1.5;
function fullyFundedYtd(
  role: SectionRole,
  line: { label: string; mask: string },
  periodActual: number,
  periodBudget: number | null,
  ytdActual: number,
  annualBudget: number | null,
): StatementLine["fullyFundedYtd"] {
  // Capital excluded here too — lumpy, unplannable spend shouldn't carry a
  // budget-vs-actual reassurance/warning either.
  const expenseLike =
    role === "reimbursable-expense" ||
    role === "non-reimbursable-expense" ||
    role === "residential-expense";
  if (!expenseLike) return null;
  // The SAME exemption `budgetExpectedMissing` has, for the same reason one
  // level up: an as-needed line's budget is a provision, so booking it does not
  // mean an obligation has been satisfied — there was no obligation. Legal &
  // Accounting is the worked example: $103 budgeted for July, nothing posted,
  // and $10,460 spent year-to-date against a ~$1,200 annual provision. That is
  // a line running 1,350% over, and it was carrying a green "✓ paid Jun".
  if (isDiscretionaryLine(line)) return null;
  if (annualBudget == null || annualBudget <= EXPECTED_MISSING_MIN) return null;
  if (periodBudget == null || periodBudget <= 0) return null; // no monthly run-rate → no apparent shortfall
  if (Math.abs(periodActual) >= 0.5) return null; // something posted this month → not a $0 month
  if (ytdActual < annualBudget * FULLY_FUNDED_FRACTION) return null; // annual not yet booked
  // Booked SEVERAL TIMES the annual budget is an overrun, not a prepayment.
  if (ytdActual > annualBudget * FULLY_FUNDED_MAX_MULTIPLE) return null;
  return { ytdActual, annualBudget };
}

// A same-year budget expects money on this line, but nothing is posted
// year-to-date → it hasn't hit the GL yet. Flag ONLY expense-like lines (owners
// expect these to appear) and ONLY when NOTHING is posted YTD — a line posted in
// other months but $0 this month is just timing, not a missing figure, so it
// stays clean. Revenue/reimbursement are excluded (a genuine $0 is normal). The
// threshold avoids flagging trivially small budget lines.
const EXPECTED_MISSING_MIN = 250;
function budgetExpectedMissing(
  role: SectionRole,
  line: { label: string; mask: string },
  ytdActual: number,
  ytdBudget: number | null,
  sectionName?: string,
): StatementLine["expectedMissing"] {
  // Capital is intentionally excluded — capital spend is lumpy and hard to plan,
  // so a $0 against a budget isn't a "missing" figure worth flagging.
  const expenseLike =
    role === "reimbursable-expense" ||
    role === "non-reimbursable-expense" ||
    role === "residential-expense" ||
    role === "debt-service";
  if (!expenseLike) return null;
  // Same reasoning as capital, one level down: an AS-NEEDED line's budget is a
  // provision, not a commitment. Nothing about parking lot maintenance is
  // contractual, so a year that needed none is a good year — not a missing
  // charge. Only lines that were going to be spent either way (utilities,
  // contracts, payroll, taxes) can be "not posted".
  if (isDiscretionaryLine(line)) return null;
  // And the other half of the same argument: a budget is a PLAN, not evidence.
  // Only a line carrying a real obligation — taxes, insurance, the management
  // fee — can be "not posted" on the strength of a budget alone. A $0 Electric
  // line in March is timing; the bill has not been keyed yet. Debt does not
  // come through here at all: `markMissingDebt` writes its own finding from
  // the lender's schedule, which IS evidence.
  if (!isKnownObligation({ label: line.label, section: sectionName })) return null;
  if (ytdBudget == null || ytdBudget <= EXPECTED_MISSING_MIN) return null;
  if (Math.abs(ytdActual) >= 0.5) return null; // something posted YTD — not missing
  return { expected: ytdBudget, basis: "budget", scope: "ytd" };
}

// A line booked EVERY MONTH reading $0 is NOT POSTED (`isMonthlyBookedLine`):
// the management fee (LIK bills every building monthly) and the prepaid
// insurance / RET amortization. Asked only where the line is expected — it
// carries a budget, or has posted in other months. A prepaid line expects
// 1/12 of the year (its budget is often a lump in the month it is paid).
function monthlyEntryMissing(
  role: SectionRole,
  line: { label: string },
  periodActual: number,
  ytdActual: number,
  periodBudget: number | null,
  annualBudget: number | null,
): StatementLine["expectedMissing"] {
  if (role !== "reimbursable-expense" && role !== "non-reimbursable-expense" && role !== "residential-expense") return null;
  if (!isMonthlyBookedLine(line.label)) return null;
  if (Math.abs(periodActual) >= 0.5) return null;
  const monthly = isPrepaidMonthlyLine(line.label)
    ? (annualBudget != null && annualBudget >= 0.5 ? Math.round(annualBudget / 12) : 0)
    : (periodBudget != null && periodBudget >= 0.5 ? periodBudget : 0);
  if (!monthly && Math.abs(ytdActual) < 0.5) return null;
  return { expected: monthly, basis: "budget", scope: "period" };
}

function computeSection(
  section: MappingSection,
  gl: GlSummaryRow[],
  claimed: string[][],
  budgetLookup: ComputeInput["budgetLookup"] | undefined,
  allMasks: string[][],
  si: number,
): StatementSection {
  // Each account is claimed by its most-specific line ACROSS THE MAPPING
  // (`claimMapping`), so a catch-all (G&A "8*-*") never re-counts an account
  // with its own line — in this section or another one.
  const masks = allMasks[si];
  const lines = section.lines.map((l, i) =>
    computeLine(l, section.role, gl, claimed[i], masks, budgetLookup, section.name, { masks: allMasks, section: si, line: i })
  );
  return {
    name: section.name,
    role: section.role,
    lines,
    subtotal: sumTotals(lines, favorability(section.role)),
  };
}

/** The statement's ladder — revenues, operating expenses, NOI, capital, debt
 *  service and the two cash-flow lines — from its sections' subtotals. */
export function rollupsOf(sections: StatementSection[]): StatementRollups {
  const subOf = (roles: SectionRole[]) =>
    sections.filter((s) => roles.includes(s.role)).map((s) => s.subtotal);
  const totalRevenues = sumTotals(subOf(["revenue", "reimbursement"]), 1);
  const totalOperatingExpenses = sumTotals(subOf(EXPENSE_ROLES), -1);
  const netOperatingIncome = diffTotals(totalRevenues, totalOperatingExpenses, 1);
  const capital = sumTotals(subOf(["capital"]), -1);
  const cashFlowBeforeDebtService = diffTotals(netOperatingIncome, capital, 1);
  const totalDebtService = sumTotals(subOf(["debt-service"]), -1);
  const cashFlowAfterDebtService = diffTotals(cashFlowBeforeDebtService, totalDebtService, 1);
  return { totalRevenues, totalOperatingExpenses, netOperatingIncome, cashFlowBeforeDebtService, totalDebtService, cashFlowAfterDebtService };
}

/** Add a scheduled amount to a line's month and year-to-date actuals (debt
 *  not yet posted), then re-total its section and the ladder above it. */
export function addAnticipated(statement: PropertyStatement, section: StatementSection, line: StatementLine, amount: number): void {
  const fav = favorability(section.role);
  const t = mkTotals(line.periodActual + amount, line.periodBudget, line.ytdActual + amount, line.ytdBudget, line.annualBudget, fav);
  Object.assign(line, t);
  section.subtotal = sumTotals(section.lines, fav);
  statement.rollups = rollupsOf(statement.sections);
}

export function computeStatement(input: ComputeInput): PropertyStatement {
  const { mapping, gl, budgetLookup } = input;
  const accounts = gl.map((r) => r.account);
  const allMasks = mapping.sections.map((s) => s.lines.map((l) => l.mask));
  const claimed = claimMapping(allMasks, accounts);
  const sections = mapping.sections.map((s, si) =>
    computeSection(s, gl, claimed[si], budgetLookup, allMasks, si)
  );

  const rollups = rollupsOf(sections);

  // Trial-balance tie-out: any GL account not captured by some line's mask.
  const mapped = new Set<string>();
  for (const s of sections) for (const l of s.lines) for (const a of l.accounts) mapped.add(a);
  // A revenue / expense account (4000 up) on NO line is left out of NOI — it
  // is flagged `pl` so the page and the exports lead with it, apart from the
  // balance-sheet accounts that are expected here. An account with activity
  // THIS month that nets to zero for the year is still listed.
  const unmappedAccounts = gl
    .filter((r) => !mapped.has(r.account) && (Math.abs(r.ytdActual) > 0.005 || Math.abs(r.periodActual) > 0.005))
    .map((r) => ({ account: r.account, ytdActual: r.ytdActual, periodActual: r.periodActual, pl: Number(r.account.split("-")[0]) >= 4000 }));

  return {
    propertyCode: mapping.propertyCode,
    propertyName: input.propertyName,
    entityName: mapping.entityName,
    year: input.year,
    period: input.period,
    sections,
    rollups,
    unmappedAccounts,
  };
}

export { isExpenseRole, roleSign, favorability, REVENUE_STORED_AS_CREDIT };
