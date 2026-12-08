// The month's review checklist, as one printable workbook.
//
// Every property's open items in ONE list you can print, carry around, and tick
// off — which is the whole point. The Review page's old Excel export was a flat
// grid of flagged lines that dropped the not-posted issues entirely, so the
// thing most likely to be a real error was the thing missing from the file.
//
// THREE KINDS OF ITEM, and the order between them is deliberate — the first
// two are errors of FACT, the third is a judgement call:
//   MISSING  — a line that should carry a figure and reads ~$0 (a budgeted
//              expense, a scheduled debt payment). That is an error of
//              omission: the statement is not finished. These lead.
//   BILLING  — named tenants charged something other than what their lease
//              says, from the rent roll. Invisible to every trend check by
//              construction: the same wrong amount posts every month, so the
//              GL agrees with itself all year.
//   REVIEW   — a line that posted something that looks off. Worth a look, but
//              the statement is at least complete.
// Within each, largest dollars first, because that is the order you would work
// them in.

import ExcelJS from "exceljs";
import {
  newWorkbook, titleBlock, headerBand, footNote, freezeAbove, repeatHeader,
  sectionBar, liveSum, COLOR, FMT, FONT_NAME, PRINT_WIDE,
} from "@/lib/excel/theme";
import type { ReviewResult, ReviewProperty } from "./review";
import { flagItems, groupIssues, topIssues, KIND_LABEL, type FlagIssue } from "./flagTier";

// TO FIX (known errors — `flagTier.ts`): MISSING, BILLING, ERROR (auto-explain
// concluded a correction is needed), GL (the file doesn't tie to itself).
// TO LOOK AT: REVIEW.
type Item = {
  kind: "MISSING" | "BILLING" | "ERROR" | "GL" | "REVIEW";
  month: string;
  section: string;
  line: string;
  /** What to actually check — the auto-explain note where there is one. */
  whatToCheck: string;
  actual: number | null;
  budget: number | null;
  variance: number | null;
  /** Sort weight within a kind: how much money is at stake. */
  weight: number;
};

const HEAD = ["✓", "Type", "Month", "Section", "Line", "What to check", "Actual", "Budget", "Variance"];
const WIDTHS = [4, 10, 11, 26, 30, 62, 13, 13, 13];

function itemsFor(p: ReviewProperty): Item[] {
  const items: Item[] = [];

  for (const i of p.issues) {
    items.push({
      kind: "MISSING",
      month: i.monthLabel,
      section: i.section,
      line: i.line,
      whatToCheck: i.type === "missing-debt"
        ? `The debt schedule has a payment due this month and nothing is posted. Post it or confirm the loan is paid off.`
        : `Budgeted but nothing posted. Post the charge, or confirm it doesn't apply this year.`,
      actual: 0,
      budget: i.expected || null,
      variance: i.expected ? -i.expected : null,
      weight: Math.abs(i.expected),
    });
  }

  if ((p.tieOut?.mismatches ?? 0) > 0) {
    items.push({
      kind: "GL", month: "", section: "", line: "General Ledger",
      whatToCheck: `The imported GL doesn't tie to its own ending balances on ${p.tieOut!.mismatches} account${p.tieOut!.mismatches === 1 ? "" : "s"} — re-run the Detailed GL in Skyline for the year to date and re-import it.`,
      actual: null, budget: null, variance: null, weight: Number.MAX_SAFE_INTEGER,
    });
  }

  for (const l of p.lines) {
    for (const mo of l.months) {
      // A BILLING mismatch is never displaced by a note. The note is an
      // opinion about why a line moved; this is the list of tenants who were
      // charged the wrong amount, which is the thing you work from. Where a
      // month has both, both are shown — billing first, because it names
      // something to go and fix rather than something to go and look at.
      const trendHalf = mo.note?.trim() || mo.flags.filter((f) => f !== mo.billing).join("; ");
      const whatToCheck = [mo.billing, trendHalf].filter(Boolean).join(" — ")
        || "Looks off this month.";
      items.push({
        kind: mo.billing ? "BILLING" : mo.verdict === "fix" ? "ERROR" : "REVIEW",
        month: mo.monthLabel,
        section: l.section,
        line: l.line,
        whatToCheck,
        actual: mo.actual,
        budget: mo.budget,
        variance: mo.variance,
        weight: Math.abs(mo.variance ?? mo.actual ?? 0),
      });
    }
  }

  // MISSING and BILLING are errors of FACT — a figure that should be there and
  // is not, a tenant charged the wrong amount. They sort above REVIEW, which is
  // a judgement call about whether a movement matters.
  const rank = (k: Item["kind"]) => ({ GL: 0, MISSING: 1, BILLING: 2, ERROR: 3, REVIEW: 4 } as const)[k];
  items.sort((a, b) => rank(a.kind) - rank(b.kind) || b.weight - a.weight);
  return items;
}

