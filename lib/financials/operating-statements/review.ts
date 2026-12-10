// Operating Statements — cross-property "flags to investigate" review.
//
// Sweeps every mapped property and, for EACH uploaded month of the year,
// collects the statement lines that trip a "?" trend flag (amount jump vs
// recent months, or vs the same month last year) — excluding the ones staff
// have dismissed. The result is organized property → line → month, so a line's
// flagged months across the year sit together rather than in one flat list.

import { scheduledAmortization } from "@/lib/financials/prepaids/scheduled";
import { ownGlFor, combineFundGls } from "./fundCombine";
import { applyPrepaidCheck, missingBills } from "./prepaidCheck";
import { billsFor } from "./billCalendarLoad";
import type { PrepaidFinding } from "./types";
import "server-only";
import { monthlyStatements, getMapping } from "./mappingStore";
import { listFullGls, getDismissedFlags, getNotesBundle, dropStaleAiNotes } from "./statementStore";
import { assembleGls, reconcileGlFiles } from "./glAssemble";
import { summaryForPeriod } from "./glParser";
import { computeStatement } from "./compute";
import { resolvePropertyBudget, makeBudgetLookup } from "./budgetCrosswalk";
import { lineMonthly, lineOwnedAccounts } from "./lineSeries";
import { trendFlags } from "./trends";
import { seasonalTrendFlags, meetsFlagFloor, FLAG_MIN_DOLLARS, negativeFeeReason, isManagementFeeLine } from "./flagRules";
import { checkBasisForLine } from "./rentCheck";
import { loadRentCheckShared, loadRentCheckContext, runRentCheck, billingFlagReason } from "./rentCheckRun";
import { markMissingDebt, mortgagePaymentsFor } from "./debtFlag";
import { mortgageSplitsFor, type PaymentSplit } from "@/lib/financials/cash-sheet/mortgage";
import { expectedPostedThroughFor } from "./outstanding";
import { PROPERTY_DEFS } from "@/lib/properties/data";
import { saveReviewSweep } from "./flagStore";
import { loadCodingFindings } from "./codingChecksLoad";
import type { CodingFindingKind } from "./codingChecks";
import { FUND_BUILDINGS } from "@/lib/financials/cash-analysis/funds";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * How many tenants the checklist names before "and N more".
 *
 * Higher than the statement's "?" hover (four), because these two consumers
 * are a page and a SPREADSHEET CELL — someone works this list with the file
 * open, and a name they have to go and look up is a trip they should not have
 * to make. Twelve covers every real case seen so far without turning one row
 * into a paragraph.
 */
const BILLING_NAMES_ON_CHECKLIST = 12;

/** One month where a line tripped a flag. */
export type ReviewMonth = {
  period: number;
  monthLabel: string;
  flags: string[];
  /**
   * A tenant not billed what their lease says, named.
   *
   * Held APART from `flags` because it must never be displaced by an
   * auto-explain note the way a trend reason is: a trend flag is a heuristic
   * saying "this looks odd, and here is a written opinion about it", while
   * this is evidence — these specific tenants were charged the wrong amount.
   * The checklist shows both.
   */
  billing?: string;
  actual: number;
  budget: number | null;
  variance: number | null;
  note: string | null;
  /** Who wrote the note: "ai" (auto-explain) or "user" (a person wrote or
   *  edited it). Null when there is no note. */
  noteSource?: "ai" | "user" | null;
  /** KNOWN ERROR ("fix") or LOOKS OFF ("look") — `flagTier.ts`. A tenant
   *  billed off the rent roll, or a note that concluded a correction is
   *  needed, is a fix; a trend or a revenue line short of budget is a look. */
  tier?: "fix" | "look";
  /** Auto-explain concluded a correction is needed (recode, capitalize,
   *  duplicate, missing bill). */
  verdict?: "fix";
  /** A management fee month below zero. */
  negative?: string;
  /** Read off the GL detail (codingChecks.ts): a vendor on a different line
   *  than it always bills, a recurring budget with nothing posted all year,
   *  a repair invoice that may be capital. */
  checks?: { kind: CodingFindingKind; tier: "fix" | "look"; reason: string; amount: number; sig?: string }[];
};

