"use client";
import { DismissReasonPicker } from "@/app/components/DismissReasonPicker";
import type { DismissReasonId } from "@/lib/financials/operating-statements/dismissReasons";
import { RecoveriesCard } from "@/app/components/RecoveriesCard";
import { SharePullButton } from "@/app/components/SharePullButton";
import { GL_PULL } from "@/lib/shareDrive/pullSpecs";
import { StatusBanner } from "@/app/components/StatusBanner";
import { pickInto } from "@/app/components/pickFiles";
import { upload as blobUpload } from "@vercel/blob/client";
import { GL_UPLOAD_PREFIX, GL_DIRECT_LIMIT_BYTES } from "@/lib/financials/operating-statements/glUpload";
import { FilePath } from "@/app/components/FilePath";
import { ChevronDown, ChevronRight, CircleCheck, Sparkles, TriangleAlert, Upload, MessageSquarePlus } from "lucide-react";

// Operating Statements — the actuals twin of Operating Budgets. Upload a
// property's Skyline GL export; the page renders the Comparative Income
// Statement (Current Period + YTD, Actual / Budget / Variance) using the same
// section ladder as the budget. Budget columns fill in step 2 (cross-walk to
// the portal budget); for now they read blank.

import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { expectedPostedThroughFor } from "@/lib/financials/operating-statements/postingSchedule";
import { useUser } from "@/app/components/UserProvider";
import { useImport } from "@/app/components/import/ImportProvider";
import { Abbr } from "@/app/components/Abbr";
import { DisplayMenu, ToggleRow, toggleLabel } from "@/app/components/DisplayMenu";
import { PageHeader } from "@/app/components/PageHeader";
import { HeaderSelect } from "@/app/components/HeaderSelect";
import { DownloadMenu } from "@/app/components/DownloadMenu";
import { Pill, StatPill, tiesTone } from "@/app/components/Pill";
import { HoverCard } from "@/app/components/HoverCard";
import { RentCheckTable } from "./RentCheckTable";
import { MonthlyBars } from "./MonthlyBars";
import { LineDetailModal } from "./LineDetailModal";
import { basisForLine } from "@/lib/financials/operating-statements/rentCheck";
import { formatImportedAt, titleName } from "@/app/components/LastImported";
import { useFileDrop, byExt } from "@/app/components/useFileDrop";
import { AccountListCard } from "@/app/components/AccountListCard";
import LoadingState from "@/app/components/LoadingState";
import { marksPeriodUnposted, marksYtdUnposted, nothingPosted, LOOSE_FLAG_MIN_DOLLARS } from "@/lib/financials/operating-statements/flagRules";
import { AnalyzingBar } from "@/app/components/ai/AiKit";
import { driverIndexes } from "@/lib/financials/operating-statements/drivers";
import { groupStatementOptions } from "@/lib/financials/operating-statements/propertyGroups";
import { PROPERTY_DEFS } from "@/lib/properties/data";
import type {
  PropertyStatement,
  StatementSection,
  StatementTotals,
  StatementLine,
  SectionRole,
} from "@/lib/financials/operating-statements/types";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;

// Period sentinel for the "Full Year" dropdown option (below December). Selecting
// it renders all 12 monthly columns + a full-year total, instead of one month.
const FULL_YEAR = 13;

type Available = { key: string; propertyCode: string; entityName: string; name: string; years: number[]; latest?: { year: number; period: number } | null };
// Per-property GL import coverage — year → months imported (0 = none).
type Coverage = { key: string; propertyCode: string; name: string; isFund: boolean; years: Record<number, number> };

// Full-Year payload (mirrors the API's FullYearPayload) — 12 monthly columns +
// a full-year total/budget/variance for every line, subtotal and rollup.
type FYLine = { label: string; mask: string; accounts: string[]; monthly: number[]; total: number; budget: number | null; variance: number | null };
type FYSection = { name: string; role: SectionRole; lines: FYLine[]; subtotalMonthly: number[]; subtotalTotal: number; subtotalBudget: number | null; subtotalVariance: number | null };
type FYRollup = { monthly: number[]; total: number; budget: number | null; variance: number | null };
type FullYear = {
  sections: FYSection[];
  rollups: Record<"totalRevenues" | "totalOperatingExpenses" | "netOperatingIncome" | "cashFlowBeforeDebtService" | "totalDebtService" | "cashFlowAfterDebtService", FYRollup>;
};

function money0(v: number | null): string {
  if (v == null) return "—";
  const n = Math.round(v);
  const s = Math.abs(n).toLocaleString("en-US");
  return n < 0 ? `(${s})` : s;
}

function varColor(v: number | null): string {
  if (v == null || Math.abs(v) < 0.5) return "var(--muted)";
  return v > 0 ? "var(--c-15803d)" : "var(--c-b91c1c)";
}


const COLOR_BRAND = "var(--c-0b4a7d)";
const GROUP_DIV = "1px solid var(--border)"; // vertical divider between Period / YTD / Annual / Notes

// Roomier, budget-matching cell metrics (larger font, more padding).
const numStyle: React.CSSProperties = { textAlign: "right", fontVariantNumeric: "tabular-nums", fontSize: "var(--fs-14)", padding: "9px 12px", whiteSpace: "nowrap", verticalAlign: "middle" };
const labelStyle: React.CSSProperties = { textAlign: "left", fontSize: "var(--fs-14)", padding: "9px 12px", verticalAlign: "middle" };
const headStyle: React.CSSProperties = { fontSize: "var(--fs-12)", fontWeight: 800, color: "var(--muted)", padding: "8px 12px", whiteSpace: "nowrap", textAlign: "right", verticalAlign: "bottom" };
// Tighter metrics for the 12-month Full-Year grid (many columns → less padding).
const fyNumStyle: React.CSSProperties = { textAlign: "right", fontVariantNumeric: "tabular-nums", fontSize: "var(--fs-13)", padding: "6px 8px", whiteSpace: "nowrap", verticalAlign: "middle" };
const fyLabelStyle: React.CSSProperties = { textAlign: "left", fontSize: "var(--fs-13)", padding: "6px 10px", verticalAlign: "middle" };
const fyHeadStyle: React.CSSProperties = { fontSize: "var(--fs-11)", fontWeight: 800, color: "var(--muted)", padding: "6px 8px", whiteSpace: "nowrap", textAlign: "right", verticalAlign: "bottom" };