// ISSUES, NOT MONTHS (owner, 12/2026: "its not practical to go through 1300
// lines … just call out the most important stuff"). The workbook opens on the
// TOP PRIORITIES — the issues most worth the time — then every issue once by
// property; the month-by-month list is last, for reference.
//
// EVERY FIGURE TRACES TO THE GL (owner, 12/8/26: "if i tell randy to look at it
// then he needs to know what the number is"). Each issue names the GL
// account(s) and shows what POSTED, the budget and the difference; an issue
// spanning several months is a total row (live SUMs) with a row per month
// under it, so the total adds up from figures that can be found in the GL.
const ISSUE_HEAD = ["✓", "#", "Property", "Line", "GL account", "Issue", "Month", "Posted in GL", "Budget", "Over / (under)", "Why", "What to do"];
const ISSUE_WIDTHS = [4, 4, 24, 24, 13, 14, 14, 13, 12, 13, 52, 40];

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const accountsText = (a?: string[]) => !a?.length ? "" : a.length <= 3 ? a.join("\n") : `${a.slice(0, 3).join("\n")}\n+${a.length - 3} more`;

function issueSheet(wb: ExcelJS.Workbook, name: string, title: string, meta: (string | null)[], issues: FlagIssue[], byProp: boolean) {
  const ws = wb.addWorksheet(name, { pageSetup: { ...PRINT_WIDE } });
  ws.columns = ISSUE_WIDTHS.map((width) => ({ width }));
  const headerRow = titleBlock(ws, { entity: "Korman Commercial Properties", document: title, meta, width: ISSUE_HEAD.length });
  headerBand(ws, headerRow, ISSUE_HEAD);
  let r = headerRow + 1;
  const put = (row: ExcelJS.Row, c: number, v: ExcelJS.CellValue, fmt?: string, font?: Partial<ExcelJS.Font>) => {
    const cell = row.getCell(c);
    cell.value = v;
    cell.font = { name: FONT_NAME, size: 10, color: { argb: COLOR.text }, ...font };
    if (fmt) { cell.numFmt = fmt; cell.alignment = { horizontal: "right", vertical: "top" }; }
    else cell.alignment = { wrapText: true, vertical: "top" };
    return cell;
  };
  const num = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? null : Math.round(v));
  const groups = byProp
    ? [...issues.reduce((m, x) => m.set(x.propertyKey, [...(m.get(x.propertyKey) ?? []), x]), new Map<string, FlagIssue[]>()).values()]
        .sort((a, b) => a[0].propertyCode.localeCompare(b[0].propertyCode))
    : [issues];
  let n = 0;
  for (const g of groups) {
    if (byProp) {
      const fix = g.filter((x) => x.tier === "fix").length;
      sectionBar(ws, r, `${g[0].propertyCode} — ${g[0].propertyName}   ·   ${g.length} issue${g.length === 1 ? "" : "s"}${fix ? `, ${fix} to fix` : ""}`, ISSUE_HEAD.length);
      r++;
    }
    for (const x of g) {
      const row = ws.getRow(r);
      const box = row.getCell(1);
      box.border = { top: { style: "thin", color: { argb: COLOR.border } }, left: { style: "thin", color: { argb: COLOR.border } }, bottom: { style: "thin", color: { argb: COLOR.border } }, right: { style: "thin", color: { argb: COLOR.border } } };
      put(row, 2, ++n);
      put(row, 3, `${x.propertyCode} · ${x.propertyName}`);
      put(row, 4, x.line, undefined, { bold: true });
      put(row, 5, accountsText(x.items.find((i) => i.accounts?.length)?.accounts));
      put(row, 6, KIND_LABEL[x.kind], undefined, { bold: true, color: { argb: x.tier === "fix" ? COLOR.negative : COLOR.warn } });
      put(row, 11, x.note && x.items.length === 1 ? `${x.why} — ${x.note}` : x.why);
      put(row, 12, x.todo);
      const months = x.kind === "gl-tie" ? [] : [...x.items].filter((i) => i.period != null).sort((a, b) => (a.period ?? 0) - (b.period ?? 0));
      if (months.length <= 1) {
        const i = months[0];
        put(row, 7, x.monthsLabel);
        if (i) {
          put(row, 8, num(i.actual), FMT.money);
          put(row, 9, num(i.budget), FMT.money);
          put(row, 10, num(i.variance), FMT.money);
        }
        r++;
        continue;
      }
      // Total row over the months listed under it.
      put(row, 7, `${x.monthsLabel} (${x.months.length} mo)`, undefined, { bold: true });
      const first = r + 1, last = r + months.length;
      const col = (c: string, vals: (number | null)[]) => {
        const v = vals.filter((z): z is number => z != null);
        return v.length ? liveSum(`${c}${first}:${c}${last}`, v.reduce((a, b) => a + b, 0), v) : null;
      };
      put(row, 8, col("H", months.map((i) => num(i.actual))), FMT.money, { bold: true });
      put(row, 9, col("I", months.map((i) => num(i.budget))), FMT.money, { bold: true });
      put(row, 10, col("J", months.map((i) => num(i.variance))), FMT.money, { bold: true });
      r++;
      for (const i of months) {
        const sub = ws.getRow(r);
        const muted = { color: { argb: COLOR.muted } };
        put(sub, 7, `   ${MON[(i.period ?? 1) - 1]}`, undefined, muted);
        put(sub, 8, num(i.actual), FMT.money);
        put(sub, 9, num(i.budget), FMT.money);
        put(sub, 10, num(i.variance), FMT.money);
        if (i.why && i.why !== x.why.replace(/^\w{3}: /, "")) put(sub, 11, i.why, undefined, muted);
        r++;
      }
    }
    if (byProp) r++;
  }
  if (!issues.length) {
    const cell = ws.getCell(headerRow + 1, 1);
    cell.value = "Nothing to resolve.";
    cell.font = { name: FONT_NAME, size: 11, italic: true, color: { argb: COLOR.positive } };
  }
  freezeAbove(ws, headerRow);
  repeatHeader(ws, headerRow);
  return { ws, end: r };
}

