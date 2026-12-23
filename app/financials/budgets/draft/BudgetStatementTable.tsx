"use client";
import { vendorDisplayName } from "@/lib/checkRequests/vendorName";
import { capexFor, capexAmountIn } from "@/lib/cam/retail/capex";
import { StatusBanner } from "@/app/components/StatusBanner";
import { abbrev } from "@/lib/ui/abbrev"; // the grid always uses the short forms
import { ChevronDown, ChevronRight } from "lucide-react";

// The draft budget, laid out as a FULL-YEAR OPERATING STATEMENT.
//
// A budget is read the way the statement it will be measured against is read:
// the same Revenues / Operating Expenses / NOI / Capital / Debt Service ladder,
// a column for every month, then the year. So this deliberately copies the
// operating statement's Full-Year grid (`FullYearTable` in
// app/financials/operating-statements/page.tsx) — the same header metrics,
// section bands, subtotal and rollup rows — rather than a card per section
// showing one annual figure, which hid the monthly shape the budget is made of
// (a tax bill in May and November, a premium in March, snow in winter).
//
// Beside the year: this year's forecast (what it is grown from) and the change,
// so every line is read against where it is coming from. Each line carries the
// small pill saying WHERE its months came from — leases, a figure someone
// entered, the recovery estimate, or the default — and clicking its NAME opens
// the line's trailing years.
//
// Every month is TYPEABLE (for Drew / admin): click a cell, type, Tab to the
// next month. A typed month replaces only that month and is tinted so it reads
// as a decision rather than a computation; clearing it hands the month back to
// the computed figure. Typing into the Budget column spreads an annual evenly.
// The three Budget Inputs lines (taxes, insurance, building maintenance) are
// NOT typeable here — their owners key them on /budget-inputs, and two places
// to set one figure is how they would disagree. Nor are the CAM / INS / RET
// recovery lines: they are Step 3's tenant totals, and a typed month would
// break the tie to the tenants and their methodology. Nor is rent, or the TI
// and commissions the deals carry — those are Step 1's leases and decisions.

import { termYearsMonths } from "@/lib/commissions";
import { Fragment, useEffect, useRef, useState } from "react";
import { Pill, TONE_AMBER, TONE_BLUE, TONE_GREEN, TONE_NEUTRAL, type PillTone } from "@/app/components/Pill";
import { SourceBadge } from "./SourceBadge";
import { SourceIcon, SourceIconButton } from "./SourceIcon";
import { CleaningRatesEditor } from "./CleaningRatesEditor";
import { DebtIcon } from "./DebtDetail";
import { DISTRIBUTIONS_SECTION, DISTRIBUTIONS_LABEL, OPENING_LABEL } from "@/lib/financials/budgets/cashForecast";
import type { Behind, BudgetDraft, BudgetDraftLine, BudgetDraftSection } from "@/lib/financials/budgets/draft";
import type { SectionRole } from "@/lib/financials/operating-statements/types";
import { NoteMark, type LineNote } from "./LineNote";
import { HoverCard, type TipRow } from "@/app/components/HoverCard";
import { changeTone } from "@/lib/financials/budgets/changeTone";
import { negativeLines } from "@/lib/financials/budgets/negativeLines";
import { rowIsEmpty, staysWhenEmpty } from "@/lib/financials/budgets/emptyRows";
import { snowYearsText } from "@/lib/financials/budgets/snowAverage";
import { recoveryCategory, recoveryMakeup, tenantLabel, SPEC_TENANT, CATEGORY_LABEL, type RecoveryCategory } from "@/lib/financials/budgets/recoveryMakeup";
import { RecoveryMakeupModal } from "./RecoveryMakeupModal";
import { OccupancyBySuiteModal } from "./OccupancyBySuiteModal";
import { PropertyBreakdownModal } from "./PropertyBreakdownModal";
import { feeGroupOf } from "@/lib/financials/budgets/feeGroups";
import { RATE_ACCOUNT, type VacancyUtilities } from "@/lib/financials/budgets/vacancyUtilities";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const COLOR_BRAND = "var(--c-0b4a7d)";
// THE TABLE LOOKS LIKE THE OPERATING BUDGETS PAGE (app/financials/budgets/
// page.tsx — `BudgetTableColgroup`, `BudgetLineRow`, `SubtotalCard`,
// `GroupHeader`): a card per section under a brand group heading, the global
// table cells, every other month column tinted, fixed percentage columns so
// each card's months line up with the next, and the cross-section totals in
// their own brand-bordered cards. The draft is the budget before it is
// published there, so the two must read as the same document.
const MONTH_TINT = "rgba(15,23,42,0.035)";
// Line as snug as the labels allow (they ellipsize, full name on hover), so the
// grid fits without a horizontal scroll: at the 1,090px floor a month is still
// the ~57px a six-figure month needs.
const COL_PCT = { line: 15, month: 5.5, budget: 7.6, reproj: 6.8, change: 4.6 };
/** The condo pays these lines from the building's dues (owner, 12/21/26):
 *  grouped at the foot of the section, the figures one band reading INCLUDED
 *  IN CONDO DUES, so an empty line never reads as something left out. */
function CondoPaidRows({ lines }: { lines: BudgetDraftLine[] }) {
  if (!lines.length) return null;
  // A line the building's GL carried this year keeps its reprojection beside
  // the band, so the section's comparison column still adds up.
  const withBasis = lines.some((l) => Math.abs(l.basisTotal || 0) >= 0.5);
  return (
    <>
      {lines.map((l, i) => (
        <tr key={"condo:" + l.label + l.mask}>
          <td style={{ ...lab, color: "var(--muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{l.label}</td>
          {i === 0 && (
            <td colSpan={withBasis ? 13 : 15} rowSpan={lines.length} style={{ textAlign: "center", verticalAlign: "middle", borderLeft: "1px dashed var(--hairline)", borderRight: "1px dashed var(--hairline)" }}>
              <span style={{ fontSize: 20, fontWeight: 800, letterSpacing: "0.32em", color: "var(--brand)", opacity: 0.22, whiteSpace: "nowrap", userSelect: "none" }}>
                INCLUDED IN CONDO DUES
              </span>
            </td>
          )}
          {withBasis && (
            <>
              <td style={{ ...num, fontStyle: "italic", color: "var(--muted)" }}>
                {Math.abs(l.basisTotal || 0) < 0.5 ? <span>–</span> : money0(l.basisTotal)}
              </td>
              <td style={num} />
            </>
          )}
        </tr>
      ))}
    </>
  );
}

function Colgroup() {
  return (
    <colgroup>
      <col style={{ width: `var(--grid-line, ${COL_PCT.line}%)` }} />
      {MONTHS.map((m, i) => <col key={m} style={{ width: `var(--grid-month, ${COL_PCT.month}%)`, ...(i % 2 === 0 ? { background: MONTH_TINT } : {}) }} />)}
      <col style={{ width: `${COL_PCT.budget}%` }} />
      <col style={{ width: `${COL_PCT.reproj}%` }} />
      <col style={{ width: `${COL_PCT.change}%` }} />
    </colgroup>
  );
}
const TABLE: React.CSSProperties = { tableLayout: "fixed", width: "100%", minWidth: "var(--grid-min, 1090px)" };
const num: React.CSSProperties = { textAlign: "right", fontVariantNumeric: "tabular-nums", fontSize: "var(--fs-12)", whiteSpace: "nowrap", verticalAlign: "middle", paddingLeft: 6, paddingRight: 6 };
const lab: React.CSSProperties = { textAlign: "left", verticalAlign: "middle", fontSize: "var(--fs-14)" };
const headR: React.CSSProperties = { textAlign: "right", whiteSpace: "nowrap" };

const money0 = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");
/** $49.1K / $1.25M — a big total's short form. */
const moneyK = (n: number) => {
  const a = Math.abs(n), sign = n < 0 ? "-$" : "$";
  if (a >= 999_500) return `${sign}${(a / 1e6).toFixed(2)}M`;
  if (a >= 1_000) return `${sign}${(a / 1e3).toFixed(1)}K`;
  return money0(n);
};
/** Totals (subtotal rows, the total cards) in full on a wide window and as
 *  $49.1K when the grid is narrow (owner: "if its a big enough window show it
 *  fully") — `.mk-*` in globals.css, switched on `.money-scope`. */
const Big = ({ n }: { n: number }) => (
  <><span className="mk-full">{money0(n)}</span><span className="mk-short">{moneyK(n)}</span></>
);
const sum = (a: number[]) => a.reduce((s, n) => s + (n || 0), 0);
const addInto = (acc: number[], xs: number[]) => { for (let i = 0; i < 12; i++) acc[i] += xs[i] || 0; };

type Variant = "line" | "sub" | "subtotal" | "rollup" | "rollupStrong";
type Line = BudgetDraftSection["lines"][number];
/** Which cell is open for typing: a line key and a month (12 = the Budget column). */
type EditAt = { row: string; m: number } | null;
/** A "+3%" / "Flat" / "Tax +3%" pill on a line that is $0 every month says
 *  nothing — 3% of nothing is nothing — so it is left off. Pills that name
 *  WHERE a figure comes from (Leases, Recoveries, Payroll…) stay. */

/** The Projected Bank Balance opens on the IMPORTED bank balance (Cash
 *  Analysis) rolled to Dec 31 on the reprojection (owner: "unhide the live
 *  bank balances … using current balance plus reprojections"). */
const BANK_BALANCE_SHOWN = true;
export const growthOnNothing = (source: string, months: number[]) =>
  (source === "reproj-growth" || source === "reproj-flat" || source === "ret-default" || source === "snow-avg") && months.every((v) => Math.abs(v || 0) < 0.5);

/** Nor on a line someone has typed over — a month cleared to zero included:
 *  "+3%" claims the figure was grown, and a typed month was not. The
 *  line-history popup already drops its pill the same way. */
export const growthOverTyped = (source: string, typed?: boolean[]) =>
  (source === "reproj-growth" || source === "reproj-flat" || source === "ret-default" || source === "snow-avg") && !!typed?.some(Boolean);

/** A negative figure on a revenue or expense line — almost always a miscoded
 *  credit or a typo, never a budget. Filled amber (the warn tone) to be fixed. */
const NEGATIVE_BG = "rgba(217,119,6,0.18)";
const NEGATIVE_FG = "var(--c-b45309)";
/** Light blue = a cell you can type; bold blue text = a figure someone typed. */
const INPUT_BG = "var(--input-cell)";
const TYPED_FG = "var(--input-typed)";

/** The sources whose marker is a short TEXT pill ("+3%", "Flat", "Tax +3%") —
 *  the method in a word. Everything else is an icon. */

/** A GL sub-line reads by its account NAME, as buckets and items do — the
 *  code only where two accounts on the line share a name (or there is none),
 *  since a code is how the ledger tells them apart, not how anyone reads a
 *  budget. */
function subName(y: { account: string; name?: string | null }, siblings: { name?: string | null; label?: string | null }[]): string {
  if (!y.name) return y.account;
  const clash = siblings.filter((o) => !o.label && o.name === y.name).length > 1;
  return clash ? `${y.name} (${y.account})` : y.name;
}

/** Display only — "Reimbursements" / "Reimbursable" read as "Reimb." and
 *  "Maintenance" as "Maint." so the line column stays narrow. Keys, saves and
 *  notes keep the full label. */

/** "$1,200", "1200", "(1,200)", "-1200" → a number; blank → null. */
function parseTyped(s: string): number | null | undefined {
  const t = s.trim();
  if (!t) return null;
  const neg = /^\(.*\)$/.test(t) || t.startsWith("-");
  const n = Number(t.replace(/[\s$,()]/g, "").replace(/^-/, ""));
  if (!Number.isFinite(n)) return undefined;
  return neg ? -n : n;
}

/** A grid cell being typed. DELETING the figure means $0 (owner: "i keep
 *  deleting numbers … but they reappear") — it used to mean "back to the
 *  computed figure", so the number came straight back. ↺ on the line is the
 *  way back to computed. `blankIsZero={false}` keeps the old meaning for a
 *  cell with no ↺ of its own (the opening bank balance). */
export function CellInput({ initial, onDone, blankIsZero = true }: { initial: number; onDone: (v: number | null | undefined, move: 0 | 1 | -1) => void; blankIsZero?: boolean }) {
  const [v, setV] = useState(String(Math.round(initial)));
  // Tab/Enter finish the cell and unmount it; a blur on the way out must not
  // commit it a second time.
  const done = useRef(false);
  const finish = (val: number | null | undefined, move: 0 | 1 | -1) => {
    if (done.current) return;
    done.current = true;
    onDone(val === null && blankIsZero ? 0 : val, move);
  };
  return (
    <input autoFocus value={v} inputMode="decimal"
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => finish(parseTyped(v), 0)}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.preventDefault(); finish(undefined, 0); }
        else if (e.key === "Enter") { e.preventDefault(); finish(parseTyped(v), 0); }
        else if (e.key === "Tab") { e.preventDefault(); finish(parseTyped(v), e.shiftKey ? -1 : 1); }
      }}
      style={{ width: "100%", minWidth: 64, textAlign: "right" }} />
  );
}