/** A statement line and every month of the year it was flagged. */
export type ReviewLine = {
  lineKey: string;
  section: string;
  line: string;
  /** The GL accounts this line reads that carry activity — where to look. */
  accounts?: string[];
  months: ReviewMonth[];
};

/** A data-completeness issue on the latest month: a line we have evidence
 *  should carry a figure but that reads ~$0 (unposted), so a statement isn't
 *  actually complete. Higher priority than a trend "?" — it's likely an error /
 *  missing posting, not just a swing. */
export type ReviewIssue = {
  type: "not-posted" | "missing-debt";
  lineKey: string;
  section: string;
  line: string;
  period: number;
  monthLabel: string;
  /** Roughly how much is expected (budgeted YTD, or scheduled debt). */
  expected: number;
  /** A monthly obligation (the management fee) with nothing posted THIS month. */
  monthly?: boolean;
  /** What the prepaid account (1910 / 1920) says — prepaidCheck.ts. */
  prepaid?: PrepaidFinding;
};

/** A property with its flagged lines (each carrying its flagged months). */
export type ReviewProperty = {
  key: string;
  propertyCode: string;
  propertyName: string;
  hasData: boolean;
  /** Latest uploaded month (1-12) and how many months are on file. */
  latestPeriod: number;
  latestMonthLabel: string;
  monthsCovered: number;
  lines: ReviewLine[];
  /** Total flagged (line, month) instances after dismissals. */
  flaggedMonthCount: number;
  /** Latest-month not-posted / missing-debt issues (data completeness). */
  issues: ReviewIssue[];
  /** GL self-reconciliation: does the file's own reported ending balances tie to
   *  its transactions? `mismatches > 0` means the import may be corrupt/partial. */
  tieOut: { checked: number; mismatches: number } | null;
  /** Coverage vs the expected posted-through month (current year only). Behind
   *  = the statement is stale (imported through an earlier month than expected). */
  coverage: { through: number; expected: number; behind: boolean } | null;
};

export type ReviewResult = {
  year: number;
  generatedAt: string;
  properties: ReviewProperty[];
  /** Portfolio rollups for the header / dashboard badge. */
  totals: { flaggedMonthCount: number; issueCount: number; propertiesWithIssues: number; tieOutIssues: number; coverageGaps: number };
};

function propertyName(key: string, fallback: string): string {
  return PROPERTY_DEFS.find((p) => p.id === key)?.name ?? fallback;
}

/** Collect every active "?" flagged line, per month, across all properties. */
export async function reviewFlaggedLines(year: number): Promise<ReviewResult> {
  const step = await reviewStep(year);
  return step.result!;
}

/**
 * ONE STEP of a sweep (12/10/26: the full sweep ran past Vercel's 300-second
 * limit four times in a week, and a sweep that times out is never saved — so
 * the page kept showing the old list). `done` carries the properties an
 * earlier step already reviewed; `deadlineAt` stops STARTING new properties
 * (one under way finishes). While any are left the step returns them as
 * `remaining` and saves nothing; the step that finishes assembles and keeps
 * the sweep exactly as a one-shot run did.
 */