export async function buildReviewChecklistXlsx(data: ReviewResult): Promise<Buffer> {
  const wb = newWorkbook();
  const issues = groupIssues(flagItems(data));
  const top = topIssues(issues);
  const fix = issues.filter((x) => x.tier === "fix").length;
  const prepared = `Prepared ${new Date(data.generatedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}`;
  const t = issueSheet(wb, "Top Priorities", `Operating Statements — top priorities · ${data.year}`, [
    `The ${top.length} issue${top.length === 1 ? "" : "s"} most worth the time — dollars at stake × how sure the finding is`,
    `${issues.length} issues in all on the next tab`, prepared,
  ], top, false);
  footNote(t.ws, t.end + 1,
    "Each issue is listed once. Posted in GL is the line's total in the GL account(s) shown for that month; an issue over several months has a row per month under its total. Known errors (red) weigh more than things that only look off (amber). " +
    "Dismissing an item on the statement or in Flags to Investigate drops it from the next list.", ISSUE_HEAD.length, 24);
  issueSheet(wb, "All Issues", `Operating Statements — every issue · ${data.year}`, [
    `${issues.length} issue${issues.length === 1 ? "" : "s"}`, `${fix} to fix · ${issues.length - fix} to look at`, prepared,
  ], issues, true);
  const ws = wb.addWorksheet("Month Detail", { pageSetup: { ...PRINT_WIDE } });
  ws.columns = WIDTHS.map((width) => ({ width }));

  const withItems = data.properties
    .map((p) => ({ p, items: itemsFor(p) }))
    .filter((x) => x.items.length > 0);

  const total = withItems.reduce((s, x) => s + x.items.length, 0);
  const missing = withItems.reduce((s, x) => s + x.items.filter((i) => i.kind === "MISSING").length, 0);
  const billing = withItems.reduce((s, x) => s + x.items.filter((i) => i.kind === "BILLING").length, 0);
  const toFix = withItems.reduce((s, x) => s + x.items.filter((i) => i.kind !== "REVIEW").length, 0);

  const headerRow = titleBlock(ws, {
    entity: "Korman Commercial Properties",
    document: `Operating Statements — items to resolve · ${data.year}`,
    meta: [
      `${total} item${total === 1 ? "" : "s"} across ${withItems.length} propert${withItems.length === 1 ? "y" : "ies"}`,
      missing ? `${missing} missing / not posted` : null,
      billing ? `${billing} billing mismatch${billing === 1 ? "" : "es"}` : null,
      `${toFix} to fix · ${total - toFix} to look at`,
      `Prepared ${new Date(data.generatedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}`,
    ],
    width: HEAD.length,
  });
  headerBand(ws, headerRow, HEAD);

  let r = headerRow + 1;
  for (const { p, items } of withItems) {
    const miss = items.filter((i) => i.kind === "MISSING").length;
    const bill = items.filter((i) => i.kind === "BILLING").length;
    sectionBar(
      ws, r,
      `${p.propertyCode} — ${p.propertyName}   ·   ${items.length} item${items.length === 1 ? "" : "s"}` +
      (miss ? `, ${miss} missing` : "") +
      (bill ? `, ${bill} billing` : "") +
      (p.coverage?.behind ? `   ·   GL only through ${p.latestMonthLabel}` : ""),
      HEAD.length,
    );
    r++;

    for (const it of items) {
      const row = ws.getRow(r);
      const put = (c: number, v: ExcelJS.CellValue, fmt?: string, font?: Partial<ExcelJS.Font>) => {
        const cell = row.getCell(c);
        cell.value = v;
        cell.font = { name: FONT_NAME, size: 10, color: { argb: COLOR.text }, ...font };
        if (fmt) { cell.numFmt = fmt; cell.alignment = { horizontal: "right" }; }
        return cell;
      };

      // A real box to tick with a pen. Bordered on every side so it reads as a
      // box on paper rather than as an empty cell.
      const box = row.getCell(1);
      box.value = null;
      box.border = {
        top: { style: "thin", color: { argb: COLOR.border } },
        left: { style: "thin", color: { argb: COLOR.border } },
        bottom: { style: "thin", color: { argb: COLOR.border } },
        right: { style: "thin", color: { argb: COLOR.border } },
      };

      const isMissing = it.kind === "MISSING" || it.kind === "GL";
      const isBilling = it.kind === "BILLING" || it.kind === "ERROR";
      put(2, it.kind, undefined, { bold: true, color: { argb: isMissing || isBilling ? COLOR.negative : COLOR.warn } });
      put(3, it.month);
      put(4, it.section);
      put(5, it.line, undefined, { bold: true });
      const what = put(6, it.whatToCheck);
      what.alignment = { wrapText: true, vertical: "top" };
      put(7, it.actual, FMT.money);
      put(8, it.budget, FMT.money);
      put(9, it.variance, FMT.money);

      // An error of fact is not a swing — tint the row so it stands out on a
      // printed page that is otherwise uniform.
      if (isMissing || isBilling) for (let c = 2; c <= HEAD.length; c++) {
        row.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: COLOR.warnTint } };
      }
      row.alignment = { vertical: "top" };
      r++;
    }
    r++; // a blank line between properties
  }

  if (total === 0) {
    const cell = ws.getCell(headerRow + 1, 1);
    cell.value = "Nothing to resolve — every posted line reconciles and nothing budgeted is missing.";
    cell.font = { name: FONT_NAME, size: 11, italic: true, color: { argb: COLOR.positive } };
    ws.mergeCells(headerRow + 1, 1, headerRow + 1, HEAD.length);
    r = headerRow + 3;
  }

  freezeAbove(ws, headerRow);
  repeatHeader(ws, headerRow);
  footNote(
    ws, r + 1,
    "MISSING = a line that should carry a figure and reads $0 — the statement isn't finished until it's posted or ruled out. " +
    "BILLING = the named tenants were charged something other than what the rent roll says their lease calls for; open the line's GL detail to see them suite by suite. " +
    "ERROR = auto-explain read the charges and found one to correct (recode, capitalize, duplicate, missing bill). GL = the imported file doesn't tie to its own balances. " +
    "MISSING, BILLING, ERROR and GL are TO FIX — known errors. " +
    "REVIEW = TO LOOK AT: a line that moved against its own history; off budget alone is never listed. Dismissing an item on the statement or in Flags to Investigate drops it from next month's list. " +
    "Only variances of $500 or more are listed; anything smaller isn't worth the time.",
    HEAD.length, 32,
  );

  return Buffer.from(await wb.xlsx.writeBuffer());
}
