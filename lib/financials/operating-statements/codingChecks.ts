// CODING CHECKS — things in the GL detail a person would catch by reading it,
// caught for them (owner, 12/2026: "like if you see xxx vendor cleans the
// parking lot every month then all of a sudden that vendor and amount appears
// in a different expense line id like you to flag that"; "or like even a prompt
// for like 'should this be capitalized'").
//
// Three findings, all read off the transactions (vendor, amount, date), never
// the budget alone:
//
//   moved        A vendor that bills one expense line month after month posts
//                its usual amount to a DIFFERENT line instead. 2300's parking
//                lot sweeping, coded all year to Parking Lot Maintenance, is the
//                case it exists for.
//   unposted     A line budgeted every month with nothing posted all year — and
//                where its charges went, when the vendor trail says.
//   capitalize   One invoice on a repair / maintenance line big enough that it
//                is probably a replacement or improvement, not an expense.
//
// Pure: the loader (`codingChecksLoad.ts`) reads the GL and budget.

import type { GlTransaction } from "./glParser";
import type { SectionRole } from "./types";
import { isCapitalLine, isKnownObligation, FLAG_MIN_DOLLARS } from "./flagRules";

export type CodingLine = {
  /** `section::label` — the statement's line key. */
  key: string;
  section: string;
  label: string;
  role: SectionRole;
  mask: string;
  /** Every GL account this line owns (this year and last). */
  accounts: string[];
  /** The same-year budget month by month (Jan..Dec), when there is one. */
  budgetMonths?: number[] | null;
  /** Actual posted year to date through the period. */
  ytdActual: number;
};

export type CodingFindingKind = "moved" | "unposted" | "capitalize";

export type CodingFinding = {
  kind: CodingFindingKind;
  /** The line the mark sits on. */
  lineKey: string;
  /** The month it is about (1–12). "unposted" is judged through the period. */
  month: number;
  /** "fix" = a known error (red "!"); "look" = worth a look ("?"). */
  tier: "fix" | "look";
  reason: string;
  amount: number;
};

/** Expense roles a charge can be miscoded between. */
const EXPENSE_ROLES = new Set<SectionRole>(["reimbursable-expense", "non-reimbursable-expense", "residential-expense"]);

/** A vendor's month on a line must be at least this to count (noise floor). */
export const MOVED_MIN_DOLLARS = 100;
/** The share of a vendor's months that must sit on one line to call it home. */
export const HOME_SHARE = 0.75;
/** How close the moved amount must be to the vendor's usual month (± ratio). */
const AMOUNT_BAND: [number, number] = [0.6, 1.5];

/** One invoice this size on a repair / maintenance line asks "capital?". */
export const CAPITALIZE_MIN_DOLLARS = 10_000;
/** …or this size when its description reads like a replacement / install. */
export const CAPITALIZE_KEYWORD_MIN_DOLLARS = 5_000;
const CAPITAL_WORDS =
  /(replac|install|new\s|roof|re-?roof|paving|repav|resurfac|overlay|mill(ing)?\b|sealcoat|seal\s*coat|hvac|rtu\b|rooftop\s*unit|compressor|boiler|chiller|condenser|furnace|water\s*heater|elevator\s*modern|renovat|build[\s-]*out|construct|upgrade|retrofit|led\s*conver|facade|storefront|canopy|structural|foundation|curb|sidewalk|ada\b)/i;
const MAINTENANCE_LINE = /(repair|maint|paving|resurfac|roof|hvac|parking\s*lot|improvement|replacement|building|elevator|plumb|electrical)/i;

/** Names that are not a vendor at all (entries, accruals, payroll). */
const NOT_A_VENDOR = /^(journal entry|je\b|accru|revers|reclass|payroll|adjust|void|correction|to record|transfer)/i;