function fmtPct(v: number | null): string {
  if (v == null) return "—";
  // Past 999% the figure stops meaning anything (a $4,211 charge on a $515
  // budget reads "-717.6%"); the dollars beside it say how big it is.
  if (Math.abs(v) >= 999.5) return v > 0 ? ">+999%" : "<-999%";
  return `${v > 0 ? "+" : ""}${v.toFixed(1)}%`;
}
// Compact signed dollar for KPI pills: $5.2K, -$1.3M, $850.
function fmtVarK(v: number | null): string {
  if (v == null) return "—";
  const sign = v < 0 ? "-" : "";
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${sign}$${(a / 1_000_000).toFixed(1)}M`;
  if (a >= 1_000) return `${sign}$${(a / 1_000).toFixed(1)}K`;
  return `${sign}$${Math.round(a)}`;
}
// "$5.2K (+3.4%)" — dollar variance with the % in parens (either alone if the
// other is missing).
function fmtVarValue(v: number | null, pct: number | null): string {
  if (v == null) return fmtPct(pct);
  if (pct == null) return fmtVarK(v);
  return `${fmtVarK(v)} (${fmtPct(pct)})`;
}
// Same as fmtVarValue, but renders the trailing (percent) at normal weight so
// the dollar variance stays bold and the % reads as a lighter qualifier.
function fmtVarValueNode(v: number | null, pct: number | null): React.ReactNode {
  if (v == null) return fmtPct(pct);
  if (pct == null) return fmtVarK(v);
  return <>{fmtVarK(v)} <span style={{ fontWeight: 400 }}>({fmtPct(pct)})</span></>;
}
// Variance % carries the favorability sign (positive = favorable). Blank when
// there's no budget to compare against.
function varPct(variance: number | null, budget: number | null): number | null {
  if (variance == null || budget == null || Math.abs(budget) < 0.5) return null;
  return (variance / Math.abs(budget)) * 100;
}

type VarMode = "pct" | "dollar";
type ViewOpts = { psf: boolean; sqft: number; hideEmpty: boolean; showGL: boolean; varMode: VarMode;
  /** Any line on this statement carries a note. With none, the Notes column
   *  shrinks to an add-note icon, so the figures fit without a sideways scroll. */
  notesCol?: boolean };

// Dollar amount in the active view — total $ or $/SF.
function fmtAmt(v: number | null, psf: boolean, sqft: number): string {
  if (v == null) return "—";
  if (psf && sqft > 0) {
    const x = v / sqft;
    return `${x < 0 ? "-" : ""}$${Math.abs(x).toFixed(2)}`;
  }
  return money0(v);
}

// Signed dollar variance for the Var column ($-mode), respecting the $/SF view.
// Favorable (positive) carries a leading "+", matching the "+%" convention.
function fmtVarAmt(v: number | null, psf: boolean, sqft: number): string {
  if (v == null) return "—";
  if (Math.abs(v) < 0.5) return psf && sqft > 0 ? "$0.00" : "$0";
  if (psf && sqft > 0) {
    const x = v / sqft;
    return `${x < 0 ? "-" : "+"}$${Math.abs(x).toFixed(2)}`;
  }
  return `${v < 0 ? "-" : "+"}$${Math.abs(Math.round(v)).toLocaleString("en-US")}`;
}

const isZero = (v: number | null) => v == null || Math.abs(v) < 0.5;
// "Empty" for the Hide-empty toggle = no YTD activity on either side. A line
// can carry a future annual budget (e.g. Parking Lot Maintenance budgeted later
// in the year) and still be hidden until something hits YTD actual or YTD budget.
function isLineEmpty(t: StatementTotals): boolean {
  return isZero(t.ytdActual) && isZero(t.ytdBudget);
}

const threshInput: React.CSSProperties = { width: 80, fontWeight: 700, textAlign: "right" };

type Thresh = { dollar: number; pct: number; min: number };

// Is a single variance "high" — and if so, favorable or unfavorable?
//
// Two guards keep this from painting half the section red, which is what it
// was doing: five of ten rows tinted leaves the eye nowhere to land.
//
//  • NOTHING POSTED is never "favorable". A $0 actual makes the variance
//    exactly the budget and the percentage exactly 100%, by arithmetic — the
//    charge hasn't landed, no money was saved. The ⚠ / ✅ marker in the actual
//    column already says which.
//  • THE PERCENT ROUTE NEEDS REAL DOLLARS. `dollar` (default $5,000) is "big
//    enough on its own whatever the percentage"; the percent route exists to
//    catch a smaller line that moved proportionally hard. At a 10% threshold
//    and a $500 floor that caught Electric at $689 on a $4,080 budget — true,
//    and not worth a red cell. It now has to clear the line's LOOSE floor as
//    well, the same $1,500 an as-needed line is held to elsewhere.
function cellFlag(
  variance: number | null,
  budget: number | null,
  th: Thresh,
  actual?: number | null,
): "fav" | "unf" | null {
  if (variance == null || budget == null) return null;
  if (Math.abs(variance) < (th.min ?? 0)) return null;
  if (actual !== undefined && nothingPosted(actual, budget)) return null;
  const vp = varPct(variance, budget);
  const bigOnItsOwn = Math.abs(variance) > th.dollar;
  const proportionallyBig = vp != null && Math.abs(vp) > th.pct && Math.abs(variance) >= LOOSE_FLAG_MIN_DOLLARS;
  if (!bigOnItsOwn && !proportionallyBig) return null;
  return variance >= 0 ? "fav" : "unf";
}

const flagTint = (f: "fav" | "unf" | null) =>
  f === "unf" ? "rgba(185,28,28,0.13)" : f === "fav" ? "rgba(21,128,61,0.13)" : undefined;

/**
 * THE MARK ON A LINE — a solid disc, white glyph (owner, 12/2026: the "?" and
 * "!" were "a little faint" as tinted outlines). Red "!" = to fix, amber "?" =
 * to look at. The reasons are in the shared hover card, not a native tooltip;
 * a click dismisses it once checked.
 */
function FlagMark({ fix, reasons, title, onDismiss }: { fix: boolean; reasons: string[]; title?: string; onDismiss: (reason: DismissReasonId, note: string, flag: string) => void }) {
  return (
    <DismissReasonPicker onPick={(r, n) => onDismiss(r, n, reasons.join("; "))}>{(open) => (
    <HoverCard width={340} title={title ?? (fix ? "To fix" : "Worth a look")}
      rows={reasons.slice(0, 4).map((r, i) => ({ label: reasons.length > 1 ? `${i + 1}` : "Why", value: r }))}
      footer={{ label: "Click", value: "dismiss once checked" }}>
      <button type="button" onClick={open} aria-label={`${fix ? "To fix" : "Worth a look"} — click to dismiss`}
        style={{
          marginLeft: 6, display: "inline-flex", alignItems: "center", justifyContent: "center",
          width: 18, height: 18, borderRadius: "50%", border: "none", padding: 0, cursor: "pointer",
          background: fix ? "var(--c-b42318)" : "var(--c-ea580c)", color: "#fff",
          fontSize: "var(--fs-12)", fontWeight: 900, lineHeight: 1, verticalAlign: "middle", fontFamily: "inherit",
        }}>{fix ? "!" : "?"}</button>
    </HoverCard>
    )}</DismissReasonPicker>
  );
}

/**
 * Does this line carry the amber "?" — an item still to investigate?
 *
 * ONE definition, read by the mark itself, by the count in the header and by
 * the filter. Two of those used to be different questions entirely: the header
 * counted lines whose VARIANCE cleared a threshold, which is not what the "?"
 * means and not what anyone works from, so a property could read "0 / 0" with
 * half a dozen marks down the page.
 *
 * A NOT-POSTED KNOWN OBLIGATION COUNTS TOO — taxes, insurance, the
 * management fee or a scheduled mortgage payment reading $0. It carries its
 * own ⚠ rather than a "?", but it is the most likely real error on the page,
 * and a to-do count that skipped it was counting everything except the thing
 * most worth doing. It counts only where the ⚠ is actually drawn for the month
 * in view (`showsUnposted`), and a dismissal clears it like any other item.
 *
 * `fullyFundedYtd` stays excluded: its ✓ says the year's bill is already paid,
 * so there is nothing to investigate.
 */
function showsUnposted(l: StatementLine): boolean {
  return marksPeriodUnposted(l.expectedMissing, l.periodActual, l.periodBudget) || marksYtdUnposted(l.expectedMissing, l.ytdActual);
}
function carriesInvestigateMark(sectionName: string, l: StatementLine, dismissed: Set<string>): boolean {
  if (dismissed.has(`${sectionName}::${l.label}`)) return false;
  if (showsUnposted(l)) return true;
  return !!l.flags?.length && !l.fullyFundedYtd && !l.expectedMissing;
}

/** How many items are still open on this statement. Ticks down as they are dismissed. */
function investigateCount(s: PropertyStatement, dismissed: Set<string>): number {
  return s.sections.reduce((n, sec) => n + sec.lines.filter((l) => carriesInvestigateMark(sec.name, l, dismissed)).length, 0);
}

/**
 * Of those, the KNOWN ERRORS (To Fix — `flagTier.ts`): a not-posted known
 * obligation, a tenant billed off the rent roll, or a line auto-explain found
 * needs correcting (`fixLines`, from the server). The rest are To Look At.
 */
function isFixLine(sectionName: string, l: StatementLine, fixLines: Set<string>): boolean {
  return showsUnposted(l) || fixLines.has(`${sectionName}::${l.label}`);
}
function fixCount(s: PropertyStatement, dismissed: Set<string>, fixLines: Set<string>): number {
  return s.sections.reduce((n, sec) => n + sec.lines.filter((l) => carriesInvestigateMark(sec.name, l, dismissed) && isFixLine(sec.name, l, fixLines)).length, 0);
}

// Segmented two-button toggle, matching the Operating Budgets controls.
// Consolidated "View ▾" popover — the four display toggles (Amounts, Variance,
// Empty rows, GL) in one menu instead of cluttering the toolbar. Closes on
// outside click or Escape, mirroring the Download menu.
function ViewMenu({ leanImport, setLeanImport, psf, setPsf, psfDisabled, varMode, setVarMode, hideEmpty, setHideEmpty, showGL, setShowGL, varDollar, setVarDollar, varPct, setVarPct, varFloor, setVarFloor }: {
  varDollar: number; setVarDollar: (v: number) => void;
  leanImport: boolean; setLeanImport: (v: boolean) => void;
  varPct: number; setVarPct: (v: number) => void;
  varFloor: number; setVarFloor: (v: number) => void;
  psf: boolean; setPsf: (v: boolean) => void; psfDisabled: boolean;
  varMode: VarMode; setVarMode: (v: VarMode) => void;
  hideEmpty: boolean; setHideEmpty: (v: boolean) => void;
  showGL: boolean; setShowGL: (v: boolean) => void;
}) {
  return (
    <DisplayMenu>
          <ToggleRow label="Amounts" left="Total" right="$/SF" active={psf ? "right" : "left"} onLeft={() => setPsf(false)} onRight={() => setPsf(true)} disabled={psfDisabled} />
          <ToggleRow label="Variance" left="%" right="$" active={varMode === "dollar" ? "right" : "left"} onLeft={() => setVarMode("pct")} onRight={() => setVarMode("dollar")} />
          <ToggleRow label="Empty rows" left="Hide" right="Show" active={hideEmpty ? "left" : "right"} onLeft={() => setHideEmpty(true)} onRight={() => setHideEmpty(false)} />
          <ToggleRow label="GL accounts" left="Hide" right="Show" active={showGL ? "right" : "left"} onLeft={() => setShowGL(false)} onRight={() => setShowGL(true)} />
          {/* The variance highlight rule. Rarely changed, so it lives here
              rather than taking a row of the page header. */}
          <div style={{ borderTop: "1px solid var(--hairline)", paddingTop: 12, display: "grid", gap: 8 }}>
            <span className="muted small" style={toggleLabel}>Highlight variances over</span>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "var(--fs-14)" }}>
              <span>$</span>
              <input type="text" inputMode="numeric" aria-label="Dollar threshold" value={varDollar.toLocaleString("en-US")}
                onChange={(e) => setVarDollar(Math.max(0, Number(e.target.value.replace(/[^\d]/g, "")) || 0))} style={threshInput} />
              <span className="muted">or</span>
              <input type="number" min={0} aria-label="Percent threshold" value={varPct} onChange={(e) => setVarPct(Math.max(0, Number(e.target.value) || 0))} style={{ ...threshInput, width: 64 }} />
              <span>%</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: "var(--fs-14)" }}>
              <span className="muted">Ignore under $</span>
              <input type="text" inputMode="numeric" aria-label="Minimum variance" value={varFloor.toLocaleString("en-US")}
                onChange={(e) => setVarFloor(Math.max(0, Number(e.target.value.replace(/[^\d]/g, "")) || 0))} style={threshInput} />
            </div>
          </div>
          <label style={{ borderTop: "1px solid var(--hairline)", paddingTop: 12, display: "flex", alignItems: "flex-start", gap: 8, fontSize: "var(--fs-14)", cursor: "pointer" }}>
            <input type="checkbox" checked={leanImport} onChange={(e) => setLeanImport(e.target.checked)} style={{ marginTop: 2 }} />
            <span>Import monthly totals only<span className="muted" style={{ display: "block", fontSize: "var(--fs-13)" }}>Skips transaction detail, for backfilling past years</span></span>
          </label>
    </DisplayMenu>
  );
}

export default function OperatingStatementsPage() {
  const { user } = useUser();
  const { startImport } = useImport();
  const [available, setAvailable] = useState<Available[]>([]);
  const [key, setKey] = useState("");
  const [year, setYear] = useState(0);
  const [period, setPeriod] = useState(0);
  const [maxPeriod, setMaxPeriod] = useState(12);
  const [budgetYear, setBudgetYear] = useState<number | null>(null);
  const [budgetFallback, setBudgetFallback] = useState(false);
  const [statement, setStatement] = useState<PropertyStatement | null>(null);
  const [fullYear, setFullYear] = useState<FullYear | null>(null);
  const [coverage, setCoverage] = useState<Coverage[]>([]);
  const [showCoverage, setShowCoverage] = useState(false);
  const [lastImport, setLastImport] = useState<{ at: string; by: string | null } | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [operatingCash, setOperatingCash] = useState<number | null>(null);
  const [noteSources, setNoteSources] = useState<Record<string, "user" | "ai">>({});
  const [fixLines, setFixLines] = useState<Set<string>>(new Set());
  const [noteMeta, setNoteMeta] = useState<Record<string, { editedAt: string; editedBy: string }>>({});
  const [dismissedFlags, setDismissedFlags] = useState<Set<string>>(new Set()); // "?" flags dismissed this session
  const [debtCheck, setDebtCheck] = useState<{ scheduled: number; posted: number; missing: boolean } | null>(null);
  // Does the loaded GL reconcile with itself? Null when the file carries no
  // ending balances to check against — which is "not checkable", not "fine",
  // so the pill is absent rather than green.
  const [glTieOut, setGlTieOut] = useState<{ checked: number; reconciled: number; mismatches: number } | null>(null);
  const [allocatedGA, setAllocatedGA] = useState<{ pct: number; periodShare: number; ytdShare: number; poolPeriod: number; poolYtd: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [leanImport, setLeanImport] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Bumped after an upload to force a statement reload even when the
  // property/year/period are unchanged (e.g. re-importing the current view).
  const [reloadNonce, setReloadNonce] = useState(0);
  // View toggles (mirroring the Operating Budgets page).
  const [psf, setPsf] = useState(false);
  const [hideEmpty, setHideEmpty] = useState(true);
  const [showGL, setShowGL] = useState(false);
  const [varMode, setVarMode] = useState<VarMode>("pct");
  // Variance thresholds — a line is "high variance" if it exceeds either.
  const [varDollar, setVarDollar] = useState(5000);
  const [varPctThresh, setVarPctThresh] = useState(10);
  const [varFloor, setVarFloor] = useState(500); // ignore variances smaller than this
  // Click a Favorable/Unfavorable pill to filter the statement to those lines.
  const [flagFilter, setFlagFilter] = useState<"flagged" | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const glDrop = useFileDrop((files) => processFiles(files), { accept: byExt([".xls", ".xlsx", ".xlsm"]) });

  // Load the picker payload once.
  useEffect(() => {
    fetch("/api/financials/operating-statements")
      .then((r) => r.json())
      .then((j) => {
        const list: Available[] = j.available ?? [];
        setAvailable(list);
        setCoverage(j.coverage ?? []);
        // Deep link from the Reprojections/Budgets pages: ?key (or ?property) & year.
        const params = new URLSearchParams(window.location.search);
        const wantKey = params.get("key");
        const wantProp = params.get("property");
        const wantYear = params.get("year");
        const wantPeriod = params.get("period");
        const match = wantKey ? list.find((a) => a.key === wantKey) : wantProp ? list.find((a) => a.propertyCode === wantProp) : null;
        if (match) {
          setKey(match.key);
          setYear(wantYear ? Number(wantYear) : match.years[0] ?? new Date().getFullYear());
          if (wantPeriod) { const p = Number(wantPeriod); if (p >= 1 && p <= 12) setPeriod(p); }
          return;
        }
        const withData = list.find((a) => a.years.length);
        const first = withData ?? list[0];
        if (first) {
          setKey(first.key);
          setYear(first.years[0] ?? new Date().getFullYear());
        }
      })
      .catch(() => setError("Failed to load properties."));
  }, []);

  const load = useCallback(async () => {
    if (!key || !year) return;
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams({ key, year: String(year) });
      if (period && period !== FULL_YEAR) qs.set("period", String(period));
      if (period === FULL_YEAR) qs.set("fullYear", "1");
      const j = await fetch(`/api/financials/operating-statements?${qs}`).then((r) => r.json());
      setStatement(j.statement ?? null);
      setFullYear(j.fullYear ?? null);
      setLastImport(j.uploadedAt ? { at: j.uploadedAt, by: j.uploadedBy ?? null } : null);
      setDebtCheck(j.debtCheck ?? null);
      setGlTieOut(j.glTieOut ?? null);
      setAllocatedGA(j.allocatedGA ?? null);
      setNotes(j.notes ?? {});
      setDismissedFlags(new Set()); // server already filtered dismissed flags
      setOperatingCash(j.operatingCash ?? null);
      setNoteSources(j.noteSources ?? {});
      setFixLines(new Set(j.fixLines ?? []));
      setNoteMeta(j.noteMeta ?? {});
      setMessage(j.message ?? null);
      setBudgetYear(j.budgetYear ?? null);
      setBudgetFallback(!!j.budgetFallback);
      if (j.maxPeriodInFile) setMaxPeriod(j.maxPeriodInFile);
      if (j.statement && !period) setPeriod(j.statement.period);
    } finally {
      setLoading(false);
    }
  }, [key, year, period, reloadNonce]);

  useEffect(() => { load(); }, [load]);

  async function onUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (fileRef.current) fileRef.current.value = "";
    await processFiles(files);
  }

  async function processFiles(files: File[]) {
    if (!files.length) return;
    setError(null);
    // Each GL's header identifies its own property; for a single file we still
    // pass the selected key as a fallback (e.g. a header missing the code).
    const single = files.length === 1 ? key : "";
    let last: { key: string; year: number } | null = null;

    await startImport({
      kind: "gl",
      title: (n) => `Importing ${n} general ledger${n === 1 ? "" : "s"}`,
      subtitle: "Detailed GL · one property or all (PALL) · you can keep working while this runs",
      files,
      by: user.label,
      concurrency: 1, // sequential → the file list resolves top-down
      upload: async (file) => {
        const fd = new FormData();
        if (file.size > GL_DIRECT_LIMIT_BYTES) {
          // Too big for a request to the app (4.5 MB) — a year-to-date PALL
          // runs ~17 MB. Straight to Blob, and the import reads it from there.
          try {
            const seg = file.name.replace(/[^\w.\-]+/g, "_").slice(0, 80) || "gl.xls";
            const blob = await blobUpload(`${GL_UPLOAD_PREFIX}${seg}`, file, {
              access: "private",
              handleUploadUrl: "/api/financials/operating-statements/blob-upload",
              multipart: file.size > 8 * 1024 * 1024,
            });
            fd.append("blobUrl", blob.url);
            fd.append("fileName", file.name);
          } catch (e) {
            return { status: "failed", error: `Couldn't upload the file: ${e instanceof Error ? e.message : "upload failed"}` };
          }
        } else {
          fd.append("file", file);
        }
        if (single) fd.append("key", single);
        fd.append("uploadedBy", user.label);
        if (leanImport) fd.append("lean", "1");
        const res = await fetch("/api/financials/operating-statements", { method: "POST", body: fd });
        const j = await res.json().catch(() => ({ error: res.status === 413 ? "The file is too large to import." : res.status === 504 ? "The import ran out of time — re-import the file to finish the properties not yet in." : `Import failed (${res.status})` }));
        if (j.error || !j.ok) return { status: "failed", error: j.error ?? "Import failed" };
        // A posting report (interim update) fans out to every property it
        // touches, layering deltas onto months the full GL doesn't yet cover.
        if (j.postingReport) {
          const props: number = j.applied?.length ?? 0;
          const newMonths = new Set<number>((j.applied ?? []).flatMap((a: { newMonths?: number[] }) => a.newMonths ?? []));
          const held = (j.applied ?? []).some((a: { heldMonths?: number[] }) => (a.heldMonths?.length ?? 0) > 0);
          const monthList = [...newMonths].sort((a, b) => a - b).map((m) => MONTHS[m - 1]).join(", ");
          return {
            status: "done" as const,
            entity: `Posting report · ${props} propert${props === 1 ? "y" : "ies"}`,
            detail: monthList ? `${monthList} ${j.year}` : String(j.year),
            note: newMonths.size
              ? `interim update applied${held ? " · some months held (full GL covers)" : ""}${j.balanced ? "" : " · ⚠ debits ≠ credits"}`
              : "no new months — a full GL already covers these",
            noteTone: newMonths.size && j.balanced ? "ok" : "warn",
            count: props,
            countLabel: "properties",
          };
        }
        // A multi-property GL (Skyline's PALL list) imports every property it
        // carries; the row is the file, the report below works per property.
        if (j.pall) {
          const imported = (j.imported ?? []) as { key: string; year: number }[];
          const un = (j.unplaced ?? []).length, failed = (j.failed ?? []).length;
          if (imported[0]) last = { key: imported[0].key, year: imported[0].year };
          return {
            status: "done" as const,
            entity: `All properties · ${imported.length} of ${j.sections} sections imported`,
            detail: j.maxPeriodInFile ? `through ${MONTHS[j.maxPeriodInFile - 1]}` : undefined,
            count: imported.length,
            countLabel: "properties",
            note: [un ? `${un} section${un === 1 ? "" : "s"} not identified` : "", failed ? `${failed} failed` : "", (j.notInFile ?? []).length ? `${j.notInFile.length} not in this file` : ""].filter(Boolean).join(" · ") || "every section identified",
            noteTone: un || failed ? ("warn" as const) : ("ok" as const),
            raw: j,
          };
        }
        last = { key: j.key, year: j.year };
        const a = available.find((x) => x.key === j.key);
        const rec = j.reconciliation;
        const yrs: number[] = Array.isArray(j.years) ? j.years : (j.year ? [j.year] : []);
        const multi = yrs.length > 1;
        const npCount = j.notPosted?.count ?? 0;
        const warn = !!(rec && rec.mismatchCount > 0) || npCount > 0;
        const baseNote = multi
          ? `imported ${yrs.length} years · ${yrs[0]}–${yrs[yrs.length - 1]}${rec && rec.checked > 0 && rec.mismatchCount === 0 ? " · ties out" : ""}`
          : rec && rec.checked > 0
            ? (rec.mismatchCount === 0 ? `ties out · ${rec.reconciled}/${rec.checked}` : `${rec.mismatchCount} of ${rec.checked} don't reconcile`)
            : undefined;
        // Fold the on-import "things to check" into the note.
        const note = npCount > 0
          ? `${baseNote ? baseNote + " · " : ""}${npCount} line${npCount === 1 ? "" : "s"} not posted`
          : baseNote;
        return {
          status: "done" as const,
          entity: a ? `${a.propertyCode} — ${a.name}` : String(j.key),
          detail: multi ? `${yrs[0]}–${yrs[yrs.length - 1]}` : (j.maxPeriodInFile ? `through ${MONTHS[j.maxPeriodInFile - 1]}` : undefined),
          count: j.accounts,
          countLabel: "acct",
          note,
          noteTone: warn ? ("warn" as const) : ("ok" as const),
          raw: j,
        };
      },
      report: (rows) => {
        const ok = rows.filter((r) => r.status === "done");
        const raws = ok.flatMap((r) => ((r.raw as { pall?: boolean; imported?: unknown[] })?.pall ? ((r.raw as { imported: unknown[] }).imported) : [r.raw])).map((x) => x as { key: string; year: number; maxPeriodInFile: number; allocatedGlReady?: boolean; years?: number[]; perYear?: { year: number; maxPeriodInFile: number }[]; notPosted?: { count: number } | null; allocated?: { ok: boolean; total?: number; byProperty?: unknown[]; staged?: boolean; invoiceCount?: number; autoSent?: boolean; autoHeld?: string } | null });
        const notPostedTotal = raws.reduce((a, r) => a + (r.notPosted?.count ?? 0), 0);
        // Every file has landed: send the import's ONE "not posted to the GL"
        // email (each property staged its lines as it imported). `keepalive`
        // so closing the tab right after doesn't cancel it; the daily cron
        // sends anything left staged anyway.
        if (ok.length) {
          void fetch("/api/financials/operating-statements/not-posted/email", { method: "POST", keepalive: true }).catch(() => {});
        }
        const alloc = raws.map((r) => r.allocated as ({ ok: boolean; total?: number; byProperty?: unknown[]; staged?: boolean; invoiceCount?: number; autoSent?: boolean; autoHeld?: string } | null | undefined)).find((a) => a?.ok && (a.total ?? 0) > 0) ?? null;
        type PallRaw = { pall?: boolean; unplaced?: { index: number; accounts: number; cash: number | null; note: string }[]; failed?: { key: string; error: string }[]; notInFile?: { key: string; name: string }[] };
        const pall = ok.map((r) => ({ file: r.filename, raw: r.raw as PallRaw })).filter((x) => x.raw?.pall);
        const unplaced = pall.flatMap((x) => (x.raw.unplaced ?? []).map((u) => ({ ...u, file: x.file })));
        const failedSections = pall.flatMap((x) => x.raw.failed ?? []);
        // Missing = in NO file of this import. Each file lists what IT lacks, so
        // PFUNDS (the funds alone) named every property PALL had just loaded —
        // "38 properties not in this file" when all but one were in.
        const importedKeys = new Set(raws.map((r) => r.key));
        const missing = [...new Map(pall.flatMap((x) => x.raw.notInFile ?? []).filter((m) => !importedKeys.has(m.key)).map((m) => [m.key, m])).values()];
        const allocDone = raws.find((r) => (r.allocated as { reason?: string } | null | undefined)?.reason === "already-finalized" || (r.allocated as { reason?: string } | null | undefined)?.reason === "already-sent");
        const money0 = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
        const entities = new Set(raws.map((r) => r.key)).size;
        const accounts = ok.reduce((a, r) => a + (r.count ?? 0), 0);
        const years = [...new Set(raws.flatMap((r) => r.years ?? [r.year]).filter(Boolean))].sort((a, b) => a - b);
        const targets = raws.flatMap((r) => (r.perYear ?? [{ year: r.year, maxPeriodInFile: r.maxPeriodInFile }]).map((p) => ({ key: r.key, year: p.year, period: p.maxPeriodInFile }))).filter((t) => t.key && t.year && t.period);
        return {
          stats: [
            { value: String(ok.length), label: ok.length === 1 ? "file" : "files" },
            { value: String(entities), label: entities === 1 ? "entity" : "entities" },
            { value: accounts.toLocaleString("en-US"), label: "accounts" },
            { value: years.length ? (years.length === 1 ? String(years[0]) : `${years[0]}–${years[years.length - 1]}`) : "—", label: years.length > 1 ? "years" : "year" },
          ],
          unlocks: [
            ...(failedSections.length
              ? [{ id: "pall-failed", tone: "danger" as const, title: `${failedSections.length} propert${failedSections.length === 1 ? "y" : "ies"} did not import`, subtitle: failedSections.map((f) => `${f.key}: ${f.error}`).join(" · "), href: "/financials/operating-statements", cta: "Review" }]
              : []),
            // A statement in no file is the thing to act on; the sections the
            // import couldn't name are the likely place it went, money first.
            ...(missing.length
              ? [{
                  id: "pall-missing", tone: "warning" as const,
                  title: `${missing.length === 1 ? `${missing[0].key} ${missing[0].name}` : `${missing.length} properties`} not loaded`,
                  subtitle: [
                    missing.length > 1 ? missing.map((m) => m.key).join(", ") : "",
                    unplaced.filter((u) => Math.abs(u.cash ?? 0) >= 1).length
                      ? `Unidentified with cash: ${unplaced.filter((u) => Math.abs(u.cash ?? 0) >= 1).map((u) => `${u.file} section ${u.index + 1} (${money0(u.cash ?? 0)})`).join(", ")}`
                      : "",
                    "Import its General Ledger on its own.",
                  ].filter(Boolean).join(" · "),
                  href: "/financials/operating-statements", cta: "Import",
                }]
              : []),
            // Every statement was found: what's left over is entities the
            // portal keeps no statement for (holding companies, 0300).
            ...(unplaced.length && !missing.length
              ? [{ id: "pall-unplaced", tone: "info" as const, title: `Every statement found · ${unplaced.length} other section${unplaced.length === 1 ? "" : "s"} skipped`, subtitle: "Entities with no operating statement." }]
              : []),
            ...(notPostedTotal > 0
              ? [{ id: "notposted", tone: "warning" as const, title: `${notPostedTotal} line${notPostedTotal === 1 ? "" : "s"} not posted`, subtitle: "A bill that always comes still reads $0.", href: "/financials/operating-statements/review", cta: "Review" }]
              : []),
            ...(alloc
              // Sent on its own (owner) — the card says so; a held one says why.
              ? [alloc.autoSent
                ? { id: "alloc", tone: "success" as const, title: `Allocated Expenses sent to AvidXchange · ${money0(alloc.total ?? 0)}`, subtitle: `${alloc.invoiceCount ?? 0} invoices, one email each.`, href: "/allocated-invoicer", cta: "View" }
                : { id: "alloc", tone: "warning" as const, title: `Allocated Expenses held · ${money0(alloc.total ?? 0)}`, subtitle: `${alloc.invoiceCount ?? 0} invoices, not sent${alloc.autoHeld ? `: ${alloc.autoHeld}` : " — tomorrow morning's run retries"}.`, href: "/allocated-invoicer", cta: "Review & Send" }]
              : allocDone
                ? [{ id: "alloc", tone: "info" as const, title: "Allocated Expenses · nothing new to bill", subtitle: "This GL's months were already sent." }]
                : raws.some((r) => r.allocatedGlReady)
                  ? [{ id: "alloc", tone: "info" as const, title: "Allocated Expenses ready", subtitle: "Bill the properties for this period.", href: "/allocated-invoicer", cta: "Open" }]
                  : []),
          ],
          autoExplain: targets.length
            ? {
                title: "Explaining the flagged lines",
                subtitle: "Reading the GL behind each line that looks off, then emailing the month's checklist.",
                run: async () => {
                  // THIS LOOP RUNS IN THE BROWSER, one model call per property,
                  // and the checklist goes only after the last one. Thirty-five
                  // properties is several minutes — long enough that a closed
                  // tab is a real outcome, and it cost a whole checklist once.
                  // So the page asks before you leave while it is still going.
                  const hold = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
                  window.addEventListener("beforeunload", hold);
                  try {
                    // PER YEAR, and the year's checklist goes as soon as THAT
                    // year's properties are explained — not after every year.
                    // An import is almost always one year, so this changes
                    // nothing in the normal case and stops a backfill's second
                    // year from delaying the first year's email.
                    const byYear = new Map<number, typeof targets>();
                    for (const t of targets) {
                      const arr = byYear.get(t.year); if (arr) arr.push(t); else byYear.set(t.year, [t]);
                    }
                    // READ THE ANSWER. `fetch` does not throw on a 502, so a
                    // failed call used to count as done: every property could
                    // fail and the card still said each line carried a note.
                    const outcome = { explained: 0, cleared: 0, failed: [] as { label: string; error: string }[] };
                    const labelOf = (k: string) => { const a = available.find((x) => x.key === k); return a ? `${a.propertyCode}` : k; };
                    for (const [y, group] of byYear) {
                      for (const t of group) {
                        try {
                          const res = await fetch("/api/financials/operating-statements/analyze", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(t) });
                          const j = await res.json().catch(() => ({}));
                          if (!res.ok || j.error) { outcome.failed.push({ label: labelOf(t.key), error: j.error ?? `HTTP ${res.status}` }); continue; }
                          outcome.explained += Object.keys(j.notes ?? {}).length;
                          outcome.cleared += Array.isArray(j.cleared) ? j.cleared.length : 0;
                        } catch (e) {
                          // skip a property, keep going — but say so
                          outcome.failed.push({ label: labelOf(t.key), error: e instanceof Error ? e.message : "request failed" });
                        }
                      }
                      setReloadNonce((n) => n + 1);
                      // ONE email per import-year, not one per property, and
                      // only AFTER the notes are written or the checklist
                      // arrives with its most useful column empty. The route
                      // declines to send when there is nothing to resolve.
                      // `keepalive` so a tab closed in the seconds after the
                      // request goes out does not cancel it in flight.
                      try {
                        // One step of the sweep per call; ask again while it builds.
                        for (let i = 0; i < 12; i++) {
                          const j = await fetch("/api/financials/operating-statements/review/email", {
                            method: "POST", headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ year: y }), keepalive: true,
                          }).then((r) => r.json()).catch(() => ({}));
                          if (!j?.partial) break;
                        }
                      } catch { /* a checklist that didn't send is not a failed import */ }
                    }
                    return outcome;
                  } finally {
                    window.removeEventListener("beforeunload", hold);
                  }
                },
              }
            : null,
        };
      },
    });

    // Refresh the picker + coverage and jump to the last import.
    try {
      const av = await fetch("/api/financials/operating-statements").then((r) => r.json());
      setAvailable(av.available ?? []);
      setCoverage(av.coverage ?? []);
    } catch { /* ignore refresh errors */ }
    if (last) { setKey(last.key); setYear(last.year); setPeriod(0); }
    setReloadNonce((n) => n + 1);
  }

  const saveNote = useCallback(async (lineKey: string, note: string) => {
    setNotes((n) => ({ ...n, [lineKey]: note }));
    // A hand-edited note is now the user's — drop any AI flag on it.
    setNoteSources((s) => ({ ...s, [lineKey]: "user" }));
    setNoteMeta((m) => ({ ...m, [lineKey]: { editedAt: new Date().toISOString(), editedBy: user.label } }));
    await fetch("/api/financials/operating-statements", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, year, period: period || statement?.period, lineKey, note, editedBy: user.label }),
      keepalive: true, // survive a page refresh/navigation mid-save
    }).catch(() => {});
  }, [key, year, period, statement?.period, user.label]);

  const onDismissFlag = useCallback((lineKey: string, reason?: DismissReasonId, note?: string, flag?: string) => {
    setDismissedFlags((s) => new Set(s).add(lineKey)); // hide immediately
    fetch("/api/financials/operating-statements/dismiss-flag", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key, year, period: period || statement?.period, lineKey, dismissed: true, reason, note, flag }),
      keepalive: true,
    })
      .then((res) => { if (!res.ok) throw new Error("save failed"); })
      .catch(() => {
        // Persisting the dismissal failed — restore the "?" so the UI reflects
        // what's actually saved (otherwise it looks dismissed until a refresh
        // brings it back, which reads as the state "resetting").
        setDismissedFlags((s) => { const n = new Set(s); n.delete(lineKey); return n; });
      });
  }, [key, year, period, statement?.period]);

  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeMsg, setAnalyzeMsg] = useState<string | null>(null);
  const [analyzeFailed, setAnalyzeFailed] = useState(false);
  const analyzeFlagged = useCallback(async () => {
    setAnalyzing(true);
    setAnalyzeMsg(null);
    try {
      const j = await fetch("/api/financials/operating-statements/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, year, period, dollar: varDollar, pct: varPctThresh, min: varFloor }),
      }).then((r) => r.json());
      if (j.error) { setAnalyzeMsg(j.error); setAnalyzeFailed(true); return; }
      setAnalyzeFailed(false);
      if (j.notes) {
        setNotes((n) => ({ ...n, ...j.notes }));
        const aiKeys = Object.keys(j.notes as Record<string, string>);
        setNoteSources((s) => { const next = { ...s }; for (const k of aiKeys) next[k] = "ai"; return next; });
        const now = new Date().toISOString();
        setNoteMeta((m) => { const next = { ...m }; for (const k of aiKeys) next[k] = { editedAt: now, editedBy: "Auto-explain" }; return next; });
      }
      // Lines it reviewed and found nothing to do on lose their "?".
      const cleared: string[] = Array.isArray(j.cleared) ? j.cleared : [];
      if (cleared.length) setDismissedFlags((s2) => { const n = new Set(s2); for (const k of cleared) n.add(k); return n; });
      // A SUCCESSFUL run says nothing. "Explained 9 of 18 flagged lines · 9 had
      // nothing to investigate" is a tally of what you can already see — the
      // notes appeared and nine "?" went away. A run that did NOTHING still has
      // to say why, or it reads as broken.
      setAnalyzeMsg(j.analyzed ? null : (j.message ?? "Nothing to analyze."));
    } catch {
      setAnalyzeMsg("Analysis failed.");
      setAnalyzeFailed(true);
    } finally {
      setAnalyzing(false);
    }
  }, [key, year, period, varDollar, varPctThresh, varFloor]);

  // Clear this month's auto-explain notes so it can be read fresh.
  //
  // A note outlives the flag that earned it: a line explained under looser flag
  // rules keeps its note after the rules tighten and the "?" goes away, so a
  // re-explain never touches it and the stale wording sits there looking like
  // the run did nothing. This is the way back to a clean month. Notes a person
  // wrote or edited are kept — auto-explain never overwrites those either.
  const [clearing, setClearing] = useState(false);
  const clearAiNotes = useCallback(async () => {
    if (!key || !year || !period) return;
    if (!confirm(`Delete every auto-explain note on ${MONTHS[(period || 1) - 1]} ${year} for this property?\n\nNotes you wrote or edited yourself are kept. Dismissed "?" flags come back.`)) return;
    setClearing(true);
    setAnalyzeMsg(null);
    try {
      const j = await fetch("/api/financials/operating-statements/clear-notes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, year, period }),
      }).then((r) => r.json());
      if (j.error) { setAnalyzeMsg(j.error); setAnalyzeFailed(true); return; }
      setAnalyzeFailed(false);
      // Drop the AI notes locally rather than refetching — the server is the
      // record and it has already deleted them.
      setNotes((n) => {
        const next = { ...n };
        for (const k of Object.keys(next)) if (noteSources[k] !== "user") delete next[k];
        return next;
      });
      setNoteSources((s2) => {
        const next = { ...s2 };
        for (const k of Object.keys(next)) if (next[k] !== "user") delete next[k];
        return next;
      });
      setNoteMeta((m) => {
        const next = { ...m };
        for (const k of Object.keys(next)) if (noteSources[k] !== "user") delete next[k];
        return next;
      });
      setDismissedFlags(new Set());
      setAnalyzeMsg(`Cleared ${j.cleared ?? 0} auto-explain note(s)${j.kept ? ` · kept ${j.kept} you edited` : ""}${j.undismissed ? ` · restored ${j.undismissed} dismissed flag(s)` : ""}.`);
    } catch {
      setAnalyzeMsg("Could not clear the notes.");
      setAnalyzeFailed(true);
    } finally {
      setClearing(false);
    }
  }, [key, year, period, noteSources]);

  // Monthly brief — a short AI narrative of how the property is tracking.
  const [brief, setBrief] = useState<string | null>(null);
  const [briefing, setBriefing] = useState(false);
  const briefPeriod = period || statement?.period || 0;
  useEffect(() => {
    setBrief(null);
    if (!key || !year || !briefPeriod) return;
    let alive = true;
    fetch(`/api/financials/operating-statements/brief?key=${encodeURIComponent(key)}&year=${year}&period=${briefPeriod}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive) setBrief(j?.brief ?? null); })
      .catch(() => {});
    return () => { alive = false; };
  }, [key, year, briefPeriod]);
  const generateBrief = useCallback(async () => {
    setBriefing(true);
    try {
      const j = await fetch("/api/financials/operating-statements/brief", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key, year, period: briefPeriod }),
      }).then((r) => r.json());
      if (j.brief) setBrief(j.brief);
      else if (j.error) alert(j.error);
    } catch { alert("Couldn't generate the brief."); }
    finally { setBriefing(false); }
  }, [key, year, briefPeriod]);

  const cur = available.find((a) => a.key === key);
  const yearOptions = cur?.years.length ? cur.years : [year || new Date().getFullYear()];
  const sqft = PROPERTY_DEFS.find((p) => p.id === key)?.sqft ?? 0;

  // Prior-month posting reminder: a property's GL should be posted through the
  // prior calendar month. If this property's newest GL is behind that, nudge to
  // post + upload it, so an un-posted month is visible right on the page.
  // A land holding is posted QUARTERLY, so it owes the last quarter end.
  const expectedPost = expectedPostedThroughFor(cur?.propertyCode ?? key);
  const latestPost = cur?.latest ?? null;
  const behindPosting = !!cur && (
    !latestPost ||
    latestPost.year < expectedPost.year ||
    (latestPost.year === expectedPost.year && latestPost.period < expectedPost.period)
  );

  // When viewing the 2000 G&A statement, surface whether its allocated
  // invoices still need to be generated/processed — the same GL feeds both, so
  // the statement nudges you over to run the allocation.
  const isGandA = cur?.propertyCode === "2000";
  const [pendingAlloc, setPendingAlloc] = useState<{ statementMonth: string; alreadyProcessed: boolean; uploadedAt: string } | null>(null);
  useEffect(() => {
    if (!isGandA) { setPendingAlloc(null); return; }
    let alive = true;
    fetch("/api/allocation/pending-gl")
      .then((r) => r.json())
      .then((j) => { if (alive) setPendingAlloc(j.pending ?? null); })
      .catch(() => {});
    return () => { alive = false; };
  }, [isGandA]);

  const thresh: Thresh = { dollar: varDollar, pct: varPctThresh, min: varFloor };
  // The header's one number, recomputed from the SAME dismissed-flag state the
  // "?" reads — so dismissing a mark ticks it down without a refetch.
  const openItems = statement ? investigateCount(statement, dismissedFlags) : 0;
  const toFix = statement ? fixCount(statement, dismissedFlags, fixLines) : 0;
  const hasAiNotes = Object.keys(notes).some((k) => !!notes[k] && noteSources[k] === "ai");
  const showBudgetKpi = !budgetFallback;
  const isFullYear = period === FULL_YEAR;

  return (
    <main style={{ display: "grid", gap: 14, gridTemplateColumns: "minmax(0, 1fr)" }}>
      {/* THE STANDARD HEADER: property, month, year on the left; Import GL,
          Display, Open, Export on the right; one meta line. Drop a GL on it. */}
      <PageHeader
        title="Operating Statements"
        info={<>Each property&apos;s monthly operating statement from its imported GL, against budget, with flagged lines to investigate.</>}
        dropHandlers={glDrop.dropHandlers as Record<string, unknown>}
        dragging={glDrop.dragging}
        pickers={<>
            <HeaderSelect ariaLabel="Property" maxWidth={420} value={key} onChange={(v) => { setKey(v); setPeriod(0); setFlagFilter(null); }}
              displayLabel={cur ? `${cur.propertyCode} · ${cur.name}` : "Choose a property"}>
              {!cur && <option value="">Choose a property</option>}
              {groupStatementOptions(available).map((grp) => (
                <optgroup key={grp.label} label={grp.label}>
                  {grp.items.map((a) => (
                    <option key={a.key} value={a.key}>{a.propertyCode} · {a.name}</option>
                  ))}
                </optgroup>
              ))}
            </HeaderSelect>
            {statement && (
              <HeaderSelect ariaLabel="Month" muted value={String(period || statement.period)} onChange={(v) => setPeriod(Number(v))}
                displayLabel={(period || statement.period) === FULL_YEAR ? (maxPeriod >= 12 ? "Full Year" : "Year to Date") : MONTHS_LONG[(period || statement.period) - 1] ?? ""}>
                {Array.from({ length: maxPeriod }, (_, i) => i + 1).map((p) => (
                  <option key={p} value={p}>{MONTHS_LONG[p - 1]}</option>
                ))}
                <option value={FULL_YEAR}>{maxPeriod >= 12 ? "Full Year" : "Year to Date"}</option>
              </HeaderSelect>
            )}
            <HeaderSelect ariaLabel="Year" muted value={String(year)} onChange={(v) => { setYear(Number(v)); setPeriod(0); setFlagFilter(null); }} displayLabel={year ? String(year) : "Year"}>
              {yearOptions.map((y) => <option key={y} value={y}>{y}</option>)}
            </HeaderSelect>
        </>}
        actions={<>
            <input ref={fileRef} type="file" data-import="General Ledger" accept=".xls,.xlsx,.xlsm" multiple style={{ display: "none" }} onChange={onUpload} />
            <button className="btn import" onClick={() => pickInto(fileRef.current, "general-ledger")}>
              <Upload size={16} strokeWidth={1.75} aria-hidden style={{ flexShrink: 0 }} />
              {glDrop.dragging ? "Drop to import" : "Import GL"}
            </button>
            <SharePullButton input={fileRef} spec={GL_PULL} />
            {cur && (
              <ViewMenu
                leanImport={leanImport} setLeanImport={setLeanImport}
                psf={psf} setPsf={setPsf} psfDisabled={sqft <= 0}
                varMode={varMode} setVarMode={setVarMode}
                hideEmpty={hideEmpty} setHideEmpty={setHideEmpty}
                showGL={showGL} setShowGL={setShowGL}
                varDollar={varDollar} setVarDollar={setVarDollar}
                varPct={varPctThresh} setVarPct={setVarPctThresh}
                varFloor={varFloor} setVarFloor={setVarFloor}
              />
            )}
            {cur && (
              <DownloadMenu
                label="Open"
                variant="default"
                items={[
                  { label: "Full-Year Actuals", description: `Every month's actuals + Full Year total`, href: `/financials/reprojections?key=${encodeURIComponent(key)}${year ? `&year=${year}` : ""}&mode=actuals` },
                  { label: "Reprojection", description: `${cur.propertyCode}'s full-year reprojection`, href: `/financials/reprojections?key=${encodeURIComponent(key)}${year ? `&year=${year}` : ""}` },
                  { label: "Budget", description: `${cur.propertyCode}'s operating budget`, href: `/financials/budgets?property=${encodeURIComponent(cur.propertyCode)}${year ? `&year=${year}` : ""}` },
                  ...(coverage.length > 0
                    ? [{ label: "GL Import Coverage", description: "Which properties & years have GLs imported — and what's still missing", onClick: () => setShowCoverage(true) }]
                    : []),
                ]}
              />
            )}
            {cur && statement && (
              <DownloadMenu
                label="Export"
                variant="default"
                disabled={!statement}
                items={[
                  { label: "Excel (.xlsx)", description: isFullYear ? "12-month breakdown + Full-Year total (formulas)" : "Full Period + YTD statement with budget & variance", href: `/api/financials/operating-statements/download?key=${encodeURIComponent(key)}&year=${year}${isFullYear ? "&fullYear=1" : period ? `&period=${period}` : ""}` },
                  { label: "PDF", description: isFullYear ? "12-month breakdown + Full-Year total" : "Presentation-ready single-property statement", href: `/api/financials/operating-statements/download/pdf?key=${encodeURIComponent(key)}&year=${year}${isFullYear ? "&fullYear=1" : period ? `&period=${period}` : ""}` },
                ]}
              />
            )}
        </>}
        meta={<div style={{ marginTop: 10, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: "var(--fs-14)" }} className="muted">
          {lastImport?.at && (
            <span>Imported {formatImportedAt(lastImport.at)}{lastImport.by ? ` by ${titleName(lastImport.by)}` : ""}</span>
          )}
          {glTieOut && (
            <HoverCard
              title="General ledger tie-out"
              rows={[
                { label: "Accounts checked", value: String(glTieOut.checked) },
                { label: "Reconciled", value: String(glTieOut.reconciled), color: "var(--c-15803d)" },
                ...(glTieOut.mismatches ? [{ label: "Do not reconcile", value: String(glTieOut.mismatches), color: "var(--c-b91c1c)" }] : []),
              ]}
              footer={{ label: "Checks", value: "monthly nets vs ending balance" }}
            >
              <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontWeight: 600, color: glTieOut.mismatches === 0 ? "var(--c-067647, #067647)" : "var(--c-b42318, #B42318)" }}>
                {glTieOut.mismatches === 0
                  ? <><CircleCheck size={16} strokeWidth={1.75} aria-hidden />GL ties</>
                  : <><TriangleAlert size={16} strokeWidth={1.75} aria-hidden />{glTieOut.mismatches} accounts don&rsquo;t tie</>}
              </span>
            </HoverCard>
          )}
          <ImportInstructionsButton
            year={year || new Date().getFullYear()}
            nextPeriod={statement ? Math.min(maxPeriod + 1, 12) : 1}
          />
        </div>}
      />
        {statement && !isFullYear && (<>
        {(() => {
          const noi = statement.rollups.netOperatingIncome;
          const mon = MONTHS[statement.period - 1];
          const vs = (v: number | null) => (v == null || !showBudgetKpi ? undefined : Math.abs(v) < 0.5 ? "On budget" : `$${money0(Math.abs(v))} ${v > 0 ? "better" : "worse"} than budget`);
          const signed = (v: number) => (v < 0 ? `-$${money0(Math.abs(v))}` : `$${money0(v)}`);
          return (
            <>
              <div className="pills">
                {operatingCash != null && <StatPill label={`Starting Cash · ${mon}`} value={`$${money0(operatingCash)}`} sub="Per the GL" />}
                {/* "NOI", not "Net Operating Income": the long label wrapped to
                    two lines in a tile and pushed the figure down. The tile
                    shows the figure itself; how it compares is the line under it. */}
                <StatPill label={`NOI · ${mon}`} value={signed(noi.periodActual)} sub={vs(noi.periodVariance)} />
                <StatPill label="NOI · Year to Date" value={signed(noi.ytdActual)} sub={vs(noi.ytdVariance)} />
                <StatPill
                  label={`To Fix · ${mon}`}
                  value={toFix}
                  sub={openItems ? `${openItems - toFix} to look at · ${flagFilter === "flagged" ? "showing only these" : "click to show"}` : "Nothing open"}
                  accent={toFix > 0 ? "var(--c-b91c1c)" : openItems > 0 ? "var(--c-b45309)" : "var(--c-15803d)"}
                  onClick={openItems || flagFilter ? () => setFlagFilter((f) => (f === "flagged" ? null : "flagged")) : undefined}
                />
              </div>
              {analyzing && (
                <div style={{ marginTop: 10 }}>
                  <AnalyzingBar
                    label="Reading the GL behind each flagged line"
                    sub={`${statement?.propertyCode ?? ""} ${statement?.propertyName ?? ""} · ${mon} ${year}`.trim()}
                  />
                </div>
              )}
              <div style={{ marginTop: 12, display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="btn ai sm" disabled={analyzing} onClick={analyzeFlagged}
                  title="Explain each flagged line from its budget detail and GL transactions">
                  <Sparkles size={16} strokeWidth={1.75} aria-hidden style={{ flexShrink: 0 }} />
                  {analyzing ? "Explaining" : "Explain Flagged Lines"}
                </button>
                <button type="button" className="btn ai sm" disabled={briefing} onClick={generateBrief}
                  title="A short brief on how this property is tracking against budget">
                  <Sparkles size={16} strokeWidth={1.75} aria-hidden style={{ flexShrink: 0 }} />
                  {briefing ? "Writing" : brief ? "Rewrite Monthly Brief" : "Monthly Brief"}
                </button>
                {/* Only when there is something to clear. */}
                {hasAiNotes && (
                  <button type="button" className="btn sm" disabled={clearing || analyzing} onClick={clearAiNotes}
                    title="Delete this month's AI notes so it can be explained again. Notes you wrote or edited are kept.">
                    {clearing ? "Clearing" : "Clear AI Notes"}
                  </button>
                )}
                {analyzeMsg && !analyzing && (
                  <span style={{ fontSize: "var(--fs-14)", ...(analyzeFailed ? { color: "var(--c-b91c1c)", fontWeight: 700 } : { color: "var(--muted)" }) }}>{analyzeMsg}</span>
                )}
              </div>
            </>
          );
        })()}
        </>)}

      {error && (
        <StatusBanner tone="danger" title="Error">{error}</StatusBanner>
      )}

      {behindPosting && (
        <StatusBanner tone="warning" icon="clock" title={<>Time to post {MONTHS[expectedPost.period - 1]} {expectedPost.year}</>}
          actions={<button className="btn import" onClick={() => pickInto(fileRef.current, "general-ledger")}>
            <Upload size={16} strokeWidth={1.75} aria-hidden style={{ flexShrink: 0 }} />Import GL
          </button>}>
          <b>{cur?.propertyCode} — {cur?.name}</b>{" "}
          {latestPost
            ? <>is posted through <b>{MONTHS[latestPost.period - 1]} {latestPost.year}</b>. </>
            : <>has <b>no GL imported yet</b>. </>}
          Run <b>Post PM and AP</b> then <b>Close Prior Month</b> in Skyline, then upload the GL here.
        </StatusBanner>
      )}

      {isGandA && pendingAlloc && !pendingAlloc.alreadyProcessed && (
        <StatusBanner tone="warning" title={<>Allocated invoices for {pendingAlloc.statementMonth} are ready to process</>}
          actions={<a href="/allocated-invoicer" className="btn primary" style={{ textDecoration: "none" }}>
            Go to Allocated Invoicer<ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} />
          </a>}>
          This is the same 2000 G&amp;A GL the Allocated Expense Invoicer runs on. Generate the property invoices there, then send.
        </StatusBanner>
      )}


      {!loading && statement && brief && !isFullYear && (
        <div className="card" style={{ borderColor: "rgba(109,40,217,0.35)", background: "rgba(109,40,217,0.05)" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 6 }}>
            <div style={{ fontSize: "var(--fs-12)", fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--c-6d28d9)", display: "flex", alignItems: "center", gap: 6 }}>
              <Sparkles size={16} strokeWidth={1.75} aria-hidden style={{ flexShrink: 0 }} /> Monthly Brief · {cur?.name} · {MONTHS[(briefPeriod || 1) - 1]} {year}
            </div>
            <span className="muted small" style={{ fontStyle: "italic" }}>AI-generated · review before relying on it</span>
          </div>
          <div style={{ fontSize: "var(--fs-14)", lineHeight: 1.6, whiteSpace: "pre-wrap" }}>{brief}</div>
        </div>
      )}

      {loading && (() => {
        const a = available.find((x) => x.key === key);
        const ctx = a ? `Reading the general ledger for ${a.propertyCode} — ${a.name} · FY${year}` : "Reading the general ledger…";
        return <LoadingState status="Loading Operating Statement…" context={ctx} rows={4} columns={3} />;
      })()}

      {!loading && !statement && (
        <div className="card">
          <div style={{ fontWeight: 700, marginBottom: 4 }}>No statement yet</div>
          <div className="muted small">{message ?? "Upload this property's Skyline GL export to generate its operating statement."}</div>
        </div>
      )}

      {/* Gone once the debt line is dismissed — the same "checked, it doesn't
          apply" the ! on the line records. */}
      {!loading && statement && debtCheck?.missing && !isFullYear
        && statement.sections.some((sec) => sec.role === "debt-service" && sec.lines.some((l) => l.expectedMissing && !dismissedFlags.has(lineKeyOf(sec.name, l.label)))) && (
        <StatusBanner tone="danger" style={{ margin: "0 0 12px" }} title="Debt service not posted">
          Scheduled P&amp;I is <b>${money0(debtCheck.scheduled)}/mo</b>. Post the mortgage charge.
        </StatusBanner>
      )}
      {!loading && statement && isFullYear && fullYear && (
        <FullYearTable fy={fullYear} year={year} viewKey={key} propertyCode={cur?.propertyCode ?? ""} view={{ hideEmpty, showGL, varMode }} budgetYear={budgetYear} budgetFallback={budgetFallback} />
      )}
      {!loading && statement && isFullYear && fullYear && (
        <RecoveriesCard statementKey={key} year={year} />
      )}
      {!loading && statement && !isFullYear && <StatementTable s={statement} fixLines={fixLines} viewKey={key} budgetYear={budgetYear} budgetFallback={budgetFallback} notes={notes} noteSources={noteSources} noteMeta={noteMeta} editorLabel={user.label} onSaveNote={saveNote} dismissedFlags={dismissedFlags} onDismissFlag={onDismissFlag} view={{ psf, sqft, hideEmpty, showGL, varMode }} thresh={thresh} flagFilter={flagFilter} onClearFilter={() => setFlagFilter(null)} />}

      {/* G&A allocation — a small pending-memo footnote (not in totals), below the
          statement so it doesn't overweight a relatively small allocated share. */}
      {!loading && statement && allocatedGA && !isFullYear && (() => {
        const mon = MONTHS[statement.period - 1];
        return (
          <p className="small muted" style={{ margin: "2px 2px 0", lineHeight: 1.5 }}>
            <b style={{ color: "var(--c-b45309)" }}>G&amp;A memo (not in totals):</b> this property&rsquo;s share of the 2000 G&amp;A pool is
            {" "}<b>${money0(allocatedGA.periodShare)}</b> for {mon} (<b>${money0(allocatedGA.ytdShare)}</b> YTD) — {(allocatedGA.pct * 100).toFixed(2)}% of the pool.
            {" "}Pending until the <a href="/allocated-invoicer" style={{ color: "var(--c-0b4a7d)", fontWeight: 600 }}>allocated invoice</a> posts to this property&rsquo;s GL.
          </p>
        );
      })()}
      {showCoverage && <CoverageModal coverage={coverage} onClose={() => setShowCoverage(false)} onPick={(k, y) => { setKey(k); setYear(y); setPeriod(0); setShowCoverage(false); }} />}
    </main>
  );
}

