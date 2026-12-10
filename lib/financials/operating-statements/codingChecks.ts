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
//   duplicate    The same vendor, amount and account twice — the same invoice #,
//                or within a few days — with no reversal: possibly paid twice.
//   missing-bill A vendor that bills a line every month skipped one.
//   price-change A flat monthly fee (3+ months the same) that changed.
//
// A move between a recoverable and a non-recoverable line also says what it
// does to the CAM pool. Every finding carries a `sig` — the vendor pattern it
// is about — so dismissing it once stops it coming back (codingChecksLoad.ts).
// Precision over recall (owner: "i dont want to waste his time and i want to
// guide him clearly and accurately"): each one names the vendor, the amounts,
// the months and the account, and stays quiet when the evidence is thin.
//
// Pure: the loader (`codingChecksLoad.ts`) reads the GL and budget.

import type { GlTransaction } from "./glParser";
import type { SectionRole } from "./types";
import { isCapitalLine, isKnownObligation, isSnowLine, isGroundsLine, FLAG_MIN_DOLLARS } from "./flagRules";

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

export type CodingFindingKind = "moved" | "unposted" | "capitalize" | "duplicate" | "missing-bill" | "price-change" | "payroll";

export type CodingFinding = {
  kind: CodingFindingKind;
  /** The line the mark sits on. */
  lineKey: string;
  /** The month it is about (1–12). "unposted" is judged through the period. */
  month: number;
  /** "fix" = a known error (red "!"); "look" = worth a look ("?"). */
  tier: "fix" | "look";
  reason: string;
  /** The dollars at stake (a price change: a year of the difference). */
  amount: number;
  /** The pattern it is about — a dismissal of one suppresses every finding
   *  with the same sig (the same vendor moved the same way, the same new fee). */
  sig: string;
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
/** This many regular vendors missing one month = the month isn't posted yet. */
export const MISSING_MONTH_CAP = 4;
/** A repeat smaller than this is not worth anyone's time. */
export const DUPLICATE_MIN_DOLLARS = 250;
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
  /** line key → month → number of postings. */
  counts: Map<string, Map<number, number>>;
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
      if (!b) out.set(v, (b = { name: raw, byLine: new Map(), accounts: new Map(), counts: new Map() }));
      let m = b.byLine.get(line.key);
      if (!m) b.byLine.set(line.key, (m = new Map()));
      m.set(t.month, (m.get(t.month) ?? 0) + t.amount);
      let c = b.counts.get(line.key);
      if (!c) b.counts.set(line.key, (c = new Map()));
      c.set(t.month, (c.get(t.month) ?? 0) + 1);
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
  // A label two sections share ("Building Maintenance" recoverable and not)
  // is named with its section, so Randy knows which one.
  const labelCount = new Map<string, number>();
  for (const l of expense) labelCount.set(l.label, (labelCount.get(l.label) ?? 0) + 1);
  const disp = (k: string) => {
    const l = byKey.get(k);
    if (!l) return k;
    return (labelCount.get(l.label) ?? 0) > 1 ? `${l.label} (${l.section})` : l.label;
  };
  const cyBooks = vendorBooks(cy, lineOf, period);
  const pyBooks = vendorBooks(py, lineOf, 12);
  const out: CodingFinding[] = [];

  // ── MOVED: the vendor's usual amount on another line, home skipped. ─────────
  /** home line → the moves found away from it this year. */
  const movedFrom = new Map<string, { vendor: string; to: string; account: string; months: number[]; usual: number; lastYear: boolean; total?: number; amounts?: number[] }[]>();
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
        (rec.amounts ??= []).push(amt);
        rec.total = (rec.total ?? 0) + amt;
        const where = home.fromLastYear ? "last year" : "earlier this year";
        // Between a recoverable and a non-recoverable line it moves the CAM
        // pool — say by how much, to date.
        const cam = from.role === "reimbursable-expense" && to.role !== "reimbursable-expense"
          ? ` On a non-recoverable line it keeps ${money(rec.total)} to date out of what tenants reimburse.`
          : to.role === "reimbursable-expense" && from.role !== "reimbursable-expense"
            ? ` On a recoverable line tenants would be billed ${money(rec.total)} to date of a cost they don't share.`
            : "";
        // The home line carrying NOTHING all year is the 2300 pattern — the
        // charges are plainly on the wrong line, so it is a fix.
        const homeEmpty = Math.abs(from.ytdActual) < 1;
        out.push({
          kind: "moved", lineKey: line, month: M, tier: homeEmpty || cam ? "fix" : "look", amount: amt,
          sig: `moved|${v}|${home.line}|${line}`,
          reason: `${book.name} ${money(amt)} posted to ${account} ${disp(line)} — ${where} it billed ${disp(home.line)} every month (~${money(home.usual)}, ${home.months} months)${homeEmpty ? `, which has nothing posted this year` : ""}. Likely miscoded — move it to ${disp(home.line)}.${cam}`,
        });
      }
    }
  }

  // ── ALREADY RECLASSED (owner, 12/2026: "the reclasses i made for 2300 are
  // still showing up"). A reclass is a journal entry in a LATER month — the
  // vendor's own charge still sits in the month it posted, so the check above
  // keeps finding it. A move is cleared once the line it landed on carries a
  // credit for the same money, in that month or after: one credit for the
  // whole amount, or one per charge.
  const creditsOn = (lineKey: string, from: number) => {
    const out: number[] = [];
    for (const [acct, rows] of Object.entries(cy ?? {})) {
      if (lineOf.get(acct)?.key !== lineKey) continue;
      for (const t of rows) if (t.month && t.month >= from && t.month <= period && t.amount < 0) out.push(-t.amount);
    }
    return out;
  };
  const near = (a: number, b: number) => Math.abs(a - b) <= 1;
  for (const [home, list] of movedFrom) {
    movedFrom.set(home, list.filter((r) => {
      const credits = creditsOn(r.to, Math.min(...r.months));
      const lump = credits.some((c) => near(c, r.total ?? 0));
      const left = [...credits];
      const each = (r.amounts ?? []).every((a) => {
        const i = left.findIndex((c) => near(c, a));
        if (i < 0) return false;
        left.splice(i, 1);
        return true;
      });
      if (!lump && !each) return true;
      const sig = `moved|${r.vendor}|${home}|${r.to}`;
      for (let i = out.length - 1; i >= 0; i--) if (out[i].sig === sig) out.splice(i, 1);
      return false;
    }));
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
        kind: "unposted", lineKey: l.key, month: period, tier: "fix", amount: ytdBudget, sig: `unposted|${l.key}`,
        reason: `${head} ${vendorName} (~${money(m.usual)}/mo) — ${m.lastYear ? "billed here last year" : "billed here earlier"} — is posting to ${m.account} ${disp(m.to)} instead (${monthRange(m.months)}). Likely miscoded — reclass it here.`,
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
        kind: "unposted", lineKey: l.key, month: period, tier: "look", amount: ytdBudget, sig: `unposted|${l.key}`,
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
      kind: "unposted", lineKey: l.key, month: period, tier: "look", amount: ytdBudget, sig: `unposted|${l.key}`,
      reason: best
        ? `${head} Possibly: ${best.name} posts ~${money(best.usual)}/mo to ${disp(best.line)} (${monthRange(best.months)}) — check it isn't this line's charge.`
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
      // ALREADY CAPITALIZED (Randy, 12/2026: 9510's $121,000 HDL invoice was
      // "reclassed. Half to 1430 and half to 1440"): the line carries credits
      // from the invoice's month on that add back to it — one, or up to three
      // (a split) — so it has been moved off the line.
      const credits: number[] = [];
      for (const [acct, rows] of Object.entries(cy)) {
        if (!owned.has(acct)) continue;
        for (const t of rows) if (t.month && t.month >= inv.month && t.month <= period && t.amount < 0) credits.push(-t.amount);
      }
      if (sumsTo(credits, inv.amount, 3)) continue;
      const recoverable = l.role === "reimbursable-expense";
      const when = inv.date ? new Date(`${inv.date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : MON[inv.month - 1];
      out.push({
        kind: "capitalize", lineKey: l.key, month: inv.month, tier: "look", amount: inv.amount,
        sig: `capitalize|${foldVendor(inv.vendor)}|${inv.ref || inv.date}|${Math.round(inv.amount)}`,
        reason: `Should this be capitalized? ${inv.vendor || "A charge"} ${money(inv.amount)} on ${when} (${inv.account}) — "${inv.desc.slice(0, 90)}". A replacement, new installation or major project this size usually goes to a capital account (14xx) and is depreciated${recoverable ? ", and left on a recoverable line it inflates the tenants' CAM" : ""}.`,
      });
    }
  }
  // ── The same vendor's history on one line across both years, month by
  //    month: index 0–11 last year, 12–23 this year. ────────────────────────
  const seriesOf = (v: string, line: string) => {
    const amt = new Array(24).fill(0), cnt = new Array(24).fill(0);
    const put = (bk: VendorBook | undefined, off: number) => {
      for (const [mo, a] of bk?.byLine.get(line) ?? []) amt[off + mo - 1] += a;
      for (const [mo, c] of bk?.counts.get(line) ?? []) cnt[off + mo - 1] += c;
    };
    put(pyBooks.get(v), 0);
    put(cyBooks.get(v), 12);
    return { amt, cnt };
  };
  const monName = (idx: number) => `${MON[idx % 12]}${idx < 12 ? " last year" : ""}`;
  const postedAnywhere = (v: string, M: number) =>
    [...(cyBooks.get(v)?.byLine.values() ?? [])].some((m) => Math.abs(m.get(M) ?? 0) >= 1);

  // Every vendor of either year — one that stopped altogether in January
  // is a missing bill too.
  for (const v of new Set([...cyBooks.keys(), ...pyBooks.keys()])) {
    const book = (cyBooks.get(v) ?? pyBooks.get(v))!;
    const lineKeys = new Set([...(cyBooks.get(v)?.byLine.keys() ?? []), ...(pyBooks.get(v)?.byLine.keys() ?? [])]);
    for (const line of lineKeys) {
      const l = byKey.get(line)!;
      const { amt, cnt } = seriesOf(v, line);
      const acct = [...(cyBooks.get(v)?.accounts.get(line) ?? pyBooks.get(v)?.accounts.get(line) ?? [])][0] ?? "";

      // ── MISSING BILL: billed every month, then a month with nothing from
      //    this vendor anywhere. Seasonal lines (snow, grounds) are skipped.
      if (!isSnowLine(l) && !isGroundsLine(l)) {
        for (let M = 1; M <= period; M++) {
          const i = 11 + M;
          if (i < 4 || postedAnywhere(v, M)) continue;
          // The month just posted is not judged (12/9/26 audit): bills for it
          // keep arriving after it is first imported — it is asked next month.
          if (M === period) continue;
          if (![1, 2, 3].every((k) => amt[i - k] >= MOVED_MIN_DOLLARS)) continue;
          const first = amt.findIndex((a) => a >= MOVED_MIN_DOLLARS);
          const span = amt.slice(first, i);
          if (span.length < 4 || span.filter((a) => a >= MOVED_MIN_DOLLARS).length / span.length < 0.9) continue;
          const usual = median(span.filter((a) => a >= MOVED_MIN_DOLLARS));
          // Caught up the month after (two bills, or about twice the amount).
          if (M < period && (cnt[i + 1] >= 2 || amt[i + 1] >= usual * 1.6)) continue;
          const latest = M === period;
          out.push({
            kind: "missing-bill", lineKey: line, month: M, tier: "look", amount: usual, sig: `missing|${v}|${line}|${M}`,
            reason: `Missing bill? ${book.name} has billed ${disp(line)} (${acct}) every month (~${money(usual)}) — nothing from ${book.name} in ${MON[M - 1]}${latest ? " yet" : ""}.`,
          });
        }
      }

      // ── PRICE CHANGE: a flat fee 3+ months running, then a new amount.
      for (let M = 1; M <= period; M++) {
        const i = 11 + M;
        if (cnt[i] !== 1 || amt[i] < MOVED_MIN_DOLLARS) continue;
        const fee = amt[i - 1];
        const flat = (a: number, k: number) => cnt[k] === 1 && Math.abs(a - fee) <= Math.max(5, fee * 0.01);
        let run = 0;
        for (let k = i - 1; k >= 0 && flat(amt[k], k); k--) run++;
        if (run < 3 || fee < MOVED_MIN_DOLLARS) continue;
        const diff = amt[i] - fee;
        if (Math.abs(diff) < Math.max(50, fee * 0.05)) continue;
        const pct = Math.round((Math.abs(diff) / fee) * 100);
        out.push({
          kind: "price-change", lineKey: line, month: M, tier: "look", amount: Math.abs(diff) * 12,
          sig: `price|${v}|${line}|${Math.round(amt[i])}`,
          reason: `Price change: ${book.name} went from ${money(fee)} to ${money(amt[i])}/mo in ${MON[M - 1]} (${diff > 0 ? "+" : "-"}${pct}%, ~${money(diff * 12)} a year) on ${disp(line)} — a flat ${money(fee)} for ${run} months before (since ${monName(i - run)}). Confirm the new rate against the contract.`,
        });
      }
    }
  }

  // Several regular vendors all missing the same month is a month not fully
  // posted yet, not several missed bills — one finding each would bury the
  // list. Leave it to the posted-through check.
  const missingByMonth = new Map<number, number>();
  for (const f of out) if (f.kind === "missing-bill") missingByMonth.set(f.month, (missingByMonth.get(f.month) ?? 0) + 1);
  for (let i = out.length - 1; i >= 0; i--) {
    if (out[i].kind === "missing-bill" && (missingByMonth.get(out[i].month) ?? 0) >= MISSING_MONTH_CAP) out.splice(i, 1);
  }

  // ── DUPLICATE: the same vendor, amount and account twice — the same
  //    invoice #, or within three days — and no reversal. Every expense and
  //    capital account, so a double-paid project is caught too. ─────────────
  const anyExpense = new Set(lines.filter((l) => EXPENSE_ROLES.has(l.role) || l.role === "capital").flatMap((l) => l.accounts));
  const lineByAcct = new Map<string, CodingLine>();
  for (const l of lines) for (const a of l.accounts) if (!lineByAcct.has(a)) lineByAcct.set(a, l);
  for (const [acct, rows] of Object.entries(cy)) {
    if (!anyExpense.has(acct)) continue;
    const groups = new Map<string, GlTransaction[]>();
    for (const t of rows) {
      if (!t.month || t.month > period) continue;
      const v = foldVendor(t.vendor);
      if (!v || NOT_A_VENDOR.test(v) || Math.abs(t.amount) < DUPLICATE_MIN_DOLLARS) continue;
      const k = `${v}|${Math.round(Math.abs(t.amount) * 100)}`;
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(t);
    }
    for (const [k, ts] of groups) {
      const pos = ts.filter((t) => t.amount > 0).sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
      const neg = ts.filter((t) => t.amount < 0).length;
      if (pos.length - neg < 2) continue; // reversed — nets back
      // The vendor bills this exact amount in many months — a schedule, not a repeat.
      if (new Set(pos.map((t) => t.month)).size >= 3) continue;
      for (let a = 0; a < pos.length; a++) {
        for (let b = a + 1; b < pos.length; b++) {
          const x = pos[a], y = pos[b];
          const sameRef = !!x.ref && x.ref === y.ref;
          const days = x.date && y.date ? Math.abs(Date.parse(y.date) - Date.parse(x.date)) / 86_400_000 : 99;
          if (!sameRef && days > 3) continue;
          // Two charges that SAY different things are two bills (12/9/26
          // audit): the ref can be a check / batch number, so two months'
          // fees paid on one check shared it and read as "paid twice".
          const what = (t: GlTransaction) => foldVendor((t.description ?? "").split(" — ").slice(1).join(" ") || t.description);
          if (what(x) && what(y) && what(x) !== what(y)) continue;
          const l = lineByAcct.get(acct);
          if (!l) continue;
          const d = (t: GlTransaction) => t.date ? new Date(`${t.date}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : MON[t.month - 1];
          out.push({
            kind: "duplicate", lineKey: l.key, month: y.month, tier: sameRef ? "fix" : "look", amount: y.amount,
            sig: `dup|${k}|${x.ref}|${y.ref}|${x.date}|${y.date}`,
            reason: `Possibly paid twice: ${(y.vendor ?? "").trim()} ${money(y.amount)} on ${acct} — ${d(x)} and ${d(y)}${sameRef ? `, both invoice # ${x.ref}` : x.ref || y.ref ? ` (refs ${x.ref || "—"} and ${y.ref || "—"})` : ""}. Check AvidXchange / Skyline AP; if it was paid twice, ask the vendor for a credit and reverse one.`,
          });
          break;
        }
      }
    }
  }
  return out;
}

/** The findings that belong on a statement for `period`: unposted is judged
 *  through the period; moved and capitalize are that month's. */
export function findingsForPeriod(all: CodingFinding[], period: number): CodingFinding[] {
  return all.filter((f) => f.month === period);
}

/** Do up to `max` of these amounts add to `target` (within $1)? A reclass is
 *  one credit or a split of a few. */
export function sumsTo(amounts: number[], target: number, max: number): boolean {
  const xs = amounts.filter((a) => a > 0 && a <= target + 1).slice(0, 60);
  const go = (from: number, left: number, n: number): boolean => {
    if (Math.abs(left) <= 1) return true;
    if (n === 0 || left < -1) return false;
    for (let i = from; i < xs.length; i++) if (go(i + 1, left - xs[i], n - 1)) return true;
    return false;
  };
  return go(0, target, max);
}
