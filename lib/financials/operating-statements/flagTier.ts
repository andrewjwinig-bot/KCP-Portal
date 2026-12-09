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
//                 line it always bills is empty, or between recoverable and
//                 non-recoverable (codingChecks.ts)
//   unposted      a recurring budget with nothing posted, its charges traced
//   duplicate     the same invoice # posted twice, no reversal
// TO LOOK AT — looks off, may well be fine:
//   trend         moved against its own recent months / the same month last year
//   negative      a management fee month below zero (may be a correction)
//   coding        a vendor's usual charge on another line
//   unposted      a line budgeted every month with nothing posted all year
//   capital       a repair invoice big enough that it may be capital
//   duplicate     the same vendor + amount twice within days
//   missing-bill  a vendor that bills every month skipped one
//   price-change  a flat monthly fee that changed
// Off budget with nothing else odd is NOT flagged at all — budgets miss.
//
// Every item says WHY it is flagged and WHAT TO DO in words, so the list can
// be handed to someone (Randy) and worked without a walkthrough. Pure — read by
// the Flags page, the printed list, the checklist workbook and Randy's card.

import { isPrepaidMonthlyLine } from "./flagRules";
import type { ReviewResult } from "./review";
import type { CodingFindingKind } from "./codingChecks";

export type FlagTier = "fix" | "look";
export type FlagKind = "not-posted" | "missing-debt" | "billing" | "gl-tie" | "verdict" | "trend" | "negative" | "coding" | "unposted" | "capital" | "duplicate" | "missing-bill" | "price-change" | "payroll" | "prepaid";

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
  /** The GL accounts the line reads (with activity) — where to look. */
  accounts?: string[];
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
  unposted: "Nothing posted",
  capital: "Capital?",
  duplicate: "Paid twice?",
  "missing-bill": "Missing bill?",
  "price-change": "Price change",
  payroll: "Payroll not posted",
  prepaid: "Prepaid",
};

/** The GL-detail findings (codingChecks.ts) → the list's kind and its to-do —
 *  each written so it can be handed to Randy and worked without a walkthrough. */
const CHECK_KIND: Record<CodingFindingKind, FlagKind> = {
  moved: "coding", unposted: "unposted", capitalize: "capital",
  duplicate: "duplicate", "missing-bill": "missing-bill", "price-change": "price-change", payroll: "payroll",
};
const CHECK_TODO: Record<CodingFindingKind, string> = {
  moved: "Open both lines' GL detail. If the charges belong on the line the vendor always billed, reclass every month affected in Skyline (a JE from this account to that one). If the change is right (a new contract or scope), dismiss it — the same pattern won't be flagged again.",
  unposted: "Find the charges: if they are on another line, reclass them here; if the bills aren't being entered, chase them in AvidXchange; if the service ended, dismiss it.",
  capitalize: "Pull the invoice. If it replaced or added something (roof, paving, equipment, a build-out), recode it to the capital account and keep it out of CAM; if it was a repair, dismiss it.",
  duplicate: "Find both entries in Skyline AP / AvidXchange. If the invoice was paid twice, ask the vendor for a credit (or refund) and reverse the second entry; if they are two real invoices, dismiss it.",
  "missing-bill": "Look for the vendor's bill for that month in AvidXchange. If it is waiting, get it entered (it belongs in that month); if the service stopped, dismiss it.",
  "price-change": "Check the new rate against the contract or the vendor's notice. If it is right, dismiss it (and carry it into next year's budget and CAM estimates); if not, dispute it with the vendor.",
  payroll: "Find the invoice in AvidXchange / Skyline AP and post it to this month (it is that pay date's payroll invoice). If it was posted to another property or month, correct that entry.",
};
const shortHash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

