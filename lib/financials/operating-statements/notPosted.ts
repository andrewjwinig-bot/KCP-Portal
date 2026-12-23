import "server-only";
import { expectedPostedThroughFor } from "./postingSchedule";
import { ownGlFor, combineFundGls } from "./fundCombine";
import { applyPrepaidCheck } from "./prepaidCheck";
import { scheduledAmortization } from "@/lib/financials/prepaids/scheduled";
import { FUND_BUILDINGS } from "@/lib/financials/cash-analysis/funds";
import { monthlyStatements, getMapping } from "./mappingStore";
import { listFullGls } from "./statementStore";
import { assembleGls } from "./glAssemble";
import { summaryForPeriod } from "./glParser";
import { computeStatement } from "./compute";
import { resolvePropertyBudget, makeBudgetLookup } from "./budgetCrosswalk";
import { markMissingDebt } from "./debtFlag";
import { isKnownObligation } from "./flagRules";
import { PROPERTY_DEFS } from "@/lib/properties/data";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export type NotPostedItem = {
  key: string;
  propertyCode: string;
  propertyName: string;
  section: string;
  line: string;
  type: "not-posted" | "missing-debt";
  expected: number;
  period: number;
  monthLabel: string;
};

export type NotPostedSummary = {
  year: number;
  asOf: string;
  items: NotPostedItem[];
  propertiesWithIssues: number;
};

function propertyName(key: string, fallback: string): string {
  return PROPERTY_DEFS.find((p) => p.id === key)?.name ?? fallback;
}

/**
 * Which "not posted" lines warrant an alert email.
 *
 * This was once its own rule — the scan surfaced every budgeted line and this
 * regex narrowed the EMAIL to management fees, insurance, taxes and debt. The
 * rule was right and the scope was wrong: the dashboard card, the ⚠ on the
 * statement and the review checklist all kept showing every budgeted line, so
 * the same signal meant two different things depending on where you read it.
 *
 * `isKnownObligation` now applies at the point the finding is MADE
 * (`budgetExpectedMissing`), so a not-posted item is already one of these by
 * the time it reaches here. This stays as the email's own guarantee — it costs
 * nothing and a filter the alert relies on should not be implicit.
 */
export function isSignificantNotPosted(item: Pick<NotPostedItem, "type" | "line" | "section">): boolean {
  if (item.type === "missing-debt") return true; // the lender's schedule is evidence
  return isKnownObligation({ label: item.line, section: item.section });
}

/** Narrow a not-posted list to the alert-worthy (significant) lines. */
export function significantNotPosted(items: NotPostedItem[]): NotPostedItem[] {
  return items.filter(isSignificantNotPosted);
}

/**
 * The lightweight "what isn't posted yet" scan across every property's LATEST
 * imported month — a budgeted line reading $0 all year, or debt the Debt Tracker
 * schedules but that isn't posted. Cheaper than the full Review sweep (one
 * compute per property, no per-month trend pass), so it's safe to run on the
 * dashboard, in the weekly email, and right after an import. `key` limits the
 * scan to one property (used by the on-import summary).
 */
export async function collectNotPosted(year: number, key?: string): Promise<NotPostedSummary> {
  const [mappings, fulls] = await Promise.all([monthlyStatements(), listFullGls()]);
  const targets = key ? mappings.filter((m) => m.key === key) : mappings;
  const items: NotPostedItem[] = [];
  const propsWith = new Set<string>();

  for (const m of targets) {
    const stored = ownGlFor(m.key, (k) => assembleGls(fulls.filter((g) => g.key === k && g.year === year)));
    if (!stored) continue;
    const mapping = await getMapping(m.key);
    if (!mapping) continue;
    // Judged at the last month that is DUE (the 20th rule; quarterly land at
    // its quarter end), never the file's last month: a YTD file run in early
    // December reaches a half-posted November — or a 12/31 accrual's December —
    // and Marie was emailed both as "not posted" (12/3/26).
    const due = expectedPostedThroughFor(m.propertyCode || m.key);
    const max = year > due.year ? 0 : year < due.year ? stored.maxPeriodInFile : Math.min(stored.maxPeriodInFile, due.period);
    if (max < 1) continue;
    const name = propertyName(m.key, m.entityName);
    const budget = await resolvePropertyBudget(m.propertyCode, year);
    const sameYearBudget = budget && !budget.fallback ? budget : null;
    const statement = computeStatement({
      mapping, propertyName: name, year, period: max,
      gl: summaryForPeriod(stored.monthly, max),
      budgetLookup: sameYearBudget ? makeBudgetLookup(sameYearBudget, max) : undefined,
    });
    // A fund's debt is judged on its CONSOLIDATED ledger, as the statement and
    // Reprojections show it (the shell's own figures can zero its mortgage
    // lines in a roll-up month).
    const members = FUND_BUILDINGS[m.key] ?? FUND_BUILDINGS[m.key.toUpperCase()];
    const combined = members
      ? combineFundGls(
          assembleGls(fulls.filter((g) => g.key === m.key && g.year === year)),
          members.map((k) => assembleGls(fulls.filter((g) => g.key === k && g.year === year))).filter((x): x is NonNullable<typeof x> => !!x),
        )
      : null;
    if (combined) {
      const dst = computeStatement({ mapping, propertyName: name, year, period: max, gl: summaryForPeriod(combined.monthly, max) });
      await markMissingDebt(dst, m.key, m.propertyCode, year, max);
      const found = new Map<string, (typeof dst.sections)[number]["lines"][number]["expectedMissing"]>();
      for (const sec of dst.sections) if (sec.role === "debt-service") for (const l of sec.lines) if (l.expectedMissing?.basis === "debt") found.set(`${sec.name}::${l.label}`, l.expectedMissing);
      for (const sec of statement.sections) for (const l of sec.lines) { const f = found.get(`${sec.name}::${l.label}`); if (f) l.expectedMissing = f; }
    } else {
      await markMissingDebt(statement, m.key, m.propertyCode, year, max);
    }
    // A $0 insurance / RET month whose prepaid WAS amortized is not "not posted".
    applyPrepaidCheck(statement, stored, max, await scheduledAmortization(m.key, year).catch(() => null));
    for (const sec of statement.sections) {
      for (const l of sec.lines) {
        if (!l.expectedMissing) continue;
        items.push({
          key: m.key, propertyCode: m.propertyCode, propertyName: name,
          section: sec.name, line: l.label,
          type: l.expectedMissing.basis === "debt" ? "missing-debt" : "not-posted",
          expected: l.expectedMissing.expected, period: max, monthLabel: MONTHS[max - 1],
        });
        propsWith.add(m.key);
      }
    }
  }

  items.sort((a, b) => b.expected - a.expected);
  return { year, asOf: new Date().toISOString(), items, propertiesWithIssues: propsWith.size };
}