/** The $/SF rate on non-reimbursable utilities: an ⓘ with the working, typed in place. */
function VacancyRate({ v, canEdit, onSave }: { v: VacancyUtilities; canEdit: boolean; onSave: (cents: number | null) => void }) {
  const [open, setOpen] = useState(false);
  const tip = {
    title: "Utilities on Vacant Space — Rate",
    // The working, not just the answer: this year's line ÷ today's vacant SF
    // is the default, so both figures are shown and the rate can be checked.
    // Three figures: what the default comes from, the rate in use, the SF it
    // applies to — the working, not paragraphs about it.
    rows: [
      v.fixedDefault
        ? { label: `Default (${v.groupLabel ?? "shared"})`, value: `$${(v.defaultRate ?? 0).toFixed(2)}/SF` }
        : { label: `${v.actualSf != null ? "2026 actual" : "Utilities"} ÷ ${Math.round(v.actualSf ?? v.sfToday).toLocaleString("en-US")} ${v.actualSf != null ? "avg " : ""}vacant SF`, value: v.defaultRate != null ? `$${v.defaultRate.toFixed(2)}/SF` : "no vacancy" },
      { label: v.rateTyped ? (v.scope ? `In use · typed for all ${v.groupLabel ?? "the group"}` : "In use · typed") : "In use · default", value: `$${v.rate.toFixed(2)}/SF`, color: "var(--brand)" },
      { label: "Avg vacant SF", value: Math.round(v.sf.reduce((a, n) => a + n, 0) / 12).toLocaleString("en-US") },
    ],
    footer: { label: "Each month", value: "vacant SF × rate ÷ 12" },
  };
  if (open) {
    return (
      <span style={{ width: 90, display: "inline-block" }}>
        <input autoFocus defaultValue={v.rate.toFixed(2)} inputMode="decimal" aria-label="Utilities $/SF on vacant space"
          style={{ width: "100%", textAlign: "right" }}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => { setOpen(false); const n = parseTyped(e.currentTarget.value); if (n === null) { if (v.rateTyped) onSave(null); } else if (n !== undefined && Math.abs(n - v.rate) >= 0.005) onSave(Math.round(n * 100)); }}
          onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape") setOpen(false); }} />
      </span>
    );
  }
  // An ⓘ like every other source marker; the rate is in its hover, and a
  // click types a new one.
  return (
    <HoverCard title={tip.title} rows={tip.rows} footer={canEdit ? { label: "Click to change", value: "vacant SF × rate ÷ 12" } : tip.footer} width={320} help={false}>
      <SourceIconButton kind="info" label={canEdit ? "Edit the utilities rate" : "Utilities rate"} onClick={canEdit ? () => setOpen(true) : undefined} />
    </HoverCard>
  );
}

/** Where a line worked out elsewhere on the page sends you. */
const SOURCE_WHERE: Record<string, string> = {
  "#revenue-by-tenant": "Revenue by Tenant — each tenant's recoveries, below",
  "#step-rent": "Revenues — the Rent Schedule and leasing calls, below",
};