// ── Statement (one card per section, like the Budgets page) ──────────────────

type NoteFns = { fixLines?: Set<string>; notes: Record<string, string>; noteSources: Record<string, "user" | "ai">; noteMeta: Record<string, { editedAt: string; editedBy: string }>; editorLabel: string; onSaveNote: (lineKey: string, note: string) => void; dismissedFlags: Set<string>; onDismissFlag: (lineKey: string, reason?: DismissReasonId, note?: string, flag?: string) => void };

// "Jun 1, 2026 at 10:19 AM" — matches the rent roll's last-imported stamp.
function fmtNoteEdited(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const date = d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const time = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
  return `${date} at ${time}`;
}
const lineKeyOf = (sectionName: string, label: string) => `${sectionName}::${label}`;

// Shared fixed-width columns so every section/subtotal card lines up.
function StatementColgroup({ notes = true }: { notes?: boolean }) {
  // With no notes on the statement the Notes column is just an add-note icon,
  // and the line + figures take the room it held.
  const label = notes ? "20%" : "24%";
  const fig = notes ? "8%" : "10%";
  return (
    <colgroup>
      <col style={{ width: label }} />
      <col style={{ width: fig }} /><col style={{ width: fig }} /><col style={{ width: fig }} />
      <col style={{ width: fig }} /><col style={{ width: fig }} /><col style={{ width: fig }} />
      <col style={{ width: fig }} />
      <col style={{ width: notes ? "24%" : "6%" }} />
    </colgroup>
  );
}
/** The statement tables' floor before they scroll sideways. */
const statementMinWidth = (notes?: boolean) => (notes ? 1000 : 760);