/** Every open item, both tiers, from one review sweep. */
export function flagItems(r: ReviewResult): FlagItem[] {
  const out: FlagItem[] = [];
  for (const p of r.properties) {
    const base = { propertyKey: p.key, propertyCode: p.propertyCode, propertyName: p.propertyName };

    for (const i of p.issues) {
      if (i.prepaid) {
        const pf = i.prepaid;
        out.push({
          ...base, id: `${p.key}|prepaid|${pf.kind}|${i.lineKey}|${pf.kind === "negative" ? "" : i.period}${pf.kind === "bill-missing" ? `|${pf.amount}` : ""}`,
          // A bill the calendar can't find is an inference, not evidence — a "?".
          tier: pf.kind === "elsewhere" || pf.kind === "bill-missing" ? "look" : "fix", kind: "prepaid",
          section: i.section, line: i.line, lineKey: i.lineKey, period: i.period, monthLabel: i.monthLabel,
          amount: Math.abs(i.expected), actual: 0,
          budget: pf.kind === "not-amortized" || pf.kind === "bill-missing" ? i.expected || null : null,
          variance: (pf.kind === "not-amortized" || pf.kind === "bill-missing") && i.expected ? -i.expected : null,
          why: pf.text,
          todo: pf.kind === "bill-missing"
            ? "Confirm in AvidXchange / Skyline AP that it was paid. If it was, dismiss this; if it posted to an unusual account, move it to the prepaid."
            : pf.kind === "elsewhere"
            ? `Open the amortization entry. If the expense belongs on ${i.line}, reclass it there; if the other account is right, dismiss it.`
            : pf.kind === "negative"
              ? "Pull the prepaid's activity for the year: if the premium or bill was charged straight to expense AND amortized, reverse one; otherwise true up the amortization schedule."
              : `Book ${i.monthLabel}'s amortization: debit ${i.line}, credit the prepaid account.`,
          note: null, noteSource: null,
        });
        continue;
      }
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

    // One pattern = one item: a vendor coded to the wrong line all year is ONE
    // thing to fix (its months and dollars in all), not eleven rows.
    const bySig = new Map<string, { period: number; label: string; amount: number }[]>();
    for (const l of p.lines) for (const mo of l.months) for (const c of mo.checks ?? []) {
      if (!c.sig) continue;
      (bySig.get(c.sig) ?? bySig.set(c.sig, []).get(c.sig)!).push({ period: mo.period, label: mo.monthLabel, amount: Math.abs(c.amount) });
    }
    for (const l of p.lines) {
      for (const mo of l.months) {
        const checks = mo.checks ?? [];
        const trend = mo.flags.filter((f) => f !== mo.billing && f !== mo.negative && !checks.some((c) => c.reason === f));
        const common = {
          ...base, section: l.section, line: l.line, lineKey: l.lineKey, accounts: l.accounts, period: mo.period, monthLabel: mo.monthLabel,
          actual: mo.actual, budget: mo.budget, variance: mo.variance,
          note: mo.note, noteSource: mo.noteSource ?? null,
        };
        const amount = Math.abs(mo.variance ?? mo.actual ?? 0);
        for (const c of checks) {
          const group = c.sig ? (bySig.get(c.sig) ?? []) : [];
          if (group.length > 1) {
            const last = group.reduce((a, b) => (b.period > a.period ? b : a));
            if (mo.period !== last.period) continue; // folded into the latest month
            const first = group.reduce((a, b) => (b.period < a.period ? b : a));
            const total = group.reduce((a, g) => a + g.amount, 0);
            out.push({
              ...common, id: `${p.key}|${c.kind}|${l.lineKey}|${shortHash(c.sig!)}`,
              monthLabel: `${first.label}–${last.label}`,
              tier: c.tier, kind: CHECK_KIND[c.kind], amount: total,
              why: `${c.reason} ${group.length} months (${first.label}–${last.label}), ${money(total)} in all.`,
              todo: CHECK_TODO[c.kind],
            });
            continue;
          }
          out.push({
            ...common, id: `${p.key}|${c.kind}|${l.lineKey}|${mo.period}|${shortHash(c.reason)}`,
            tier: c.tier, kind: CHECK_KIND[c.kind], amount: Math.abs(c.amount), why: c.reason, todo: CHECK_TODO[c.kind],
          });
        }
        // The findings above ARE this month's item when nothing else is said.
        if (checks.length && !mo.billing && !mo.negative && !trend.length && mo.verdict !== "fix") continue;
        if (mo.billing) {
          out.push({
            ...common, id: `${p.key}|billing|${l.lineKey}|${mo.period}`, tier: "fix", kind: "billing", amount,
            why: mo.billing,
            todo: "Open the line's GL detail and compare each named tenant's charge with the rent roll. Correct the recurring charge in Skyline and post the difference.",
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
  return foldMonths(out);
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

/**
 * WORTH YOUR TIME — the short list across the whole portfolio (owner, 12/2026:
 * "so i dont get overwhelmed since there are so many properties … unless its a
 * real area of concern"; "im going to give randy all these things to
 * investigate but i dont want to waste his time"). Each item is scored by its
 * dollars × how sure the finding is: a scheduled debt payment not posted or a
 * tenant billed off the rent roll is certain; a vendor's usual charge on
 * another line is very likely; a line that moved against its own history is a
 * maybe. Known errors weigh half again. Under $500 never makes it.
 */
const CONFIDENCE: Record<FlagKind, number> = {
  "missing-debt": 1, "not-posted": 1, billing: 1, "gl-tie": 1,
  verdict: 0.9, duplicate: 0.9, coding: 0.8,
  unposted: 0.6, "missing-bill": 0.6, negative: 0.5, capital: 0.5,
  "price-change": 0.35, trend: 0.25, payroll: 1, prepaid: 0.9,
};
export const WORTH_YOUR_TIME = 10;
export function scoreOf(it: FlagItem): number {
  const dollars = it.kind === "gl-tie" ? 25_000 : it.amount;
  return dollars * CONFIDENCE[it.kind] * (it.tier === "fix" ? 1.5 : 1);
}
export function worthYourTime(items: FlagItem[], n = WORTH_YOUR_TIME): FlagItem[] {
  // One problem, one slot: a line wrong every month is ONE issue, so it takes
  // one of the ten, at its biggest month.
  const seen = new Set<string>();
  return items
    .filter((it) => it.kind === "gl-tie" || it.amount >= 500)
    .sort((a, b) => scoreOf(b) - scoreOf(a))
    .filter((it) => { const k = issueKey(it); if (seen.has(k)) return false; seen.add(k); return true; })
    .slice(0, n);
}

const issueKey = (it: FlagItem) => `${it.propertyKey}|${it.lineKey}|${it.kind}`;

/** ONE ISSUE PER PROBLEM (owner, 12/2026: "its not practical to go through
 *  1300 lines … just call out the most important stuff"). A tenant billed
 *  wrong all year, or a tax entry never booked, is one thing to fix — not
 *  twelve rows. Each issue carries its months, its dollars across them, and
 *  the reason / to-do / note of its biggest month; issues rank by the sum of
 *  their months' scores. */
export type FlagIssue = {
  key: string; tier: FlagTier; kind: FlagKind;
  propertyKey: string; propertyCode: string; propertyName: string;
  section: string; line: string;
  months: number[]; monthsLabel: string;
  amount: number; score: number;
  why: string; todo: string; note: string | null; noteSource: "ai" | "user" | null;
  items: FlagItem[];
};
const MON3 = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function monthsLabel(ms: number[]): string {
  const s = [...new Set(ms)].sort((a, b) => a - b);
  if (!s.length) return "";
  if (s.length === 1) return MON3[s[0] - 1];
  const runs: string[] = [];
  for (let i = 0; i < s.length; i++) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    runs.push(j - i >= 2 ? `${MON3[s[i] - 1]}–${MON3[s[j] - 1]}` : s.slice(i, j + 1).map((m) => MON3[m - 1]).join(", "));
    i = j;
  }
  return runs.join(", ");
}
export function groupIssues(items: FlagItem[]): FlagIssue[] {
  const by = new Map<string, FlagItem[]>();
  for (const it of items) {
    const k = issueKey(it);
    const list = by.get(k);
    if (list) list.push(it); else by.set(k, [it]);
  }
  const out: FlagIssue[] = [];
  for (const [key, list] of by) {
    const lead = [...list].sort((a, b) => scoreOf(b) - scoreOf(a))[0];
    const noted = list.filter((x) => x.note).sort((a, b) => (b.period ?? 0) - (a.period ?? 0))[0];
    const months = list.map((x) => x.period).filter((m): m is number => m != null);
    out.push({
      key, tier: list.some((x) => x.tier === "fix") ? "fix" : "look", kind: lead.kind,
      propertyKey: lead.propertyKey, propertyCode: lead.propertyCode, propertyName: lead.propertyName,
      section: lead.section, line: lead.line,
      months: [...new Set(months)].sort((a, b) => a - b), monthsLabel: monthsLabel(months),
      amount: list.reduce((a, x) => a + Math.abs(x.amount || 0), 0),
      score: list.reduce((a, x) => a + scoreOf(x), 0),
      why: issueWhy(list, lead), todo: lead.todo, note: noted?.note ?? null, noteSource: noted?.noteSource ?? null,
      items: list,
    });
  }
  return out.sort((a, b) => b.score - a.score);
}
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** One issue over several months names the month its reason is about; the
 *  checklist lists every month's GL figure under it (owner, 12/8/26). */
function issueWhy(list: FlagItem[], lead: FlagItem): string {
  const months = new Set(list.map((x) => x.period).filter((m) => m != null));
  if (months.size < 2 || lead.period == null) return lead.why;
  return `${MON[lead.period - 1]}: ${lead.why}`;
}

/** The issues worth a person's time: a gl-tie, or $500+ across its months. */
export const TOP_PRIORITIES = 25;
export function topIssues(issues: FlagIssue[], n = TOP_PRIORITIES): FlagIssue[] {
  return issues.filter((x) => x.kind === "gl-tie" || x.amount >= 500).slice(0, n);
}

export const TIER_LABEL: Record<FlagTier, string> = { fix: "To Fix", look: "To Look At" };
export const TIER_HELP: Record<FlagTier, string> = {
  fix: "Known errors — there is evidence something is wrong. Correct these first.",
  look: "Looks off against its own history — may well be fine. Confirm or dismiss.",
};

const SHORT_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dollars = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/** Month runs in words: "May–Sep", "Jan, Mar–Apr". */
export function monthRuns(months: number[]): string {
  const runs: [number, number][] = [];
  for (const m of [...months].sort((a, b) => a - b)) {
    const last = runs[runs.length - 1];
    if (last && m === last[1] + 1) last[1] = m; else runs.push([m, m]);
  }
  return runs.map(([a, b]) => (a === b ? SHORT_MONTHS[a - 1] : `${SHORT_MONTHS[a - 1]}–${SHORT_MONTHS[b - 1]}`)).join(", ");
}

/**
 * ONE ITEM PER LINE, NOT PER MONTH (owner, 12/2026: 58 "to fix" at Building 8,
 * mostly Real Estate Taxes not posted May, Jun, Jul … each its own row). A
 * line's "not posted" / "not amortized" months fold into one item naming the
 * months and the dollars across them — one fix (book the missing entries).
 */
export function foldMonths(items: FlagItem[]): FlagItem[] {
  const foldable = (x: FlagItem) => x.period != null && (x.kind === "not-posted" || (x.kind === "prepaid" && x.id.includes("|prepaid|not-amortized|")));
  const keyOf = (x: FlagItem) => `${x.propertyKey}|${x.kind}|${x.lineKey}`;
  const groups = new Map<string, FlagItem[]>();
  for (const x of items) if (foldable(x)) groups.set(keyOf(x), [...(groups.get(keyOf(x)) ?? []), x]);
  const done = new Set<string>();
  const out: FlagItem[] = [];
  for (const x of items) {
    if (!foldable(x)) { out.push(x); continue; }
    const k = keyOf(x);
    const g = groups.get(k)!;
    if (g.length < 2) { out.push(x); continue; }
    if (done.has(k)) continue;
    done.add(k);
    const latest = g.reduce((a, b) => ((b.period ?? 0) > (a.period ?? 0) ? b : a));
    const total = g.reduce((t, y) => t + y.amount, 0);
    const span = monthRuns(g.map((y) => y.period as number));
    const prepaid = x.kind === "prepaid";
    out.push({
      ...latest,
      id: `${x.propertyKey}|${prepaid ? "prepaid|not-amortized" : x.kind}|${x.lineKey}|months`,
      amount: total,
      budget: latest.budget == null ? null : total,
      variance: latest.variance == null ? null : -total,
      monthLabel: span,
      why: prepaid
        ? `Nothing was amortized to ${x.line} in ${span} (${g.length} months) — about ${dollars(total / g.length)} a month, ${dollars(total)} in all. ${latest.why}`
        : x.kind === "billing"
          ? `Off the rent roll in ${span} (${g.length} months), ${dollars(total)} in all. Latest: ${latest.why}`
          : `${x.line} is $0 in ${span} (${g.length} months) — about ${dollars(total)} in all. ${latest.why}`,
      todo: prepaid
        ? `Book the ${g.length} missing amortization entries (${span}): debit ${x.line}, credit the prepaid account.`
        : latest.todo,
    });
  }
  return out;
}
