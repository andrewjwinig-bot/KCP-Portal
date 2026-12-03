// KNOWN ERRORS vs THINGS THAT LOOK OFF — one list, two tiers (owner, 11/2026:
// "separate known errors vs like looks off from prior months/years …
// prioritize the known errors that have to be fixed vs the potential errors
// that need investigating. its not uncommon for things to be off from the
// budget"; "a list for randy to fix every identified error").
//
// TO FIX — there is EVIDENCE something is wrong, and it must be corrected:
//   not-posted    a known obligation (taxes, insurance, the management fee)
//                 with nothing posted year to date
//   missing-debt  a payment the lender scheduled, not posted that month
//   billing       tenants charged something other than the rent roll says
//   gl-tie        the GL file does not tie to its own ending balances
//   verdict       auto-explain read the charges and concluded a correction is
//                 needed (recode, capitalize, duplicate, missing bill)
//   coding        a vendor's usual charge posted to another line while the
//                 line it always bills is empty (codingChecks.ts)
// TO LOOK AT — looks off, may well be fine:
//   trend         moved against its own recent months / the same month last year
//   negative      a management fee month below zero (may be a correction)
//   coding        a vendor's usual charge on another line; a line budgeted
//                 every month with nothing posted all year
//   capital       a repair invoice big enough that it may be capital
// Off budget with nothing else odd is NOT flagged at all — budgets miss.
//
// Every item says WHY it is flagged and WHAT TO DO in words, so the list can
// be handed to someone (Randy) and worked without a walkthrough. Pure — read by
// the Flags page, the printed list, the checklist workbook and Randy's card.

import { isPrepaidMonthlyLine } from "./flagRules";
import type { ReviewResult } from "./review";

export type FlagTier = "fix" | "look";
export type FlagKind = "not-posted" | "missing-debt" | "billing" | "gl-tie" | "verdict" | "trend" | "negative" | "coding" | "capital";

export type FlagItem = {
  /** Stable across re-runs — what a "marked fixed" tick is keyed by. */
  id: string;
  tier: FlagTier;
  kind: FlagKind;
  propertyKey: string;
  propertyCode: string;
  propertyName: string;
  section: string;
  line: string;
  lineKey: string;
  period: number | null;
  monthLabel: string | null;
  /** The dollars at stake — what the list is sorted by. */
  amount: number;
  actual: number | null;
  budget: number | null;
  variance: number | null;
  /** Why it is flagged, in words. */
  why: string;
  /** What to do about it. */
  todo: string;
  /** The auto-explain (or a person's) note on the line, when there is one. */
  note: string | null;
  noteSource: "ai" | "user" | null;
};

export const KIND_LABEL: Record<FlagKind, string> = {
  "not-posted": "Not posted",
  "missing-debt": "Debt not posted",
  billing: "Billed wrong",
  "gl-tie": "GL doesn't tie",
  verdict: "Coding error",
  trend: "Looks off",
  negative: "Negative fee",
  coding: "Miscoded?",
  capital: "Capital?",
};

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