// Group header bar above a band of section cards — matches the Budgets page.
function GroupHeader({ label }: { label: string }) {
  return (
    <div style={{ marginTop: 4, paddingBottom: 6, borderBottom: `2px solid ${COLOR_BRAND}`, fontSize: 18, fontWeight: 900, letterSpacing: "0.08em", textTransform: "uppercase", color: COLOR_BRAND }}>
      {label}
    </div>
  );
}

function HeaderRow({ monthLabel, varMode, notes = true }: { monthLabel: string; varMode: VarMode; notes?: boolean }) {
  const varSuffix = varMode === "dollar" ? "Var $" : "Var %";
  return (
    <tr>
      <th style={{ ...headStyle, textAlign: "left" }}>Line</th>
      <th style={{ ...headStyle, borderLeft: GROUP_DIV, color: COLOR_BRAND }}>{monthLabel} Act</th>
      <th style={{ ...headStyle, color: COLOR_BRAND }}>{monthLabel} Bud</th>
      <th style={{ ...headStyle, color: COLOR_BRAND }}>{varSuffix}</th>
      <th style={{ ...headStyle, borderLeft: GROUP_DIV }}>YTD Act</th>
      <th style={headStyle}>YTD Bud</th>
      <th style={headStyle}>YTD {varSuffix}</th>
      <th style={{ ...headStyle, borderLeft: GROUP_DIV }}>Ann Bud</th>
      <th style={{ ...headStyle, borderLeft: GROUP_DIV, textAlign: notes ? "left" : "center" }}>{notes ? "Notes" : ""}</th>
    </tr>
  );
}