export function foldVendor(raw: string | undefined | null): string {
  return (raw ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
function monthRange(ms: number[]): string {
  const s = [...new Set(ms)].sort((a, b) => a - b);
  if (!s.length) return "";
  if (s.length === 1) return MON[s[0] - 1];
  const contiguous = s.every((m, i) => i === 0 || m === s[i - 1] + 1);
  return contiguous ? `${MON[s[0] - 1]}–${MON[s[s.length - 1] - 1]}` : s.map((m) => MON[m - 1]).join(", ");
}

type VendorBook = {
  /** Display name (first seen). */
  name: string;
  /** line key → month → amount (expense lines only). */
  byLine: Map<string, Map<number, number>>;
  /** line key → accounts it posted to. */
  accounts: Map<string, Set<string>>;
};

function vendorBooks(
  tx: Record<string, GlTransaction[]> | null | undefined,
  lineOf: Map<string, CodingLine>,
  upTo: number,
): Map<string, VendorBook> {
  const out = new Map<string, VendorBook>();
  for (const [acct, rows] of Object.entries(tx ?? {})) {
    const line = lineOf.get(acct);
    if (!line) continue;
    for (const t of rows) {
      if (!t.month || t.month > upTo) continue;
      const raw = (t.vendor ?? "").trim();
      const v = foldVendor(raw);
      if (!v || v.length < 3 || NOT_A_VENDOR.test(v)) continue;
      let b = out.get(v);
      if (!b) out.set(v, (b = { name: raw, byLine: new Map(), accounts: new Map() }));
      let m = b.byLine.get(line.key);
      if (!m) b.byLine.set(line.key, (m = new Map()));
      m.set(t.month, (m.get(t.month) ?? 0) + t.amount);
      let a = b.accounts.get(line.key);
      if (!a) b.accounts.set(line.key, (a = new Set()));
      a.add(acct);
    }
  }
  return out;
}

/** Months a vendor posted at least the noise floor to a line. */
const realMonths = (m: Map<number, number> | undefined, before = 13) =>
  [...(m ?? new Map<number, number>()).entries()].filter(([mo, a]) => mo < before && a >= MOVED_MIN_DOLLARS);

type Home = { line: string; usual: number; months: number; fromLastYear: boolean };

/** The line a vendor bills month after month, read off last year (or this
 *  year's earlier months when it is new). Null when it has no single home. */
function homeOf(py: VendorBook | undefined, cy: VendorBook | undefined, month: number): Home | null {
  const fromLastYear = !!py && new Set([...py.byLine.values()].flatMap((m) => realMonths(m).map(([mo]) => mo))).size >= 3;
  const book = fromLastYear ? py! : cy;
  const before = fromLastYear ? 13 : month;
  if (!book) return null;
  const all = new Set<number>();
  let best: { line: string; months: [number, number][] } | null = null;
  for (const [line, m] of book.byLine) {
    const ms = realMonths(m, before);
    ms.forEach(([mo]) => all.add(mo));
    if (!best || ms.length > best.months.length) best = { line, months: ms };
  }
  if (!best || best.months.length < 3 || best.months.length / all.size < HOME_SHARE) return null;
  return { line: best.line, usual: median(best.months.map(([, a]) => a)), months: best.months.length, fromLastYear };
}

export type CodingInput = {
  period: number;
  lines: CodingLine[];
  /** This year's transactions by account. */
  cy: Record<string, GlTransaction[]>;
  /** Last year's, for the vendor's usual line. */
  py?: Record<string, GlTransaction[]> | null;
};

export function codingChecks(input: CodingInput): CodingFinding[] {
  const { period, lines, cy, py } = input;
  const expense = lines.filter((l) => EXPENSE_ROLES.has(l.role) && !isCapitalLine(l, l.role));
  const lineOf = new Map<string, CodingLine>();
  for (const l of expense) for (const a of l.accounts) if (!lineOf.has(a)) lineOf.set(a, l);
  const byKey = new Map(lines.map((l) => [l.key, l]));
  const cyBooks = vendorBooks(cy, lineOf, period);
  const pyBooks = vendorBooks(py, lineOf, 12);
  const out: CodingFinding[] = [];

  // ── MOVED: the vendor's usual amount on another line, home skipped. ─────────
  /** home line → the moves found away from it this year. */
  const movedFrom = new Map<string, { vendor: string; to: string; account: string; months: number[]; usual: number; lastYear: boolean }[]>();
  for (const [v, book] of cyBooks) {
    for (let M = 1; M <= period; M++) {
      const home = homeOf(pyBooks.get(v), book, M);
      if (!home) continue;
      const atHome = book.byLine.get(home.line)?.get(M) ?? 0;
      if (Math.abs(atHome) >= 1) continue; // billed at home too — an extra charge, not a move
      for (const [line, m] of book.byLine) {
        if (line === home.line) continue;
        const amt = m.get(M) ?? 0;
        if (amt < MOVED_MIN_DOLLARS) continue;
        if (amt < home.usual * AMOUNT_BAND[0] || amt > home.usual * AMOUNT_BAND[1]) continue;
        const to = byKey.get(line)!, from = byKey.get(home.line)!;
        const account = [...(book.accounts.get(line) ?? [])][0] ?? "";
        let list = movedFrom.get(home.line);
        if (!list) movedFrom.set(home.line, (list = []));
        let rec = list.find((r) => r.vendor === v && r.to === line);
        if (!rec) list.push((rec = { vendor: v, to: line, account, months: [], usual: home.usual, lastYear: home.fromLastYear }));
        rec.months.push(M);
        const where = home.fromLastYear ? "last year" : "earlier this year";
        // The home line carrying NOTHING all year is the 2300 pattern — the
        // charges are plainly on the wrong line, so it is a fix.
        const homeEmpty = Math.abs(from.ytdActual) < 1;
        out.push({
          kind: "moved", lineKey: line, month: M, tier: homeEmpty ? "fix" : "look", amount: amt,
          reason: `${book.name} ${money(amt)} posted to ${account} ${to.label} — ${where} it billed ${from.label} every month (~${money(home.usual)}, ${home.months} months)${homeEmpty ? `, which has nothing posted this year` : ""}. Likely miscoded — move it to ${from.label}.`,
        });
      }
    }
  }

  // ── UNPOSTED: budgeted every month, nothing posted all year. ───────────────
  for (const l of expense) {
    if (isKnownObligation(l)) continue; // carries its own "not posted" finding
    if (Math.abs(l.ytdActual) >= 1) continue;
    const b = (l.budgetMonths ?? []).slice(0, period);
    const budgeted = b.filter((x) => Math.abs(x ?? 0) >= 1);
    const ytdBudget = b.reduce((a, x) => a + (x ?? 0), 0);
    if (ytdBudget < FLAG_MIN_DOLLARS || budgeted.length < Math.max(3, Math.ceil(period * 0.7))) continue;
    const monthly = median(budgeted);
    const head = `Nothing posted this year against a monthly budget (~${money(monthly)}/mo, ${money(ytdBudget)} to date).`;
    const moves = (movedFrom.get(l.key) ?? []).sort((a, b) => b.months.length - a.months.length);
    if (moves.length) {
      const m = moves[0];
      const vendorName = cyBooks.get(m.vendor)?.name ?? m.vendor;
      out.push({
        kind: "unposted", lineKey: l.key, month: period, tier: "fix", amount: ytdBudget,
        reason: `${head} ${vendorName} (~${money(m.usual)}/mo) — ${m.lastYear ? "billed here last year" : "billed here earlier"} — is posting to ${m.account} ${byKey.get(m.to)?.label} instead (${monthRange(m.months)}). Likely miscoded — reclass it here.`,
      });
      continue;
    }
    // Last year's regular vendors on this line: did they post anywhere this year?
    const lastYear = [...pyBooks.entries()]
      .map(([v, bk]) => ({ v, name: bk.name, months: realMonths(bk.byLine.get(l.key)) }))
      .filter((x) => x.months.length >= 3)
      .sort((a, b) => b.months.length - a.months.length);
    const gone = lastYear.find((x) => !cyBooks.has(x.v));
    if (gone) {
      out.push({
        kind: "unposted", lineKey: l.key, month: period, tier: "look", amount: ytdBudget,
        reason: `${head} Last year ${gone.name} billed it ${gone.months.length} months (~${money(median(gone.months.map(([, a]) => a)))}/mo); no ${gone.name} charges anywhere this year — contract ended, or invoices not entered?`,
      });
      continue;
    }
    // A vendor this year with the same cadence and about the budget's amount.
    let best: { name: string; line: string; usual: number; months: number[]; gap: number } | null = null;
    for (const [, bk] of cyBooks) {
      for (const [line, m] of bk.byLine) {
        if (line === l.key) continue;
        const ms = realMonths(m);
        if (ms.length < 3) continue;
        const usual = median(ms.map(([, a]) => a));
        const gap = Math.abs(usual - monthly) / monthly;
        if (gap > 0.2) continue;
        if (!best || ms.length > best.months.length || (ms.length === best.months.length && gap < best.gap)) {
          best = { name: bk.name, line, usual, months: ms.map(([mo]) => mo), gap };
        }
      }
    }
    out.push({
      kind: "unposted", lineKey: l.key, month: period, tier: "look", amount: ytdBudget,
      reason: best
        ? `${head} Possibly: ${best.name} posts ~${money(best.usual)}/mo to ${byKey.get(best.line)?.label} (${monthRange(best.months)}) — check it isn't this line's charge.`
        : `${head} Check whether the service stopped or is being coded to another line.`,
    });
  }

  // ── CAPITALIZE: one big invoice on a repair / maintenance line. ────────────
  for (const l of expense) {
    if (!MAINTENANCE_LINE.test(l.label)) continue;
    const owned = new Set(l.accounts);
    const invoices = new Map<string, { vendor: string; ref: string; date: string | null; month: number; amount: number; desc: string; account: string }>();
    for (const [acct, rows] of Object.entries(cy)) {
      if (!owned.has(acct)) continue;
      for (const t of rows) {
        if (!t.month || t.month > period) continue;
        const k = `${foldVendor(t.vendor)}|${t.ref || t.date || t.description}|${t.month}`;
        const inv = invoices.get(k) ?? { vendor: (t.vendor ?? "").trim(), ref: t.ref, date: t.date, month: t.month, amount: 0, desc: t.description, account: acct };
        inv.amount += t.amount;
        invoices.set(k, inv);
      }
    }
    for (const inv of invoices.values()) {
      const words = CAPITAL_WORDS.test(inv.desc);
      if (inv.amount < (words ? CAPITALIZE_KEYWORD_MIN_DOLLARS : CAPITALIZE_MIN_DOLLARS)) continue;
      // A contract that bills about this much every month is not a project.
      const bk = cyBooks.get(foldVendor(inv.vendor));
      const regular = realMonths(bk?.byLine.get(l.key)).filter(([, a]) => Math.abs(a - inv.amount) / inv.amount < 0.25);
      if (regular.length >= 3) continue;
      const recoverable = l.role === "reimbursable-expense";
      const when = inv.date ? new Date(`${inv.date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : MON[inv.month - 1];
      out.push({
        kind: "capitalize", lineKey: l.key, month: inv.month, tier: "look", amount: inv.amount,
        reason: `Should this be capitalized? ${inv.vendor || "A charge"} ${money(inv.amount)} on ${when} (${inv.account}) — "${inv.desc.slice(0, 90)}". A replacement, new installation or major project this size usually goes to a capital account (14xx) and is depreciated${recoverable ? ", and left on a recoverable line it inflates the tenants' CAM" : ""}.`,
      });
    }
  }
  return out;
}

/** The findings that belong on a statement for `period`: unposted is judged
 *  through the period; moved and capitalize are that month's. */
export function findingsForPeriod(all: CodingFinding[], period: number): CodingFinding[] {
  return all.filter((f) => f.month === period);
}