export async function reviewStep(year: number, opts: { done?: Record<string, ReviewProperty | null>; deadlineAt?: number } = {}): Promise<{
  result: ReviewResult | null; done: Record<string, ReviewProperty | null>; remaining: number; total: number;
}> {
  const [mappings, fulls] = await Promise.all([monthlyStatements(), listFullGls()]);
  const properties: ReviewProperty[] = [];
  // The rent roll and the tenant directory are the same for every property, so
  // they are read ONCE for the whole sweep rather than thirteen times.
  // Null (no rent roll imported) simply means the billing check does not run.
  const rentCheckShared = await loadRentCheckShared().catch(() => null);
  // The Debt Tracker's schedule for a month, read once for the whole sweep.
  const debtCache = new Map<number, Promise<Record<string, number>>>();
  const debtFor = (M: number) => {
    if (!debtCache.has(M)) debtCache.set(M, mortgagePaymentsFor(year, M).catch(() => ({})));
    return debtCache.get(M)!;
  };
  const splitCache = new Map<number, Promise<Record<string, PaymentSplit>>>();
  const splitsFor = (M: number) => {
    if (!splitCache.has(M)) splitCache.set(M, mortgageSplitsFor(year, M).catch(() => ({})));
    return splitCache.get(M)!;
  };

  // Each property is reviewed on its own (the shared caches above are maps of
  // promises, safe to share), FOUR AT A TIME: one after another the sweep ran
  // past the 300-second limit once the GL-detail checks had to be recomputed,
  // and a sweep that times out is never saved (12/8/26).
  const reviewOne = async (m: (typeof mappings)[number]): Promise<ReviewProperty | null> => {
    const name = propertyName(m.key, m.entityName);
    // A fund shell is reviewed on its OWN figures — a roll-up upload would
    // repeat every building's items under the fund.
    const stored = ownGlFor(m.key, (k) => assembleGls(fulls.filter((g) => g.key === k && g.year === year)));
    if (!stored) {
      return { key: m.key, propertyCode: m.propertyCode, propertyName: name, hasData: false, latestPeriod: 0, latestMonthLabel: "—", monthsCovered: 0, lines: [], flaggedMonthCount: 0, issues: [], tieOut: null, coverage: null };
    }
    const storedPY = ownGlFor(m.key, (k) => assembleGls(fulls.filter((g) => g.key === k && g.year === year - 1)));
    // Through the last month that is DUE (the 20th rule), never past it: a YTD
    // file run in early December reaches a half-posted November, and every
    // bill not entered yet read as a "!" on Randy's list (12/3/26).
    const dueM = expectedPostedThroughFor(m.propertyCode || m.key);
    const max = year > dueM.year ? 0 : year < dueM.year ? stored.maxPeriodInFile : Math.min(stored.maxPeriodInFile, dueM.period);
    if (max < 1) {
      return { key: m.key, propertyCode: m.propertyCode, propertyName: name, hasData: false, latestPeriod: 0, latestMonthLabel: "—", monthsCovered: 0, lines: [], flaggedMonthCount: 0, issues: [], tieOut: null, coverage: null };
    }
    const mapping = await getMapping(m.key);
    if (!mapping) return null;
    const budget = await resolvePropertyBudget(m.propertyCode, year);

    // Enumerate the statement's lines (section ladder + masks) from the latest
    // month; masks don't change month to month.
    // Only line up a same-year budget (matching the statement page), so the
    // not-posted / paid-YTD signals key off the right plan.
    const sameYearBudget = budget && !budget.fallback ? budget : null;
    const statementMax = computeStatement({
      mapping, propertyName: name, year, period: max,
      gl: summaryForPeriod(stored.monthly, max),
      budgetLookup: sameYearBudget ? makeBudgetLookup(sameYearBudget, max) : undefined,
    });
    // Month statements, built once each and shared by every pass below.
    //
    // The every-month passes start at the FIRST MONTH THE GL COVERS. Months
    // before it are zeros the assembler filled in, not months where nothing
    // posted — an August-only upload would otherwise report "debt not posted"
    // and "billed $0" for January through July.
    const firstMonth = Math.min(max, Math.max(1, stored.coverageStartMonth ?? 1));
    const stmtByMonth = new Map<number, ReturnType<typeof computeStatement>>([[max, statementMax]]);
    const monthStatement = (P: number) => {
      let st = stmtByMonth.get(P);
      if (!st) {
        st = computeStatement({
          mapping, propertyName: name, year, period: P,
          gl: summaryForPeriod(stored.monthly, P),
          // The SAME-year budget, as the statement page and statementMax use —
          // a prior-year fallback plan is hidden there, so measuring a month's
          // variance against it here would make the two disagree.
          budgetLookup: sameYearBudget ? makeBudgetLookup(sameYearBudget, P) : undefined,
        });
        stmtByMonth.set(P, st);
      }
      return st;
    };

    // NOT-POSTED KNOWN OBLIGATIONS — taxes, insurance, the management fee and
    // debt, the four things billed whether or not anyone acts.
    //
    // The budget-based three are judged YEAR TO DATE ("nothing posted all year
    // against the YTD budget"), so the latest month is the whole answer and
    // asking every month would list the same finding eight times. DEBT is
    // per-month by nature — the lender schedules each payment — so every month
    // is asked: a June mortgage never posted used to vanish the moment July's
    // did, because only the latest month was checked.
    //
    // A DISMISSED ITEM IS DONE, whatever kind it is. Missing postings used to
    // ignore dismissals, so the list could never reach zero: a line someone had
    // checked and ruled out ("no insurance bill this month, it's annual") sat
    // on it for good. The page is meant to be chipped down to nothing.
    const issues: ReviewIssue[] = [];
    // A FUND'S DEBT IS JUDGED ON ITS CONSOLIDATED LEDGER — what the statement
    // and Reprojections show. The shell's OWN figures subtract the buildings in
    // a roll-up month, which can zero the fund's mortgage lines and read
    // "debt not posted" for a month whose interest is plainly there
    // (PNIPLX May 2026, 12/9/26).
    const fundMembers = FUND_BUILDINGS[m.key] ?? FUND_BUILDINGS[m.key.toUpperCase()];
    const consolidated = fundMembers
      ? combineFundGls(
          assembleGls(fulls.filter((g) => g.key === m.key && g.year === year)),
          fundMembers.map((k) => assembleGls(fulls.filter((g) => g.key === k && g.year === year))).filter((x): x is NonNullable<typeof x> => !!x),
        )
      : null;
    const debtStatement = (P: number) => {
      if (!consolidated) return null;
      const st = computeStatement({ mapping, propertyName: name, year, period: P, gl: summaryForPeriod(consolidated.monthly, P) });
      return st;
    };
    // Every month is asked: debt is scheduled monthly, and so is the management
    // fee (a $0 month is a missing entry).
    const schedule = await scheduledAmortization(m.key, year).catch(() => null);
    for (let M = firstMonth; M <= max; M++) {
      const st = monthStatement(M);
      const dst = debtStatement(M);
      if (dst) {
        await markMissingDebt(dst, m.key, m.propertyCode, year, M, await debtFor(M), undefined, await splitsFor(M));
        // Carry the consolidated verdict onto the shell's statement (the
        // shell's own debt lines are never judged).
        const found = new Map<string, (typeof dst.sections)[number]["lines"][number]["expectedMissing"]>();
        for (const sec of dst.sections) {
          if (sec.role !== "debt-service") continue;
          for (const l of sec.lines) if (l.expectedMissing?.basis === "debt") found.set(`${sec.name}::${l.label}`, l.expectedMissing);
        }
        for (const sec of st.sections) for (const l of sec.lines) {
          const f = found.get(`${sec.name}::${l.label}`);
          if (f) l.expectedMissing = f;
        }
      } else {
        await markMissingDebt(st, m.key, m.propertyCode, year, M, await debtFor(M), undefined, await splitsFor(M));
      }
      // Insurance / RET: the prepaid decides (amortized elsewhere / not
      // amortized / in credit) before a $0 month is called not posted.
      const prepaid = applyPrepaidCheck(st, stored, M, schedule);
      // The bill calendar: a tax bill or premium due and never paid leaves
      // nothing in the prepaid to read — asked once, at the latest month.
      if (M === max && !FUND_BUILDINGS[m.key]) {
        const dismissedMax = new Set(await getDismissedFlags(m.key, year, M).catch(() => [] as string[]));
        for (const b of missingBills(st, stored, M, billsFor(m.key, m.propertyCode, year), firstMonth)) {
          if (dismissedMax.has(b.lineKey)) continue;
          issues.push({
            type: "not-posted", lineKey: b.lineKey, section: b.section, line: b.line,
            period: b.dueMonth, monthLabel: MONTHS[b.dueMonth - 1], expected: b.finding.amount, monthly: true, prepaid: b.finding,
          });
        }
      }
      const dismissedM = new Set(await getDismissedFlags(m.key, year, M).catch(() => [] as string[]));
      for (const sec of st.sections) {
        for (const l of sec.lines) {
          const pf = prepaid[`${sec.name}::${l.label}`];
          if (pf && pf.kind !== "not-amortized" && !dismissedM.has(`${sec.name}::${l.label}`)) {
            // A credit balance is the year's state — asked at the latest month only.
            if (pf.kind === "elsewhere" || M === max) {
              issues.push({
                type: "not-posted", lineKey: `${sec.name}::${l.label}`, section: sec.name, line: l.label,
                period: M, monthLabel: MONTHS[M - 1], expected: pf.amount, monthly: true, prepaid: pf,
              });
            }
          }
          const em = l.expectedMissing;
          if (!em) continue;
          // Earlier months: the monthly kinds only (debt, the management fee) —
          // the YTD budget kind is asked at the latest month.
          if (M < max && em.scope !== "period") continue;
          if (dismissedM.has(`${sec.name}::${l.label}`)) continue;
          issues.push({
            type: em.basis === "debt" ? "missing-debt" : "not-posted",
            lineKey: `${sec.name}::${l.label}`, section: sec.name, line: l.label,
            period: M, monthLabel: MONTHS[M - 1], expected: em.expected,
            ...(em.basis === "budget" && em.scope === "period" ? { monthly: true } : {}),
            ...(pf?.kind === "not-amortized" ? { prepaid: pf } : {}),
          });
        }
      }
    }
    issues.sort((a, b) => b.period - a.period || b.expected - a.expected);

    // GL tie-out: does each uploaded FILE reconcile with itself? Per file, not
    // on the stitched composite, which false-alarms (see reconcileGlFiles).
    const recon = reconcileGlFiles(fulls.filter((g) => g.key === m.key && g.year === year));
    const tieOut = recon.checked > 0 ? { checked: recon.checked, mismatches: recon.mismatches.length } : null;
    // Coverage vs expected posted-through — only meaningful for the current year.
    const exp = expectedPostedThroughFor(m.propertyCode || m.key);
    const through = stored.coverageEnd ?? max;
    const coverage = year === exp.year ? { through, expected: exp.period, behind: through < exp.period } : null;

    // Pass 1 (in-memory): which (line, month) trip a flag. The monthly series is
    // computed once per line; a flag at month M evaluates the series 1..M.
    type Hit = { period: number; flags: string[] };
    const hitsByLine = new Map<string, { section: string; line: string; hits: Hit[]; history: number[] }>();
    const flaggedPeriods = new Set<number>();
    for (const sec of statementMax.sections) {
      const sign = sec.role === "revenue" || sec.role === "reimbursement" ? -1 : 1;
      for (const l of sec.lines) {
        const lineKey = `${sec.name}::${l.label}`;
        const amounts = lineMonthly(stored.monthly, l.mask, sign, max, lineOwnedAccounts(mapping, stored.monthly, sec.name, l.label));
        const pyAmounts = storedPY ? lineMonthly(storedPY.monthly, l.mask, sign, 12, lineOwnedAccounts(mapping, storedPY.monthly, sec.name, l.label)) : [];
        const hits: Hit[] = [];
        for (let M = firstMonth; M <= max; M++) {
          const series = amounts.slice(0, M);
          const pySame = pyAmounts.length >= M ? pyAmounts[M - 1] : null;
          const base = trendFlags(series, [], series[M - 1] ?? null, pySame);
          // Same seasonal / lumpy adjustment as the per-property page + export.
          const f = seasonalTrendFlags(sec.role, l, M, series[M - 1] ?? 0, base, null, series, pySame);
          if (f.length) { hits.push({ period: M, flags: f }); flaggedPeriods.add(M); }
        }
        if (hits.length) hitsByLine.set(lineKey, { section: sec.name, line: l.label, hits, history: amounts });
      }
    }

    // BILLING PASS — a tenant not charged what their lease says.
    //
    // It runs over EVERY month, not only the ones pass 1 flagged, and that is
    // the point: a billing mismatch is invisible to a trend check by
    // construction. The GL agrees with last month and with last year because
    // the same wrong amount posts every month — which is precisely how a lease
    // that was never keyed survives a year of statements.
    //
    // Only lines with a rent-roll column to check against (base rent, CAM, RE
    // tax, other) — four per property at most — and the same `runRentCheck`
    // the statement and the drill-down table call, so all three agree.
    const billingByLineMonth = new Map<string, string>();
    const billedLines = statementMax.sections.flatMap((sec) =>
      // Only what tenants are BILLED — revenue and reimbursement lines. The
      // expense side carries the same names ("Real Estate Taxes" under
      // Reimbursable Expenses) and has no tenant charges, so checked against
      // the rent roll every suite read "not billed" (Spectrum Control 4080-401,
      // billed $2,330 a month in Skyline, 12/2026).
      (sec.role === "revenue" || sec.role === "reimbursement" ? sec.lines : []).map((l) => ({ sec, l, basis: checkBasisForLine(l.label, l.mask, m.key) }))
    ).filter((x) => !!x.basis);
    if (rentCheckShared && billedLines.length) {
      try {
        const ctx = await loadRentCheckContext(m.key, year, null, rentCheckShared);
        if (ctx) {
          for (const { sec, l, basis } of billedLines) {
            const sign = sec.role === "revenue" || sec.role === "reimbursement" ? -1 : 1;
            for (let M = firstMonth; M <= max; M++) {
              const res = runRentCheck(ctx, { property: m.propertyCode, year, period: M, scope: "month", mask: l.mask, sign, basis: basis!, judge: true });
              const reason = billingFlagReason(res, basis!, FLAG_MIN_DOLLARS, BILLING_NAMES_ON_CHECKLIST);
              if (!reason) continue;
              billingByLineMonth.set(`${sec.name}::${l.label}|${M}`, reason);
              flaggedPeriods.add(M);
              const lineKey = `${sec.name}::${l.label}`;
              if (!hitsByLine.has(lineKey)) {
                hitsByLine.set(lineKey, { section: sec.name, line: l.label, hits: [], history: lineMonthly(stored.monthly, l.mask, sign, max, lineOwnedAccounts(mapping, stored.monthly, sec.name, l.label)) });
              }
            }
          }
        }
      } catch { /* the check is an extra; it must never fail the review */ }
    }

    // NEGATIVE FEE PASS — a management fee month below zero, read off the GL's
    // own monthly nets (no budget needed), every month.
    const negativeByLineMonth = new Map<string, string>();
    for (const sec of statementMax.sections) {
      for (const l of sec.lines) {
        if (!isManagementFeeLine(l.label)) continue;
        const lineKey = `${sec.name}::${l.label}`;
        const monthly = lineMonthly(stored.monthly, l.mask, 1, max, lineOwnedAccounts(mapping, stored.monthly, sec.name, l.label));
        for (let M = firstMonth; M <= max; M++) {
          const reason = negativeFeeReason(sec.role, l, monthly[M - 1] ?? 0);
          if (!reason) continue;
          negativeByLineMonth.set(`${lineKey}|${M}`, reason);
          flaggedPeriods.add(M);
          if (!hitsByLine.has(lineKey)) hitsByLine.set(lineKey, { section: sec.name, line: l.label, hits: [], history: monthly });
        }
      }
    }

    // CODING PASS — the GL detail read for miscoding (a vendor's usual charge on
    // another line), a recurring budget with nothing posted all year, and a
    // repair invoice that may be capital. Every month; a fund shell's members
    // are reviewed as themselves, so the shell is skipped.
    const codingByLineMonth = new Map<string, { kind: CodingFindingKind; tier: "fix" | "look"; reason: string; amount: number; sig?: string }[]>();
    if (!FUND_BUILDINGS[m.key]) {
      const findings = await loadCodingFindings({ key: m.key, year, period: max, mapping, stored, storedPY, budget: sameYearBudget });
      for (const f of findings) {
        const k = `${f.lineKey}|${f.month}`;
        const c = codingByLineMonth.get(k) ?? [];
        if (!c.some((x) => x.reason === f.reason)) c.push({ kind: f.kind, tier: f.tier, reason: f.reason, amount: f.amount, sig: f.sig });
        codingByLineMonth.set(k, c);
        flaggedPeriods.add(f.month);
        if (!hitsByLine.has(f.lineKey)) {
          const [section, line] = f.lineKey.split("::");
          hitsByLine.set(f.lineKey, { section, line, hits: [], history: [] });
        }
      }
    }

    // Pass 2: only for months that actually have flags, pull that month's
    // statement (for per-month actual/budget/variance) + notes + dismissals.
    type PeriodData = {
      amounts: Map<string, { actual: number; budget: number | null; variance: number | null }>;
      notes: Record<string, string>;
      sources: Record<string, string>;
      verdicts: Record<string, string>;
      dismissed: Set<string>;
    };
    const perPeriod = new Map<number, PeriodData>();
    await Promise.all([...flaggedPeriods].map(async (P) => {
      const stmtP = monthStatement(P);
      const amounts = new Map<string, { actual: number; budget: number | null; variance: number | null }>();
      for (const sec of stmtP.sections) {
        for (const l of sec.lines) {
          amounts.set(`${sec.name}::${l.label}`, { actual: l.periodActual, budget: l.periodBudget, variance: l.periodVariance });
        }
      }
      const [bundle, dismissedArr] = await Promise.all([
        getNotesBundle(m.key, year, P),
        getDismissedFlags(m.key, year, P),
      ]);
      // An AI note written on a figure the line no longer carries is not shown.
      dropStaleAiNotes(bundle, (lk) => amounts.get(lk)?.actual);
      const { notes, sources, verdicts } = bundle;
      perPeriod.set(P, { amounts, notes, sources, verdicts: verdicts ?? {}, dismissed: new Set(dismissedArr) });
    }));

    // Assemble, dropping dismissed (line, month) instances.
    const lines: ReviewLine[] = [];
    let flaggedMonthCount = 0;
    for (const [lineKey, { section, line, hits, history }] of hitsByLine) {
      const months: ReviewMonth[] = [];
      // Every month with something to say about this line: a trend hit, a
      // billing mismatch, or both on the same month.
      const periods = [...new Set([
        ...hits.map((h) => h.period),
        ...[...billingByLineMonth.keys()].filter((k) => k.startsWith(`${lineKey}|`)).map((k) => Number(k.split("|")[1])),
        ...[...negativeByLineMonth.keys()].filter((k) => k.startsWith(`${lineKey}|`)).map((k) => Number(k.split("|")[1])),
        ...[...codingByLineMonth.keys()].filter((k) => k.startsWith(`${lineKey}|`)).map((k) => Number(k.split("|")[1])),
      ])].sort((a, b) => a - b);
      for (const period of periods) {
        const pp = perPeriod.get(period);
        if (!pp || pp.dismissed.has(lineKey)) continue;
        const a = pp.amounts.get(lineKey);
        const billing = billingByLineMonth.get(`${lineKey}|${period}`);
        const trend = hits.find((h) => h.period === period)?.flags ?? [];
        // The trend floor gates the TREND flags only. A billing mismatch is
        // evidence and carries its own floor (the untied dollars), so it must
        // not be filtered on this line's budget variance — the line can sit
        // exactly on budget and still have a tenant nobody charged, which is
        // the case that floor exists to ignore.
        //
        // Same floor as the statement page, applied HERE rather than in pass 1
        // because pass 1 deliberately never computes a month's budget — that is
        // what makes scanning every month of every property affordable.
        const keepTrend = trend.length > 0 && meetsFlagFloor(a?.variance ?? null, { label: line }, history);
        const negative = negativeByLineMonth.get(`${lineKey}|${period}`);
        const coding = codingByLineMonth.get(`${lineKey}|${period}`);
        const flags = [...(billing ? [billing] : []), ...(coding ?? []).map((c) => c.reason), ...(negative ? [negative] : []), ...(keepTrend ? trend : [])];
        if (!flags.length) continue;
        const verdict = pp.notes[lineKey] && pp.verdicts[lineKey] === "fix" ? "fix" as const : undefined;
        months.push({
          period, monthLabel: MONTHS[period - 1], flags, ...(billing ? { billing } : {}),
          ...(negative ? { negative } : {}),
          ...(coding?.length ? { checks: coding } : {}),
          tier: billing || verdict || coding?.some((c) => c.tier === "fix") ? "fix" : "look", ...(verdict ? { verdict } : {}),
          actual: a?.actual ?? 0, budget: a?.budget ?? null, variance: a?.variance ?? null,
          note: pp.notes[lineKey] ?? null,
          noteSource: pp.notes[lineKey] ? (pp.sources[lineKey] === "user" ? "user" : "ai") : null,
        });
      }
      if (months.length) {
        months.sort((a, b) => a.period - b.period);
        const accounts = [...lineOwnedAccounts(mapping, stored.monthly, section, line)]
          .filter((a) => (stored.monthly[a] ?? []).some((v) => Math.abs(v) >= 0.5)).sort();
        lines.push({ lineKey, section, line, accounts, months });
        flaggedMonthCount += months.length;
      }
    }
    // Most-flagged lines first, then alphabetical.
    lines.sort((a, b) => b.months.length - a.months.length || a.line.localeCompare(b.line));

    return {
      key: m.key, propertyCode: m.propertyCode, propertyName: name, hasData: true,
      latestPeriod: max, latestMonthLabel: MONTHS[max - 1], monthsCovered: max,
      lines, flaggedMonthCount, issues, tieOut, coverage,
    };
  };
  const done: Record<string, ReviewProperty | null> = { ...(opts.done ?? {}) };
  const todo = mappings.filter((m) => !(m.key in done));
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(4, todo.length) }, async () => {
    while (next < todo.length && !(opts.deadlineAt && Date.now() > opts.deadlineAt)) {
      const m = todo[next++];
      done[m.key] = await reviewOne(m);
    }
  }));
  const remaining = mappings.filter((m) => !(m.key in done)).length;
  if (remaining > 0) return { result: null, done, remaining, total: mappings.length };
  for (const m of mappings) { const r = done[m.key]; if (r) properties.push(r); }

  const totals = {
    flaggedMonthCount: properties.reduce((s, p) => s + p.flaggedMonthCount, 0),
    issueCount: properties.reduce((s, p) => s + p.issues.length, 0),
    propertiesWithIssues: properties.filter((p) => p.issues.length > 0).length,
    tieOutIssues: properties.filter((p) => (p.tieOut?.mismatches ?? 0) > 0).length,
    coverageGaps: properties.filter((p) => p.coverage?.behind).length,
  };
  const result: ReviewResult = { year, generatedAt: new Date().toISOString(), properties, totals };
  // Kept, so a dashboard card can read the last sweep without running one.
  await saveReviewSweep(result).catch(() => {});
  return { result, done, remaining: 0, total: mappings.length };
}