function StatementTable({ s, fixLines, viewKey, budgetYear, budgetFallback, notes, noteSources, noteMeta, editorLabel, onSaveNote, dismissedFlags, onDismissFlag, view, thresh, flagFilter, onClearFilter }: {
  fixLines: Set<string>;
  s: PropertyStatement; viewKey: string; budgetYear: number | null; budgetFallback: boolean; view: ViewOpts;
  thresh: Thresh; flagFilter: "flagged" | null; onClearFilter: () => void;
} & NoteFns) {
  const byRole = (roles: SectionRole[]) => s.sections.filter((x) => roles.includes(x.role));
  const revenueSecs = byRole(["revenue", "reimbursement"]);
  const expenseSecs = byRole(["reimbursable-expense", "non-reimbursable-expense", "residential-expense"]);
  const capitalSecs = byRole(["capital"]);
  const debtSecs = byRole(["debt-service"]);
  const r = s.rollups;
  // Capital / Debt Service are often all-zero (no capital spend, no mortgage
  // in the GL yet). With Hide Empty Rows on, drop the whole group — header,
  // section, and its rollup — until something non-zero appears.
  const groupHasActivity = (secs: StatementSection[]) =>
    secs.some((sec) => sec.lines.some((l) => !isLineEmpty(l) || l.expectedMissing) || !isLineEmpty(sec.subtotal));
  const showCapital = capitalSecs.length > 0 && (!view.hideEmpty || groupHasActivity(capitalSecs));
  const showDebt = debtSecs.length > 0 && (!view.hideEmpty || groupHasActivity(debtSecs));
  const nf: NoteFns = { fixLines, notes, noteSources, noteMeta, editorLabel, onSaveNote, dismissedFlags, onDismissFlag };
  view = { ...view, notesCol: s.sections.some((sec) => sec.lines.some((l) => !!notes[lineKeyOf(sec.name, l.label)])) };
  const monthLabel = MONTHS[s.period - 1];
  // Line drill-down — Budget detail ⇄ GL transactions, opened from a cell.
  const [detail, setDetail] = useState<{ mask: string; label: string; sign: 1 | -1; tab: "gl" | "budget"; scope: "month" | "ytd" | "annual" } | null>(null);
  const openDetail = (sec: StatementSection, l: { mask: string; label: string }, tab: "gl" | "budget", scope: "month" | "ytd" | "annual") =>
    setDetail({ mask: l.mask, label: l.label, sign: sec.role === "revenue" || sec.role === "reimbursement" ? -1 : 1, tab, scope });
  const detailModal = detail && (
    <LineDetailModal viewKey={viewKey} property={s.propertyCode} year={s.year} period={s.period} monthLabel={monthLabel} line={detail} initialTab={detail.tab} initialScope={detail.scope} onClose={() => setDetail(null)} />
  );

  const footerCard = (
    <div className="card">
      {budgetFallback && budgetYear != null && (
        <div style={{ marginBottom: 10, fontSize: "var(--fs-12)", color: "var(--c-b45309)", fontWeight: 600 }}>
          Budget &amp; Variance are hidden — no {s.year} budget is loaded for this property (the nearest is {budgetYear}, and comparing to a different year would be misleading). Import the {s.year} budget to compare.
        </div>
      )}
      {s.unmappedAccounts.some((u) => u.pl) && (
        <div style={{ marginBottom: 12 }}>
          <AccountListCard
            title="Revenue & Expense Accounts on No Line — Not in NOI"
            description="These are income or expense accounts (4000 and up) that no statement line picks up, so they are left out of every total above. Each one needs a line on the mapping."
            accent="var(--c-b91c1c)"
            defaultOpen
            rows={s.unmappedAccounts.filter((u) => u.pl).map((u) => ({ account: u.account, name: u.name, amount: u.ytdActual }))}
            onOpen={(r) => setDetail({ mask: r.account, label: `${r.account} ${r.name ?? ""}`.trim(), sign: 1, tab: "gl", scope: "ytd" })}
            format={(n) => (Math.abs(n) < 0.5 ? "$0" : `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`)}
          />
        </div>
      )}
      {s.unmappedAccounts.some((u) => !u.pl) && (
        <AccountListCard
          title="Non-operating accounts — not on the operating statement"
          description="Balance-sheet & offset accounts carrying a YTD balance but no P&L line — e.g. Prepaid Insurance (the offset to Insurance expense), Cash, depreciation, deferred costs. Expected here."
          accent="var(--c-b45309)"
          rows={s.unmappedAccounts.filter((u) => !u.pl).map((u) => ({ account: u.account, name: u.name, amount: u.ytdActual }))}
          onOpen={(r) => setDetail({ mask: r.account, label: `${r.account} ${r.name ?? ""}`.trim(), sign: 1, tab: "gl", scope: "ytd" })}
            format={(n) => (Math.abs(n) < 0.5 ? "$0" : `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`)}
        />
      )}
      <p className="small muted" style={{ marginTop: s.unmappedAccounts.length > 0 ? 12 : 0 }}>
        Actual = GL Debit − Credit (revenue shown positive). Variance % is favorable when positive (revenue over budget / expense under budget).{budgetFallback ? "" : ` Budget columns line up to the ${budgetYear ?? s.year} portal budget via the same GL account masks.`}
      </p>
    </div>
  );

  // Filter mode — show only the flagged lines of the clicked class, grouped by
  // their section (no subtotals, rollups or group headers).
  if (flagFilter) {
    const matchSecs = s.sections.filter((sec) => sec.lines.some((l) => carriesInvestigateMark(sec.name, l, dismissedFlags)));
    const count = matchSecs.reduce((n, sec) => n + sec.lines.filter((l) => carriesInvestigateMark(sec.name, l, dismissedFlags)).length, 0);
    const word = "still to investigate";
    return (
      <>
        <StatusBanner tone="warning" title={<>Showing {count} line{count === 1 ? "" : "s"} {word}</>}
          actions={<button type="button" className="btn" onClick={onClearFilter}>Clear filter</button>}>
          Dismiss the &ldquo;?&rdquo; on a line once you have confirmed it is right.
        </StatusBanner>
        {matchSecs.length === 0
          ? <div className="card"><div className="muted small">Nothing left to investigate this month.</div></div>
          : matchSecs.map((sec) => <SectionCard key={sec.name} sec={sec} nf={nf} monthLabel={monthLabel} view={view} thresh={thresh} onOpenDetail={openDetail} filterClass={flagFilter} />)}
        {footerCard}
        {detailModal}
      </>
    );
  }

  const sc = (sec: StatementSection, hideSubtotal?: boolean) => (
    <SectionCard key={sec.name} sec={sec} nf={nf} monthLabel={monthLabel} view={view} thresh={thresh} onOpenDetail={openDetail} hideSubtotal={hideSubtotal} />
  );

  return (
    <>
      <GroupHeader label="Revenues" />
      {revenueSecs.map((sec) => sc(sec))}
      <RollupCard label="Total Revenues" t={r.totalRevenues} view={view} />

      <GroupHeader label="Operating Expenses" />
      {expenseSecs.map((sec) => sc(sec))}
      <RollupCard label="Total Operating Expenses" t={r.totalOperatingExpenses} view={view} />
      <RollupCard label="Net Operating Income" t={r.netOperatingIncome} view={view} strong />

      {showCapital && <GroupHeader label="Capital" />}
      {showCapital && capitalSecs.map((sec) => sc(sec, true))}

      {/* No debt service → a single "Cash Flow" line (nothing is deducted, so
          before/after are identical), matching the budget page. With debt, show
          the full before → Debt Service → after waterfall. */}
      {showDebt ? (
        <>
          <RollupCard label="Cash Flow Before Debt Service" t={r.cashFlowBeforeDebtService} view={view} strong />
          <GroupHeader label="Debt Service" />
          {debtSecs.map((sec) => sc(sec))}
          <RollupCard label="Total Debt Service" t={r.totalDebtService} view={view} />
          <RollupCard label="Cash Flow After Debt Service" t={r.cashFlowAfterDebtService} view={view} strong />
        </>
      ) : (
        <RollupCard label="Cash Flow" t={r.cashFlowBeforeDebtService} view={view} strong />
      )}

      {footerCard}
      {detailModal}
    </>
  );
}