/** Every open item, both tiers, from one review sweep. */
export function flagItems(r: ReviewResult): FlagItem[] {
  const out: FlagItem[] = [];
  for (const p of r.properties) {
    const base = { propertyKey: p.key, propertyCode: p.propertyCode, propertyName: p.propertyName };

    for (const i of p.issues) {
      const debt = i.type === "missing-debt";
      out.push({
        ...base, id: `${p.key}|${i.type}|${i.lineKey}|${i.period}`,
        tier: "fix", kind: debt ? "missing-debt" : "not-posted",
        section: i.section, line: i.line, lineKey: i.lineKey, period: i.period, monthLabel: i.monthLabel,
        amount: Math.abs(i.expected), actual: 0, budget: i.expected || null, variance: i.expected ? -i.expected : null,
        why: debt
          ? `The loan schedule has a ${money(i.expected)} payment due in ${i.monthLabel} and nothing is posted to ${i.line}.`
          : i.monthly && isPrepaidMonthlyLine(i.line)
            ? `${i.line} is $0 for ${i.monthLabel}. It is prepaid and expensed monthly, so ${i.monthLabel}'s amortization entry was not posted${i.expected ? ` (about ${money(i.expected)}, 1/12 of the year)` : ""}.`
          : i.monthly
            ? `${i.line} is $0 for ${i.monthLabel}. LIK bills the fee every month, so the entry was not posted${i.expected ? ` (budget about ${money(i.expected)})` : ""}.`
            : `Nothing is posted to ${i.line} this year, and it is a bill that always comes — the budget expects about ${money(i.expected)} by ${i.monthLabel}.`,
        todo: debt
          ? "Post the payment from the lender's statement (interest and principal), or confirm the loan was paid off or refinanced and dismiss it."
          : i.monthly && isPrepaidMonthlyLine(i.line)
            ? `Book ${i.monthLabel}'s 1/12 from the prepaid account to this line. If the year was expensed in one month, move it to prepaid and amortize it.`
          : i.monthly
            ? `Post ${i.monthLabel}'s management fee (the % of the month's revenue) to 6610, and make sure 2010's 4510 entry carries it too.`
            : "Find the bill (AvidXchange / Skyline AP) and post it to this line, or confirm it does not apply this year and dismiss it.",
        note: null, noteSource: null,
      });
    }

    if ((p.tieOut?.mismatches ?? 0) > 0) {
      const n = p.tieOut!.mismatches;
      out.push({
        ...base, id: `${p.key}|gl-tie`, tier: "fix", kind: "gl-tie",
        section: "", line: "General Ledger", lineKey: "", period: null, monthLabel: null,
        amount: 0, actual: null, budget: null, variance: null,
        why: `The imported GL does not tie to its own ending balances on ${n} account${n === 1 ? "" : "s"} — the file is partial or was cut off, so the statement may be missing activity.`,
        todo: "Re-run the Detailed General Ledger in Skyline for the year to date and re-import it.",
        note: null, noteSource: null,
      });
    }

    for (const l of p.lines) {
      for (const mo of l.months) {
        const trend = mo.flags.filter((f) => f !== mo.billing && f !== mo.negative && !mo.coding?.includes(f) && !mo.capital?.includes(f));
        const common = {
          ...base, section: l.section, line: l.line, lineKey: l.lineKey, period: mo.period, monthLabel: mo.monthLabel,
          actual: mo.actual, budget: mo.budget, variance: mo.variance,
          note: mo.note, noteSource: mo.noteSource ?? null,
        };
        const amount = Math.abs(mo.variance ?? mo.actual ?? 0);
        if (mo.billing) {
          out.push({
            ...common, id: `${p.key}|billing|${l.lineKey}|${mo.period}`, tier: "fix", kind: "billing", amount,
            why: mo.billing,
            todo: "Open the line's GL detail and compare each named tenant's charge with the rent roll. Correct the recurring charge in Skyline and post the difference.",
          });
        } else if (mo.coding) {
          out.push({
            ...common, id: `${p.key}|coding|${l.lineKey}|${mo.period}`, tier: mo.codingFix ? "fix" : "look", kind: "coding", amount,
            why: mo.coding,
            todo: "Open the GL detail on both lines and confirm where the vendor's charges belong. If they are miscoded, reclass every month affected in Skyline; if the change is right, dismiss it.",
          });
        } else if (mo.capital) {
          out.push({
            ...common, id: `${p.key}|capital|${l.lineKey}|${mo.period}`, tier: "look", kind: "capital", amount,
            why: mo.capital,
            todo: "Pull the invoice. If it replaced or added something (roof, paving, equipment, a build-out), recode it to the capital account and keep it out of CAM; if it was a repair, dismiss it.",
          });
        } else if (mo.verdict === "fix") {
          out.push({
            ...common, id: `${p.key}|verdict|${l.lineKey}|${mo.period}`, tier: "fix", kind: "verdict", amount,
            why: mo.note ?? "Auto-explain found a charge that needs correcting.",
            todo: "Make the correction the note describes in Skyline, then re-import the month's GL so the statement picks it up.",
          });
        } else if (mo.negative) {
          out.push({
            ...common, id: `${p.key}|negative|${l.lineKey}|${mo.period}`, tier: "look", kind: "negative", amount: Math.abs(mo.actual ?? 0),
            why: mo.negative,
            todo: "Open the fee's GL detail: find the credit, confirm it corrects an earlier month (and 2010's 4510 was reversed with it), and that nothing was reversed twice. If it is right, dismiss it.",
          });
        } else {
          out.push({
            ...common, id: `${p.key}|trend|${l.lineKey}|${mo.period}`, tier: "look", kind: "trend", amount,
            why: trend.join("; ") || "Looks off this month.",
            todo: "Open the line's GL detail and confirm the charges are right. If they are, dismiss it.",
          });
        }
      }
    }
  }
  return out;
}

/** Biggest dollars first, a GL that doesn't tie leading its property. */
export function sortItems(items: FlagItem[]): FlagItem[] {
  return [...items].sort((a, b) => (a.kind === "gl-tie" ? -1 : 0) - (b.kind === "gl-tie" ? -1 : 0) || b.amount - a.amount);
}

/** Items grouped by property — properties with the most to fix first. */
export function byProperty(items: FlagItem[]): { propertyKey: string; propertyCode: string; propertyName: string; items: FlagItem[]; amount: number }[] {
  const map = new Map<string, { propertyKey: string; propertyCode: string; propertyName: string; items: FlagItem[]; amount: number }>();
  for (const it of items) {
    const g = map.get(it.propertyKey) ?? { propertyKey: it.propertyKey, propertyCode: it.propertyCode, propertyName: it.propertyName, items: [], amount: 0 };
    g.items.push(it);
    g.amount += it.amount;
    map.set(it.propertyKey, g);
  }
  return [...map.values()]
    .map((g) => ({ ...g, items: sortItems(g.items) }))
    .sort((a, b) => b.items.length - a.items.length || b.amount - a.amount);
}

export const TIER_LABEL: Record<FlagTier, string> = { fix: "To Fix", look: "To Look At" };
export const TIER_HELP: Record<FlagTier, string> = {
  fix: "Known errors — there is evidence something is wrong. Correct these first.",
  look: "Looks off against its own history — may well be fine. Confirm or dismiss.",
};