function Row({ tag, icon, extra, label, months, total, basis, variant = "line", badge, onLabel, favorableUp, typed, rowKey, edit, setEdit, onCommit, onReset, toggle, onAccept, note, depth = 1, priorYear, priorWhat, labelNote, cellHover, totalHover, cellMark, onCellClick, flagNegative }: {
  /** The line's source marker — an ⓘ (the working, on hover) or a ↗ (worked
   *  out elsewhere). Replaces a text pill, which crowded the line name out. */
  /** Where the figure comes from, in a word (GL · Calc · +3% · Flat · Typed). */
  tag?: SourceTag;
  icon?: React.ReactNode;
  /** Rendered after the pill — the vacant-SF rate editor on utilities. */
  extra?: React.ReactNode;
  label: string; months: number[]; total: number; basis: number | null; variant?: Variant;
  badge?: { tone: PillTone; text: string }; onLabel?: () => void;
  /** Revenue-like: up is good. Expense-like: down is good. */
  favorableUp: boolean;
  typed?: boolean[];
  /** Set when the row's months can be typed. */
  rowKey?: string; edit?: EditAt; setEdit?: (e: EditAt) => void;
  onCommit?: (m: number | "all", v: number | null) => void;
  onReset?: () => void;
  /** A line with sub-lines carries a disclosure to open them. */
  toggle?: { open: boolean; onToggle: () => void };
  /** A keyed input (taxes, insurance, building maintenance) not yet entered:
   *  keep the figure as shown and mark it entered, in one click. */
  onAccept?: () => void;
  /** The line's note mark — present on every budget line. */
  note?: { note?: LineNote; auto?: string; onOpen: () => void };
  /** A sub-line's depth: 1 = a bucket or GL account, 2 = an item under it. */
  depth?: number;
  /** Set when `basis` is LAST YEAR'S BUDGET rather than the reprojection —
   *  an item has no actuals to reproject. Rendered in italics, with a hover. */
  priorYear?: number;
  /** What the italic comparison figure is, when it is not the year's budget. */
  priorWhat?: string;
  /** The budget workbook's own note on the row. */
  labelNote?: string;
  /** A month cell's breakdown, shown on hover (a recovery line's tenants). */
  cellHover?: (m: number) => { title: string; rows: TipRow[]; footer?: TipRow } | null;
  /** The Budget (year) cell's hover, where the line has one. */
  totalHover?: () => { title: string; rows: TipRow[]; footer?: TipRow } | null;
  /** A small tag under a month's figure (a recovery line's May: "at recon"). */
  cellMark?: (m: number) => string | null;
  /** Clicking a month cell (a recovery line opens its full tenant list). */
  onCellClick?: (m: number) => void;
  /** A revenue / expense line should never go negative: such a cell is
   *  filled amber so it gets fixed. */
  flagNegative?: boolean;
}) {
  const sub = variant === "sub";
  const subtotal = variant === "subtotal";
  const rowStyle: React.CSSProperties | undefined =
    subtotal ? { background: "var(--tint-brand-bg, rgba(11,74,125,0.06))", borderTop: "2px solid var(--tint-brand-line, rgba(11,74,125,0.30))" }
    : sub ? { background: "var(--tint-brand-faint, rgba(11,74,125,0.035))" }
    : undefined;
  const editable = !!rowKey && !!setEdit && !!onCommit;
  const cell = (v: number, key: string | number, extra?: React.CSSProperties, m?: number) => {
    const open = editable && m != null && edit?.row === rowKey && edit?.m === m;
    const isTyped = m != null && m < 12 && !!typed?.[m];
    const style: React.CSSProperties = {
      ...num, ...(subtotal ? { fontWeight: 800, fontSize: "var(--fs-13-5)", color: COLOR_BRAND } : {}), ...extra,
      ...(editable && m != null ? { cursor: "text", background: INPUT_BG } : {}),
      ...(isTyped ? { color: TYPED_FG, fontWeight: 800 } : {}),
      ...(flagNegative && key !== "b" && v < -0.5 ? { background: NEGATIVE_BG, color: NEGATIVE_FG, fontWeight: 800 } : {}),
      ...(open ? { padding: "2px 4px" } : {}),
    };
    const tip = open || m == null ? null : m < 12 ? (cellHover ? cellHover(m) : null) : m === 12 && totalHover ? totalHover() : null;
    const clickable = !editable && !!onCellClick && m != null && m < 12;
    const mark = m != null && m < 12 && cellMark ? cellMark(m) : null;
    const shown = Math.abs(v) < 0.5 ? <span style={{ color: "var(--muted)" }}>–</span>
      : mark ? <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", lineHeight: 1.15 }}>
          {money0(v)}<span style={{ fontSize: 9.5, fontWeight: 700, color: "var(--c-b45309)", textTransform: "uppercase", letterSpacing: "0.04em" }}>{mark}</span>
        </span>
      : subtotal ? <Big n={v} /> : money0(v);
    return (
      <td key={key} style={{ ...style, ...(clickable ? { cursor: "pointer" } : {}) }} className={(editable || clickable) && m != null ? "os-cell" : undefined}
        onClick={editable && m != null && !open ? () => setEdit!({ row: rowKey!, m }) : clickable ? () => onCellClick!(m!) : undefined}>
        {open ? (
          <CellInput initial={v} onDone={(val, move) => {
            // Only a CHANGE is a decision: tabbing across a month leaves it
            // computed. Deleting the figure is a typed $0 (CellInput).
            const changed = val === null ? isTyped : val !== undefined && Math.round(val) !== Math.round(v);
            if (changed) onCommit!(m === 12 ? "all" : m!, val as number | null);
            const next = m! + move;
            setEdit!(move !== 0 && next >= 0 && next <= 11 ? { row: rowKey!, m: next } : null);
          }} />
        ) : tip ? (
          <HoverCard title={tip.title} rows={tip.rows} footer={tip.footer} width={300} help={false}>{shown}</HoverCard>
        ) : shown}
      </td>
    );
  };
  const change = basis == null ? null : total - basis;
  const pct = change == null || Math.abs(basis ?? 0) < 0.5 ? null : (change / Math.abs(basis!)) * 100;
  const good = changeTone(total, basis, favorableUp);
  return (
    <tr style={rowStyle}>
      <td style={{ ...lab, ...(subtotal ? { fontWeight: 800, color: COLOR_BRAND, textTransform: "uppercase", letterSpacing: "0.04em", fontSize: "var(--fs-13-5)" } : {}), ...(sub ? {  paddingLeft: depth > 1 ? 46 : 26, fontSize: depth > 1 ? 11.5 : 12, ...(depth > 1 ? { color: "var(--muted)" } : {}) } : {}), whiteSpace: "nowrap", overflow: "hidden" }}>
        {/* The name and its source pill on ONE line, so every row is one row tall. */}
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        {toggle && (
          <button type="button" onClick={toggle.onToggle} aria-expanded={toggle.open} aria-label={toggle.open ? "Hide sub-lines" : "Show sub-lines"}
            style={{ border: "none", background: "transparent", cursor: "pointer", padding: 0, width: 14, flex: "0 0 14px", color: "var(--muted)", fontSize: "var(--fs-11)", lineHeight: 1 }}>
            {toggle.open ? <ChevronDown size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /> : <ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} />}
          </button>
        )}
        {!toggle && (variant === "line" || (sub && depth === 1)) && <span style={{ flex: "0 0 14px" }} />}
        {onLabel ? (
          <span role="button" tabIndex={0} onClick={onLabel} onKeyDown={(e) => { if (e.key === "Enter") onLabel(); }}
            className="os-line-name" style={{ cursor: "pointer", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{abbrev(label)}</span>
        ) : labelNote ? (
          <HoverCard title={label} width={280} rows={[]} footer={{ label: "Budget note", value: labelNote }}>
            <span style={{ borderBottom: "1px dotted var(--muted)", cursor: "default", overflow: "hidden", textOverflow: "ellipsis", minWidth: 0, display: "inline-block", maxWidth: "100%", verticalAlign: "bottom" }}>{abbrev(label)}</span>
          </HoverCard>
        ) : <span title={label} style={{ overflow: "hidden", textOverflow: "ellipsis", minWidth: 0 }}>{abbrev(label)}</span>}
        {note && <span style={{ flex: "0 0 auto", display: "inline-flex" }}><NoteMark label={label} note={note.note} auto={note.auto} onOpen={note.onOpen} /></span>}
        {/* The right side in FIXED SLOTS, so every row's tag, icon and reset sit
            in the same column down the table (owner: "align the pills … its
            all over the place"): [accept / badge] [tag] [icon] [reset]. */}
        <span style={{ marginLeft: "auto", flex: "0 0 auto", display: "inline-flex", alignItems: "center", gap: 6 }}>
          {onAccept && (
            <button type="button" onClick={onAccept} className="btn" aria-label={`Accept ${label} as shown`}
              style={{ fontSize: "var(--fs-11)", fontWeight: 700, padding: "1px 8px" }}>Accept</button>
          )}
          {badge && <Pill tone={badge.tone}>{badge.text}</Pill>}
          <span style={{ width: 46, display: "inline-flex", justifyContent: "center" }}>{tag && <SourceTagPill tag={tag} />}</span>
          <span style={{ width: 16, display: "inline-flex", justifyContent: "center" }}>{icon}{extra}</span>
          <span style={{ width: 14, display: "inline-flex", justifyContent: "center" }}>
            {onReset && typed?.some(Boolean) && (
              <button type="button" onClick={onReset} title="Reset typed months" aria-label="Reset typed months"
                style={{ border: "none", background: "transparent", color: "var(--muted)", cursor: "pointer", fontSize: "var(--fs-13)", padding: 0, lineHeight: 1 }}>↺</button>
            )}
          </span>
        </span>
        </div>
      </td>
      {months.map((m, i) => cell(m, i, undefined, i))}
      {cell(total, "t", subtotal ? { fontSize: "var(--fs-14)", fontWeight: 800 } : { fontSize: "var(--fs-14)", fontWeight: 600 }, editable || totalHover ? 12 : undefined)}
      {basis == null ? <td style={num} /> : priorYear ? (
        <td style={{ ...num, color: "var(--muted)", fontStyle: "italic" }}>
          <HoverCard title={`${priorYear} ${priorWhat ?? "budget"}`} width={260} rows={[]} footer={priorWhat === "tax bills"
            ? { label: "Compared with the year's bills — the GL books escrow-paid taxes late", value: money0(basis) }
            : { label: "Items have no reprojection", value: money0(basis) }}>
            <span>{Math.abs(basis) < 0.5 ? "–" : money0(basis)}</span>
          </HoverCard>
        </td>
      ) : cell(basis, "b", { color: "var(--muted)" })}
      <td style={{ ...num, ...(subtotal ? { fontWeight: 800 } : {}), color: good == null ? (pct != null && Math.abs(change ?? 0) >= 0.5 ? "var(--text)" : "var(--muted)") : good ? "var(--c-15803d)" : "var(--c-b91c1c)" }}>
        {pct == null ? (change == null || Math.abs(change) < 0.5 ? "–" : money0(change)) : `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`}
      </td>
    </tr>
  );
}

/** A small italic metric row — occupancy, the recovery ratio — that reads
 *  the statement rather than adding to it. Pre-formatted strings; "" = blank. */
function StatRow({ label, months, total, basis, change, changeGood, onLabel, totalStyle, monthTip }: {
  label: string; months: string[]; total: React.ReactNode; basis: string; change: string; changeGood?: boolean | null;
  /** Colours the total (the recovery ratio's amber flag). */
  totalStyle?: React.CSSProperties;
  /** A month's tenant breakdown on hover — the same card the recovery cells use. */
  monthTip?: (m: number) => { title: string; rows: TipRow[]; footer?: TipRow } | null;
  /** Makes the label a link (Occupancy SF opens the suite-by-suite view). */
  onLabel?: () => void;
}) {
  return (
    <tr>
      <td title={label} style={{ ...lab, fontWeight: 700, color: "var(--muted)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
        {onLabel ? (
          <span role="button" tabIndex={0} onClick={onLabel} onKeyDown={(e) => { if (e.key === "Enter") onLabel(); }}
            className="os-line-name" style={{ cursor: "pointer" }}>{label}</span>
        ) : label}
      </td>
      {months.map((m, i) => {
        const tip = m && monthTip ? monthTip(i) : null;
        return (
          <td key={i} style={{ ...num, fontSize: "var(--fs-13)" }}>
            {tip ? <HoverCard title={tip.title} rows={tip.rows} footer={tip.footer} width={300}><span>{m}</span></HoverCard> : m}
          </td>
        );
      })}
      <td style={{ ...num, fontSize: "var(--fs-13)", fontWeight: 700, ...totalStyle }}>{total}</td>
      <td style={{ ...num, color: "var(--muted)" }}>{basis}</td>
      <td style={{ ...num, color: changeGood == null ? "var(--muted)" : changeGood ? "var(--c-15803d)" : "var(--c-b91c1c)" }}>{change}</td>
    </tr>
  );
}

/** A brand group heading between the section cards — the Operating Budgets
 *  page's `GroupHeader`. */
function GroupHeader({ label }: { label: string }) {
  return (
    <div style={{ marginTop: 4, paddingBottom: 6, borderBottom: `2px solid ${COLOR_BRAND}`, fontSize: 18, fontWeight: 900, letterSpacing: "0.08em", textTransform: "uppercase", color: COLOR_BRAND }}>
      {label}
    </div>
  );
}

/** A cross-section total (Total Revenues, NOI, cash flow) in its own card —
 *  the Operating Budgets page's `SubtotalCard`, plus this page's reprojection
 *  and change columns. */
function RollupCard({ label, months, total, basis, favorableUp, tip }: {
  label: string; months: number[]; total: number; basis: number; favorableUp: boolean;
  /** A book's roll-up: each cell hovers its split by property (m = null for the year). */
  tip?: (m: number | null) => { title: string; rows: TipRow[]; footer?: TipRow } | null;
}) {
  const hov = (m: number | null, node: React.ReactNode) => {
    const t = tip?.(m);
    return t ? <HoverCard title={t.title} rows={t.rows} footer={t.footer} width={300}><span>{node}</span></HoverCard> : node;
  };
  const change = total - basis;
  const pct = Math.abs(basis) < 0.5 ? null : (change / Math.abs(basis)) * 100;
  const good = changeTone(total, basis, favorableUp);
  const cell: React.CSSProperties = { ...num, fontSize: "var(--fs-13)", fontWeight: 800, borderBottom: "none" };
  return (
    <div className="card" style={{ padding: 0, borderColor: COLOR_BRAND, background: "var(--tint-brand-bg, rgba(11,74,125,0.04))" }}>
      <div className="tableWrap quiet-scroll" data-scroll-group="statement" style={{ marginTop: 0 }}>
        <table className="grid-dense" style={TABLE}>
          <Colgroup />
          <tbody>
            <tr>
              <td style={{ ...lab, fontSize: "var(--fs-13)", fontWeight: 900, letterSpacing: "0.04em", textTransform: "uppercase", color: COLOR_BRAND, borderBottom: "none", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={label}>{abbrev(label)}</td>
              {months.map((m, i) => <td key={i} style={{ ...cell, color: m < 0 ? "var(--c-b91c1c)" : undefined }}>{hov(i, <Big n={m} />)}</td>)}
              <td style={{ ...cell, fontSize: "var(--fs-14)", fontWeight: 900, color: total < 0 ? "var(--c-b91c1c)" : COLOR_BRAND }}>{hov(null, <Big n={total} />)}</td>
              <td style={{ ...cell, fontWeight: 600, fontSize: "var(--fs-12)", color: "var(--muted)" }}><Big n={basis} /></td>
              <td style={{ ...cell, fontSize: "var(--fs-12)", color: good == null ? "var(--text)" : good ? "var(--c-15803d)" : "var(--c-b91c1c)" }}>
                {pct == null ? "–" : `${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%`}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function BudgetStatementTable({ draft, badgeFor, onLine, onEdit, notes, onNote, canType, onOpenPayroll, onRefresh, onVendor, hideEmpty = true }: {
  draft: BudgetDraft;
  /** Leave out rows with nothing in the budget, this year or last (`emptyRows.ts`). */
  hideEmpty?: boolean;
  /** Re-reads the draft — after a shared input (the cleaning rates) changes. */
  onRefresh?: () => void;
  /** Opens the 2010 LIK Payroll budget — only for a viewer who may see it. */
  onOpenPayroll?: () => void;
  /** Opens a GL-priced item's vendor charges. */
  onVendor?: (v: { vendor: string; item: string; accounts: string[]; months: number[] }) => void;
  /** Which lines this viewer may type (Greg: the expense lines). Absent = all. */
  canType?: (section: string, label: string) => boolean;
  /** Notes on the lines, keyed `section::label`. */
  notes?: Record<string, LineNote>;
  /** Opens the note dialog for a line. */
  onNote?: (sec: BudgetDraftSection, label: string) => void;
  badgeFor: (source: Line["source"], feePct?: number) => { tone: PillTone; text: string } | null;
  onLine: (sec: BudgetDraftSection, line: Line) => void;
  /** Present when the viewer may type months; month "all" = an annual spread
   *  evenly; `account` types one sub-line (a GL account) of the line. */
  onEdit?: (sec: BudgetDraftSection, line: Line, month: number | "all" | "accept", value: number | null, account?: string, propertyCode?: string) => void;
}) {
  const [edit, setEdit] = useState<EditAt>(null);
  const seenRows = useRef<{ at: string; keys: Set<string> }>({ at: "", keys: new Set() });
  // The draft's own comment on a GROWN line — where the "+3%" pill used to
  // say it. Only while it is still true: nothing typed and something to grow.
  const yy = (y: number) => String(y);
  // A capital project whose yearly entry is booked ONTO this line (2300's Cap
  // Ex Amortization onto 6360-8502) is billed to tenants as its own CAM line
  // and nets to zero against its contra, so the budget leaves it out — and
  // SAYS so here, so it is never lost again (owner, 12/2026: "i just dont want
  // to like lose it again in the future").
  const capexCallout = (l: Line): string | undefined => {
    const raw = l as unknown as { glAccounts?: string[]; mask?: string };
    const accts = new Set<string>([...(raw.glAccounts ?? []), ...String(raw.mask ?? "").split(",").map((x) => x.trim())]);
    const hits = capexFor(String(draft.propertyCode ?? "")).filter((c) => {
      const dr = c.jeReminder?.entry?.find((e) => e.side === "Dr")?.account;
      return !!dr && accts.has(dr) && capexAmountIn(c, draft.budgetYear) > 0;
    });
    if (!hits.length) return undefined;
    return hits.map((c) => "Not in this line: " + c.label + ", $" + Math.round(capexAmountIn(c, draft.budgetYear)).toLocaleString("en-US") + " a year" + (c.lastYear ? " through " + c.lastYear : "") + ", billed to tenants as its own CAM line. Its December entry books here against the contra, so NOI is unchanged.").join(" ");
  };
  // WHERE A FIGURE COMES FROM, IN A WORD (owner, 12/2026: "instead of just
  // being a comment … a GL pill or something … same if its calculated …
  // otherwise every line has a comment that i have to read"). The working is
  // the tag's hover; the comment mark is left for people's notes.
  const CALC: Partial<Record<string, string>> = {
    replaced: "Now billed monthly on Other G&A as the Shared Leasing & Maintenance Office",
    interest: "The money market's balance at the bank's rate, compounded daily",
    fee: "Management fee: last year's rate times this budget's revenue",
    "fee-elsewhere": "$0: this year's figure is a credit (a reclass or reversal), not a fee. The whole fee is budgeted on the other Management Fee line", "fee-rollup": "The buildings' budgeted management fees",
    condo: "Set by the condo budget", vacancy: "Vacant SF at the vacant-space rate", "office-lease": "Suite 4080-400's lease",
    leases: "From the leases and leasing calls", "cam-estimate": "The tenants' recoveries off this budget",
    loans: "The loans' schedules", pool: "The payroll budget", "electric-occ": "The Electric bill at occupancy",
    bpt: "Business Privilege Tax on revenue", "tax-pass": "The tenant reimburses the building's own bill", schedule: "Each filing in the month it is paid",
  };
  const lineTag = (l: Line): SourceTag | undefined => {
    const why = basisComment(l);
    // A computed tax (assessed value times millage) or a bound insurance renewal is
    // stored as a Budget Input, so its source reads "entered" — but nobody typed
    // it. Only the amber "Entered" pill (typed over the computed figure) is typed.
    const src = l.inputSource;
    if (src && src.pill !== "Entered" && !l.lineOverride && !(l.typed?.some(Boolean) && !l.subLines?.length)) {
      // A computed tax reads as its figures, never as the method paragraph
      // (owner, 12/22/26: "simpler and easier to read at a glance"); each
      // taxing body and its rate is behind the info icon.
      const f = src.formula;
      if (f) {
        const saved = Math.round((f.assessed * f.mills) / 1000) - f.tax;
        return { kind: "calc", why: src.bills?.some((b) => b.levies.some((x) => !x.adopted)) ? `Estimated rates: last adopted +3%` : "",
          rows: [
            { label: "Assessed value", value: money0(f.assessed) },
            { label: "Tax rate", value: `${(f.mills / 10).toFixed(3)}%` },
            ...(f.discountPct && saved > 0 ? [{ label: `${f.discountPct}% early-pay discount`, value: `(${money0(saved)})` }] : []),
            ...((src.bills?.length ?? 0) > 1 ? src.bills!.map((b) => ({ label: `Due ${b.month}`, value: money0(b.tax) })) : []),
          ],
          total: { label: src.bills?.length === 1 ? `Due ${src.bills[0].month}` : `${draft.budgetYear} tax`, value: money0(f.tax) } };
      }
      return { kind: "calc", why: why ?? src.method ?? src.title };
    }
    if (l.lineOverride || l.source === "entered" || (l.typed?.some(Boolean) && !l.subLines?.length)) return { kind: "typed", why: "Typed in the grid — Reset hands it back" };
    if (l.source === "items") {
      const items = (l.subLines ?? []).flatMap((x) => (x.items?.length ? x.items : [x])).filter((x) => !x.typed?.some(Boolean) && Math.abs(x.total) > 0.5);
      const gl = items.filter((x) => /^From the GL/.test(x.note ?? "")).length;
      if (gl && gl === items.length) return { kind: "gl", why: "Every item priced from its vendor's GL bills" };
      if (gl) return { kind: "gl", why: `${gl} of ${items.length} items priced from the GL — open the line for each` };
      return why ? { kind: "calc", why } : undefined;
    }
    if (l.source !== "tax-pass" && (l as { glPriced?: string }).glPriced && !l.typed?.some(Boolean)) return { kind: "gl", why: (l as { glPriced?: string }).glPriced! };
    if (l.cleaning || l.businessTax || l.snowAverage || l.inputSource) return { kind: "calc", why: why ?? "Calculated — hover the info icon for the working" };
    if (CALC[l.source]) return { kind: "calc", why: why ?? CALC[l.source]! };
    if (l.source === "reproj-growth" || l.source === "prior-budget" || l.source === "ret-default") return growthOnNothing(l.source, l.months) ? undefined : { kind: "growth", why: why ?? "+3% over this year" };
    if (l.source === "reproj-flat") return { kind: "flat", why: why ?? "Carried flat from this year" };
    return undefined;
  };
  const itemTag = (y: { note?: string; typed?: boolean[]; total: number; allocated?: boolean }, untyped: boolean, seededWhy?: string): SourceTag | undefined => {
    if (y.allocated) return { kind: "calc", why: y.note ?? "LIK's corporate policies, allocated" };
    if (!untyped) return { kind: "typed", why: "Typed in the grid — Reset hands it back" };
    if (/^From the GL/.test(y.note ?? "")) return { kind: "gl", why: y.note! };
    if (seededWhy) return { kind: "growth", why: /^No GL vendor/.test(y.note ?? "") ? y.note! : seededWhy };
    return undefined;
  };
  const basisComment = (l: Line): string | undefined => {
    // A reassessment is why a tax line jumps — said whatever computed it.
    const re = (l as unknown as { reassessment?: string }).reassessment;
    if (re) return re[0].toUpperCase() + re.slice(1);
    if (l.businessTax) {
      const b = l.businessTax;
      return `Business Taxes (Bensalem, 2.25 mills on revenue), April ${money0(b.payment)}: ${yy(draft.basisYear)} tax ${money0(b.priorTax)} on ${money0(b.priorRevenue)} − ${money0(b.estimatePaid)} estimate paid + ${yy(draft.budgetYear)} estimate ${money0(b.estimate)}`;
    }
    if (l.source === "prior-budget" && !l.typed?.some(Boolean)) return `+3% over the ${yy(draft.basisYear)} budget, month by month — as the ${yy(draft.basisYear)} workbook built it`;
    if (l.source === "tax-pass") return l.taxPass;
    if (l.source === "electric-occ" && l.electricRecovery?.paidBack != null) return `The month's office electric (6120-8503) times the ${(l.electricRecovery.paidBack * 100).toFixed(1)}% the office tenants are paying back this year, moved by office occupancy`;
    if (l.source === "electric-occ") return "Tied to occupancy: each month's Electric bill at that month's occupancy % — moves with the bill and the leasing calls";
    if (l.cleaning && !l.typed?.some(Boolean)) {
      const c = l.cleaning;
      return `Tied to occupancy: occupied SF at $${c.rates.occupied.toFixed(4)}/SF/mo + porter $${Math.round(c.porterMonthly).toLocaleString("en-US")}/mo (${(c.porterShare * 100).toFixed(2)}% of $${Math.round(c.rates.porter).toLocaleString("en-US")}); vacant SF at $${c.rates.vacant.toFixed(4)}; PBS rates, ${draft.basisYear} budget, held flat`;
    }
    if (l.inputSource || growthOnNothing(l.source, l.months) || growthOverTyped(l.source, l.typed)) return undefined;
    if (l.source === "reproj-growth") return draft.growthBasis?.kind === "t12" ? `+3% over the last 12 months' actuals (${draft.growthBasis.span})` : `+3% over the ${yy(draft.basisYear)} reprojection`;
    if (l.source === "ret-default") return `${yy(draft.basisYear)} taxes +3%`;
    if (l.source === "snow-avg" && l.snowAverage) return `Trailing ${l.snowAverage.years.length}-year average, no growth: ${snowYearsText(l.snowAverage)} = ${money0(l.snowAverage.average)} a year, averaged month by month`;
    if (l.source === "schedule") return "Each filing in the month it is paid — type over any row";
    if (l.source === "items") {
      const cite = l.subLines?.map((x) => x.note ?? "").find((n) => n.includes("LIK Management Allocation"));
      if (cite) return `Liability & property: ${cite.split(" · ")[0]} — each row's hover gives its premium`;
    }
    if (l.source === "reproj-flat") return draft.growthBasis?.kind === "t12" ? `Carried flat from the last 12 months' actuals (${draft.growthBasis.span})` : `Carried flat from the ${yy(draft.basisYear)} reprojection`;
    return undefined;
  };
  // A seeded item / bucket: +3% over last year's BUDGET (items have no
  // reprojection), or $0 for a Big Project decided each year.
  const seededComment = (y: { total: number }, ref: number, untyped: boolean): string | undefined => {
    if (!untyped) return undefined;
    if (Math.abs(ref) < 0.5) return undefined;
    return Math.abs(y.total - ref * 1.03) <= Math.max(12, Math.abs(y.total) * 0.002) ? `+3% over the ${yy(draft.basisYear)} budget` : undefined;
  };
  // Where a line's figure comes from, as ONE small icon — never a text pill.
  const sourceIcon = (l: Line): React.ReactNode => {
    if (l.inputSource) return <SourceBadge source={l.inputSource} label={l.label} />;
    const jump = l.source === "cam-estimate" ? "#revenue-by-tenant" : l.source === "leases" ? "#step-rent" : null;
    if (jump) return <SourceIcon kind="link" href={jump} label={`Go to where ${l.label} is worked out`} title={l.source === "leases" ? "From the Leases" : "From Recoveries"}
      rows={[]} footer={{ label: SOURCE_WHERE[jump], value: "↓" }} />;
    if (l.source === "pool") {
      // The payroll budget is Drew's and Alison's alone: they get a link, and
      // the route strips `pool` for everyone else, who are told the source.
      return l.pool && onOpenPayroll
        ? <SourceIcon kind="link" onClick={onOpenPayroll} label="Open the Payroll Budget" title="From the Payroll Budget"
            rows={l.pool.map((p) => ({ label: `${p.label} · ${p.gl}`, value: money0(p.amount) }))} footer={{ label: "Click to open it", value: "↗" }} />
        : <SourceIcon title="Source: Payroll Budget" rows={[{ label: "This property's share of", value: "the 2010 LIK Payroll Budget" }]} label="Source: Payroll Budget" />;
    }
    if (l.source === "office-lease" && l.sharedOffice) return <SourceIcon title="Shared Leasing & Maintenance Office" label="How Rent Reimbursement is figured"
      rows={[{ label: "Shared SF (leasing, maintenance, conference)", value: `${l.sharedOffice.sharedSqft.toLocaleString()} SF` },
        { label: "Of the office", value: `${l.sharedOffice.officeSqft.toLocaleString()} SF` },
        { label: "Share of Office Rental, by month", value: `${(l.sharedOffice.sharedSqft / l.sharedOffice.officeSqft * 100).toFixed(1)}%` }]}
      footer={{ label: "Year", value: money0(l.total), color: COLOR_BRAND }} />;
    if (l.source === "office-lease" && l.officeLease) return <SourceIcon title="LIK's Office Lease at Building 8" label="How Office Rental is figured"
      rows={[{ label: "Suite", value: `${l.officeLease.unitRef} · ${l.officeLease.sqft.toLocaleString()} SF` },
        { label: "Rent from", value: l.officeLease.fromSchedule ? "Building 8's rent schedule" : "the rent roll, held flat" }]}
      footer={{ label: "Year", value: money0(l.total), color: COLOR_BRAND }} />;
    if (l.source === "fee") return <SourceIcon title={`Management Fee · ${l.feePct ?? "–"}% of Revenue`} label="How the Management Fee is figured"
      rows={[{ label: "× Total Revenue, by month", value: `${l.feePct ?? "–"}%` }]}
      footer={{ label: "Year", value: money0(l.total), color: COLOR_BRAND }} />;
    if (l.source === "snow-avg" && l.snowAverage) return <SourceIcon title={`Snow · Trailing ${l.snowAverage.years.length}-Year Average`} label="How snow is budgeted"
      rows={[...l.snowAverage.years.map((y) => ({ label: `${y.year}${y.from === "reprojection" ? " reprojection" : y.from === "reconciliation" ? " reconciled" : " actual"}`, value: money0(y.total) })),
        { label: "Averaged month by month", value: "no growth" }]}
      footer={{ label: `${yy(draft.budgetYear)} budget`, value: money0(l.snowAverage.average), color: COLOR_BRAND }} />;
    if (l.source === "condo" && l.condo) return <SourceIcon title={`${l.condo.name}'s Condo Fee`} label="How the condo fee is figured"
      rows={[{ label: "Share of the JV III condo", value: `${(l.condo.pct * 100).toFixed(2)}%` },
        { label: "Each quarter, billed monthly", value: money0(l.condo.quarterly) },
        ...(l.condo.prior != null ? [{ label: `${draft.budgetYear - 1} quarterly`, value: money0(l.condo.prior) }] : [])]}
      footer={{ label: "Year", value: money0(l.total), color: COLOR_BRAND }} />;
    if (l.source === "condo") return <SourceIcon title="Set by the Condo's Expenses" label="How the condo's assessments are figured"
      rows={[{ label: "Assessments cover", value: "expenses + reserve + 3% fee" }, { label: "Billed", value: "Monthly" }]}
      footer={{ label: "Year", value: money0(l.total), color: COLOR_BRAND }} />;
    if (l.source === "interest" && l.interest) return <SourceIcon title={`Interest · ${l.interest.account}`} label="How interest income is figured"
      rows={[{ label: l.interest.imported ? `Balance (Bank Balances, ${l.interest.asOf})` : `Balance (${l.interest.asOf})`, value: money0(l.interest.balance) },
        { label: `Rolled to Jan 1, ${draft.budgetYear}`, value: money0(l.interest.opening) },
        { label: "Rate, compounded daily", value: `${(l.interest.rate * 100).toFixed(3)}%` },
        { label: "Interest stays in the account", value: `Dec 31 ${money0(l.interest.closing)}` }]}
      footer={{ label: `${draft.budgetYear} interest`, value: money0(l.total), color: COLOR_BRAND }} />;
    if (l.source === "fee-rollup") return <SourceIcon title="Sum of the Buildings' Management Fees" label="How 2010's Management Fee revenue is figured"
      rows={[{ label: "Each fee-paying building's", value: "6610 Management Fee" }]} footer={{ label: "Hover a month", value: "for the buildings" }} />;
    if (l.source === "loans" && draft.debt?.loans.length) return <DebtIcon debt={draft.debt} year={draft.budgetYear} part={/amorti[sz]ation|principal/i.test(l.label) ? "principal" : "interest"} />;
    return null;
  };
  const [toggled, setToggled] = useState<Set<string>>(new Set());
  // A bucket's ITEMS (Sprinkler Inspection, Backflow…) fold under it, closed
  // by default: the bucket's total is what reads down the page, the items are
  // there when you want them.
  const [openBuckets, setOpenBuckets] = useState<Set<string>>(new Set());
  const [occOpen, setOccOpen] = useState(false);
  const [openingEdit, setOpeningEdit] = useState(false);
  // Distributions ticked on for a property that has none yet (see below).
  const [distOn, setDistOn] = useState(false);
  useEffect(() => { setDistOn(false); }, [draft.propertyCode]);
  const [makeupAt, setMakeupAt] = useState<{ cat: RecoveryCategory; m: number } | null>(null);
  // 2010's Management Fees: the book whose buildings are open (`feeGroups.ts`).
  const [feeGroupOpen, setFeeGroupOpen] = useState<string | null>(null);
  const estKind = draft.reimbursementEstimate?.kind;
  const recTenants = draft.tenantRevenue ?? [];
  // A BOOK'S ROLL-UP reads BY BUILDING, never by tenant (owner: "this is the
  // rollup so the detail is more building level not tenant level"). Every
  // hover that names tenants on a property tab names buildings here, in the
  // book's own property order. A suite's building is its unit ref's prefix.
  const rollupProps = draft.consolidated?.properties;
  const bldgOf = (unitRef: string) => unitRef.split("-")[0].toUpperCase();
  const bldgLabel = (code: string) => {
    const p = rollupProps?.find((x) => x.code.toUpperCase() === code);
    return p ? `${p.code} ${p.name}` : code;
  };
  /** EVERY CELL OF A ROLL-UP HOVERS ITS SPLIT BY PROPERTY (owner): each line's
   *  `byProperty`, signed and summed for a subtotal or a cross-section total. */
  type Signed = { sec: BudgetDraftSection; sign: 1 | -1 };
  type Split = Map<string, { months: number[]; basis: number }>;
  const splitOf = (parts: Signed[]): Split => {
    const out: Split = new Map();
    for (const { sec, sign } of parts) for (const l of sec.lines) for (const p of l.byProperty ?? []) {
      const acc = out.get(p.code) ?? { months: new Array(12).fill(0), basis: 0 };
      p.months.forEach((v, i) => { acc.months[i] += sign * (v || 0); });
      acc.basis += sign * (p.basisTotal || 0);
      out.set(p.code, acc);
    }
    return out;
  };
  // THE YEAR'S HOVER POINTS AT THE OUTLIER (owner: "use the roll up as a
  // glance to then look for things … to drill down on"): a property whose
  // budget sits well off its own reprojection is tinted amber and says by how
  // much. Both floors, like every other flag here — dollars AND percent.
  const OFF_DOLLARS = 2500, OFF_PCT = 10;
  const offBy = (v: number, basis: number) => {
    const d = v - basis;
    if (Math.abs(d) < OFF_DOLLARS) return null;
    if (Math.abs(basis) >= 0.5 && Math.abs(d) / Math.abs(basis) * 100 < OFF_PCT) return null;
    return Math.abs(basis) >= 0.5 ? `${d >= 0 ? "+" : "−"}${Math.abs((d / Math.abs(basis)) * 100).toFixed(0)}%` : "new";
  };
  const splitTip = (title: string, split: Split) => (m: number | null) => {
    if (!rollupProps) return null;
    const val = (ms: number[]) => (m == null ? ms.reduce((a, v) => a + v, 0) : ms[m] || 0);
    const yy = String(draft.basisYear).slice(2);
    let flagged = 0;
    const all = rollupProps
      .map((p) => ({ p, x: split.get(p.code) }))
      .filter((r) => r.x && (Math.abs(val(r.x.months)) >= 0.5 || (m == null && Math.abs(r.x.basis) >= 0.5)))
      .map(({ p, x }) => {
        const v = val(x!.months);
        const off = m == null ? offBy(v, x!.basis) : null;
        if (off) flagged++;
        return { v, off, row: {
          label: `${p.code} ${p.name}${off ? ` · ${off}` : ""}`,
          value: money0(v),
          ...(off ? { color: "var(--c-b45309)" } : v < 0 ? { color: "var(--c-b91c1c)" } : {}),
        } as TipRow };
      });
    if (!all.length) return null;
    // The year cell POINTS AT THE OUTLIERS: the flagged properties, the rest
    // folded into one row; a month lists its five largest.
    const rows: TipRow[] = flagged
      ? [...all.filter((r) => r.off).map((r) => r.row),
         ...(all.length > flagged ? [{ label: `${all.length - flagged} other${all.length - flagged === 1 ? "" : "s"} on plan vs ${yy} Reproj`, value: money0(all.filter((r) => !r.off).reduce((a, r) => a + r.v, 0)), color: "var(--muted)" }] : [])]
      : topN([...all].sort((a, b) => Math.abs(b.v) - Math.abs(a.v)), (r) => r.row, (r) => r.v, "properties");
    const total = [...split.values()].reduce((a, x) => a + val(x.months), 0);
    return {
      title: `${title} · ${m == null ? draft.budgetYear : MONTHS[m]}`, rows,
      footer: { label: flagged ? `Total · ${flagged} to look at` : "Total", value: money0(total), color: flagged ? "var(--c-b45309)" : COLOR_BRAND },
    };
  };
  /** A hover lists the TOP FIVE and folds the rest into one row (owner: hovers
   *  were "so busy and hard to follow"); the click-through has everyone. */
  const TOP = 5;
  const topN = <T,>(items: T[], row: (t: T) => TipRow, amt: (t: T) => number, plural: string): TipRow[] => {
    if (items.length <= TOP + 1) return items.map(row);
    const rest = items.slice(TOP);
    return [...items.slice(0, TOP).map(row), { label: `${rest.length} other ${plural}`, value: money0(rest.reduce((a, t) => a + amt(t), 0)), color: "var(--muted)" }];
  };
  const lineSplit = (l: Line) => splitOf([{ sec: { lines: [l] } as unknown as BudgetDraftSection, sign: 1 }]);
  /** Sum `amt` per building, as hover rows (zero buildings dropped). */
  const byBuilding = <T extends { unitRef: string }>(list: T[], amt: (t: T) => number): TipRow[] => {
    const sums = new Map<string, number>();
    for (const t of list) sums.set(bldgOf(t.unitRef), (sums.get(bldgOf(t.unitRef)) ?? 0) + amt(t));
    const order = (rollupProps ?? []).map((x) => x.code.toUpperCase());
    return [...sums].filter(([, v]) => Math.abs(v) >= 0.5)
      .sort((a, b) => (order.indexOf(a[0]) >>> 0) - (order.indexOf(b[0]) >>> 0))
      .map(([code, v]) => ({ label: bldgLabel(code), value: money0(v) }));
  };
  // A recovery line's month: which tenants make it up, and what share of its
  // pool that recovers. Top eight on hover; click for all of them.
  // 2010's fee revenue: which buildings' fees make up the month.
  const feeRollupHover = (m: number) => {
    const rows = (draft.feeRollup ?? []).map((b) => ({ b, v: b.months[m] || 0 })).filter((x) => Math.abs(x.v) >= 0.5).sort((a, b) => b.v - a.v);
    if (!rows.length) return null;
    const top = rows.slice(0, TOP), rest = rows.slice(TOP);
    const tip: TipRow[] = top.map(({ b, v }) => ({ label: `${b.code} ${b.name}`, value: money0(v) }));
    if (rest.length) tip.push({ label: `${rest.length} other building${rest.length === 1 ? "" : "s"}`, value: money0(rest.reduce((a, x) => a + x.v, 0)), color: "var(--muted)" });
    return { title: `Buildings' management fees · ${MONTHS[m]}`, rows: tip, footer: { label: "Total fee revenue", value: money0(rows.reduce((a, x) => a + x.v, 0)), color: COLOR_BRAND } };
  };
  // A capital / commission line built from the leasing calls: which deals
  // make up the month (or the year), and how each was figured.
  type DealField = "ti" | "lc" | "commission";
  const DEAL_TITLE: Record<DealField, string> = { ti: "Tenant improvements", lc: "Outside leasing commissions", commission: "Internal broker's commission" };
  const dealTip = (f: DealField, m: number | null) => {
    const list = (draft.deals ?? []).filter((d) => d[f] > 0 && (m == null || d.month === m + 1)).sort((a, b) => b[f] - a[f]);
    if (!list.length) return null;
    // One row per deal — the tenant (and its month on the year cell); how it
    // was figured lives in the leasing call itself.
    const rows: TipRow[] = list.slice(0, TOP).map((d) => ({ label: `${d.tenant || "Lease-up"}${m == null ? ` · ${MONTHS[d.month - 1]}` : ""}`, value: money0(d[f]) }));
    if (list.length > TOP) rows.push({ label: `${list.length - TOP} more deal${list.length - TOP === 1 ? "" : "s"}`, value: money0(list.slice(TOP).reduce((a, d) => a + d[f], 0)), color: "var(--muted)" });
    return { title: `${DEAL_TITLE[f]} · ${m == null ? draft.budgetYear : MONTHS[m]}`, rows, footer: { label: `${list.length} deal${list.length === 1 ? "" : "s"}`, value: money0(list.reduce((a, d) => a + d[f], 0)), color: COLOR_BRAND } };
  };
  const dealField = (label: string, mask: string, account?: string): DealField | null =>
    account === "6620-8501" ? "commission"
    : /tenant improvement|^1440/i.test(label) || /^1440/.test(mask) ? "ti"
    : /lease cost|leasing commission/i.test(label) || /1940-8501/.test(mask) ? "lc" : null;

  // At-recon collections booked in May, per recovery category.
  const RECON_MONTH = 4;
  const atReconTotal = (cat: RecoveryCategory, m: number) =>
    m === RECON_MONTH ? recTenants.reduce((a, t) => a + (t.atRecon?.[cat] ?? 0), 0) : 0;

  // A recovery line's ANNUAL cell: the tenants' years and the year's ratio —
  // where the ratio means something (recoveryMakeup.ts).
  const recoveryYearHover = (cat: RecoveryCategory) => () => {
    const mk = recoveryMakeup(cat, 0, recTenants, draft.sections, estKind);
    const list = recTenants
      .map((t) => ({ name: tenantLabel(t), year: (t[cat] ?? []).reduce((a, v) => a + (v || 0), 0) }))
      .filter((x) => Math.abs(x.year) >= 0.5)
      .sort((a, b) => b.year - a.year);
    if (!list.length) return null;
    const rows: TipRow[] = rollupProps
      ? byBuilding(recTenants, (t) => (t[cat] ?? []).reduce((a, v) => a + (v || 0), 0))
      : list.slice(0, TOP).map((x) => ({ label: x.name, value: money0(x.year) }));
    const rest = rollupProps ? [] : list.slice(TOP);
    if (rest.length) rows.push({ label: `${rest.length} other tenant${rest.length === 1 ? "" : "s"}`, value: money0(rest.reduce((a, x) => a + x.year, 0)), color: "var(--muted)" });
    rows.push({ label: `${CATEGORY_LABEL[cat]} pool`, value: money0(mk.poolYear), color: "var(--muted)" });
    return {
      title: `${CATEGORY_LABEL[cat]} recoveries · year`,
      rows,
      footer: { label: "Annual Recovery Ratio", value: mk.ratioYear == null ? "–" : `${mk.ratioYear.toFixed(1)}%`, color: COLOR_BRAND },
    };
  };

  // RENT and OCCUPANCY hovers — the same quick card the recovery cells carry:
  // who makes up the month, by tenant NAME (never a suite number), largest
  // first, a lease assumption marked, and the month's moves.
  const nameOf = tenantLabel;
  // "· assumed" marks a named tenant's assumed months; a SPEC Tenant is
  // an assumption by definition, so it carries no suffix.
  const assumedTag = (t: { tenant: string }, on: boolean) => (on && tenantLabel(t) !== SPEC_TENANT ? " · assumed" : "");
  const occSuites = recTenants.filter((t) => !t.recoveryOnly && t.sqft > 0);
  const occTotalSf = occSuites.reduce((a, t) => a + t.sqft, 0);
  const pays = (t: { rent: number[] }, m: number) => (t.rent[m] || 0) > 0.5;
  const sfFmt = (n: number) => Math.round(n).toLocaleString("en-US");
  const moves = (m: number): TipRow[] => {
    if (m === 0) return [];
    const inn = occSuites.filter((t) => pays(t, m) && !pays(t, m - 1));
    const out = occSuites.filter((t) => !pays(t, m) && pays(t, m - 1));
    return [
      ...inn.map((t) => ({ label: `Starts · ${nameOf(t)}`, value: `+${sfFmt(t.sqft)} SF`, color: "var(--c-15803d)" })),
      ...out.map((t) => ({ label: `Ends · ${nameOf(t)}`, value: `−${sfFmt(t.sqft)} SF`, color: "var(--c-b91c1c)" })),
    ];
  };
  // WHAT IS IN A ROW GROWN OFF THE GL: this year's invoices for the month.
  const behindTip = (label: string, y: { behind?: Behind; months: number[]; typed?: boolean[] }) => {
    const b = y.behind;
    if (!b || draft.consolidated) return {};
    return { cellHover: (m: number) => {
      if (y.typed?.[m] || Math.abs(y.months[m] || 0) < 0.5) return null;
      const list = b.months[m];
      const rows: TipRow[] = m >= b.through
        ? [{ label: "Not posted yet", value: `${draft.basisYear} budget` }]
        : list.length ? list.map((x) => ({ label: /^\d+ others$/.test(x.vendor) ? x.vendor : vendorDisplayName(x.vendor), value: money0(x.amount) }))
        : [{ label: "No invoices with a vendor name", value: "–" }];
      return { title: `${label} · ${MONTHS[m]} ${draft.basisYear}`, rows, footer: { label: `${MONTHS[m]} ${draft.budgetYear} budget`, value: money0(y.months[m]), color: COLOR_BRAND } };
    } };
  };
  const rentHoverOf = (list0: typeof recTenants, title: string) => (m: number | null) => {
    const amt = (t: (typeof recTenants)[number]) => (m == null ? t.rent.reduce((a, v) => a + (v || 0), 0) : t.rent[m] || 0);
    const list = list0.filter((t) => Math.abs(amt(t)) >= 0.5).sort((a, b) => amt(b) - amt(a));
    if (!list.length) return null;
    const rest = list.slice(TOP);
    return { title: `${title} · ${m == null ? "year" : MONTHS[m]}`, rows: [
      ...list.slice(0, TOP).map((t) => ({ label: nameOf(t), value: money0(amt(t)) })),
      ...(rest.length ? [{ label: `${rest.length} other${rest.length === 1 ? "" : "s"}`, value: money0(rest.reduce((a, t) => a + amt(t), 0)), color: "var(--muted)" }] : []),
    ] as TipRow[], footer: { label: "Total", value: money0(list.reduce((a, t) => a + amt(t), 0)), color: COLOR_BRAND } };
  };
  // A mixed centre (7010): its rent by portion, under Rental income.
  const PORTIONS = ([["retail", "Retail"], ["office", "Office"]] as const)
    .map(([k, label]) => ({ k, label, list: recTenants.filter((t) => t.portion === k) }));
  const mixedCentre = !draft.consolidated && PORTIONS.every((p) => p.list.length);
  const rentHover = (m: number | null) => {
    const amt = (t: (typeof recTenants)[number]) => (m == null ? t.rent.reduce((a, v) => a + (v || 0), 0) : t.rent[m] || 0);
    const list = recTenants.filter((t) => Math.abs(amt(t)) >= 0.5).sort((a, b) => amt(b) - amt(a));
    if (!list.length) return null;
    if (rollupProps) {
      return { title: `Rental income · ${m == null ? "year" : MONTHS[m]}`, rows: byBuilding(list, amt), footer: { label: "Total", value: money0(list.reduce((a, t) => a + amt(t), 0)), color: COLOR_BRAND } };
    }
    const assumedIn = (t: (typeof recTenants)[number]) => (m == null ? t.assumed.some(Boolean) : !!t.assumed[m]);
    const rows: TipRow[] = list.slice(0, TOP).map((t) => ({ label: `${nameOf(t)}${assumedTag(t, assumedIn(t))}`, value: money0(amt(t)), ...(assumedIn(t) ? { color: "var(--c-65a30d)" } : {}) }));
    const rest = list.slice(TOP);
    if (rest.length) rows.push({ label: `${rest.length} other tenant${rest.length === 1 ? "" : "s"}`, value: money0(rest.reduce((a, t) => a + amt(t), 0)), color: "var(--muted)" });
    const total = list.reduce((a, t) => a + amt(t), 0);
    return { title: `Rental income · ${m == null ? "year" : MONTHS[m]}`, rows, footer: { label: "Total", value: money0(total), color: COLOR_BRAND } };
  };
  const occupancyHover = (m: number) => {
    if (rollupProps) {
      // Each building's occupancy that month, and its SF moves since last month.
      const codes = (rollupProps ?? []).map((x) => x.code.toUpperCase());
      let occAll = 0;
      const rows: TipRow[] = [];
      for (const code of codes) {
        const suites = occSuites.filter((t) => bldgOf(t.unitRef) === code);
        const tot = suites.reduce((a, t) => a + t.sqft, 0);
        if (!(tot > 0)) continue;
        const o = suites.filter((t) => pays(t, m)).reduce((a, t) => a + t.sqft, 0);
        occAll += o;
        const net = m === 0 ? 0 : o - suites.filter((t) => pays(t, m - 1)).reduce((a, t) => a + t.sqft, 0);
        rows.push({
          label: `${bldgLabel(code)}${net ? ` · ${net > 0 ? "+" : "−"}${sfFmt(Math.abs(net))} SF` : ""}`,
          value: `${((o / tot) * 100).toFixed(1)}%`,
          ...(net > 0 ? { color: "var(--c-15803d)" } : net < 0 ? { color: "var(--c-b91c1c)" } : {}),
        });
      }
      return { title: `Occupancy · ${MONTHS[m]}`, rows, footer: { label: `${sfFmt(occAll)} of ${sfFmt(occTotalSf)} SF`, value: occTotalSf > 0 ? `${((occAll / occTotalSf) * 100).toFixed(1)}%` : "–", color: COLOR_BRAND } };
    }
    const occ = occSuites.filter((t) => pays(t, m)).sort((a, b) => b.sqft - a.sqft);
    const vacant = occSuites.filter((t) => !pays(t, m));
    const occSf = occ.reduce((a, t) => a + t.sqft, 0);
    // The SF and the month's moves — not a tenant list (the % is about space;
    // Occupancy by Suite on click has every suite).
    const rows: TipRow[] = [
      { label: `Occupied · ${occ.length} suite${occ.length === 1 ? "" : "s"}`, value: `${sfFmt(occSf)} SF` },
      ...(vacant.length ? [{ label: `Vacant · ${vacant.length} suite${vacant.length === 1 ? "" : "s"}`, value: `${sfFmt(occTotalSf - occSf)} SF`, color: "var(--c-b45309)" }] : []),
    ];
    const mv = moves(m);
    rows.push(...mv.slice(0, 3));
    if (mv.length > 3) rows.push({ label: `${mv.length - 3} more move${mv.length - 3 === 1 ? "" : "s"}`, value: "", color: "var(--muted)" });
    return { title: `Occupancy · ${MONTHS[m]}`, rows, footer: { label: `${sfFmt(occSf)} of ${sfFmt(occTotalSf)} SF`, value: occTotalSf > 0 ? `${((occSf / occTotalSf) * 100).toFixed(1)}%` : "–", color: COLOR_BRAND } };
  };

  const recoveryHover = (cat: RecoveryCategory) => (m: number) => {
    const mk = recoveryMakeup(cat, m, recTenants, draft.sections, estKind);
    if (!mk.tenants.length) return null;
    if (rollupProps) {
      const rows = byBuilding(recTenants, (t) => t[cat]?.[m] || 0);
      const inMay = atReconTotal(cat, m);
      if (inMay) rows.push({ label: "Incl. at-recon true-up", value: money0(inMay), color: "var(--c-b45309)" });
      return { title: `${CATEGORY_LABEL[cat]} recoveries · ${MONTHS[m]}`, rows, footer: { label: "Annual Recovery Ratio", value: mk.ratioYear == null ? "–" : `${mk.ratioYear.toFixed(1)}%`, color: COLOR_BRAND } };
    }
    const top = mk.tenants.slice(0, TOP);
    const rest = mk.tenants.slice(TOP);
    // A tenant whose charge is collected only at reconciliation lands its year
    // here, in May (reconOnly.ts) — say so on its row and in the total.
    const atRecon = (unitRef: string) => m === RECON_MONTH ? recTenants.find((t) => t.unitRef === unitRef)?.atRecon?.[cat] ?? 0 : 0;
    const rows: TipRow[] = top.map((t) => ({ label: `${t.tenant}${atRecon(t.unitRef) ? " · at recon" : ""}`, value: money0(t.amount), ...(atRecon(t.unitRef) ? { color: "var(--c-b45309)" } : {}) }));
    if (rest.length) rows.push({ label: `${rest.length} other tenant${rest.length === 1 ? "" : "s"} · click for all`, value: money0(rest.reduce((a, t) => a + t.amount, 0)), color: "var(--muted)" });
    const inMay = atReconTotal(cat, m);
    if (inMay) rows.push({ label: "Incl. at-recon true-up", value: money0(inMay), color: "var(--c-b45309)" });
    // The YEAR's ratio only — a month's flat estimate against that month's
    // lumpy expense is timing, not a ratio (recoveryMakeup.ts).
    return {
      title: `${CATEGORY_LABEL[cat]} recoveries · ${MONTHS[m]}`,
      rows,
      footer: { label: "Annual Recovery Ratio", value: mk.ratioYear == null ? "–" : `${mk.ratioYear.toFixed(1)}%`, color: COLOR_BRAND },
    };
  };
  // EVERYTHING starts collapsed (the owner's call): the statement reads at the
  // level it is presented, and a line opens to its buckets, a bucket to its
  // items, only when asked. `toggled` holds the lines opened.
  const isOpenKey = (k: string) => toggled.has(k);
  const byRole = (roles: SectionRole[]) => draft.sections.filter((s) => roles.includes(s.role));
  const revenue = byRole(["revenue", "reimbursement"]);
  const expense = byRole(["reimbursable-expense", "non-reimbursable-expense", "residential-expense"]);
  const capital = byRole(["capital"]);
  // A property with NO DEBT shows no Debt Service group at all — the table
  // ends in "Cash Flow" instead of "before / after debt service" over a
  // section of zeros. Only while it is empty (budget AND reprojection $0), so
  // a loan paid off this year still shows the year it stopped.
  // AN INSURANCE LINE WHOSE ROWS ARE ALL SEEDED FROM LAST YEAR'S BUDGET compares with
  // their sum (owner, 12/18/26, 4080's Insurance: $18,260 booked against rows
  // adding to $71,120 — "its just the sum of the sublines?"). The rows read
  // against the 2026 budget (items have no reprojection), so the line, its
  // section and the totals read the same figure.
  const seededRows = (l: Line) => {
    const subs = l.subLines ?? [];
    // INSURANCE ONLY (owner, 12/18/26: every other line "should go against
    // reprojections … by now we have enough info posted"). Insurance is the one
    // the 2026 books under-carry; its items still read their 2026 budget.
    const own = subs.filter((x) => !x.allocated);
    return l.inputKind === "insurance" && own.length > 0 && own.every((x) => x.bucket === "seeded") ? own : null;
  };
  const lineBasis = (l: Line): number => {
    if (l.priorBills != null) return l.priorBills;
    const rows = seededRows(l);
    return rows ? rows.reduce((t, x) => t + (x.prior ?? 0), 0) : (l.basisTotal ?? 0);
  };
  const hasFigures = (sec: BudgetDraftSection) => sec.lines.some((l) => Math.abs(l.total) >= 0.5 || Math.abs(l.basisTotal ?? 0) >= 0.5);
  const debt = byRole(["debt-service"]).filter(hasFigures);

  const basisOf = (secs: BudgetDraftSection[]) => secs.reduce((s, sec) => s + sum(sec.lines.map(lineBasis)), 0);
  const monthsOf = (secs: BudgetDraftSection[]) => { const m = new Array(12).fill(0); for (const s of secs) addInto(m, s.subtotal); return m; };
  const r = draft.rollups;
  const capM = monthsOf(capital), debtM = monthsOf(debt);
  const cfbM = r.netOperatingIncome.months.map((v, i) => v - capM[i]);
  const cfaM = cfbM.map((v, i) => v - debtM[i]);
  const noiBasis = basisOf(revenue) - basisOf(expense);
  const signed = (secs: BudgetDraftSection[], sign: 1 | -1): Signed[] => secs.map((sec) => ({ sec, sign }));

  // One card per statement section: a header strip, the column heads, its
  // lines, its subtotal — and, on the reimbursements, the recovery ratio.
  const pctS = (v: number | null, dp = 1) => (v == null ? "" : `${v.toFixed(dp)}%`);
  const pts = (a: number | null, b: number | null) => (a == null || b == null ? "" : `${a - b >= 0 ? "+" : "−"}${Math.abs(a - b).toFixed(1)} pts`);
  const head = (
    <thead>
      <tr>
        <th>Line</th>
        {MONTHS.map((m) => <th key={m} style={headR}>{m}</th>)}
        <th style={{ ...headR, color: COLOR_BRAND }}>Budget</th>
        <th style={headR}>{String(draft.basisYear).slice(2)} Reproj</th>
        <th style={headR}>Change</th>
      </tr>
    </thead>
  );


  // EMPTY ROWS are left out (the page's Display menu shows them). One that had
  // a figure when it was drawn stays until another property is opened, so
  // clearing a cell never pulls the row out from under the cursor.
  const seenAt = `${draft.propertyCode}-${draft.budgetYear}`;
  if (seenRows.current.at !== seenAt) seenRows.current = { at: seenAt, keys: new Set() };
  const noted = Object.keys(notes ?? {});
  const shows = (key: string, blank: boolean, stays: boolean) => {
    // A note on the row, or on anything under it, keeps it.
    const empty = blank && !noted.some((k) => k === key || k.startsWith(`${key}#`));
    if (!empty) seenRows.current.keys.add(key);
    return !hideEmpty || !empty || stays || seenRows.current.keys.has(key);
  };

  const section = (sec: BudgetDraftSection, favorableUp: boolean, subtotal = true) => {
    const visible = sec.lines.filter((l) => !l.condoPaid && shows(`${sec.name}::${l.label}`, rowIsEmpty(l), staysWhenEmpty(sec.role, l.label)));
    if (!visible.length && !sec.lines.some((l) => l.condoPaid)) return null;
    const secSubs = visible.filter((l) => l.subLines?.length).map((l) => `${sec.name}::${l.label}`);
    const secOpen = secSubs.length > 0 && secSubs.every(isOpenKey);
    const setSec = (o: boolean) => setToggled((t) => { const n = new Set(t); for (const k of secSubs) { if (o) n.add(k); else n.delete(k); } return n; });
    return (
      <div key={sec.name} className="card" style={{ padding: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 14px", borderBottom: "1px solid var(--border)", background: "var(--tint-neutral-faint, rgba(15,23,42,0.03))" }}>
          <span style={{ fontSize: "var(--fs-12)", fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase" }}>{abbrev(sec.name)}</span>
          {secSubs.length > 0 && (
            <button type="button" onClick={() => setSec(!secOpen)}
              style={{ border: "none", background: "transparent", color: "var(--brand)", cursor: "pointer", fontSize: "var(--fs-11)", fontWeight: 700, padding: 0, letterSpacing: "0.04em", textTransform: "uppercase" }}>
              {secOpen ? <><ChevronDown size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /> Hide Sub-Lines</> : <><ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /> Show Sub-Lines</>}
            </button>
          )}
        </div>
        <div className="tableWrap" data-scroll-group="statement" style={{ marginTop: 0 }}>
          <table className="grid-dense" style={TABLE}>
            <Colgroup />
            {head}
            <tbody>
              {visible.map((l) => {
                const key = `${sec.name}::${l.label}`;
                const allSubs = l.subLines ?? [];
                const viaSubs = allSubs.some((x) => x.typeable);
                const subs = allSubs.filter((x) => shows(`${key}#${x.account}`, rowIsEmpty(x), staysWhenEmpty(sec.role, x.label ?? x.account, true)));
                // A line budgeted through its sub-lines is their SUM — typed there, not here.
                // A recovery line IS Step 3 — each tenant's share under their CAM
                // methodology — so it is changed there, never typed over here.
                // Rent (and the deals' TI / commissions) likewise IS Step 1.
                // Taxes, insurance and building maintenance ARE typeable here — they
                // save to the Budget Inputs store (the same figures Greg keys on his
                // page), so the grid and his page cannot disagree.
                // A payroll share is set by the book's total above the grid.
        const locked = l.source === "cam-estimate" || l.source === "leases" || l.source === "office-lease" || l.source === "pool" || l.source === "fee" || l.source === "fee-rollup" || l.source === "vacancy" || l.source === "electric-occ" || l.source === "loans" || l.source === "condo" || l.source === "interest";
                const mayType = !!onEdit && (!canType || canType(sec.name, l.label));
                const typeable = mayType && !locked && !viaSubs;
                // A line built from parts (buckets, items, accounts) can ALSO be
                // typed as a whole — the easy override (owner): type the month
                // or the Budget cell on the line itself and it stands, whatever
                // the parts add to. ↺ hands it back to them.
                const overridable = mayType && !locked && viaSubs;
                const ovAcct = "@line";
                const keyed = !!l.inputKind;
                const entered = keyed && l.source === "entered";
                // A computed tax / bound renewal is stored "entered" but nobody
                // typed it: only a figure typed OVER it (the "Entered" pill)
                // draws in typed blue (owner: "RE Tax is calcd but its blue").
                const typedInput = entered && (!l.inputSource || l.inputSource.pill === "Entered");
                const isOpen = isOpenKey(key);
                return (
                  <Fragment key={l.label + l.mask}>
                    <Row label={l.label} months={l.months} total={l.total} basis={lineBasis(l)} priorYear={seededRows(l) || l.priorBills != null ? draft.basisYear : undefined} priorWhat={l.priorBills != null ? "tax bills" : undefined} flagNegative={sec.role !== "debt-service"}
                      icon={draft.consolidated ? undefined : sourceIcon(l)}
                      tag={draft.consolidated ? undefined : lineTag(l)}
                      // NO growth pills (owner): "+3%", "Flat", "Tax +3%" only restated
                      // the Change column beside them. The icon names any OTHER source.
                      onLabel={() => onLine(sec, l)} favorableUp={favorableUp}
                      typed={viaSubs ? (l.lineOverride ? l.typed : undefined) : typedInput ? new Array(12).fill(true) : l.typed}
                      onAccept={typeable && keyed && !entered && !subs.length ? () => onEdit!(sec, l, "accept", null) : undefined}
                      note={onNote ? { note: notes?.[key], auto: [l.lineOverride ? "Typed over as a whole — the rows under it no longer add to it (↺ to hand it back)" : (l as unknown as { reassessment?: string }).reassessment ? basisComment(l) : undefined, (l as unknown as { renewalNote?: string }).renewalNote, capexCallout(l)].filter(Boolean).join(" ") || undefined, onOpen: () => onNote(sec, l.label) } : undefined}
                      rowKey={typeable || overridable ? key : undefined} edit={edit} setEdit={typeable || overridable ? setEdit : undefined}
                      onCommit={typeable ? (m, v) => onEdit!(sec, l, m, v) : overridable ? (m, v) => onEdit!(sec, l, m, v, ovAcct) : undefined}
                      onReset={typeable && (!subs.length || l.lineOverride) ? () => onEdit!(sec, l, "all", null) : overridable && l.lineOverride ? () => onEdit!(sec, l, "all", null, ovAcct) : undefined}
                      {...(() => {
                        const cat = l.source === "cam-estimate" && recTenants.length ? recoveryCategory(l.label, l.mask, estKind) : null;
                        // A roll-up line: its split by property (a recovery line keeps
                        // its own building hover, which adds the year's ratio).
                        if (rollupProps && !cat && l.byProperty?.length) {
                          const t = splitTip(l.label, lineSplit(l));
                          return { cellHover: (m: number) => t(m), totalHover: () => t(null) };
                        }
                        if (l.source === "fee-rollup" && draft.feeRollup?.length) return { cellHover: feeRollupHover };
                        const df = l.source === "leases" && draft.deals?.length ? dealField(l.label, l.mask) : null;
                        if (df) return { cellHover: (m: number) => dealTip(df, m), totalHover: () => dealTip(df, null) };
                        if (l.source === "vacancy" && l.vacancy) {
                          const v = l.vacancy;
                          return {
                            cellHover: (m: number) => ({
                              title: `Vacant space · ${MONTHS[m]}`,
                              rows: [{ label: "Vacant SF", value: Math.round(v.sf[m]).toLocaleString("en-US") }, { label: "Rate", value: `$${v.rate.toFixed(2)}/SF/yr` }],
                              footer: { label: "SF × rate ÷ 12", value: money0(l.months[m]), color: COLOR_BRAND },
                            }),
                            extra: <VacancyRate v={v} canEdit={mayType && !draft.consolidated}
                              onSave={(cents) => onEdit!(sec, l, cents == null ? "all" : 0, cents, RATE_ACCOUNT, v.scope)} />,
                          };
                        }
                        if (l.electricRecovery) {
                          const e = l.electricRecovery;
                          return { cellHover: (m: number) => ({
                            title: `Electric reimbursement · ${MONTHS[m]}`,
                            rows: [{ label: e.paidBack != null ? "Office electric (6120-8503)" : "Electric bill", value: money0(e.expense[m]) },
                              ...(e.paidBack != null ? [{ label: `Tenants pay back (${draft.basisYear})`, value: `${(e.paidBack * 100).toFixed(1)}%` }, { label: "Office occupancy, today", value: `${((e.occupancyToday ?? 0) * 100).toFixed(1)}%` }] : []),
                              { label: e.paidBack != null ? "Office occupancy" : "Occupancy", value: `${(e.occupancy[m] * 100).toFixed(1)}%` }],
                            footer: { label: e.paidBack != null ? "Reimbursed" : "Bill at occupancy", value: money0(l.months[m]), color: COLOR_BRAND },
                          }) };
                        }
                        if (l.cleaning) {
                          const c = l.cleaning;
                          const sf = (n: number) => Math.round(n).toLocaleString("en-US");
                          const tip = (m: number) => ({
                            title: `Cleaning · ${MONTHS[m]}`,
                            rows: [
                              { label: `Occupied ${sf(c.occupiedSf[m])} SF at $${c.rates.occupied.toFixed(4)}`, value: money0(c.occupiedSf[m] * c.rates.occupied) },
                              { label: `Porter (${(c.porterShare * 100).toFixed(2)}%)`, value: money0(c.porterMonthly) },
                              { label: `Vacant ${sf(c.vacantSf[m])} SF at $${c.rates.vacant.toFixed(4)}`, value: money0(c.vacancies[m]) },
                            ],
                            footer: { label: "Month", value: money0(l.months[m]), color: COLOR_BRAND },
                          });
                          return { cellHover: tip, extra: <CleaningRatesEditor c={c} year={draft.budgetYear} canEdit={draft.lineEditScope === "all" && !draft.consolidated && !!onRefresh} onSaved={() => onRefresh?.()} /> };
                        }
                        if (l.source === "leases" && draft.rentLineLabel && l.label === draft.rentLineLabel && recTenants.length) {
                          return { cellHover: (m: number) => rentHover(m), totalHover: () => rentHover(null) };
                        }
                        return cat ? { cellHover: recoveryHover(cat), totalHover: recoveryYearHover(cat), onCellClick: rollupProps ? undefined : (m: number) => setMakeupAt({ cat, m }), cellMark: (m: number) => (atReconTotal(cat, m) ? "at recon" : null) } : behindTip(l.label, l);
                      })()}
                      toggle={subs.length ? { open: isOpen, onToggle: () => setToggled((o) => { const n = new Set(o); if (n.has(key)) n.delete(key); else n.add(key); return n; }) } : undefined} />
                    {mixedCentre && l.source === "leases" && draft.rentLineLabel && l.label === draft.rentLineLabel && PORTIONS.map((p) => {
                      const months = MONTHS.map((_, i) => p.list.reduce((a, t) => a + (t.rent[i] || 0), 0));
                      const tip = rentHoverOf(p.list, `${p.label} rent`);
                      return <Row key={`${key}~${p.k}`} variant="sub" depth={1} label={p.label} months={months} total={sum(months)} basis={null}
                        favorableUp cellHover={(m: number) => tip(m)} totalHover={() => tip(null)} />;
                    })}
                    {isOpen && subs.flatMap((x) => {
                      // A SEEDED bucket (Contractual, Recurring…) and its
                      // items: each reads against last year's budget, and a
                      // bucket with items is their sum — typed through them.
                      const seeded = x.bucket === "seeded";
                      const rowFor = (y: typeof x, depth: number, toggle?: { open: boolean; onToggle: () => void }) => {
                        const typeableY = mayType && y.typeable;
                        const k = `${key}#${y.account}`;
                        const noteLabel = `${l.label}#${y.account}`;
                        const ref = seeded ? (y.prior ?? 0) : y.bucket === "extra" ? 0 : (y.basisTotal ?? 0);
                        const untyped = !y.typed?.some(Boolean) && !(y.bucket === "base" && entered);
                        // Insurance renews in November: Jan–Oct carry last
                        // year's Nov/Dec rate and only Nov–Dec take the 3%.
                        const renewal = seeded && l.inputKind === "insurance" && untyped && Math.abs(ref) >= 0.5;
                        return (
                          <Row key={k} variant="sub" depth={depth} toggle={toggle} flagNegative={sec.role !== "debt-service"} label={y.label ?? subName(y, subs)}
                            months={y.months} total={y.total}
                            // A book's share of 2010's fees has no reprojection of its own,
                            // and opens its buildings (owner: "click into each").
                            onLabel={y.feeGroup ? () => setFeeGroupOpen(y.feeGroup!) : y.vendor && onVendor ? () => onVendor({ vendor: y.vendor!, item: y.label ?? y.account, accounts: l.glAccounts ?? [], months: y.months }) : undefined}
                            basis={y.feeGroup || y.partOf || l.source === "schedule" ? null : seeded ? (y.prior ?? 0) : y.bucket === "extra" ? null : y.basisTotal} priorYear={seeded ? draft.basisYear : undefined}
                            labelNote={y.note}
                            // "+3% Nov" was a pill; the Change column reads the
                            // ~0.5% and this ⓘ says why it is not 3%.
                            icon={draft.consolidated || !renewal ? undefined : <SourceIcon title="Insurance renews in November" label="How this policy is budgeted"
                              rows={[{ label: "Jan–Oct", value: `last year's Nov/Dec rate (already bound)` }, { label: "Nov–Dec", value: "+3% for the next renewal" }]}
                              footer={{ label: "Year", value: money0(y.total), color: COLOR_BRAND }} />}
                            favorableUp={favorableUp}
                            tag={draft.consolidated ? undefined : itemTag(y, untyped, seeded ? seededComment(y, ref, untyped) : undefined)}
                            typed={y.bucket === "base" && typedInput ? new Array(12).fill(true) : y.typed}
                            onAccept={typeableY && y.bucket === "base" && keyed && !entered ? () => onEdit!(sec, l, "accept", null, y.account) : undefined}
                            rowKey={typeableY ? k : undefined} edit={edit} setEdit={typeableY ? setEdit : undefined}
                            onCommit={typeableY ? (m, v) => onEdit!(sec, l, m, v, y.account) : undefined}
                            onReset={typeableY ? () => onEdit!(sec, l, "all", null, y.account) : undefined}
                            note={onNote && seeded ? { note: notes?.[`${sec.name}::${noteLabel}`], auto: undefined, onOpen: () => onNote(sec, noteLabel) } : undefined}
                            {...(y.account === "6620-8501" && draft.deals?.length ? { cellHover: (m: number) => dealTip("commission", m), totalHover: () => dealTip("commission", null) } : behindTip(`${l.label} · ${y.label ?? subName(y, subs)}`, y))} />
                        );
                      };
                      const bKey = `${key}#${x.account}`;
                      // A bucket of ONE item reads as that item (owner, 12/18/26:
                      // "if sharps is the only contractual landscaping line just
                      // replace contractual with sharps") — one row, typed as the item.
                      if (x.items?.length === 1) {
                        const it = x.items[0];
                        const name = it.label ?? subName(it, subs);
                        return [rowFor({ ...it, label: `${x.label ?? subName(x, subs)} · ${it.vendor ? vendorDisplayName(name) : name}` }, 1)];
                      }
                      const items = (x.items ?? []).filter((it) => shows(`${key}#${it.account}`, rowIsEmpty(it), false));
                      const hasItems = items.length > 0;
                      const bOpen = openBuckets.has(bKey);
                      const toggleB = hasItems ? { open: bOpen, onToggle: () => setOpenBuckets((o) => { const n = new Set(o); if (n.has(bKey)) n.delete(bKey); else n.add(bKey); return n; }) } : undefined;
                      return [rowFor(x, 1, toggleB), ...(hasItems && bOpen ? items.map((it) => rowFor(it, 2)) : [])];
                    })}
                  </Fragment>
                );
              })}
              <CondoPaidRows lines={sec.lines.filter((l) => l.condoPaid)} />
              {subtotal && <Row label={`Total ${sec.name}`} months={sec.subtotal} total={sec.total} basis={sum(sec.lines.map(lineBasis))} variant="subtotal" favorableUp={favorableUp}
                {...(rollupProps ? (() => { const t = splitTip(`Total ${sec.name}`, splitOf([{ sec, sign: 1 }])); return { cellHover: (m: number) => t(m), totalHover: () => t(null) }; })() : {})} />}
            </tbody>
          </table>
        </div>
      </div>
    );
  };

  const body: React.ReactNode[] = [];

  // A negative on a revenue or expense line is a thing to fix, so the grid
  // says where before anyone has to spot the amber cell.
  const negatives = negativeLines(draft);
  if (negatives.length) {
    body.push(
      <StatusBanner key="neg" tone="warning" title={<>{negatives.length} line{negatives.length === 1 ? "" : "s"} go{negatives.length === 1 ? "es" : ""} negative</>}>
        A revenue or expense should not: {negatives.slice(0, 8).map((n) => n.label).join(" · ")}{negatives.length > 8 ? ` · +${negatives.length - 8} more` : ""}. The cells are filled amber.
      </StatusBanner>,
    );
  }

  // THE TOP CARD — the property at a glance before the lines: OCCUPANCY, month
  // by month, off the same suites as Revenue by tenant (a suite is occupied in
  // a month it pays rent), and the PROJECTED BANK BALANCE (`cashForecast.ts`),
  // where the year leaves the bank once cash flow and distributions land. The
  // Distributions themselves stay at the bottom, below cash flow, where they
  // are keyed (owner).
  const cash = draft.cash;
  const topRows: React.ReactNode[] = [];
  const suites = (draft.tenantRevenue ?? []).filter((t) => !t.recoveryOnly && t.sqft > 0);
  const totalSf = suites.reduce((a, t) => a + t.sqft, 0);
  if (totalSf > 0) {
    const occSf = MONTHS.map((_, i) => suites.reduce((a, t) => a + ((t.rent[i] || 0) > 0.5 ? t.sqft : 0), 0));
    const avgSf = sum(occSf) / 12;
    const todaySf = suites.reduce((a, t) => a + (t.status === "vacant" || t.status === "lease-up" ? 0 : t.sqft), 0);
    const p = (sf: number) => (sf / totalSf) * 100;
    const up = Math.abs(avgSf - todaySf) < 0.5 ? null : avgSf > todaySf;
    topRows.push(<StatRow key="occ" label="Occupancy %" onLabel={() => setOccOpen(true)} monthTip={occupancyHover} months={occSf.map((v) => pctS(p(v)))} total={pctS(p(avgSf))} basis={pctS(p(todaySf))} change={pts(p(avgSf), p(todaySf))} changeGood={up} />);
  }
  if (mixedCentre) for (const g of PORTIONS) {
    const list = g.list.filter((t) => !t.recoveryOnly && t.sqft > 0);
    const tot = list.reduce((a, t) => a + t.sqft, 0);
    if (!(tot > 0)) continue;
    const occ = MONTHS.map((_, i) => list.reduce((a, t) => a + ((t.rent[i] || 0) > 0.5 ? t.sqft : 0), 0));
    const avg = sum(occ) / 12;
    const now = list.reduce((a, t) => a + (t.status === "vacant" || t.status === "lease-up" ? 0 : t.sqft), 0);
    const p = (sf: number) => (sf / tot) * 100;
    topRows.push(<StatRow key={`occ-${g.k}`} label={`Occupancy % · ${g.label}`} months={occ.map((v) => pctS(p(v)))} total={pctS(p(avg))} basis={pctS(p(now))}
      change={pts(p(avg), p(now))} changeGood={Math.abs(avg - now) < 0.5 ? null : avg > now}
      monthTip={(m) => ({ title: `${g.label} occupancy · ${MONTHS[m]}`, rows: [{ label: "Occupied", value: `${sfFmt(occ[m])} SF` }, { label: "Vacant", value: `${sfFmt(tot - occ[m])} SF` }], footer: { label: `${sfFmt(occ[m])} of ${sfFmt(tot)} SF`, value: pctS(p(occ[m])), color: COLOR_BRAND } })} />);
  }
  // A roll-up of separately banked properties (the shopping centres) has no
  // bank balance: a sum of separate accounts is not a balance anyone holds.
  // Nor does a building inside a fund that banks through ONE account (JV III,
  // NI LLC): the balance is the fund's, on its roll-up (owner).
  const noBank = !BANK_BALANCE_SHOWN || (!!draft.consolidated && !draft.consolidated.sharedBank) || !!draft.bankAtFund;
  if (cash && !noBank) {
    const end = cash.balance[11];
    // A big balance does not fit a month column, so the row reads $3.06M from
    // a million and $974K (to the nearest thousand) from $100K (owner); the
    // hover keeps the dollar figure.
    const bal = (n: number) => {
      const a = Math.abs(n), sign = n < 0 ? "−" : "";
      if (a >= 999_500) return `${sign}$${(a / 1_000_000).toFixed(2)}M`;
      if (a >= 100_000) return `${sign}$${Math.round(a / 1_000)}K`;
      return money0(n);
    };
    const balTip = (m: number) => ({
      title: `Projected Bank Balance · ${MONTHS[m]}`,
      rows: [
        { label: m === 0 ? "Opening balance" : `${MONTHS[m - 1]} balance`, value: money0(m === 0 ? cash.opening : cash.balance[m - 1]) },
        { label: debt.length ? "+ Cash Flow After Debt Service" : "+ Cash Flow", value: money0(cfaM[m]) },
        { label: "− Distributions", value: money0(cash.distributions.months[m] || 0) },
      ],
      footer: { label: "Balance", value: money0(cash.balance[m]), color: COLOR_BRAND },
    });
    topRows.push(
      <tr key="bank" style={{ borderTop: topRows.length ? "1px solid var(--border)" : undefined }}>
        <td style={{ ...lab, fontWeight: 800, color: COLOR_BRAND, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>Projected Bank Balance</td>
        {cash.balance.map((v, i) => {
          const t = balTip(i);
          return <td key={i} style={{ ...num, fontSize: "var(--fs-13)", fontWeight: 700, color: v < 0 ? "var(--c-b91c1c)" : COLOR_BRAND }}><HoverCard title={t.title} rows={t.rows} footer={t.footer} width={300}><span>{bal(v)}</span></HoverCard></td>;
        })}
        <td style={{ ...num, fontSize: "var(--fs-13)", fontWeight: 800, color: end < 0 ? "var(--c-b91c1c)" : COLOR_BRAND }}>{bal(end)}</td>
        <td style={{ ...num, color: "var(--muted)" }}>{bal(cash.opening)}</td>
        <td style={{ ...num, color: end >= cash.opening ? "var(--c-15803d)" : "var(--c-b91c1c)" }}>{`${end >= cash.opening ? "+" : "−"}${bal(Math.abs(end - cash.opening))}`}</td>
      </tr>,
    );
  }
  if (topRows.length) {
    body.push(
      <div key="top" className="card" style={{ padding: 0 }}>
        <div className="tableWrap" data-scroll-group="statement" style={{ marginTop: 0 }}>
          <table className="grid-dense" style={TABLE}>
            <Colgroup />
            <thead>
              <tr>
                <th />
                {MONTHS.map((m) => <th key={m} style={headR}>{m}</th>)}
                <th style={headR}><HoverCard title="Budget column" width={280} help={false} rows={[{ label: "Occupancy %", value: "the year's average" }, ...(cash && !noBank ? [{ label: "Bank balance", value: `Dec 31, ${draft.budgetYear}` }] : [])]}><span>Budget</span></HoverCard></th>
                <th style={headR}><HoverCard title="Now column" width={300} help={false} rows={[{ label: "Occupancy %", value: "today's rent roll" }, ...(cash && !noBank ? [{ label: "Bank balance", value: `the opening, Dec 31, ${draft.basisYear}` }] : [])]}><span>Now</span></HoverCard></th>
                <th style={headR}>Change</th>
              </tr>
            </thead>
            <tbody>{topRows}</tbody>
          </table>
        </div>
      </div>,
    );
  }

  body.push(<GroupHeader key="g-rev" label="Revenues" />);
  revenue.forEach((x) => body.push(section(x, true)));
  body.push(<RollupCard key="tr" label="Total Revenues" months={r.totalRevenues.months} total={r.totalRevenues.total} basis={basisOf(revenue)} favorableUp tip={rollupProps ? splitTip("Total Revenues", splitOf(signed(revenue, 1))) : undefined} />);
  body.push(<GroupHeader key="g-opex" label="Operating Expenses" />);
  expense.forEach((x) => body.push(section(x, false)));
  body.push(<RollupCard key="te" label="Total Operating Expenses" months={r.totalOperatingExpenses.months} total={r.totalOperatingExpenses.total} basis={basisOf(expense)} favorableUp={false} tip={rollupProps ? splitTip("Total Operating Expenses", splitOf(signed(expense, 1))) : undefined} />);
  body.push(<RollupCard key="noi" label="Net Operating Income" months={r.netOperatingIncome.months} total={r.netOperatingIncome.total} basis={noiBasis} favorableUp tip={rollupProps ? splitTip("Net Operating Income", splitOf([...signed(revenue, 1), ...signed(expense, -1)])) : undefined} />);
  if (capital.length) {
    body.push(<GroupHeader key="g-cap" label="Capital Improvements" />);
    capital.forEach((x) => body.push(section(x, false, false)));
  }
  if (debt.length) {
    body.push(<RollupCard key="cfb" label="Cash Flow Before Debt Service" months={cfbM} total={sum(cfbM)} basis={noiBasis - basisOf(capital)} favorableUp tip={rollupProps ? splitTip("Cash Flow Before Debt Service", splitOf([...signed(revenue, 1), ...signed(expense, -1), ...signed(capital, -1)])) : undefined} />);
    body.push(<GroupHeader key="g-debt" label="Debt Service" />);
    debt.forEach((x) => body.push(section(x, false)));
    body.push(<RollupCard key="cfa" label="Cash Flow After Debt Service" months={cfaM} total={sum(cfaM)} basis={noiBasis - basisOf(capital) - basisOf(debt)} favorableUp tip={rollupProps ? splitTip("Cash Flow After Debt Service", splitOf([...signed(revenue, 1), ...signed(expense, -1), ...signed(capital, -1), ...signed(debt, -1)])) : undefined} />);
  } else {
    body.push(<RollupCard key="cf" label="Cash Flow" months={cfbM} total={sum(cfbM)} basis={noiBasis - basisOf(capital)} favorableUp tip={rollupProps ? splitTip("Cash Flow", splitOf([...signed(revenue, 1), ...signed(expense, -1), ...signed(capital, -1)])) : undefined} />);
  }

  // DISTRIBUTIONS (`cashForecast.ts`) — its own card at the bottom, where the
  // partners' payments are keyed; the bank balance they feed sits at the top.
  if (cash) {
    const distSec = { name: DISTRIBUTIONS_SECTION, role: "debt-service", lines: [], subtotal: [], total: 0 } as unknown as BudgetDraftSection;
    const distLine = (label: string) => ({ label, mask: "", months: cash.distributions.months, total: cash.distributions.total, basisTotal: 0, source: "entered" }) as Line;
    const mayDist = !!onEdit && !draft.consolidated && (!canType || canType(DISTRIBUTIONS_SECTION, DISTRIBUTIONS_LABEL));
    const distKey = `${DISTRIBUTIONS_SECTION}::${DISTRIBUTIONS_LABEL}`;
    const basisDist = sum(cash.distributions.basisYearActual);
    const mon = (m: number) => MONTHS[Math.max(0, m - 1)];
    const shortDay = (iso: string) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
    const glNote = cash.bank
      ? `bank balance ${shortDay(cash.bank.asOf)}, rolled to Dec 31 on the ${draft.basisYear} reprojection`
      : cash.gl
      ? `cash on the GL at ${mon(cash.gl.month)} ${cash.gl.year}${cash.gl.month < 12 && cash.projectedYearEnd != null ? `, rolled to Dec 31 on the ${draft.basisYear} reprojection` : ""}`
      : "no GL opening balances on file";
    const openingTip = cash.bank
      ? { title: `Bank balance · ${shortDay(cash.bank.asOf)}`,
          rows: [
            ...cash.bank.accounts.map((a) => ({ label: `${a.bank.replace("JPM-", "")} ${a.last4}${a.name ? ` · ${a.name}` : ""}`, value: money0(a.balance) })),
            { label: `+ Rest of ${draft.basisYear}, net`, value: money0((cash.projectedYearEnd ?? cash.opening) - cash.bank.balance) },
          ],
          footer: { label: "Rolled to Dec 31", value: money0(cash.projectedYearEnd ?? cash.opening), color: COLOR_BRAND } }
      : cash.byProperty?.length
      ? { title: "Opening balance by property", rows: cash.byProperty.map((p) => ({ label: `${p.code} ${p.name}`, value: money0(p.opening) })), footer: { label: "Total", value: money0(cash.opening), color: COLOR_BRAND } }
      : cash.gl?.accounts.length
        ? { title: `Cash on the GL · ${mon(cash.gl.month)} ${cash.gl.year}`, rows: cash.gl.accounts.map((a) => ({ label: `${a.code}${a.name ? ` · ${a.name}` : ""}`, value: money0(a.balance) })),
            footer: { label: cash.projectedYearEnd != null && cash.gl.month < 12 ? "Rolled to Dec 31" : "Total", value: money0(cash.projectedYearEnd ?? cash.gl.balance), color: COLOR_BRAND } }
        : null;
    const openingShown = <b style={{ color: cash.openingTyped ? TYPED_FG : undefined }}>{money0(cash.opening)}</b>;
    // NOT EVERY PROPERTY DISTRIBUTES (owner): with nothing budgeted, typed or
    // paid this year the row is hidden behind a "Distributions" checkbox —
    // tick it to key some. Once a figure exists it always shows (it is money
    // in the bank balance; clear it with ↺ to hide the row again).
    const hasDist = Math.abs(cash.distributions.total) >= 0.5 || Math.abs(basisDist) >= 0.5 || !!cash.distributions.typed?.some(Boolean);
    const showDist = hasDist || distOn;
    body.push(
      <div key="cash" className="card" style={{ padding: 0 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 14px", borderBottom: "1px solid var(--border)", background: "var(--tint-neutral-faint, rgba(15,23,42,0.03))", flexWrap: "wrap" }}>
          {hasDist || !mayDist
            ? <span style={{ fontSize: "var(--fs-12)", fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase" }}>Distributions{!hasDist ? <span className="muted" style={{ fontWeight: 600, textTransform: "none", letterSpacing: 0 }}> · none this year</span> : null}</span>
            : <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: "var(--fs-12)", fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase", cursor: "pointer" }}>
                <input type="checkbox" checked={distOn} onChange={(e) => setDistOn(e.target.checked)} />
                Distributions{!distOn ? <span className="muted" style={{ fontWeight: 600, textTransform: "none", letterSpacing: 0 }}> · none this year</span> : null}
              </label>}
          {!noBank && <span className="small muted" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            Opening {openingTip ? <HoverCard title={openingTip.title} rows={openingTip.rows} footer={openingTip.footer} width={320} help={false}>{openingShown}</HoverCard> : openingShown}
            <span>· {cash.openingTyped ? "typed" : glNote}</span>
            {mayDist && (openingEdit
              ? <span style={{ width: 110 }}><CellInput initial={cash.opening} blankIsZero={false} onDone={(v) => { setOpeningEdit(false); if (v !== undefined && (v === null ? cash.openingTyped : Math.round(v) !== Math.round(cash.opening))) onEdit!(distSec, distLine(OPENING_LABEL), 0, v); }} /></span>
              : <button type="button" className="btn btn-sm" style={{ padding: "1px 8px", fontSize: "var(--fs-11)" }} onClick={() => setOpeningEdit(true)}>Edit</button>)}
            {mayDist && cash.openingTyped && !openingEdit && <button type="button" className="btn btn-sm" style={{ padding: "1px 8px", fontSize: "var(--fs-11)" }} title={cash.bank ? "Back to the bank balance" : "Back to the GL"} onClick={() => onEdit!(distSec, distLine(OPENING_LABEL), 0, null)}>↺</button>}
          </span>}
        </div>
        {showDist && <div className="tableWrap" data-scroll-group="statement" style={{ marginTop: 0 }}>
          <table className="grid-dense" style={TABLE}>
            <Colgroup />
            <thead>
              <tr>
                <th>Line</th>
                {MONTHS.map((m) => <th key={m} style={headR}>{m}</th>)}
                <th style={{ ...headR, color: COLOR_BRAND }}>Budget</th>
                <th style={headR}>{String(draft.basisYear).slice(2)} Actual</th>
                <th style={headR}>Change</th>
              </tr>
            </thead>
            <tbody>
              <Row label={DISTRIBUTIONS_LABEL} months={cash.distributions.months} total={cash.distributions.total} basis={basisDist || null}
                favorableUp={false}
                badge={cash.distributions.source === "plan" && !draft.consolidated ? { tone: TONE_BLUE, text: "Apr / Oct plan" } : undefined}
                typed={cash.distributions.typed}
                rowKey={mayDist ? distKey : undefined} edit={edit} setEdit={mayDist ? setEdit : undefined}
                onCommit={mayDist ? (m, v) => onEdit!(distSec, distLine(DISTRIBUTIONS_LABEL), m, v) : undefined}
                onReset={mayDist && cash.distributions.typed ? () => onEdit!(distSec, distLine(DISTRIBUTIONS_LABEL), "all", null) : undefined} />
            </tbody>
          </table>
        </div>}
        {showDist && !noBank && <div className="muted small" style={{ padding: "6px 14px 10px" }}>
          The opening balance feeds the Projected Bank Balance at the top: each month = last month&rsquo;s + {debt.length ? "Cash Flow After Debt Service" : "Cash Flow"} − Distributions.{basisDist ? ` The ${draft.basisYear} column is what the GL shows paid so far.` : ""} Security deposits are left out — that cash is owed back to tenants.
        </div>}
      </div>,
    );
  }

  return (
    <div className="money-scope" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {body}
      {occOpen && <OccupancyBySuiteModal suites={recTenants.filter((t) => !t.recoveryOnly && t.sqft > 0)} year={draft.budgetYear} buildings={rollupProps} onClose={() => setOccOpen(false)} />}
      {feeGroupOpen && (
        <PropertyBreakdownModal label={`Management Fees · ${feeGroupOpen}`} section="Revenues" year={draft.budgetYear}
          rows={(draft.feeRollup ?? []).filter((r) => feeGroupOf(r.code) === feeGroupOpen).map((r) => ({ code: r.code, name: r.name, total: r.total, months: r.months }))}
          onClose={() => setFeeGroupOpen(null)} />
      )}
      {makeupAt && <RecoveryMakeupModal makeup={recoveryMakeup(makeupAt.cat, makeupAt.m, recTenants, draft.sections, estKind)} month={MONTHS[makeupAt.m]} year={draft.budgetYear} onClose={() => setMakeupAt(null)} />}
      {/* The key, on demand — a paragraph under the grid is what nobody
          reads (owner). One quiet ⓘ; the icons on each line explain themselves. */}
      <div className="muted small" style={{ padding: "2px 4px", display: "inline-flex", alignItems: "center", gap: 6 }}>
        <HoverCard title="Reading the grid" width={360} help={false} rows={[
          { label: "ⓘ / ↗", value: "how it's figured / go to it" },
          { label: `${String(draft.basisYear).slice(2)} Reproj`, value: "actual + budget" },
          ...(onEdit ? [{ label: "Light / bold blue", value: "typeable / typed" }] : []),
        ]} footer={{ label: "Click a line's name", value: "history" }}>
          <SourceIconButton kind="info" label="How to read the grid" />
        </HoverCard>
        <span>How to read the grid</span>
      </div>
    </div>
  );
}

type SourceTag = { kind: "gl" | "calc" | "growth" | "flat" | "typed"; why: string;
  /** The working as figures, where there is one; `why` is then a short note under it. */
  rows?: { label: string; value: string }[]; total?: { label: string; value: string } };
const TAG_TEXT: Record<SourceTag["kind"], string> = { gl: "GL", calc: "Calc", growth: "+3%", flat: "Flat", typed: "Typed" };
const TAG_TITLE: Record<SourceTag["kind"], string> = { gl: "From the GL", calc: "Calculated", growth: "Grown 3%", flat: "Carried flat", typed: "Typed" };
/** GL brand, a +3% amber (a stand-in, not a real input), the rest quiet. */
function SourceTagPill({ tag }: { tag: SourceTag }) {
  const tone = tag.kind === "gl" ? TONE_BLUE : tag.kind === "growth" ? TONE_AMBER : TONE_NEUTRAL;
  return (
    <HoverCard title={TAG_TITLE[tag.kind]} width={300} rows={tag.rows ?? []} footer={tag.total ? { ...tag.total, color: COLOR_BRAND } : undefined}
      body={tag.why ? <div className={tag.rows ? "muted" : undefined} style={{ fontSize: "var(--fs-13)", lineHeight: 1.45, marginTop: tag.rows ? 8 : 0 }}>{tag.why}</div> : undefined}>
      <span style={{ cursor: "default", display: "inline-flex" }}><Pill tone={tone}>{TAG_TEXT[tag.kind]}</Pill></span>
    </HoverCard>
  );
}