// ── Full-Year view — 12 monthly columns + a full-year total ──────────────────
// One wide, scrollable table following the SAME section ladder as the single-
// month statement. Every figure comes from the same compute engine (each month
// is that month's actual; the Full-Year total/budget/variance are the year's
// figures through December), so it ties out to the Reprojections "Full-Year
// Actuals" for a closed year line-for-line.

const fyLabel = (sec: FYSection) =>
  sec.role === "revenue" ? "Total Revenue and Other" : `Total ${sec.name}`;

function FYRow({ label, monthly, cols, total, budget, variance, varMode, showBudget, showGL, mask, drill, variant = "line" }: {
  label: string; monthly: number[]; cols: number; total: number; budget: number | null; variance: number | null;
  varMode: VarMode; showBudget: boolean; showGL?: boolean; mask?: string;
  /** Open the GL drill-down for this line: a month (scope "month") or the
   *  running total (scope "ytd"). Only provided for line rows. */
  drill?: (period: number, scope: "month" | "ytd", monthLabel: string) => void;
  variant?: "line" | "subtotal" | "rollup" | "rollupStrong";
}) {
  const bold = variant !== "line";
  const upper = variant === "rollup" || variant === "rollupStrong";
  const rowStyle: React.CSSProperties | undefined =
    variant === "subtotal" ? { background: "var(--tint-brand-bg, rgba(11,74,125,0.06))", borderTop: "2px solid var(--tint-brand-line, rgba(11,74,125,0.30))" }
    : variant === "rollupStrong" ? { background: "var(--tint-brand-bg, rgba(11,74,125,0.06))" }
    : variant === "rollup" ? { background: "var(--tint-brand-faint, rgba(11,74,125,0.035))" }
    : undefined;
  const num = (v: number | null, key: string | number, extra?: React.CSSProperties, onClick?: () => void) => {
    const clickable = !!onClick && v != null && Math.abs(v) >= 0.5;
    return (
      <td key={key} {...(clickable ? { onClick, className: "os-cell", title: "Click for GL transactions" } : {})} style={{ ...fyNumStyle, ...(bold ? { fontWeight: 800 } : {}), ...extra }}>
        {v == null || Math.abs(v) < 0.5 ? <span style={{ color: "var(--muted)" }}>–</span> : money0(v)}
      </td>
    );
  };
  const pct = varPct(variance, budget);
  const varVal = varMode === "dollar" ? variance : pct;
  const varText = varMode === "dollar" ? (variance == null ? "—" : money0(variance)) : fmtPct(pct);
  return (
    <tr style={rowStyle}>
      <td style={{ ...fyLabelStyle, ...(bold ? { fontWeight: 800, color: COLOR_BRAND } : {}), ...(upper ? { textTransform: "uppercase", letterSpacing: "0.04em" } : {}) }}>
        {label}
        {showGL && mask && <div className="muted" style={{ fontSize: "var(--fs-11)", fontVariantNumeric: "tabular-nums", marginTop: 1 }}>{mask}</div>}
      </td>
      {monthly.slice(0, cols).map((m, i) => num(m, i, i === 0 ? { borderLeft: GROUP_DIV } : undefined, drill ? () => drill(i + 1, "month", MONTHS[i]) : undefined))}
      {num(total, "total", { borderLeft: GROUP_DIV, color: COLOR_BRAND, fontWeight: 800 }, drill ? () => drill(cols, "ytd", MONTHS[cols - 1]) : undefined)}
      {showBudget && num(budget, "budget", { color: "var(--muted)" })}
      {showBudget && <td key="var" style={{ ...fyNumStyle, ...(bold ? { fontWeight: 800 } : {}), color: varColor(varVal) }}>{varText}</td>}
    </tr>
  );
}

function FullYearTable({ fy, year, viewKey, propertyCode, view, budgetYear, budgetFallback }: {
  fy: FullYear; year: number; viewKey: string; propertyCode: string; view: { hideEmpty: boolean; showGL: boolean; varMode: VarMode };
  budgetYear: number | null; budgetFallback: boolean;
}) {
  // GL drill-down: click a month cell → that month's transactions; click the
  // total → the running (YTD/full-year) transactions. Reuses the single-month
  // LineDetailModal + the same transactions endpoint.
  const [detail, setDetail] = useState<{ mask: string; label: string; sign: 1 | -1; period: number; scope: "month" | "ytd"; monthLabel: string } | null>(null);
  const openDetail = (line: FYLine, sign: 1 | -1, period: number, scope: "month" | "ytd", monthLabel: string) =>
    setDetail({ mask: line.mask, label: line.label, sign, period, scope, monthLabel });
  const byRole = (roles: SectionRole[]) => fy.sections.filter((x) => roles.includes(x.role));
  const revenueSecs = byRole(["revenue", "reimbursement"]);
  const expenseSecs = byRole(["reimbursable-expense", "non-reimbursable-expense", "residential-expense"]);
  const capitalSecs = byRole(["capital"]);
  const debtSecs = byRole(["debt-service"]);
  const r = fy.rollups;
  const empty = (monthly: number[], total: number) => Math.abs(total) < 0.5 && monthly.every((m) => Math.abs(m) < 0.5);
  const hasActivity = (secs: FYSection[]) => secs.some((sec) => sec.lines.some((l) => !empty(l.monthly, l.total)) || !empty(sec.subtotalMonthly, sec.subtotalTotal));
  const showCapital = capitalSecs.length > 0 && (!view.hideEmpty || hasActivity(capitalSecs));
  const showDebt = debtSecs.length > 0 && (!view.hideEmpty || hasActivity(debtSecs));

  // Last month (1–12) with any activity anywhere. Only render columns up to it
  // (hiding trailing empty months cuts the horizontal scroll on a partial year),
  // and label the total "Full Year" only when the data reaches December.
  const anyInMonth = (i: number) =>
    fy.sections.some((s) => s.lines.some((l) => Math.abs(l.monthly[i] ?? 0) > 0.5) || Math.abs(s.subtotalMonthly[i] ?? 0) > 0.5)
    || Object.values(fy.rollups).some((rr) => Math.abs(rr.monthly[i] ?? 0) > 0.5);
  let cols = 0;
  for (let i = 0; i < 12; i++) if (anyInMonth(i)) cols = i + 1;
  if (cols === 0) cols = 12;
  const complete = cols >= 12;
  const yy = String(year).slice(2);
  const totalLabel = complete ? `Full Year ${yy}` : `YTD ${yy}`;
  // Hide the Budget + Var columns entirely when no budget is loaded (all blank).
  const showBudget = !budgetFallback && (
    fy.sections.some((s) => s.lines.some((l) => l.budget != null) || s.subtotalBudget != null)
    || Object.values(fy.rollups).some((rr) => rr.budget != null)
  );
  const colSpan = 1 + cols + 1 + (showBudget ? 2 : 0); // Line + months + Total [+ Budget + Var]

  const groupRow = (label: string) => (
    <tr key={`g-${label}`}>
      <td colSpan={colSpan} style={{ padding: "12px 12px 6px", borderBottom: `2px solid ${COLOR_BRAND}`, fontSize: "var(--fs-14)", fontWeight: 900, letterSpacing: "0.08em", textTransform: "uppercase", color: COLOR_BRAND }}>{label}</td>
    </tr>
  );
  const sectionRows = (sec: FYSection, hideSubtotal?: boolean) => {
    const lines = view.hideEmpty ? sec.lines.filter((l) => !empty(l.monthly, l.total)) : sec.lines;
    return (
      <Fragment key={sec.name}>
        <tr>
          <td colSpan={colSpan} style={{ padding: "8px 12px", background: "var(--tint-neutral-faint, rgba(15,23,42,0.03))", fontSize: "var(--fs-12)", fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase" }}>{sec.name}</td>
        </tr>
        {lines.map((l) => {
          const sign: 1 | -1 = sec.role === "revenue" || sec.role === "reimbursement" ? -1 : 1;
          return <FYRow key={l.label} label={l.label} monthly={l.monthly} cols={cols} total={l.total} budget={l.budget} variance={l.variance} varMode={view.varMode} showBudget={showBudget} showGL={view.showGL} mask={l.mask} drill={(period, scope, monthLabel) => openDetail(l, sign, period, scope, monthLabel)} />;
        })}
        {!hideSubtotal && (
          <FYRow label={fyLabel(sec)} monthly={sec.subtotalMonthly} cols={cols} total={sec.subtotalTotal} budget={sec.subtotalBudget} variance={sec.subtotalVariance} varMode={view.varMode} showBudget={showBudget} variant="subtotal" />
        )}
      </Fragment>
    );
  };
  const rollupRow = (label: string, t: FYRollup, strong?: boolean) => (
    <FYRow key={`r-${label}`} label={label} monthly={t.monthly} cols={cols} total={t.total} budget={t.budget} variance={t.variance} varMode={view.varMode} showBudget={showBudget} variant={strong ? "rollupStrong" : "rollup"} />
  );

  const body: React.ReactNode[] = [];
  body.push(groupRow("Revenues"));
  revenueSecs.forEach((sec) => body.push(sectionRows(sec)));
  body.push(rollupRow("Total Revenues", r.totalRevenues));
  body.push(groupRow("Operating Expenses"));
  expenseSecs.forEach((sec) => body.push(sectionRows(sec)));
  body.push(rollupRow("Total Operating Expenses", r.totalOperatingExpenses));
  body.push(rollupRow("Net Operating Income", r.netOperatingIncome, true));
  if (showCapital) {
    body.push(groupRow("Capital"));
    capitalSecs.forEach((sec) => body.push(sectionRows(sec, true)));
  }
  if (showDebt) {
    body.push(rollupRow("Cash Flow Before Debt Service", r.cashFlowBeforeDebtService, true));
    body.push(groupRow("Debt Service"));
    debtSecs.forEach((sec) => body.push(sectionRows(sec)));
    body.push(rollupRow("Total Debt Service", r.totalDebtService));
    body.push(rollupRow("Cash Flow After Debt Service", r.cashFlowAfterDebtService, true));
  } else {
    body.push(rollupRow("Cash Flow", r.cashFlowBeforeDebtService, true));
  }

  return (
    <div className="card" style={{ padding: 0, overflow: "hidden" }}>
      <div className="tableWrap" style={{ marginTop: 0 }}>
        <table className="grid-dense" style={{ width: "100%", minWidth: 320 + (cols + 1 + (showBudget ? 2 : 0)) * 72, borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ ...fyHeadStyle, textAlign: "left" }}>Line</th>
              {MONTHS.slice(0, cols).map((m, i) => (
                <th key={m} style={{ ...fyHeadStyle, ...(i === 0 ? { borderLeft: GROUP_DIV } : {}) }}>{m}</th>
              ))}
              <th style={{ ...fyHeadStyle, borderLeft: GROUP_DIV, color: COLOR_BRAND }}>{totalLabel}</th>
              {showBudget && <th style={fyHeadStyle}>Budget</th>}
              {showBudget && <th style={fyHeadStyle}>{view.varMode === "dollar" ? "Var $" : "Var %"}</th>}
            </tr>
          </thead>
          <tbody>{body}</tbody>
        </table>
      </div>
      <div style={{ padding: "10px 14px", borderTop: "1px solid var(--border)" }}>
        {budgetFallback && budgetYear != null && (
          <div style={{ marginBottom: 6, fontSize: "var(--fs-12)", color: "var(--c-b45309)", fontWeight: 600 }}>
            Budget &amp; Variance are hidden — no {year} budget is loaded for this property (nearest is {budgetYear}). Import the {year} budget to compare.
          </div>
        )}
        <p className="small muted" style={{ margin: 0 }}>
          Each column is that month&rsquo;s actual (GL Debit − Credit, revenue shown positive); <b>{totalLabel}</b> is the sum of {complete ? "all 12 months" : `the ${cols} month${cols === 1 ? "" : "s"} posted so far`}. Click any month or the {totalLabel} total for its GL transactions. These figures match the Reprojections <b>Full-Year Actuals</b> for this property — same GL, same account masks.
        </p>
      </div>
      {detail && (
        <LineDetailModal viewKey={viewKey} property={propertyCode} year={year} period={detail.period} monthLabel={detail.monthLabel} line={{ mask: detail.mask, label: detail.label, sign: detail.sign }} initialTab="gl" initialScope={detail.scope} onClose={() => setDetail(null)} />
      )}
    </div>
  );
}

// ── Coverage matrix — which properties/years have GLs imported ───────────────
function CoverageModal({ coverage, onClose, onPick }: { coverage: Coverage[]; onClose: () => void; onPick: (key: string, year: number) => void }) {
  const years = [...new Set(coverage.flatMap((c) => Object.keys(c.years).map(Number)))].sort((a, b) => b - a);
  const rows = [...coverage].sort((a, b) => (a.isFund !== b.isFund ? (a.isFund ? 1 : -1) : a.propertyCode.localeCompare(b.propertyCode, undefined, { numeric: true })));
  const fullCount = rows.reduce((n, r) => n + years.filter((y) => (r.years[y] ?? 0) >= 12).length, 0);
  const cellFor = (months: number) =>
    !months ? { bg: "transparent", fg: "var(--muted)", text: "—" }
    : months >= 12 ? { bg: "var(--tint-green-bg, rgba(21,128,61,0.14))", fg: "var(--c-15803d)", text: "Full" }
    : { bg: "var(--tint-amber-bg, rgba(180,83,9,0.14))", fg: "var(--c-b45309)", text: `${months} mo` };
  const cs: React.CSSProperties = { padding: "6px 10px", textAlign: "center", fontSize: "var(--fs-13)", fontVariantNumeric: "tabular-nums", borderBottom: "1px solid var(--border)", whiteSpace: "nowrap" };
  const stickyL: React.CSSProperties = { position: "sticky", left: 0, background: "var(--card)" };
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.5)", zIndex: 50, display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "5vh 16px", overflow: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} className="card" style={{ maxWidth: 920, width: "100%", maxHeight: "90vh", display: "flex", flexDirection: "column", overflow: "hidden" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div>
            <div style={{ fontWeight: 800, fontSize: 16 }}>GL Import Coverage</div>
            <div className="muted small">{fullCount} property-year{fullCount === 1 ? "" : "s"} fully imported · <span style={{ color: "var(--c-15803d)", fontWeight: 700 }}>green</span> = 12 months, <span style={{ color: "var(--c-b45309)", fontWeight: 700 }}>amber</span> = partial, blank = not imported. Click a cell to open it.</div>
          </div>
          <button className="btn" onClick={onClose} style={{ fontSize: "var(--fs-13)", padding: "6px 12px", fontWeight: 700 }}>Close</button>
        </div>
        {years.length === 0 ? (
          <div className="muted small" style={{ padding: 20 }}>No GLs imported yet.</div>
        ) : (
          <div className="tableWrap" style={{ marginTop: 10, overflow: "auto" }}>
            <table className="grid-dense" style={{ width: "100%", borderCollapse: "collapse", minWidth: 320 + years.length * 72 }}>
              <thead>
                <tr>
                  <th style={{ ...cs, ...stickyL, textAlign: "left", fontWeight: 800, zIndex: 1 }}>Property</th>
                  {years.map((y) => <th key={y} style={{ ...cs, fontWeight: 800 }}>{y}</th>)}
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key}>
                    <td style={{ ...cs, ...stickyL, textAlign: "left" }}>
                      <span style={{ fontWeight: 700 }}>{r.propertyCode}</span> <span className="muted">{r.name}</span>
                      {r.isFund && <span className="muted" style={{ fontSize: "var(--fs-10)", marginLeft: 4 }}>(fund)</span>}
                    </td>
                    {years.map((y) => {
                      const months = r.years[y] ?? 0;
                      const c = cellFor(months);
                      return (
                        <td key={y} onClick={months ? () => onPick(r.key, y) : undefined}
                          title={months ? `${r.propertyCode} ${y}: ${months} month${months === 1 ? "" : "s"} imported — click to open` : `${r.propertyCode} ${y}: not imported`}
                          style={{ ...cs, background: c.bg, color: c.fg, fontWeight: 700, cursor: months ? "pointer" : "default" }}>
                          {c.text}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

// Section subtotal label — mirrors the workbook ("Total Revenue and Other"
// for the revenue section; "Total <name>" otherwise).
const subtotalLabel = (sec: StatementSection) =>
  sec.role === "revenue" ? "Total Revenue and Other" : `Total ${sec.name}`;

function SectionCard({ sec, nf, monthLabel, view, thresh, onOpenDetail, filterClass, hideSubtotal }: { sec: StatementSection; nf: NoteFns; monthLabel: string; view: ViewOpts; thresh: Thresh; onOpenDetail: (sec: StatementSection, l: { mask: string; label: string }, tab: "gl" | "budget", scope: "month" | "ytd" | "annual") => void; filterClass?: "flagged"; hideSubtotal?: boolean }) {
  const lines = filterClass
    ? sec.lines.filter((l) => carriesInvestigateMark(sec.name, l, nf.dismissedFlags))
    : view.hideEmpty ? sec.lines.filter((l) => !isLineEmpty(l) || l.expectedMissing) : sec.lines;
  return (
    <div className="card" style={{ padding: 0, overflow: "hidden" }}>
      {/* Neutral section header bar, matching the Budgets page. */}
      <div style={{ padding: "10px 14px", borderBottom: "1px solid var(--border)", background: "var(--tint-neutral-faint, rgba(15,23,42,0.03))", fontSize: "var(--fs-12)", fontWeight: 800, letterSpacing: "0.06em", textTransform: "uppercase" }}>
        {sec.name}
      </div>
      <div className="tableWrap abbr-scope" data-scroll-group="statement" style={{ marginTop: 0 }}>
        <table className="grid-dense" style={{ tableLayout: "fixed", width: "100%", minWidth: statementMinWidth(view.notesCol) }}>
          <StatementColgroup notes={view.notesCol} />
          <thead><HeaderRow monthLabel={monthLabel} varMode={view.varMode} notes={view.notesCol} /></thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.label}>
                <td style={labelStyle}>
                  <Abbr text={l.label} />
                  {l.flags?.length && !l.fullyFundedYtd && !l.expectedMissing && !nf.dismissedFlags.has(lineKeyOf(sec.name, l.label)) ? (
                    <FlagMark fix={!!nf.fixLines?.has(lineKeyOf(sec.name, l.label))} reasons={l.flags}
                      onDismiss={(r, n, f) => nf.onDismissFlag(lineKeyOf(sec.name, l.label), r, n, f)} />
                  ) : null}
                  {/* A not-posted known obligation: the ⚠ in its cells says
                      what is wrong; this is the way to clear it once checked. */}
                  {showsUnposted(l) && !nf.dismissedFlags.has(lineKeyOf(sec.name, l.label)) ? (
                    <FlagMark fix reasons={["Not posted — a bill that always comes reads $0."]} title="Not posted"
                      onDismiss={(r, n, f) => nf.onDismissFlag(lineKeyOf(sec.name, l.label), r, n, f)} />
                  ) : null}
                  {view.showGL && <div className="muted" style={{ fontSize: "var(--fs-11)", fontVariantNumeric: "tabular-nums", marginTop: 1 }}>{l.mask}</div>}
                </td>
                {figureCells(l, { psf: view.psf, sqft: view.sqft, varMode: view.varMode, flag: thresh, drill: (tab, scope) => onOpenDetail(sec, l, tab, scope), expectedMissing: nf.dismissedFlags.has(lineKeyOf(sec.name, l.label)) ? null : l.expectedMissing, missNote: l.prepaid?.kind === "not-amortized" ? l.prepaid.text : null, fullyFunded: l.fullyFundedYtd })}
                <NoteCell lineKey={lineKeyOf(sec.name, l.label)} compact={!view.notesCol} {...nf} />
              </tr>
            ))}
            {!hideSubtotal && !filterClass && (
              <tr style={{ background: "var(--tint-brand-bg, rgba(11,74,125,0.06))", borderTop: "2px solid var(--tint-brand-line, rgba(11,74,125,0.30))" }}>
                <td style={{ ...labelStyle, fontWeight: 800, color: COLOR_BRAND, textTransform: "uppercase", letterSpacing: "0.04em", fontSize: "var(--fs-13-5)" }}><Abbr text={subtotalLabel(sec)} /></td>
                {figureCells(sec.subtotal, { bold: true, color: COLOR_BRAND, psf: view.psf, sqft: view.sqft, varMode: view.varMode })}
                <td style={{ borderLeft: GROUP_DIV }} />
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RollupCard({ label, t, view, strong }: { label: string; t: StatementTotals; view: ViewOpts; strong?: boolean }) {
  return (
    <div className="card" style={{ padding: 0, overflow: "hidden", borderColor: COLOR_BRAND, background: strong ? "var(--tint-brand-bg, rgba(11,74,125,0.06))" : "var(--tint-brand-faint, rgba(11,74,125,0.035))" }}>
      <div className="tableWrap quiet-scroll abbr-scope" data-scroll-group="statement" style={{ marginTop: 0 }}>
        <table className="grid-dense" style={{ tableLayout: "fixed", width: "100%", minWidth: statementMinWidth(view.notesCol) }}>
          <StatementColgroup notes={view.notesCol} />
          <tbody>
            <tr>
              <td style={{ ...labelStyle, fontSize: strong ? 15 : 13.5, fontWeight: 900, letterSpacing: "0.04em", textTransform: "uppercase", color: COLOR_BRAND, borderBottom: "none" }}><Abbr text={label} /></td>
              {figureCells(t, { bold: true, color: COLOR_BRAND, noBorder: true, psf: view.psf, sqft: view.sqft, varMode: view.varMode })}
              <td style={{ borderLeft: GROUP_DIV, borderBottom: "none" }} />
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** The seven figure cells (Period A/B/Var% · YTD A/B/Var% · Annual). When
 *  `flag` (the thresholds) is supplied, the month/YTD Var % cells that are
 *  high-variance get a green (favorable) / red (unfavorable) highlight. */
function figureCells(t: StatementTotals, opts: { bold?: boolean; color?: string; noBorder?: boolean; psf?: boolean; sqft?: number; varMode?: VarMode; flag?: Thresh; drill?: (tab: "gl" | "budget", scope: "month" | "ytd" | "annual") => void; expectedMissing?: { expected: number; basis: "budget" | "debt"; scope: "ytd" | "period"; anticipated?: number } | null; missNote?: string | null; fullyFunded?: { ytdActual: number; annualBudget: number; paidPeriod?: number | null } | null } = {}) {
  const { bold, color, noBorder, psf = false, sqft = 0, varMode = "pct", flag, drill, expectedMissing, missNote, fullyFunded } = opts;
  // Amber highlight on an actual cell that reads ~$0 but has evidence it should
  // carry a figure — i.e. nothing posted to the GL yet. Which cell that is lives
  // in flagRules (shared with the Excel + PDF exports, which each used to decide
  // it themselves and each got it wrong the same way).
  const anticipated = expectedMissing?.anticipated ?? 0;
  const missTitle = expectedMissing
    ? missNote ? missNote
    : anticipated
      ? `Not posted to the GL yet — ${money0(anticipated)} is the Debt Tracker's scheduled payment for this month, filled in so Debt Service and Cash Flow aren't overstated. It will be replaced by the actual posting.`
      : expectedMissing.basis === "debt"
      ? `Debt service isn't posted — the Debt Tracker schedules ~${money0(expectedMissing.expected)}/mo P&I on this property. This $0 is unposted, not final.`
      : `Nothing posted year-to-date, but this line is budgeted ~${money0(expectedMissing.expected)}. Looks unposted — not a complete $0.`
    : undefined;
  const missStyle: React.CSSProperties = { background: "var(--tint-amber-bg, rgba(180,83,9,0.10))", color: "var(--c-b45309)", textAlign: "center", fontSize: 18, lineHeight: 1 };
  const missPeriod = marksPeriodUnposted(expectedMissing, t.periodActual, t.periodBudget);
  const missYtd = marksYtdUnposted(expectedMissing, t.ytdActual);
  const missIcon = <span aria-label="Not posted to the GL"><TriangleAlert color="var(--c-b54708, #B54708)" size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /></span>;
  // Green reassurance on a $0 month whose full-year budget is already booked YTD
  // (front-loaded taxes/insurance) — an expected $0, not a shortfall.
  const paidPeriod = !!fullyFunded && Math.abs(t.periodActual) < 0.5;
  const paidStyle: React.CSSProperties = { background: "var(--tint-green-bg, rgba(21,128,61,0.10))", color: "var(--c-15803d)", textAlign: "center", fontSize: 18, lineHeight: 1 };
  const paidMonthLabel = fullyFunded?.paidPeriod ? MONTHS[fullyFunded.paidPeriod - 1] : null;
  const paidTitle = fullyFunded
    ? `Already paid${paidMonthLabel ? ` in ${paidMonthLabel}` : ""} — the full-year budget (${money0(fullyFunded.annualBudget)}) is booked year-to-date (${money0(fullyFunded.ytdActual)}). A $0 this month is expected (e.g. taxes / insurance paid up front), not a shortfall.`
    : undefined;
  const paidIcon = (
    <span aria-label={paidMonthLabel ? `Paid in ${paidMonthLabel}` : "Paid year to date"} style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", lineHeight: 1.05 }}>
      <CircleCheck size={20} strokeWidth={1.75} color="var(--c-067647)" aria-hidden style={{ flexShrink: 0 }} />
      {paidMonthLabel && <span style={{ fontSize: "var(--fs-9)", fontWeight: 700 }}>paid {paidMonthLabel}</span>}
    </span>
  );
  const base: React.CSSProperties = { ...numStyle, ...(bold ? { fontWeight: 800 } : {}), ...(color ? { color } : {}), ...(noBorder ? { borderBottom: "none" } : {}) };
  const pV = varPct(t.periodVariance, t.periodBudget);
  const yV = varPct(t.ytdVariance, t.ytdBudget);
  const amt = (v: number | null) => fmtAmt(v, psf, sqft);
  const mFlag = flag ? cellFlag(t.periodVariance, t.periodBudget, flag, t.periodActual) : null;
  const yFlag = flag ? cellFlag(t.ytdVariance, t.ytdBudget, flag, t.ytdActual) : null;
  // The Var column shows either the % (default) or the signed $ variance. Color
  // tracks favorability — sign of the $ variance matches the sign of the %.
  const varText = (variance: number | null, pct: number | null) =>
    varMode === "dollar" ? fmtVarAmt(variance, psf, sqft) : fmtPct(pct);
  const varCell = (colorVal: number | null, f: "fav" | "unf" | null): React.CSSProperties =>
    ({ ...base, color: color ?? varColor(colorVal), ...(f ? { background: flagTint(f), fontWeight: 800 } : {}) });
  // A $0 actual is a timing fact, not a win. The figure stays — 0 against a
  // $653 budget is worth seeing — but it loses the green, because green says
  // "we came in under" and nothing came in at all.
  const structuralPeriod = nothingPosted(t.periodActual, t.periodBudget);
  const structuralYtd = nothingPosted(t.ytdActual, t.ytdBudget);
  const neutral: React.CSSProperties = { ...base, color: color ?? "var(--muted)" };
  // Actual cells drill into GL transactions; Budget/Annual cells into the
  // budget detail. Clickable only on real line rows (drill provided) AND when
  // the cell holds activity — a $0 cell has nothing to drill into.
  const click = (tab: "gl" | "budget", scope: "month" | "ytd" | "annual", value: number | null): React.HTMLAttributes<HTMLTableCellElement> =>
    drill && value != null && Math.abs(value) >= 0.005
      ? { onClick: () => drill(tab, scope), title: tab === "gl" ? "Click for GL transactions" : "Click for budget detail", className: "os-cell" }
      : {};
  return (
    <>
      <td {...click("gl", "month", t.periodActual)} title={missPeriod ? missTitle : paidPeriod ? paidTitle : undefined} style={{ ...base, borderLeft: GROUP_DIV, ...(missPeriod ? (anticipated ? { ...missStyle, textAlign: "right", fontSize: undefined } : missStyle) : paidPeriod ? paidStyle : {}) }}>{missPeriod ? (anticipated ? <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "flex-end", lineHeight: 1.1 }}><span style={{ fontSize: "var(--fs-13)", fontWeight: 700 }}>{amt(t.periodActual)}</span><span style={{ fontSize: "var(--fs-9)", fontWeight: 700, letterSpacing: "0.04em" }}>NOT POSTED · EST.</span></span> : missIcon) : paidPeriod ? paidIcon : amt(t.periodActual)}</td>
      <td {...click("budget", "month", t.periodBudget)} style={{ ...base, color: color ?? "var(--muted)" }}>{amt(t.periodBudget)}</td>
      <td style={paidPeriod ? { ...base, color: "var(--c-15803d)" } : structuralPeriod ? neutral : varCell(varMode === "dollar" ? t.periodVariance : pV, mFlag)}>{structuralPeriod ? "\u2014" : varText(t.periodVariance, pV)}</td>
      <td {...click("gl", "ytd", t.ytdActual)} title={missYtd ? missTitle : undefined} style={{ ...base, borderLeft: GROUP_DIV, ...(missYtd ? missStyle : {}) }}>{missYtd ? missIcon : amt(t.ytdActual)}</td>
      <td {...click("budget", "ytd", t.ytdBudget)} style={{ ...base, color: color ?? "var(--muted)" }}>{amt(t.ytdBudget)}</td>
      <td style={structuralYtd ? neutral : varCell(varMode === "dollar" ? t.ytdVariance : yV, yFlag)}>{structuralYtd ? "\u2014" : varText(t.ytdVariance, yV)}</td>
      <td {...click("budget", "annual", t.annualBudget)} style={{ ...base, borderLeft: GROUP_DIV, color: color ?? "var(--muted)" }}>{amt(t.annualBudget)}</td>
    </>
  );
}

// A pill wrapper that's clickable (filter toggle), showing an outline when active.
function ClickablePill({ active, activeColor, onClick, title, children }: { active: boolean; activeColor: string; onClick: () => void; title?: string; children: React.ReactNode }) {
  return (
    <div role="button" tabIndex={0} title={title} onClick={onClick}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onClick(); } }}
      style={{ display: "flex", flex: "1 1 0", minWidth: 0, cursor: "pointer", borderRadius: 12, outline: active ? `2px solid ${activeColor}` : "2px solid transparent", outlineOffset: 2 }}>
      {children}
    </div>
  );
}

function NoteCell({ lineKey, compact, notes, noteSources, noteMeta, editorLabel, onSaveNote }: { lineKey: string; compact?: boolean } & NoteFns) {
  const value = notes[lineKey] ?? "";
  const isAi = !!value && noteSources[lineKey] === "ai";
  const [open, setOpen] = useState(false);
  return (
    <td style={{ ...labelStyle, borderLeft: GROUP_DIV, padding: compact ? "4px 2px" : "4px 8px" }}>
      <button
        type="button"
        className="os-cell"
        onClick={() => setOpen(true)}
        title={value ? (isAi ? "AI-generated note" : "Note") : "Add a note"}
        style={{
          width: "100%", textAlign: "left", border: "1px solid transparent", borderRadius: 6,
          background: "transparent", font: "inherit", fontSize: "var(--fs-13)", padding: "4px 6px",
          color: value ? "var(--text)" : "var(--muted)", cursor: "pointer",
          whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", display: "block",
        }}
      >
        {compact && !value
          ? <MessageSquarePlus className="os-note-add" size={16} strokeWidth={1.75} aria-label="Add a note" style={{ display: "block", margin: "0 auto" }} />
          : <>
              {isAi && <Sparkles size={16} strokeWidth={1.75} color="var(--ai)" aria-label="Written by AI" style={{ marginRight: 4, verticalAlign: "-3px" }} />}
              {value || "Add a note…"}
            </>}
      </button>
      {open && (
        <NoteModal
          lineKey={lineKey}
          initial={value}
          isAi={isAi}
          meta={noteMeta[lineKey]}
          editorLabel={editorLabel}
          onPersist={(t) => onSaveNote(lineKey, t)}
          onClose={() => setOpen(false)}
        />
      )}
    </td>
  );
}

// Full-text note viewer/editor — the cell only shows one truncated line, so
// clicking opens this modal to read and edit the whole note. Auto-saves: the
// note is persisted as you type (debounced) and flushed on close / page
// refresh, so an edit is never lost by closing or reloading.
function NoteModal({ lineKey, initial, isAi, meta, editorLabel, onPersist, onClose }: {
  lineKey: string; initial: string; isAi?: boolean; meta?: { editedAt: string; editedBy: string }; editorLabel: string; onPersist: (t: string) => void; onClose: () => void;
}) {
  const [text, setText] = useState(initial);
  const label = lineKey.split("::").pop() || "Note";
  const savedRef = useRef(initial.trim());
  const textRef = useRef(text);
  textRef.current = text;
  // Track the live edit stamp so the footer updates after an in-modal save.
  const [liveMeta, setLiveMeta] = useState<{ editedAt: string; editedBy: string } | null>(null);
  const persist = useCallback((t: string) => {
    const v = t.trim();
    if (v !== savedRef.current) { savedRef.current = v; onPersist(v); setLiveMeta({ editedAt: new Date().toISOString(), editedBy: editorLabel }); }
  }, [onPersist, editorLabel]);
  // Debounced auto-save while typing.
  useEffect(() => {
    const id = setTimeout(() => persist(textRef.current), 500);
    return () => clearTimeout(id);
  }, [text, persist]);
  // Flush on page refresh/navigation and on unmount (close).
  useEffect(() => {
    const flush = () => persist(textRef.current);
    window.addEventListener("beforeunload", flush);
    return () => { window.removeEventListener("beforeunload", flush); persist(textRef.current); };
  }, [persist]);
  return (
    <div className="modalOverlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ width: "min(560px, 100%)" }}>
        <div className="modalHeader">
          <div>
            <div className="modalTitle" style={{ fontSize: 20 }}>{isAi && <Sparkles size={20} strokeWidth={1.75} color="var(--ai)" aria-label="Written by AI" style={{ marginRight: 6, verticalAlign: "-3px" }} />}Note</div>
            <div className="muted small" style={{ marginTop: 2 }}>{label}{isAi ? " · AI-generated — edit to mark as yours" : ""} · saves automatically</div>
          </div>
          <button className="btn" onClick={onClose}>Close</button>
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          autoFocus
          rows={6}
          placeholder="Explain the variance…"
          style={{ width: "100%", lineHeight: 1.5, resize: "vertical" }}
        />
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 12 }}>
          <span className="muted small">
            {(() => {
              const m = liveMeta ?? meta;
              return m ? <>Last edited {fmtNoteEdited(m.editedAt)} by <b style={{ color: "var(--text)" }}>{m.editedBy}</b></> : null;
            })()}
          </span>
          <button className="btn primary" onClick={() => { persist(textRef.current); onClose(); }}>Done</button>
        </div>
      </div>
    </div>
  );
}

function fmtMDY(d: Date): string {
  return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
}

function ImportInstructionsButton({ year, nextPeriod }: { year: number; nextPeriod: number }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        title="How to export the Detailed General Ledger from Skyline and import it here"
        aria-label="Import instructions"
        style={{
          display: "inline-flex", alignItems: "center", justifyContent: "center",
          width: 16, height: 16, padding: 0, fontSize: "var(--fs-10)", fontWeight: 800, lineHeight: 1,
          background: "var(--tint-brand-bg, rgba(11,74,125,0.10))", color: "var(--c-0b4a7d)",
          border: "1px solid var(--tint-brand-line, rgba(11,74,125,0.30))", borderRadius: "50%", cursor: "pointer",
        }}
      >
        i
      </button>
      {open && <ImportInstructionsModal onClose={() => setOpen(false)} year={year} nextPeriod={nextPeriod} />}
    </>
  );
}

function ImportInstructionsModal({ onClose, year, nextPeriod }: { onClose: () => void; year: number; nextPeriod: number }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const sectionLabelStyle: React.CSSProperties = {
    fontSize: "var(--fs-11)", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--muted)",
  };
  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, zIndex: 100, background: "rgba(15,23,42,0.55)",
        display: "flex", alignItems: "flex-start", justifyContent: "center",
        padding: "60px 20px", overflow: "auto",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--card)", borderRadius: 12, maxWidth: 640, width: "100%", padding: 22,
          boxShadow: "0 20px 60px rgba(0,0,0,0.35)", display: "flex", flexDirection: "column", gap: 16,
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
          <div>
            <div style={sectionLabelStyle}>Detailed General Ledger Import Instructions</div>
            <div style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>Export from Skyline → Import here</div>
          </div>
          <button onClick={onClose} className="btn" style={{ padding: "6px 12px", fontSize: "var(--fs-13)", fontWeight: 700 }}>Close</button>
        </div>

        {/* Step 1: Skyline export */}
        <div>
          <div style={sectionLabelStyle}>1. Export Detailed General Ledger from Skyline</div>
          <ol style={{ marginTop: 8, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 6, fontSize: "var(--fs-14)" }}>
            <li>Skyline: <b>General Ledger → Reports → Detailed General Ledger</b>.</li>
            <li>{(() => {
              const start = new Date(year, nextPeriod - 1, 1);  // first day of the next month to import
              const end = new Date(year, nextPeriod, 0);          // last day of that month
              const label = end.toLocaleDateString("en-US", { month: "long", year: "numeric" });
              return <>Select <b>Beginning Date</b> (<b>{fmtMDY(start)}</b>) and <b>End Date</b> (<b>{fmtMDY(end)}</b>) — just <b>{label}</b>, the next month to import.</>;
            })()}</li>
            <li>From the Detailed General Ledger report, select <b>Export</b> in the upper left.</li>
            <li>Select <b>Microsoft Excel (97-2003) (.xls)</b> — the third selection from the top.</li>
            <li>Hit <b>Save</b> and save it here as <b>NN PALL</b> or <b>NN PFUNDS</b> (the month number in front, e.g. 11 PALL), so the folder button finds the newest:<div style={{ marginTop: 6 }}><FilePath path={`Data\\Accounting\\!${year} Year End\\Reports to Eisner\\Monthly GLs`} /></div></li>
          </ol>
        </div>

        {/* Step 2: Portal import */}
        <div>
          <div style={sectionLabelStyle}>2. Import Detailed General Ledger into Portal</div>
          <ol style={{ marginTop: 8, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 6, fontSize: "var(--fs-14)" }}>
            <li>Select <b>Import GL</b> in the upper right of the Operating Statements page.</li>
            <li>Select the saved Excel file from above and hit <b>Open</b>.</li>
          </ol>
        </div>
      </div>
    </div>
  );
}
