"use client";
import { SharePullButton } from "@/app/components/SharePullButton";
import { RENT_ROLL_PULL } from "@/lib/shareDrive/pullSpecs";
import { StatusBanner } from "@/app/components/StatusBanner";
import { pickInto } from "@/app/components/pickFiles";
import { ChevronDown, ChevronUp, CircleCheck, FileText, Info, X, Upload, Trash2 } from "lucide-react";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PROPERTY_DEFS } from "../../lib/properties/data";
import type { RentRollData, RentRollUnit, RentRollProperty } from "../../lib/rentroll/parseRentRollExcel";
import { amenityFor } from "../../lib/rentroll/amenities";
import { useUser } from "../components/UserProvider";
import AllowedLink from "../components/AllowedLink";
import { isPathAllowed } from "@/lib/users";
import { MetaLine } from "../components/LastImported";
import { RentRollChangesModal } from "./RentRollChangesModal";
import { FixListModal } from "./FixListModal";
import type { RollChanges } from "@/lib/rentroll/importDiff";
import { HeaderSelect } from "@/app/components/HeaderSelect";
import { PageHeader } from "@/app/components/PageHeader";
import { blobSrc } from "../../lib/blobProxy";
import { normName } from "../../lib/centers/registry";
import { Pill, TONE_RED, TONE_TEAL } from "@/app/components/Pill";
import { HoverCard } from "@/app/components/HoverCard";

// Hand-off key: a successful rent-roll import stashes its success message here,
// then hard-reloads the page; the mount effect reads it back to flash a
// prominent "imported" banner so the import is unmistakably visible.
const RENTROLL_IMPORTED_KEY = "rentroll:justImported";

// Public display-name (DBA) overrides for shopping-center tenants, provided to
// the unit tables so a tenant with a DBA reads by that name (with an info icon
// revealing the underlying rent-roll / Skyline name). Keyed by property code →
// normName(tenant) → DBA. Empty for non-center properties.
const DbaContext = createContext<Record<string, Record<string, string>>>({});

/** Resolve a tenant's DBA for a property (exact then loose contains match),
 *  mirroring the public page's lookupByName. Returns "" when none. */
function resolveDba(dbaByCode: Record<string, Record<string, string>>, code: string | undefined, name: string): string {
  const map = code ? dbaByCode[code.toUpperCase()] : undefined;
  if (!map || !name) return "";
  const key = normName(name);
  if (map[key]) return map[key];
  for (const [k, v] of Object.entries(map)) if (k && (key.includes(k) || k.includes(key))) return v;
  return "";
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function money(n: number) {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

// Tolerance (SF) for flagging a rent-roll total that disagrees with the
// building's fixed GLA. Small enough to catch a missing/mis-sized unit, large
// enough to ignore rounding. Tune here.
const SF_MISMATCH_TOLERANCE = 10;

function sqftFmt(n: number) {
  return n.toLocaleString("en-US");
}

function kSqft(n: number): string {
  return n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);
}

function occColor(pct: number): string {
  if (pct >= 90) return "var(--c-16a34a)";
  if (pct >= 70) return "var(--c-0b4a7d)";
  return "var(--c-d97706)";
}

function parseRentDate(s: string | null | undefined): Date | null {
  if (!s) return null;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  return new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2]));
}

function daysUntil(d: Date): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.ceil((d.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function formatDate(s: string | null | undefined): string {
  if (!s) return "—";
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return s;
  return `${m[1].padStart(2, "0")}/${m[2].padStart(2, "0")}/${m[3].slice(2)}`;
}

function leaseStatus(leaseTo: string | null | undefined): {
  label: string;
  color: string;
  bg: string;
  border: string;
  days: number | null;
} {
  const d = parseRentDate(leaseTo);
  if (!d) return { label: "No Exp", color: "var(--muted)", bg: "transparent", border: "var(--border)", days: null };
  const days = daysUntil(d);
  if (days < 0)    return { label: "Expired",  color: "var(--c-dc2626)", bg: "var(--tint-red-bg, rgba(220,38,38,0.08))",   border: "var(--tint-red-line, rgba(220,38,38,0.25))",  days };
  if (days <= 30)  return { label: `${days}d`, color: "var(--c-dc2626)", bg: "var(--tint-red-bg, rgba(220,38,38,0.08))",   border: "var(--tint-red-line, rgba(220,38,38,0.25))",  days };
  if (days <= 60)  return { label: `${days}d`, color: "var(--c-ea580c)", bg: "rgba(234,88,12,0.08)",   border: "rgba(234,88,12,0.25)",  days };
  if (days <= 90)  return { label: `${days}d`, color: "var(--c-d97706)", bg: "var(--tint-amber-bg, rgba(217,119,6,0.08))",   border: "var(--tint-amber-line, rgba(217,119,6,0.25))",  days };
  if (days <= 365) return { label: `${days}d`, color: "var(--c-0b4a7d)", bg: "var(--tint-brand-bg, rgba(11,74,125,0.06))",   border: "var(--tint-brand-line, rgba(11,74,125,0.18))",  days };
  return { label: "OK", color: "var(--c-16a34a)", bg: "var(--tint-green-bg, rgba(22,163,74,0.07))", border: "var(--tint-green-line, rgba(22,163,74,0.2))", days };
}

function nextEscalation(unit: RentRollUnit): { date: string; amount: number } | null {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  for (const esc of unit.futureEscalations) {
    const d = parseRentDate(esc.date);
    if (d && d >= today) return esc;
  }
  return null;
}

function propName(code: string): string {
  const def = PROPERTY_DEFS.find((p) => p.id.toUpperCase() === code.toUpperCase());
  return def?.name ?? code;
}

// One column of the post-import "Changes vs last roll" panel: a titled, counted
// list of every new-or-vacated tenant (unit + property + sqft) with follow-up
// action links (log commissions / deposits, return deposits, close out).
type ChangeRowT = { propertyCode: string; unitRef: string; occupantName: string; sqft: number; leaseTo: string | null };
function ChangeColumn({ title, tone, rows, actions, leftBorder }: {
  title: string; tone: string; rows: ChangeRowT[]; actions: { label: string; href: string }[]; leftBorder?: boolean;
}) {
  return (
    <div style={{ padding: "12px 16px", ...(leftBorder ? { borderLeft: "1px solid var(--tint-brand-line, rgba(11,74,125,0.16))" } : {}) }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <span style={{ fontSize: "var(--fs-12)", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.05em", color: tone }}>{title}</span>
        <span style={{ fontSize: "var(--fs-11)", fontWeight: 800, color: "#fff", background: tone, borderRadius: 999, padding: "1px 8px", minWidth: 20, textAlign: "center" }}>{rows.length}</span>
      </div>
      {rows.length === 0 ? (
        <div className="muted" style={{ fontSize: "var(--fs-12-5)" }}>None this period.</div>
      ) : (
        <>
          <div style={{ maxHeight: 172, overflowY: "auto", marginBottom: 10, marginRight: -6, paddingRight: 6 }}>
            {rows.map((r, i) => (
              <div key={r.unitRef + i} style={{ display: "flex", justifyContent: "space-between", gap: 10, padding: "5px 0", borderTop: i ? "1px solid rgba(15,23,42,0.06)" : "none" }}>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600, fontSize: "var(--fs-13)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.occupantName || "—"}</div>
                  <div className="muted" style={{ fontSize: "var(--fs-11-5)", marginTop: 1 }}><code style={{ fontSize: "var(--fs-11)" }}>{r.unitRef}</code> · {propName(r.propertyCode)}</div>
                </div>
                {r.sqft ? <div className="muted" style={{ fontSize: "var(--fs-12)", whiteSpace: "nowrap", flexShrink: 0 }}>{sqftFmt(r.sqft)} sf</div> : null}
              </div>
            ))}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 16 }}>
            {actions.map((a) => (
              <AllowedLink key={a.href + a.label} href={a.href} style={{ fontWeight: 700, fontSize: "var(--fs-12-5)", color: "var(--c-0b4a7d)", textDecoration: "none" }}>{a.label} →</AllowedLink>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(new Error("Failed to read file"));
    r.onload = () => {
      const v = r.result;
      if (typeof v !== "string") return reject(new Error("Unexpected FileReader result"));
      const i = v.indexOf(",");
      if (i === -1) return reject(new Error("Invalid data URL"));
      resolve(v.slice(i + 1));
    };
    r.readAsDataURL(file);
  });
}

// ─── Excluded units ───────────────────────────────────────────────────────────

const EXCLUDED_UNIT_REFS = new Set(["3060-207"]);

// ─── Portfolio definitions ────────────────────────────────────────────────────

const JV_III_CODES  = new Set(["3610", "3620", "3640"]);
const NI_LLC_CODES  = new Set(["4050", "4060", "4070", "4080", "40A0", "40B0", "40C0"]);
const NI_LLC_ORDER  = ["4050", "4060", "4070", "4080", "40A0", "40B0", "40C0"];
const SC_CODES      = new Set(["1100", "2300", "4500", "7010", "9510", "7200", "7300", "1500", "9200", "5600", "8200", "9000"]);
const KH_CODES      = new Set(["9800", "9820", "9840", "9860"]);

// ─── Category filter sets ─────────────────────────────────────────────────────

const CATEGORY_OFFICE_CODES      = new Set([...JV_III_CODES, ...NI_LLC_CODES]);
const CATEGORY_RETAIL_CODES      = new Set([...SC_CODES]);
const CATEGORY_RESIDENTIAL_CODES = new Set([...KH_CODES]);
const CATEGORY_OW_CODES          = new Set(["4900"]);

type CategoryFilter = "All" | "Office" | "Retail" | "Residential" | "The Office Works";

const CATEGORY_OPTIONS: { label: CategoryFilter; color: string; activeColor: string }[] = [
  { label: "All",              color: "var(--muted)",  activeColor: "var(--c-0f172a)"  },
  { label: "Office",           color: "var(--c-0b4a7d)",       activeColor: "var(--c-0b4a7d)"  },
  { label: "Retail",           color: "var(--c-0d9488)",       activeColor: "var(--c-0d9488)"  },
  { label: "Residential",      color: "var(--c-6d28d9)",       activeColor: "var(--c-6d28d9)"  },
  { label: "The Office Works", color: "var(--c-475569)",       activeColor: "var(--c-475569)"  },
];

// ─── Sub-components ───────────────────────────────────────────────────────────

function StatPill({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="pill">
      <b>{value}</b>
      <span className="small muted">{label}</span>
      {sub && <span className="small muted">{sub}</span>}
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return (
    <div style={{ fontSize: "var(--fs-11)", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--muted)", marginBottom: 10 }}>
      {children}
    </div>
  );
}

function AlertBadge({ label, color, bg, border, title }: { label: string; color: string; bg: string; border: string; title?: string }) {
  const pill = <Pill tone={{ bg, fg: color, border }}>{label}</Pill>;
  if (!title) return pill;
  return (
    <HoverCard title={label} rows={[]} width={300}
      body={<div style={{ fontSize: "var(--fs-12-5)", lineHeight: 1.45 }}>{title}</div>}>
      {pill}
    </HoverCard>
  );
}

// ─── Units Table ─────────────────────────────────────────────────────────────

type BaseYearResetInfo = {
  resetDate: string;
  originalBaseYear: number | null;
  newBaseYear: number;
  notes?: string;
};
const BaseYearResetsContext = createContext<Record<string, BaseYearResetInfo>>({});

function fmtResetDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/** Click-to-open info pill that opens a modal with the step-by-step
 *  Skyline → Portal rent-roll import instructions. Sits inline next
 *  to the import hint under the page header. */
function ImportInstructionsButton({ nextMonth }: { nextMonth?: { year: number; month: number } }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); setOpen(true); }}
        title="How to export the rent roll from Skyline and import it here"
        aria-label="Import instructions"
        style={{ display: "inline-flex", alignItems: "center", padding: 0, border: 0, background: "none", color: "var(--brand)", cursor: "pointer" }}
      >
        <Info size={16} strokeWidth={1.75} aria-hidden />
      </button>
      {open && <ImportInstructionsModal onClose={() => setOpen(false)} nextMonth={nextMonth} />}
    </>
  );
}

// "2/1/2026" — Skyline date format for the import instructions.
function fmtMDY(d: Date): string {
  return `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`;
}

function ImportInstructionsModal({ onClose, nextMonth }: { onClose: () => void; nextMonth?: { year: number; month: number } }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const sectionLabelStyle: React.CSSProperties = {
    fontSize: "var(--fs-11)", fontWeight: 700, letterSpacing: "0.06em",
    textTransform: "uppercase", color: "var(--muted)",
  };
  return (
    <div
      onClick={onClose}
      style={{
        position: "fixed", inset: 0, zIndex: 100,
        background: "rgba(15,23,42,0.55)",
        display: "flex", alignItems: "flex-start", justifyContent: "center",
        padding: "60px 20px", overflow: "auto",
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: "var(--card)", borderRadius: 12,
          maxWidth: 640, width: "100%", padding: 22,
          boxShadow: "0 20px 60px rgba(0,0,0,0.35)",
          display: "flex", flexDirection: "column", gap: 16,
        }}
      >
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
          <div>
            <div style={sectionLabelStyle}>Rent Roll Import Instructions</div>
            <div style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>
              Export from Skyline → Import here
            </div>
          </div>
          <button onClick={onClose} className="btn" style={{ padding: "6px 12px", fontSize: "var(--fs-13)", fontWeight: 700 }}>
            Close
          </button>
        </div>

        {/* Step 1: Skyline export */}
        <div>
          <div style={sectionLabelStyle}>1. Export Rent Roll from Skyline</div>
          <ol style={{ marginTop: 8, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 6, fontSize: "var(--fs-14)" }}>
            <li>
              Skyline: <b>Property Management → Reports → Rent Roll Reports → Commercial Rent Roll</b>.
            </li>
            <li>
              {nextMonth ? (() => {
                const start = new Date(nextMonth.year, nextMonth.month - 1, 1);
                const end = new Date(nextMonth.year, nextMonth.month, 0);
                const label = start.toLocaleDateString("en-US", { month: "long", year: "numeric" });
                return <>Select <b>Beginning Date</b> and <b>End Date</b> for the month being imported — next up is <b>{label}</b>: <b>{fmtMDY(start)}</b> to <b>{fmtMDY(end)}</b>.</>;
              })() : <>Select <b>Beginning Date</b> and <b>End Date</b> for the month that will be imported.</>}
            </li>
            <li>
              From the Commercial Rent Roll report, select <b>Export</b> in the upper left.
            </li>
            <li>
              Select <b>Microsoft Excel (97-2003) (.xls)</b> — the third selection from the top.
            </li>
            <li>
              Hit <b>Save</b> and save to a location where the file can be accessed outside of Skyline (e.g. Desktop). File name is not important.
            </li>
          </ol>
        </div>

        {/* Step 2: Portal import */}
        <div>
          <div style={sectionLabelStyle}>2. Import Rent Roll into Portal</div>
          <ol style={{ marginTop: 8, paddingLeft: 20, display: "flex", flexDirection: "column", gap: 6, fontSize: "var(--fs-14)" }}>
            <li>
              Select <b>Import Rent Roll</b> at the top of the Rent Roll page.
            </li>
            <li>
              Select the saved Excel file from above and hit <b>Open</b>.
            </li>
          </ol>
        </div>
      </div>
    </div>
  );
}

function BaseYearCell({ unitRef, isVacant, value, onChange, readOnly }: {
  unitRef: string;
  isVacant: boolean;
  value: number | string | null;
  onChange: (v: number | string | null) => void;
  readOnly?: boolean;
}) {
  const resets = useContext(BaseYearResetsContext);
  const reset = resets[unitRef];
  const [text, setText] = useState<string>(value != null ? String(value) : "");
  useEffect(() => { setText(value != null ? String(value) : ""); }, [value]);

  if (isVacant) return <span style={{ color: "var(--muted)" }}>—</span>;

  const resetMonthYear = reset
    ? new Date(Number(reset.resetDate.slice(0, 4)), Number(reset.resetDate.slice(5, 7)) - 1, 1)
        .toLocaleDateString("en-US", { month: "short", year: "numeric" })
    : "";
  const resetNote = reset
    ? `↺ reset ${resetMonthYear}${reset.originalBaseYear ? ` · from ${reset.originalBaseYear}` : ""}`
    : "";
  const resetTitleRO = reset ? `Base year reset on ${fmtResetDate(reset.resetDate)}${reset.originalBaseYear ? ` (was ${reset.originalBaseYear})` : ""}${reset.notes ? ` — ${reset.notes}` : ""}` : undefined;

  if (readOnly) {
    return (
      <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", gap: 1 }}>
        <span style={{ fontSize: "var(--fs-12)", fontWeight: reset ? 700 : 500, color: reset ? "var(--c-b91c1c)" : "var(--text)" }}>
          {value != null && value !== "" ? value : <span style={{ color: "var(--muted)" }}>—</span>}
        </span>
        {reset && (
          <span title={resetTitleRO} style={{ fontSize: 9.5, fontWeight: 700, color: "var(--c-b91c1c)", whiteSpace: "nowrap", lineHeight: 1.1, cursor: "help" }}>
            {resetNote}
          </span>
        )}
      </span>
    );
  }

  function commit() {
    const trimmed = text.trim();
    if (trimmed === "") {
      if (value !== null) onChange(null);
      return;
    }
    let next: number | string;
    if (/^\d{2}$/.test(trimmed)) {
      // 2-digit shorthand: "23" → 2023
      next = Number(`20${trimmed}`);
    } else if (/^\d{4}$/.test(trimmed)) {
      const n = Number(trimmed);
      if (n < 1900 || n > 2100) {
        setText(value != null ? String(value) : ""); // revert out-of-range year
        return;
      }
      next = n;
    } else {
      // Free-text marker — NNN / GROSS / NONE / a range, etc.
      next = trimmed.toUpperCase();
    }
    if (next !== value) onChange(next);
    setText(String(next));
  }

  const resetTitle = reset ? `Base year reset on ${fmtResetDate(reset.resetDate)}${reset.originalBaseYear ? ` (was ${reset.originalBaseYear})` : ""}${reset.notes ? ` — ${reset.notes}` : ""}` : undefined;

  return (
    <span style={{ display: "inline-flex", flexDirection: "column", alignItems: "center", gap: 2 }}>
      <input
        type="text"
        value={text}
        onChange={(e) => setText(e.target.value.replace(/[^0-9A-Za-z-]/g, "").slice(0, 12))}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
        placeholder="—"
        title={resetTitle}
        style={{
          width: 66,
          padding: "3px 6px",
          fontSize: "var(--fs-12)",
          fontWeight: reset ? 700 : 400,
          textAlign: "center",
          border: reset ? "1.5px solid rgba(220,38,38,0.55)" : "1px solid var(--border)",
          borderRadius: 6,
          background: reset ? "var(--tint-red-bg, rgba(220,38,38,0.08))" : "transparent",
          color: reset ? "var(--c-b91c1c)" : "var(--text)",
        }}
      />
      {reset && (
        <span title={resetTitle} style={{ fontSize: 9.5, fontWeight: 700, color: "var(--c-b91c1c)", whiteSpace: "nowrap", lineHeight: 1.1, cursor: "help" }}>
          {resetNote}
        </span>
      )}
    </span>
  );
}

function UnitsTable({ units, propertyCode, hideNNN, tenantMeta, onBaseYearChange, vacatingUnitRefs }: {
  units: RentRollUnit[];
  propertyCode: string;
  hideNNN?: boolean;
  tenantMeta: Record<string, { baseYear?: number | string | null }>;
  onBaseYearChange: (unitRef: string, baseYear: number | string | null) => void;
  vacatingUnitRefs?: Set<string>;
}) {
  const router = useRouter();
  const { user } = useUser();
  const dbaByCode = useContext(DbaContext);
  // Maint persona never sees rent dollar amounts.
  const hideRent = user.id === "maint";
  // Base Year is editable for Nancy and admin only — everyone else sees it
  // as static text (no input). Stops other personas (Drew, Harry, Alison,
  // Marie) from accidentally rewriting a tenant's base year.
  const baseYearReadOnly = !(user.id === "nancy" || user.id === "admin");
  const [showAll, setShowAll] = useState(true);
  const displayed = showAll ? units : units.slice(0, 10);
  const upperCode = propertyCode.toUpperCase();
  // Base Year only applies to office leases (JV III + NI LLC + The Office Works).
  // Hidden entirely for the SERVICE persona — they don't need lease financials.
  const showBaseYear = !hideRent && (JV_III_CODES.has(upperCode) || NI_LLC_CODES.has(upperCode));

  const totSqft      = units.reduce((s, u) => s + u.sqft, 0);
  const totBaseRent  = units.reduce((s, u) => s + u.baseRent, 0);
  const totCAM       = units.reduce((s, u) => s + u.opexMonth, 0);
  const totRET       = units.reduce((s, u) => s + u.reTaxMonth, 0);
  const totOther     = units.reduce((s, u) => s + u.otherMonth, 0);
  const totGross     = units.reduce((s, u) => s + u.grossRentTotal, 0);
  const avgPerSf     = totSqft > 0 ? (totBaseRent * 12) / totSqft : null;

  return (
    <div>
      <div className="tableWrap" style={{ marginTop: 0 }}>
        <table>
          <thead>
            {!hideRent && (
              <tr>
                <th colSpan={6 + (showBaseYear ? 1 : 0)} style={{ border: "none", background: "transparent" }} />
                <th colSpan={hideNNN ? 2 : 5} style={{ textAlign: "center", fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--muted)", borderBottom: "1px solid var(--border)", paddingBottom: 3 }}>Monthly</th>
              </tr>
            )}
            <tr>
              <th>Tenant</th>
              <th>Unit</th>
              <th style={{ textAlign: "right" }}>Sq Ft</th>
              <th>Lease From</th>
              <th>Lease To</th>
              {showBaseYear && <th style={{ textAlign: "center" }}>B/Y</th>}
              {!hideRent && <th style={{ textAlign: "right" }}>Ann.<br/>$/sf</th>}
              {!hideRent && <th style={{ textAlign: "right" }}>Base Rent</th>}
              {!hideRent && !hideNNN && <th style={{ textAlign: "right" }}>CAM</th>}
              {!hideRent && !hideNNN && <th style={{ textAlign: "right" }}>INS</th>}
              {!hideRent && !hideNNN && <th style={{ textAlign: "right" }}>RET</th>}
              {!hideRent && <th style={{ textAlign: "right" }}>Gross</th>}
            </tr>
          </thead>
          <tbody>
            {displayed.map((unit, i) => {
              // Render-time amenity overlay so the rent-roll labels work
              // even on parsed JSON that pre-dates the amenity field.
              // The Office Works' shared rooms read as common area, like an amenity.
              const amenity = unit.amenity ?? amenityFor(unit.unitRef)
                ?? ((unit as { commonArea?: boolean }).commonArea ? { label: unit.occupantName || "Common area" } : null);
              const isAmenity = !!amenity;
              const effectiveVacant = isAmenity ? false : unit.isVacant;
              const occupantLabel = isAmenity ? amenity!.label : unit.occupantName;
              // Public display-name (DBA) override, if any and different from the
              // rent-roll name — shown as the name with an info icon revealing
              // the underlying rent-roll (Skyline) name.
              const dba = (!isAmenity && !effectiveVacant) ? resolveDba(dbaByCode, propertyCode, unit.occupantName) : "";
              const showDba = !!dba && normName(dba) !== normName(unit.occupantName || "");

              const status  = leaseStatus(unit.leaseTo);
              const rowBg   = isAmenity
                ? "rgba(13,148,136,0.06)"
                : effectiveVacant
                  ? "rgba(15,23,42,0.025)"
                  : status.days !== null && status.days <= 90
                    ? status.days < 0  ? "rgba(220,38,38,0.10)"
                    : status.days <= 30 ? "rgba(220,38,38,0.10)"
                    : status.days <= 60 ? "rgba(234,88,12,0.10)"
                    :                     "rgba(217,119,6,0.10)"
                    : undefined;

              const rowId = `unit-${unit.unitRef.replace(/[^a-zA-Z0-9]/g, "-")}`;

              // A VACANT suite should bill nothing. A charge on one is a rent
              // roll that wasn't cleaned up (or a tenant still being billed
              // after leaving), so the cell is called out in red.
              const billedVacant = (n: number | null | undefined) => effectiveVacant && !!n && Math.abs(n) >= 0.005;
              const vacantCell = (n: number | null | undefined): React.CSSProperties =>
                billedVacant(n) ? { background: "var(--tint-red-bg, rgba(220,38,38,0.14))", color: "var(--c-b91c1c)", fontWeight: 700 } : {};
              const charge = (n: number | null | undefined, what: string, text: string) =>
                billedVacant(n)
                  ? <HoverCard title="Charge on a vacant suite" rows={[{ label: what, value: text, color: "var(--c-b91c1c)" }]}
                      footer={{ label: "A vacant suite should bill nothing", value: "Check the rent roll" }}>{text}</HoverCard>
                  : text;

              return (
                <tr
                  key={i}
                  id={rowId}
                  onClick={() => router.push(`/units/${encodeURIComponent(unit.unitRef)}`)}
                  style={{ background: rowBg, cursor: "pointer" }}
                  onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.filter = "brightness(0.97)"; }}
                  onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.filter = ""; }}
                >
                  <td style={{
                    fontWeight: effectiveVacant ? 400 : 600,
                    color: effectiveVacant
                      ? "var(--muted)"
                      : isAmenity
                        ? "var(--c-0d9488)"
                        : "var(--text)",
                  }}>
                    {effectiveVacant
                      ? <em style={{ color: "var(--muted)" }}>Vacant</em>
                      : isAmenity
                        ? <span>
                            {occupantLabel}
                            <span style={{ marginLeft: 8 }}><Pill tone={TONE_TEAL}>
                              IN-HOUSE
                            </Pill></span>
                          </span>
                        : showDba
                          ? <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                              {dba}
                              <span
                                title={`Rent roll name: ${unit.occupantName}`}
                                onClick={(e) => e.stopPropagation()}
                                style={{
                                  fontSize: "var(--fs-10)", fontWeight: 800, color: "var(--muted)", cursor: "help",
                                  border: "1px solid var(--border)", borderRadius: 999,
                                  width: 14, height: 14, display: "inline-flex", alignItems: "center", justifyContent: "center",
                                  lineHeight: 1, flexShrink: 0,
                                }}
                                aria-label={`Rent roll name: ${unit.occupantName}`}
                              >i</span>
                            </span>
                          : occupantLabel}
                    {!effectiveVacant && !isAmenity && vacatingUnitRefs?.has(unit.unitRef) && (
                      <span style={{ marginLeft: 8 }}><Pill tone={TONE_RED}>VACATING</Pill></span>
                    )}
                  </td>
                  <td style={{ whiteSpace: "nowrap" }}>
                    <code style={{
                      fontSize: "var(--fs-12)", fontWeight: 700,
                      color: "var(--c-0b4a7d)",
                      whiteSpace: "nowrap",
                      textDecoration: "underline",
                      textUnderlineOffset: 2,
                    }}>{unit.unitRef}</code>
                  </td>
                  <td style={{ textAlign: "right", fontSize: "var(--fs-13)" }}>{sqftFmt(unit.sqft)}</td>
                  <td style={{ fontSize: "var(--fs-13)", color: "var(--muted)" }}>{formatDate(unit.leaseFrom)}</td>
                  <td style={{ fontSize: "var(--fs-13)" }}>
                    {unit.leaseTo ? (
                      <span>{formatDate(unit.leaseTo)}</span>
                    ) : (
                      <span style={{ color: "var(--muted)" }}>—</span>
                    )}
                  </td>
                  {showBaseYear && (
                    <td
                      onClick={(e) => e.stopPropagation()}
                      style={{ textAlign: "center", fontSize: "var(--fs-13)" }}
                    >
                      <BaseYearCell
                        unitRef={unit.unitRef}
                        isVacant={unit.isVacant}
                        value={tenantMeta[unit.unitRef]?.baseYear ?? null}
                        onChange={(v) => onBaseYearChange(unit.unitRef, v)}
                        readOnly={baseYearReadOnly}
                      />
                    </td>
                  )}
                  {!hideRent && (
                    <td style={{ textAlign: "right", fontSize: "var(--fs-13)", color: "var(--muted)", ...vacantCell(unit.annualRentPerSqft) }}>
                      {unit.annualRentPerSqft ? charge(unit.annualRentPerSqft, "Rent $/SF", `$${unit.annualRentPerSqft.toFixed(2)}`) : "—"}
                    </td>
                  )}
                  {!hideRent && <td style={{ textAlign: "right", fontSize: "var(--fs-13)", ...vacantCell(unit.baseRent) }}>{unit.baseRent ? charge(unit.baseRent, "Base rent / mo", money(unit.baseRent)) : "—"}</td>}
                  {!hideRent && !hideNNN && <td style={{ textAlign: "right", fontSize: "var(--fs-13)", ...vacantCell(unit.opexMonth) }}>{unit.opexMonth ? charge(unit.opexMonth, "Operating expense / mo", money(unit.opexMonth)) : "—"}</td>}
                  {!hideRent && !hideNNN && <td style={{ textAlign: "right", fontSize: "var(--fs-13)", ...vacantCell(unit.otherMonth) }}>{unit.otherMonth ? charge(unit.otherMonth, "Other expense / mo", money(unit.otherMonth)) : "—"}</td>}
                  {!hideRent && !hideNNN && <td style={{ textAlign: "right", fontSize: "var(--fs-13)", ...vacantCell(unit.reTaxMonth) }}>{unit.reTaxMonth ? charge(unit.reTaxMonth, "Real estate tax / mo", money(unit.reTaxMonth)) : "—"}</td>}
                  {!hideRent && (
                    <td style={{ textAlign: "right", fontSize: "var(--fs-13)", fontWeight: 600, ...vacantCell(unit.grossRentTotal) }}>
                      {unit.grossRentTotal ? charge(unit.grossRentTotal, "Gross / mo", money(unit.grossRentTotal)) : "—"}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr style={{ borderTop: "2px solid var(--border)", fontWeight: 700, fontSize: "var(--fs-13)" }}>
              <td colSpan={2} style={{ color: "var(--muted)", fontSize: "var(--fs-12)" }}>Totals</td>
              <td style={{ textAlign: "right" }}>{sqftFmt(totSqft)}</td>
              <td colSpan={showBaseYear ? 3 : 2} />
              {!hideRent && (
                <td style={{ textAlign: "right", color: "var(--muted)", fontWeight: 400, fontSize: "var(--fs-12)" }}>
                  {avgPerSf != null ? `$${avgPerSf.toFixed(2)}` : "—"}
                </td>
              )}
              {!hideRent && <td style={{ textAlign: "right" }}>{totBaseRent ? money(totBaseRent) : "—"}</td>}
              {!hideRent && !hideNNN && <td style={{ textAlign: "right" }}>{totCAM ? money(totCAM) : "—"}</td>}
              {!hideRent && !hideNNN && <td style={{ textAlign: "right" }}>{totOther ? money(totOther) : "—"}</td>}
              {!hideRent && !hideNNN && <td style={{ textAlign: "right" }}>{totRET ? money(totRET) : "—"}</td>}
              {!hideRent && <td style={{ textAlign: "right" }}>{totGross ? money(totGross) : "—"}</td>}
            </tr>
          </tfoot>
        </table>
      </div>
      {units.length > 10 && (
        <button
          className="linkBtn left"
          style={{ marginTop: 6, fontSize: "var(--fs-13)", color: "var(--muted)" }}
          onClick={() => setShowAll(!showAll)}
        >
          {showAll ? "Show fewer" : `Show all ${units.length} units`}
        </button>
      )}
    </div>
  );
}

// ─── Property Card ────────────────────────────────────────────────────────────

function PropertyCard({ prop, tenantMeta, onBaseYearChange, vacatingUnitRefs }: {
  prop: RentRollProperty;
  tenantMeta: Record<string, { baseYear?: number | string | null }>;
  onBaseYearChange: (unitRef: string, baseYear: number | string | null) => void;
  vacatingUnitRefs?: Set<string>;
}) {
  const { user } = useUser();
  const hideRent = user.id === "maint";
  const [open, setOpen] = useState(false);

  // Auto-expand and scroll into view when the URL hash points at one of our
  // units, or at this property (e.g. deep-linked from the Cash Sheet revenue).
  useEffect(() => {
    if (typeof window === "undefined" || !window.location.hash) return;
    const hash = window.location.hash.replace(/^#/, "");
    const propAnchor = `prop-${prop.propertyCode.toUpperCase()}`;
    const unitMatch = prop.units.some((u) => `unit-${u.unitRef.replace(/[^a-zA-Z0-9]/g, "-")}` === hash);
    if (unitMatch || hash === propAnchor) {
      setOpen(true);
      const target = hash === propAnchor ? propAnchor : hash;
      // Defer until after the row is rendered
      setTimeout(() => document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: hash === propAnchor ? "start" : "center" }), 60);
    }
  }, [prop]);

  const name            = propName(prop.propertyCode);
  const occupancyPct    = prop.totalSqft > 0 ? (prop.occupiedSqft / prop.totalSqft) * 100 : 0;
  const totalGross      = prop.units.reduce((s, u) => s + u.grossRentTotal, 0);

  // Data-integrity check: the rent roll's summed SF should match the building's
  // fixed GLA on file (property master). A gap beyond a small tolerance usually
  // means a missing / duplicated / mis-sized unit in the imported roll.
  const gla      = PROPERTY_DEFS.find((p) => p.id.toUpperCase() === prop.propertyCode.toUpperCase())?.sqft ?? 0;
  const sfDelta  = gla > 0 ? Math.round(prop.totalSqft) - gla : 0;
  const sfMismatch = gla > 0 && Math.abs(sfDelta) > SF_MISMATCH_TOLERANCE;
  const sfDeltaLabel = `${sfDelta > 0 ? "+" : "−"}${sqftFmt(Math.abs(sfDelta))}`;

  const expiringCount = prop.units.filter((u) => {
    if (u.isVacant) return false;
    if (u.baseRent === 0 && u.grossRentTotal === 0) return false;
    const d = parseRentDate(u.leaseTo);
    if (!d) return false;
    return daysUntil(d) <= 90;
  }).length;

  const escalatingCount = prop.units.filter((u) => {
    const esc = nextEscalation(u);
    if (!esc) return false;
    const d = parseRentDate(esc.date);
    return d ? daysUntil(d) <= 90 : false;
  }).length;

  return (
    <div
      id={`prop-${prop.propertyCode.toUpperCase()}`}
      className="card"
      // `relative` so the download can be positioned over the header without
      // being nested INSIDE it — a link inside a button is invalid markup, and
      // making the header a flex row instead collapsed it.
      style={{ padding: 0, overflow: "hidden", scrollMarginTop: 80, position: "relative" }}
    >
      {/* Card header */}
      <button
        className="linkBtn"
        onClick={() => setOpen(!open)}
        style={{ padding: "16px 20px", textAlign: "left", width: "100%" }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flex: 1, minWidth: 0, flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <code style={{ fontSize: "var(--fs-12)", color: "var(--muted)" }}>{prop.propertyCode}</code>
              <span style={{ fontWeight: 700, fontSize: 16 }}>{name}</span>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              {/* Colored % pill */}
              <span style={{
                padding: "3px 9px", borderRadius: 6,
                background: `color-mix(in srgb, ${occColor(occupancyPct)} 10%, transparent)`,
                color: occColor(occupancyPct),
                fontSize: "var(--fs-12)", fontWeight: 800, letterSpacing: "0.04em",
                fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap",
              }}>
                {Math.round(occupancyPct)}% OCC
              </span>
              {/* Mini horizontal occupancy bar */}
              <HoverCard title="Occupancy" style={{ display: "inline-flex", flexShrink: 0 }} rows={[
                { label: "Occupied", value: `${sqftFmt(prop.occupiedSqft)} sf`, color: occColor(occupancyPct) },
                { label: "Vacant", value: `${sqftFmt(prop.vacantSqft)} sf` },
              ]} footer={{ label: "Total", value: `${sqftFmt(prop.totalSqft)} sf` }}>
                <div style={{
                  width: 110, height: 8, borderRadius: 999,
                  background: "var(--tint-neutral-bg, rgba(15,23,42,0.08))", overflow: "hidden", flexShrink: 0,
                }}>
                  <div style={{
                    width: `${occupancyPct}%`, height: "100%",
                    background: occColor(occupancyPct),
                  }} />
                </div>
              </HoverCard>
              <span style={{ fontSize: "var(--fs-12)", color: "var(--muted)", whiteSpace: "nowrap" }}>
                {kSqft(prop.occupiedSqft)} / {kSqft(prop.totalSqft)} sf
              </span>
              {!hideRent && totalGross > 0 && (
                <span style={{ fontSize: "var(--fs-12)", color: "var(--muted)", whiteSpace: "nowrap" }}>
                  · ${Math.round(totalGross).toLocaleString()}/mo
                </span>
              )}
            </div>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              {sfMismatch && (
                <AlertBadge
                  label={`SF ≠ GLA ${sfDeltaLabel}`}
                  color="var(--c-b91c1c)"
                  bg="var(--tint-red-bg, rgba(220,38,38,0.08))"
                  border="var(--tint-red-line, rgba(220,38,38,0.28))"
                  title={`Roll ${sqftFmt(Math.round(prop.totalSqft))} SF vs GLA ${sqftFmt(gla)} SF — check the roll or the property master.`}
                />
              )}
              {expiringCount > 0 && (
                <AlertBadge
                  label={`${expiringCount} exp${expiringCount > 1 ? "s" : ""} ≤90d`}
                  color="var(--c-d97706)"
                  bg="var(--tint-amber-bg, rgba(217,119,6,0.08))"
                  border="var(--tint-amber-line, rgba(217,119,6,0.25))"
                />
              )}
              {escalatingCount > 0 && (
                <AlertBadge
                  label={`${escalatingCount} esc ≤90d`}
                  color="var(--c-0b4a7d)"
                  bg="var(--tint-brand-bg, rgba(11,74,125,0.08))"
                  border="var(--tint-brand-line, rgba(11,74,125,0.25))"
                />
              )}
            </div>
          </div>
          <span style={{ color: "var(--muted)", fontSize: 18, flexShrink: 0, marginRight: 26 }}>{open ? <ChevronUp size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /> : <ChevronDown size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} />}</span>
        </div>
      </button>
      {/* This building's roll on its own, which is what a lender, a broker or
          an appraiser asks for — the portfolio export makes them find it.
          Positioned OVER the header rather than inside it: an <a> nested in a
          <button> is invalid, and the header's own flex layout is load-bearing
          (the chevron reserves room for this to sit beside it). Hidden from
          the maintenance persona with every other lease financial here. */}
      {!hideRent && (
        <a
          href={`/api/rentroll/property/export?code=${encodeURIComponent(prop.propertyCode)}`}
          title={`Download ${name}'s rent roll as an Excel workbook`}
          aria-label={`Download ${name}'s rent roll`}
          style={{
            position: "absolute", top: 14, right: 16,
            display: "inline-flex", alignItems: "center", justifyContent: "center",
            width: 28, height: 28, borderRadius: 6,
            color: "var(--muted)", fontSize: 15, lineHeight: 1, textDecoration: "none",
          }}
        >
          ⤓
        </a>
      )}

      {open && (
        <div style={{ borderTop: "1px solid var(--border)", padding: "0 20px 20px" }}>
          {/* Occupancy bar */}
          {prop.totalSqft > 0 && (
            <div style={{ marginTop: 16, marginBottom: 8 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 6 }}>
                <span style={{ fontSize: "var(--fs-12)", color: "var(--muted)" }}>Occupancy</span>
                <span style={{
                  fontSize: "var(--fs-13)",
                  fontWeight: 700,
                  color: occupancyPct >= 90 ? "#16a34a" : occupancyPct >= 70 ? "#0b4a7d" : "#d97706",
                }}>
                  {occupancyPct.toFixed(1)}%
                </span>
                <span style={{ fontSize: "var(--fs-12)", color: "var(--muted)" }}>
                  ({sqftFmt(prop.occupiedSqft)} / {sqftFmt(prop.totalSqft)} sf)
                </span>
              </div>
              <div style={{ height: 6, borderRadius: 999, background: "var(--tint-neutral-bg, rgba(15,23,42,0.08))", overflow: "hidden" }}>
                <div style={{
                  height: "100%",
                  width: `${occupancyPct}%`,
                  borderRadius: 999,
                  background: occupancyPct >= 90 ? "#16a34a" : occupancyPct >= 70 ? "#0b4a7d" : "#d97706",
                }} />
              </div>
            </div>
          )}
          <div style={{ marginTop: 16 }}>
            <div style={{ fontSize: "var(--fs-12)", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--muted)", marginBottom: 10 }}>
              Tenants · {prop.units.length} {prop.units.length === 1 ? "unit" : "units"}
            </div>
            <UnitsTable units={prop.units} propertyCode={prop.propertyCode} hideNNN={KH_CODES.has(prop.propertyCode.toUpperCase()) || prop.propertyCode.toUpperCase() === "4900"} tenantMeta={tenantMeta} onBaseYearChange={onBaseYearChange} vacatingUnitRefs={vacatingUnitRefs} />
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Alerts Panel ─────────────────────────────────────────────────────────────

type FloorplanRef = { url: string; name: string; contentType: string };

function AlertsPanel({ rentroll }: { rentroll: RentRollData }) {
  // A vacancy row opens its unit page — where its floor plan is uploaded
  // (owner: "i need to import some floor plans").
  const router = useRouter();
  const [expOpen, setExpOpen] = useState(false);
  const [vacOpen, setVacOpen] = useState(false);
  // Floorplans per unit (private-store summary), so the Vacancy Summary can
  // surface a vacant suite's floorplan for leasing at a glance.
  const [floorplans, setFloorplans] = useState<Record<string, FloorplanRef>>({});
  useEffect(() => {
    let alive = true;
    fetch("/api/suites/summary", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (!alive) return;
        const out: Record<string, FloorplanRef> = {};
        for (const [ref, s] of Object.entries((j.suites ?? {}) as Record<string, { floorplan: FloorplanRef | null }>)) {
          if (s.floorplan) out[ref] = s.floorplan;
        }
        setFloorplans(out);
      })
      .catch(() => { /* ignore */ });
    return () => { alive = false; };
  }, []);

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  type AlertRow = {
    propertyCode: string;
    unit: RentRollUnit;
    days: number;
  };

  type VacancyRow = {
    propertyCode: string;
    unit: RentRollUnit;
  };

  const expirations: AlertRow[] = [];
  const escalations: AlertRow[] = [];
  const vacancies: VacancyRow[] = [];

  for (const prop of rentroll.properties) {
    for (const unit of prop.units) {
      if (unit.isVacant) {
        vacancies.push({ propertyCode: prop.propertyCode, unit });
      }
      if (prop.propertyCode !== "4900" && !unit.isVacant && unit.leaseTo && (unit.baseRent > 0 || unit.grossRentTotal > 0)) {
        const d = parseRentDate(unit.leaseTo);
        if (d) {
          const days = daysUntil(d);
          if (days <= 90) expirations.push({ propertyCode: prop.propertyCode, unit, days });
        }
      }
      const nextEsc = nextEscalation(unit);
      if (nextEsc) {
        const d = parseRentDate(nextEsc.date);
        if (d) {
          const days = daysUntil(d);
          if (days <= 90) escalations.push({ propertyCode: prop.propertyCode, unit, days });
        }
      }
    }
  }

  expirations.sort((a, b) => a.days - b.days);
  escalations.sort((a, b) => a.days - b.days);

  const totalVacantSqft = vacancies.reduce((s, v) => s + v.unit.sqft, 0);

  if (!expirations.length && !escalations.length && !vacancies.length) return null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      {expirations.length > 0 && (
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <button
            className="linkBtn"
            onClick={() => setExpOpen(!expOpen)}
            style={{ padding: "14px 20px", textAlign: "left", width: "100%" }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ marginBottom: 0, fontSize: "var(--fs-11)", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--muted)" }}>
                {expirations.some((e) => e.days < 0)
                  ? "Expired / Expiring within 90 Days"
                  : "Expiring within 90 Days"}
              </div>
              <span style={{ color: "var(--muted)", fontSize: 18, flexShrink: 0, marginLeft: 12 }}>{expOpen ? <ChevronUp size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /> : <ChevronDown size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} />}</span>
            </div>
          </button>
          {expOpen && (
            <div style={{ borderTop: "1px solid var(--border)", padding: "0 20px 20px" }}>
              <div className="tableWrap" style={{ marginTop: 16 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Property</th>
                      <th>Tenant</th>
                      <th>Unit</th>
                      <th style={{ textAlign: "right" }}>Sq Ft</th>
                      <th>Expires</th>
                      <th style={{ textAlign: "right" }}>Base Rent/mo</th>
                      <th style={{ textAlign: "right" }}>Gross/mo</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expirations.map(({ propertyCode, unit, days }, i) => {
                      const status = leaseStatus(unit.leaseTo);
                      return (
                        <tr key={i} style={{ background: days < 0 || days <= 30 ? "var(--tint-red-bg, rgba(220,38,38,0.10))" : days <= 60 ? "rgba(234,88,12,0.10)" : "var(--tint-amber-bg, rgba(217,119,6,0.10))" }}>
                          <td style={{ fontSize: "var(--fs-13)" }}>
                            <div style={{ fontWeight: 600 }}>{propName(propertyCode)}</div>
                            <div style={{ fontSize: "var(--fs-11)", color: "var(--muted)" }}>{propertyCode}</div>
                          </td>
                          <td style={{ fontWeight: 600 }}>{unit.occupantName}</td>
                          <td><code style={{ fontSize: "var(--fs-12)" }}>{unit.unitRef}</code></td>
                          <td style={{ textAlign: "right", fontSize: "var(--fs-13)" }}>{sqftFmt(unit.sqft)}</td>
                          <td style={{ fontSize: "var(--fs-13)" }}>{formatDate(unit.leaseTo)}</td>
                          <td style={{ textAlign: "right", fontSize: "var(--fs-13)" }}>{unit.baseRent ? money(unit.baseRent) : "—"}</td>
                          <td style={{ textAlign: "right", fontSize: "var(--fs-13)", fontWeight: 600 }}>{unit.grossRentTotal ? money(unit.grossRentTotal) : "—"}</td>
                          <td>
                            <AlertBadge label={days < 0 ? "Expired" : `${days}d`} color={status.color} bg={status.bg} border={status.border} />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {vacancies.length > 0 && (
        <div className="card" style={{ padding: 0, overflow: "hidden" }}>
          <button
            className="linkBtn"
            onClick={() => setVacOpen(!vacOpen)}
            style={{ padding: "14px 20px", textAlign: "left", width: "100%" }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div style={{ fontSize: "var(--fs-11)", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.08em", color: "var(--muted)" }}>
                Vacancy Summary
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 12, flexShrink: 0 }}>
                <span style={{ fontSize: "var(--fs-12)", color: "var(--muted)" }}>
                  {vacancies.length} unit{vacancies.length !== 1 ? "s" : ""} · {sqftFmt(totalVacantSqft)} sf vacant
                </span>
                <span style={{ color: "var(--muted)", fontSize: 18 }}>{vacOpen ? <ChevronUp size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /> : <ChevronDown size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} />}</span>
              </div>
            </div>
          </button>
          {vacOpen && (() => {
            const OW_CODES = new Set(["4900"]);
            const vacGroups: { label: string; codes: Set<string> }[] = [
              { label: "JV III LLC",        codes: JV_III_CODES },
              { label: "NI LLC",            codes: NI_LLC_CODES },
              { label: "Shopping Centers",  codes: SC_CODES },
              { label: "Korman Homes",      codes: KH_CODES },
              { label: "The Office Works",  codes: OW_CODES },
            ];
            const allKnown = new Set([...JV_III_CODES, ...NI_LLC_CODES, ...SC_CODES, ...KH_CODES, ...OW_CODES]);
            const groupedRows = vacGroups.map(({ label, codes }) => ({
              label,
              rows: vacancies.filter(v => codes.has(v.propertyCode.toUpperCase())),
            })).filter(g => g.rows.length > 0);
            const otherRows = vacancies.filter(v => !allKnown.has(v.propertyCode.toUpperCase()));
            if (otherRows.length > 0) groupedRows.push({ label: "Other", rows: otherRows });

            return (
              <div style={{ borderTop: "1px solid var(--border)", padding: "0 20px 16px" }}>
                <div className="tableWrap" style={{ marginTop: 12 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Property</th>
                        <th>Unit</th>
                        <th>Floorplan</th>
                        <th style={{ textAlign: "right" }}>Sq Ft</th>
                      </tr>
                    </thead>
                    <tbody>
                      {groupedRows.map(({ label, rows }) => {
                        const groupSqft = rows.reduce((s, r) => s + r.unit.sqft, 0);
                        return (
                          <>
                            <tr key={`hdr-${label}`} style={{ background: "var(--tint-neutral-bg, rgba(15,23,42,0.04))" }}>
                              <td colSpan={3} style={{ fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)", paddingTop: 6, paddingBottom: 6 }}>{label}</td>
                              <td style={{ textAlign: "right", fontSize: "var(--fs-11)", color: "var(--muted)", paddingTop: 6, paddingBottom: 6 }}>{rows.length} unit{rows.length !== 1 ? "s" : ""} · {sqftFmt(groupSqft)} sf</td>
                            </tr>
                            {rows.map(({ propertyCode, unit }, i) => {
                              const fp = floorplans[unit.unitRef];
                              return (
                              <tr key={`${label}-${i}`}
                                onClick={() => router.push(`/units/${encodeURIComponent(unit.unitRef)}`)}
                                title="Open the unit page"
                                style={{ background: "var(--tint-neutral-faint, rgba(15,23,42,0.012))", cursor: "pointer" }}
                                onMouseEnter={(e) => { (e.currentTarget as HTMLElement).style.filter = "brightness(0.97)"; }}
                                onMouseLeave={(e) => { (e.currentTarget as HTMLElement).style.filter = ""; }}>
                                <td style={{ fontSize: "var(--fs-13)", paddingLeft: 20 }}>{propName(propertyCode)}</td>
                                <td><code style={{ fontSize: "var(--fs-12)" }}>{unit.unitRef}</code></td>
                                <td>
                                  {fp ? (
                                    <a href={blobSrc(fp.url)} target="_blank" rel="noreferrer" title={fp.name}
                                      onClick={(e) => e.stopPropagation()}
                                      style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "var(--fs-12)", fontWeight: 600, color: "var(--c-0b4a7d)", textDecoration: "none" }}>
                                      {fp.contentType.startsWith("image/") ? (
                                        <img src={blobSrc(fp.url)} alt="" loading="lazy"
                                          style={{ width: 34, height: 26, objectFit: "cover", borderRadius: 4, border: "1px solid var(--border)" }} />
                                      ) : <FileText size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} />}
                                      View
                                    </a>
                                  ) : (
                                    <span style={{ fontSize: "var(--fs-12)", fontWeight: 600, color: "var(--muted)" }}>+ Add</span>
                                  )}
                                </td>
                                <td style={{ textAlign: "right", fontSize: "var(--fs-13)" }}>{sqftFmt(unit.sqft)}</td>
                              </tr>
                              );
                            })}
                          </>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {escalations.length > 0 && (
        <div className="card">
          <SectionLabel>Upcoming Escalations within 90 Days</SectionLabel>
          <div className="tableWrap" style={{ marginTop: 0 }}>
            <table>
              <thead>
                <tr>
                  <th>Property</th>
                  <th>Tenant</th>
                  <th>Unit</th>
                  <th style={{ textAlign: "right" }}>Sq Ft</th>
                  <th>Escalation Date</th>
                  <th style={{ textAlign: "right" }}>Current Rent</th>
                  <th style={{ textAlign: "right" }}>New Rent</th>
                  <th style={{ textAlign: "right" }}>Change</th>
                </tr>
              </thead>
              <tbody>
                {escalations.map(({ propertyCode, unit, days }, i) => {
                  const esc    = nextEscalation(unit)!;
                  const change = esc.amount - unit.baseRent;
                  return (
                    <tr key={i} style={{ background: "var(--tint-amber-faint, rgba(217,119,6,0.03))" }}>
                      <td style={{ fontSize: "var(--fs-13)" }}>
                        <div style={{ fontWeight: 600 }}>{propName(propertyCode)}</div>
                        <div style={{ fontSize: "var(--fs-11)", color: "var(--muted)" }}>{propertyCode}</div>
                      </td>
                      <td style={{ fontWeight: 600 }}>{unit.occupantName}</td>
                      <td><code style={{ fontSize: "var(--fs-12)" }}>{unit.unitRef}</code></td>
                      <td style={{ textAlign: "right", fontSize: "var(--fs-13)" }}>{sqftFmt(unit.sqft)}</td>
                      <td style={{ fontSize: "var(--fs-13)" }}>
                        <div style={{ fontWeight: 600 }}>{formatDate(esc.date)}</div>
                        <div style={{ fontSize: "var(--fs-11)", color: "var(--c-d97706)" }}>{days}d away</div>
                      </td>
                      <td style={{ textAlign: "right", fontSize: "var(--fs-13)" }}>{money(unit.baseRent)}</td>
                      <td style={{ textAlign: "right", fontSize: "var(--fs-13)", fontWeight: 700 }}>{money(esc.amount)}</td>
                      <td style={{ textAlign: "right", fontSize: "var(--fs-13)", color: change >= 0 ? "var(--c-16a34a)" : "var(--c-dc2626)", fontWeight: 600 }}>
                        {change >= 0 ? "+" : ""}{money(change)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── Occupancy / Rent stacked bar chart ───────────────────────────────────────

type ChartMetric = "occupancy" | "rent";

const CHART_METRICS: { key: ChartMetric; label: string }[] = [
  { key: "occupancy", label: "Occupancy" },
  { key: "rent",      label: "Rent Breakdown" },
];

// Stacked-segment definitions per metric — drives both the bars and the legend.
const METRIC_SEGMENTS: Record<ChartMetric, { key: string; label: string; color: string }[]> = {
  occupancy: [
    { key: "occ", label: "Occupied", color: "var(--c-16a34a)" },
    { key: "vac", label: "Vacant",   color: "var(--c-cbd5e1)" },
  ],
  rent: [
    { key: "base",  label: "Base Rent", color: "var(--c-0b4a7d)" },
    { key: "cam",   label: "CAM",       color: "var(--c-0d9488)" },
    { key: "ret",   label: "RE Tax",    color: "var(--c-d97706)" },
    { key: "other", label: "Other",     color: "var(--c-94a3b8)" },
  ],
};

const PORTFOLIO_GROUPS: { key: string; label: string; codes: Set<string> }[] = [
  { key: "jv3", label: "JV III LLC",       codes: JV_III_CODES },
  { key: "ni",  label: "NI LLC",           codes: NI_LLC_CODES },
  { key: "sc",  label: "Shopping Centers", codes: SC_CODES },
  { key: "kh",  label: "Korman Homes",     codes: KH_CODES },
  { key: "ow",  label: "The Office Works", codes: CATEGORY_OW_CODES },
];

function moneyShort(n: number): string {
  if (n >= 1_000_000) return `$${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `$${(n / 1_000).toFixed(0)}K`;
  return `$${Math.round(n)}`;
}

type ChartSegment = { key: string; label: string; value: number; color: string };
type ChartBar = { key: string; label: string; fullName: string; segments: ChartSegment[]; total: number };

function OccupancyChart({ rentroll, categoryFilter }: { rentroll: RentRollData; categoryFilter: CategoryFilter }) {
  const [metric, setMetric] = useState<ChartMetric>("occupancy");
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const [hover, setHover] = useState<{ x: number; y: number; bar: ChartBar; seg: ChartSegment } | null>(null);

  // One bar per portfolio group when the "All" filter is active; otherwise
  // one bar per individual property in the filtered set.
  const bars: ChartBar[] = useMemo(() => {
    type Source = { key: string; label: string; fullName: string; props: RentRollProperty[] };
    const sources: Source[] = categoryFilter === "All"
      ? PORTFOLIO_GROUPS
          .map((g) => ({
            key: g.key,
            label: g.label,
            fullName: g.label,
            props: rentroll.properties.filter((p) => g.codes.has(p.propertyCode.toUpperCase())),
          }))
          .filter((s) => s.props.length > 0)
      : rentroll.properties.map((p) => ({
          key: p.propertyCode,
          label: p.propertyCode,
          fullName: propName(p.propertyCode),
          props: [p],
        }));

    const defs = METRIC_SEGMENTS[metric];
    return sources
      .map((s): ChartBar => {
        const raw: Record<string, number> = {};
        if (metric === "occupancy") {
          raw.occ = s.props.reduce((a, p) => a + p.occupiedSqft, 0);
          raw.vac = s.props.reduce((a, p) => a + p.vacantSqft, 0);
        } else {
          raw.base = raw.cam = raw.ret = raw.other = 0;
          for (const p of s.props) for (const u of p.units) {
            raw.base += u.baseRent; raw.cam += u.opexMonth;
            raw.ret += u.reTaxMonth; raw.other += u.otherMonth;
          }
        }
        const segments: ChartSegment[] = defs
          .map((d) => ({ key: d.key, label: d.label, color: d.color, value: raw[d.key] ?? 0 }))
          .filter((seg) => seg.value > 0);
        const total = segments.reduce((a, seg) => a + seg.value, 0);
        return { key: s.key, label: s.label, fullName: s.fullName, segments, total };
      })
      .filter((b) => b.total > 0);
  }, [rentroll, categoryFilter, metric]);

  const chartMax = Math.max(1, ...bars.map((b) => b.total));
  const chartTotal = bars.reduce((s, b) => s + b.total, 0);
  const chartHeight = 200;
  const isMoney = metric !== "occupancy";
  // Occupancy is shown as a percentage: every bar is full height and the
  // segments split it into occupied vs vacant share.
  const normalized = metric === "occupancy";
  const fmt = (n: number) => (isMoney ? moneyShort(n) : `${sqftFmt(Math.round(n))} sf`);
  const legend = METRIC_SEGMENTS[metric];

  return (
    <div style={{ marginTop: 18, paddingTop: 18, borderTop: "1px solid var(--border)" }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
        <div>
          <div style={{ fontWeight: 700, fontSize: 16 }}>
            {CHART_METRICS.find((m) => m.key === metric)!.label}
          </div>
          <div className="muted small" style={{ marginTop: 2 }}>
            {categoryFilter === "All" ? "By portfolio group" : "By property"}
            {metric === "occupancy" ? " · % occupied" : " · monthly $"}
          </div>
        </div>
        {/* Metric toggles */}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {CHART_METRICS.map(({ key, label }) => {
            const active = metric === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => { setMetric(key); setHover(null); }}
                style={{
                  padding: "5px 14px", borderRadius: 999, fontSize: "var(--fs-12)",
                  fontWeight: active ? 700 : 500, cursor: "pointer",
                  border: `1.5px solid ${active ? "var(--c-0b4a7d)" : "var(--border)"}`,
                  background: active ? "var(--tint-brand-bg, rgba(11,74,125,0.10))" : "transparent",
                  color: active ? "var(--c-0b4a7d)" : "var(--muted)",
                  fontFamily: "inherit", transition: "all 0.15s ease",
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {bars.length === 0 ? (
        <div className="muted small" style={{ padding: "24px 0", textAlign: "center" }}>
          No data for the selected metric.
        </div>
      ) : (
        <>
          <div
            ref={wrapRef}
            style={{ display: "flex", alignItems: "flex-end", gap: 8, height: chartHeight + 34, paddingBottom: 34, position: "relative" }}
            onMouseLeave={() => setHover(null)}
          >
            {bars.map((bar) => {
              const barH = normalized ? chartHeight : (bar.total / chartMax) * chartHeight;
              const denom = normalized ? bar.total : chartMax;
              const occSeg = bar.segments.find((s) => s.key === "occ");
              const topLabel = normalized
                ? `${(((occSeg?.value ?? 0) / bar.total) * 100).toFixed(1)}%`
                : isMoney && chartTotal > 0
                  ? `${fmt(bar.total)} (${Math.round((bar.total / chartTotal) * 100)}%)`
                  : fmt(bar.total);
              return (
                <div key={bar.key}
                  style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end", height: chartHeight, position: "relative" }}>
                  <div style={{ display: "flex", flexDirection: "column-reverse", width: "62%", maxWidth: 56, height: barH, borderRadius: "4px 4px 0 0", overflow: "hidden", border: barH > 0 ? "1px solid rgba(15,23,42,0.12)" : "none" }}>
                    {bar.segments.map((seg) => {
                      const segH = (seg.value / denom) * chartHeight;
                      const isHovered = hover?.bar.key === bar.key && hover?.seg.key === seg.key;
                      return (
                        <div key={seg.key}
                          onMouseMove={(e) => {
                            const rect = wrapRef.current?.getBoundingClientRect();
                            if (!rect) return;
                            setHover({ x: e.clientX - rect.left, y: e.clientY - rect.top, bar, seg });
                          }}
                          style={{
                            height: segH,
                            background: seg.color,
                            cursor: "pointer",
                            filter: hover && !isHovered ? "brightness(0.88)" : "none",
                            transition: "filter 0.12s",
                          }}
                        />
                      );
                    })}
                  </div>
                  <div style={{ position: "absolute", bottom: barH + 3, fontSize: "var(--fs-9)", fontWeight: 700, color: "var(--text)", whiteSpace: "nowrap" }}>
                    {topLabel}
                  </div>
                  <div style={{ position: "absolute", bottom: -26, fontSize: "var(--fs-10)", fontWeight: 600, color: "var(--muted)", whiteSpace: "nowrap", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", textAlign: "center" }}>
                    {bar.label}
                  </div>
                </div>
              );
            })}
            {hover && (
              <div style={{
                position: "absolute",
                left: Math.min(hover.x + 14, 540),
                top: Math.max(hover.y - 8, 0),
                background: "rgba(15,23,42,0.94)", color: "#fff",
                padding: "8px 11px", borderRadius: 6, fontSize: "var(--fs-12)", fontWeight: 500,
                pointerEvents: "none", whiteSpace: "nowrap",
                boxShadow: "0 4px 14px rgba(15,23,42,0.25)", zIndex: 30, lineHeight: 1.5,
              }}>
                <div style={{ fontWeight: 700, marginBottom: 4 }}>{hover.bar.fullName}</div>
                <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                  <span style={{ width: 8, height: 8, background: hover.seg.color, borderRadius: 2 }} />
                  <span>{hover.seg.label}: <b>{fmt(hover.seg.value)}</b></span>
                </div>
                <div style={{ opacity: 0.85, marginTop: 2 }}>
                  {((hover.seg.value / hover.bar.total) * 100).toFixed(1)}% of {fmt(hover.bar.total)} total
                </div>
              </div>
            )}
          </div>

          {/* Legend */}
          <div style={{ display: "flex", flexWrap: "wrap", gap: 14, marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--border)" }}>
            {legend.map((seg) => (
              <div key={seg.key} style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "var(--fs-11)" }}>
                <span style={{ width: 12, height: 12, background: seg.color, borderRadius: 3 }} />
                <span style={{ fontWeight: 600 }}>{seg.label}</span>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ─── Portfolio Group ──────────────────────────────────────────────────────────

function PortfolioGroup({ name, props, tenantMeta, onBaseYearChange, vacatingUnitRefs }: {
  name: string;
  props: RentRollProperty[];
  tenantMeta: Record<string, { baseYear?: number | string | null }>;
  onBaseYearChange: (unitRef: string, baseYear: number | string | null) => void;
  vacatingUnitRefs?: Set<string>;
}) {
  if (!props.length) return null;
  const totalSqft    = props.reduce((s, p) => s + p.totalSqft,    0);
  const occupiedSqft = props.reduce((s, p) => s + p.occupiedSqft, 0);
  const vacantSqft   = props.reduce((s, p) => s + p.vacantSqft,   0);
  const gross        = props.reduce((s, p) => s + p.units.reduce((u, unit) => u + unit.grossRentTotal, 0), 0);
  const pct          = totalSqft > 0 ? (occupiedSqft / totalSqft) * 100 : 0;

  return (
    <div>
      {/* Portfolio header */}
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 16, marginBottom: 10, flexWrap: "wrap" }}>
        <div style={{ fontSize: "var(--fs-14)", fontWeight: 800, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text)" }}>
          {name} <span style={{ fontWeight: 600, color: "var(--muted)" }}>({props.length})</span>
        </div>
        <div style={{ display: "flex", gap: 16, fontSize: "var(--fs-12)", color: "var(--muted)", flexWrap: "wrap" }}>
          <span><b style={{ fontWeight: 700, color: "var(--text)" }}>{sqftFmt(totalSqft)}</b> Total SF</span>
          <span><b style={{ fontWeight: 700, color: "var(--text)" }}>{sqftFmt(occupiedSqft)}</b> Occupied</span>
          {vacantSqft > 0 && <span><b style={{ fontWeight: 700, color: "var(--text)" }}>{sqftFmt(vacantSqft)}</b> Vacant</span>}
          <span><b style={{ fontWeight: 700, color: pct >= 90 ? "#16a34a" : pct >= 70 ? "#0b4a7d" : "#d97706" }}>{pct.toFixed(1)}%</b> Occ</span>
          {gross > 0 && <span><b style={{ fontWeight: 700, color: "var(--text)" }}>${Math.round(gross).toLocaleString()}</b>/mo Gross</span>}
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {props.map(p => <PropertyCard key={p.propertyCode} prop={p} tenantMeta={tenantMeta} onBaseYearChange={onBaseYearChange} vacatingUnitRefs={vacatingUnitRefs} />)}
      </div>
    </div>
  );
}

// ─── Main Page ────────────────────────────────────────────────────────────────

export default function RentRollPage() {
  const { user } = useUser();
  const [rawRentroll, setRawRentroll] = useState<RentRollData | null>(null);
  const [loading, setLoading]   = useState(true);
  const [currentMonthKey, setCurrentMonthKey] = useState("");
  const [snapshotList, setSnapshotList] = useState<import("../../lib/rentroll/snapshot").RentRollSnapshotSummary[]>([]);
  const [showFixLists, setShowFixLists] = useState(false);
  const [reportMonth, setReportMonth] = useState<string>(""); // "" = current; otherwise YYYY-MM
  // Full rent roll for the selected historical month. Null when viewing
  // "Current" (then the page renders rawRentroll instead).
  const [monthRentroll, setMonthRentroll] = useState<RentRollData | null>(null);
  // Properties the selected month's own import did not carry, shown from an
  // earlier month's roll (code → "YYYY-MM").
  const [carriedFrom, setCarriedFrom] = useState<Record<string, string>>({});
  const [monthLoading, setMonthLoading] = useState(false);
  // Deleting a month's import (it lived on Rent Roll Trends, removed — owner:
  // "nobody uses it"). The whole month (?all=1), then a reload.
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  async function deleteMonth(month: string) {
    setDeleting(true); setDeleteError(null);
    try {
      const res = await fetch(`/api/rentroll/history/${month}?all=1`, { method: "DELETE" });
      if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? `Delete failed (${res.status})`);
      window.location.href = "/rentroll";
    } catch (e) {
      setDeleteError(e instanceof Error ? e.message : "Delete failed");
      setDeleting(false);
    }
  }
  // When we've just imported a month, the fresh roll lives in this ref so the
  // per-month effect shows it straight from the upload response instead of
  // re-reading storage (which can briefly lag and flash all-$0 right after an
  // import, especially for the person who did the import).
  const justImportedRef = useRef<{ month: string; data: RentRollData } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadNote, setUploadNote] = useState<string | null>(null);
  // Success banner shown after the post-import auto-reload (handed off via
  // sessionStorage so it survives the reload). Auto-dismisses after a few sec.
  const [importedFlash, setImportedFlash] = useState<string | null>(null);
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(RENTROLL_IMPORTED_KEY);
      if (!raw) return;
      sessionStorage.removeItem(RENTROLL_IMPORTED_KEY);
      const { msg, at, changes, rollChanges } = JSON.parse(raw) as { msg?: string; at?: number; changes?: { newTenants: ChangeRow[]; vacated: ChangeRow[] } | null; rollChanges?: RollChanges | null };
      // Ignore a stale hand-off (e.g. an old tab restored much later).
      if (msg && at && Date.now() - at < 60_000) {
        setImportedFlash(msg);
        if (changes && (changes.newTenants?.length || changes.vacated?.length)) setUploadChanges(changes);
        if (rollChanges) { setRollChanges(rollChanges); setShowRollChanges(true); }
        const t = setTimeout(() => setImportedFlash(null), 8000);
        return () => clearTimeout(t);
      }
    } catch { /* no flash */ }
  }, []);
  type ChangeRow = { propertyCode: string; unitRef: string; occupantName: string; sqft: number; leaseTo: string | null };
  const [uploadChanges, setUploadChanges] = useState<{ newTenants: ChangeRow[]; vacated: ChangeRow[] } | null>(null);
  // WHAT THE LAST IMPORT CHANGED (lib/rentroll/importDiff.ts) — pops up after
  // an import, and reopens from "What changed" on the meta line.
  const [rollChanges, setRollChanges] = useState<RollChanges | null>(null);
  const [showRollChanges, setShowRollChanges] = useState(false);
  useEffect(() => {
    fetch("/api/rentroll?lastChanges=1", { cache: "no-store" }).then((r) => r.json())
      .then((j) => { if (j?.changes) setRollChanges((cur) => cur ?? j.changes); }).catch(() => {});
  }, []);
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>(user.defaultRentRollCategory as CategoryFilter);
  // Re-apply persona default when the active user changes (until the user clicks a different chip)
  useEffect(() => { setCategoryFilter(user.defaultRentRollCategory as CategoryFilter); }, [user.id, user.defaultRentRollCategory]);
  const [generatingReport, setGeneratingReport] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [tenantMeta, setTenantMeta] = useState<Record<string, { baseYear?: number | string | null }>>({});
  const [dbaByCode, setDbaByCode] = useState<Record<string, Record<string, string>>>({});
  const [baseYearResets, setBaseYearResets] = useState<Record<string, { resetDate: string; originalBaseYear: number | null; newBaseYear: number; notes?: string }>>({});
  const [vacatingMatchers, setVacatingMatchers] = useState<{ unitRefs: Set<string>; names: Set<string> }>({ unitRefs: new Set(), names: new Set() });

  useEffect(() => {
    fetch("/api/tenant-meta").then((r) => r.json()).then((j) => setTenantMeta(j.tenantMeta ?? {})).catch(() => {});
    fetch("/api/centers/dba").then((r) => r.json()).then((j) => setDbaByCode(j.dbaByCode ?? {})).catch(() => {});
    fetch("/api/base-year-resets").then((r) => r.json()).then((j) => setBaseYearResets(j.resets ?? {})).catch(() => {});
    fetch("/api/leasing-activity").then((r) => r.json()).then((j) => {
      const list = (j?.leasingActivity?.tenantsVacating ?? []) as { unitRef?: string; tenant?: string }[];
      setVacatingMatchers({
        unitRefs: new Set(list.map(v => v.unitRef ?? "").filter(Boolean)),
        names:    new Set(list.map(v => (v.tenant ?? "").toLowerCase().trim()).filter(Boolean)),
      });
    }).catch(() => {});
  }, []);

  // Build the set of unit refs whose tenant is currently flagged Vacating
  // (matched either by unitRef link or by tenant-name match).
  const vacatingUnitRefs = useMemo(() => {
    const out = new Set<string>(vacatingMatchers.unitRefs);
    if (rawRentroll && vacatingMatchers.names.size > 0) {
      for (const p of rawRentroll.properties) {
        for (const u of p.units) {
          if (vacatingMatchers.names.has((u.occupantName ?? "").toLowerCase().trim())) out.add(u.unitRef);
        }
      }
    }
    return out;
  }, [rawRentroll, vacatingMatchers]);

  async function updateBaseYear(unitRef: string, baseYear: number | string | null) {
    // Optimistic update
    setTenantMeta((prev) => {
      const next = { ...prev };
      const cur = { ...(next[unitRef] ?? {}) };
      if (baseYear === null) delete cur.baseYear; else cur.baseYear = baseYear;
      if (Object.keys(cur).length === 0) delete next[unitRef]; else next[unitRef] = cur;
      return next;
    });
    try {
      await fetch("/api/tenant-meta", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ unitRef, baseYear }),
      });
    } catch { /* surface a toast later if needed */ }
  }

  const MONTHS_SHORT = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];

  async function handleStatusReport() {
    const isHistorical = !!reportMonth;
    if (!isHistorical && (!categoryRentroll || !filteredRentroll)) return;
    setGeneratingReport(true);
    try {
      const requestBody: any = { category: categoryFilter, tenantMeta };
      if (isHistorical) {
        requestBody.month = reportMonth;
      } else {
        let reportProps = categoryRentroll!.properties;
        // The Office status report also includes The Office Works (4900), even
        // though 4900 is its own category tab elsewhere.
        if (categoryFilter === "Office") {
          const has4900 = reportProps.some((p) => p.propertyCode.toUpperCase() === "4900");
          const ow = filteredRentroll!.properties.find((p) => p.propertyCode.toUpperCase() === "4900");
          if (ow && !has4900) reportProps = [...reportProps, ow];
        }
        requestBody.properties = reportProps;
        requestBody.reportFrom = filteredRentroll!.reportFrom;
      }
      const res = await fetch("/api/status-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(requestBody),
      });
      if (!res.ok) throw new Error("Failed to generate report");
      const blob = await res.blob();
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      let period: string;
      if (isHistorical) {
        const [yy, mm] = reportMonth.split("-");
        period = `${MONTHS_SHORT[parseInt(mm) - 1]}-${yy.slice(2)}`;
      } else {
        const m = filteredRentroll!.reportFrom.match(/^(\d{1,2})\/\d+\/(\d{4})$/);
        period = m ? `${MONTHS_SHORT[parseInt(m[1]) - 1]}-${m[2].slice(2)}` : "";
      }
      a.href     = url;
      a.download = `${categoryFilter} - ${period} Status Report.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      console.error(e);
    } finally {
      setGeneratingReport(false);
    }
  }

  // Load the selected month's full snapshot so the pills, graphs and table
  // all follow the dropdown. "" → Current, handled by rawRentroll below.
  useEffect(() => {
    if (!reportMonth) {
      setMonthRentroll(null);
      setMonthLoading(false);
      return;
    }
    // Just imported this month? Show the fresh roll from the upload response and
    // skip the storage read entirely, so it can't be masked by a stale snapshot.
    if (justImportedRef.current && justImportedRef.current.month === reportMonth) {
      setMonthRentroll(justImportedRef.current.data);
      setMonthLoading(false);
      justImportedRef.current = null;
      return;
    }
    let alive = true;
    setMonthLoading(true);
    fetch(`/api/rentroll/history/${reportMonth}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive) { setMonthRentroll(j?.rentroll ?? null); setCarriedFrom(j?.carriedFrom ?? {}); } })
      .catch(() => { if (alive) setMonthRentroll(null); })
      .finally(() => { if (alive) setMonthLoading(false); });
    return () => { alive = false; };
  }, [reportMonth]);

  // Load existing rent roll on mount
  useEffect(() => {
    fetch("/api/rentroll", { cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        setRawRentroll(data.rentroll ?? null);
        setLoading(false);
      })
      .catch(() => setLoading(false));
    fetch("/api/rentroll/history", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        const snaps = (j.snapshots ?? []) as import("../../lib/rentroll/snapshot").RentRollSnapshotSummary[];
        setSnapshotList(snaps);
        setCurrentMonthKey(j.currentMonth ?? "");
        // Deep link (?month=YYYY-MM, e.g. from the Cash Sheet) wins when a
        // snapshot exists for it; otherwise default the period to the most
        // recent month (snapshots are sorted ascending). "Current" and the
        // latest month are the same roll, so newest month is the default.
        const wantMonth = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("month") : null;
        if (wantMonth && snaps.some((s) => s.month === wantMonth)) {
          setReportMonth(wantMonth);
        } else if (snaps.length > 0) {
          // The month holding the most recent IMPORT — not simply the last
          // month: a roll dated ahead of the day it was imported does not
          // outrank a later import (lib/rentroll/snapshot.ts importRank).
          setReportMonth((prev) => prev || j.currentMonth || snaps[snaps.length - 1].month);
        }
      })
      .catch(() => {});
  }, []);

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    await importFile(file);
  }

  // Drag-and-drop onto the import card — accepts the same .xls/.xlsx rent roll.
  function onDropFile(e: React.DragEvent) {
    e.preventDefault();
    setDragging(false);
    if (uploading) return;
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (!/\.(xlsx|xls)$/i.test(file.name)) {
      setUploadError("Please drop the Commercial Rent Roll as a .xls or .xlsx file.");
      return;
    }
    void importFile(file);
  }

  async function importFile(file: File) {
    setUploading(true);
    setUploadError(null);
    setUploadNote(null);
    try {
      const fileBase64 = await fileToBase64(file);
      const res = await fetch("/api/rentroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ fileBase64, uploadedBy: user.label }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error ?? "Upload failed");

      // When the imported roll isn't the newest month it's filed to history and
      // the more-recent roll stays current — say so, so the unchanged on-screen
      // roll isn't surprising.
      const importedMonth: string | undefined = data.imported?.month;
      const later: string[] = data.imported?.laterMonths ?? [];
      const laterNote = later.length
        ? ` A roll dated ${later.join(", ")} was imported earlier; this import is now the current roll, but ${later.length === 1 ? "that month still shows" : "those months still show"} the older file — pick ${later.length === 1 ? "it" : "each"} in the month list and delete ${later.length === 1 ? "it" : "them"} if ${later.length === 1 ? "it was" : "they were"} imported by mistake.`
        : "";
      const successMsg = (data.imported && data.imported.becameCurrent === false)
        ? `Imported ${data.imported.month} into history. ${data.currentMonth} remains the current rent roll.`
        : importedMonth
          ? `Imported ${importedMonth} — now showing as the current rent roll.${laterNote}`
          : "Rent roll imported.";

      // Auto-refresh so the import is unmistakably visible: hand the success
      // banner off through sessionStorage, then hard-reload the page. On reload
      // the mount effects re-fetch the freshly-written current roll from scratch
      // (no all-$0 flash — the snapshot is already persisted) and the green
      // "imported" banner shows at the top.
      const changes = data.changes && (data.changes.newTenants?.length || data.changes.vacated?.length) ? data.changes : null;
      try { sessionStorage.setItem(RENTROLL_IMPORTED_KEY, JSON.stringify({ msg: successMsg, at: Date.now(), changes, rollChanges: data.rollChanges ?? null })); } catch { /* non-fatal */ }
      window.location.reload();
      return;
    } catch (err: any) {
      setUploadError(err?.message ?? "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  // No persona property scope — everyone sees all properties; default category filter is applied per persona instead.
  // The page renders the selected month's snapshot. For the latest month
  // (the default) we fall back to the already-loaded current roll while its
  // snapshot fetches, so there's no flicker; older months show Loading.
  const latestMonth = currentMonthKey || (snapshotList.length ? snapshotList[snapshotList.length - 1].month : "");
  const rentroll: RentRollData | null = reportMonth
    ? (monthRentroll ?? (reportMonth === latestMonth ? rawRentroll : null))
    : rawRentroll;

  // Filter excluded units from all properties
  const filteredRentroll = rentroll
    ? {
        ...rentroll,
        properties: rentroll.properties.map((p) => ({
          ...p,
          units: p.units.filter((u) => !EXCLUDED_UNIT_REFS.has(u.unitRef)),
        })),
      }
    : null;

  // Category-filtered rent roll (used for the dashboard sections below)
  const categoryRentroll = filteredRentroll
    ? {
        ...filteredRentroll,
        properties: categoryFilter === "All"
          ? filteredRentroll.properties
          : filteredRentroll.properties.filter((p) => {
              const code = p.propertyCode.toUpperCase();
              if (categoryFilter === "Office")           return CATEGORY_OFFICE_CODES.has(code);
              if (categoryFilter === "Retail")           return CATEGORY_RETAIL_CODES.has(code);
              if (categoryFilter === "Residential")      return CATEGORY_RESIDENTIAL_CODES.has(code);
              if (categoryFilter === "The Office Works") return CATEGORY_OW_CODES.has(code);
              return true;
            }),
      }
    : null;

  // Portfolio totals (category-aware)
  const totalSqft    = categoryRentroll?.properties.reduce((s, p) => s + p.totalSqft,    0) ?? 0;
  const occupiedSqft = categoryRentroll?.properties.reduce((s, p) => s + p.occupiedSqft, 0) ?? 0;
  const vacantSqft   = categoryRentroll?.properties.reduce((s, p) => s + p.vacantSqft,   0) ?? 0;
  const totalGross   = categoryRentroll?.properties.reduce((s, p) =>
    s + p.units.reduce((u, unit) => u + unit.grossRentTotal, 0), 0) ?? 0;
  const occupancyPct = totalSqft > 0 ? (occupiedSqft / totalSqft) * 100 : 0;

  // "May-26" style label derived from the rent roll's report period — shown
  // alongside the page heading.
  const periodLabel = (() => {
    const m = filteredRentroll?.reportFrom?.match(/^(\d{1,2})\/\d{1,2}\/(\d{4})$/);
    return m ? `${MONTHS_SHORT[parseInt(m[1]) - 1]}-${m[2].slice(2)}` : null;
  })();

  return (
    <BaseYearResetsContext.Provider value={baseYearResets}>
    <DbaContext.Provider value={dbaByCode}>
    <main>
      {importedFlash && (
        <StatusBanner tone="success" style={{ marginBottom: 16 }} title={importedFlash}
          actions={<button type="button" className="btn sm" onClick={() => setImportedFlash(null)}>Dismiss</button>} />
      )}
      {/* THE STANDARD HEADER: the month on the left, Import Rent Roll and the
          Status Report on the right, one meta line; drop the roll on it. */}
      <PageHeader
        title="Rent Roll"
        info={<>The current rent roll for every property — tenants, square footage, rent and recoveries — imported from Skyline each month.</>}
        dropHandlers={{
          onDragOver: (e: React.DragEvent) => { e.preventDefault(); if (!uploading) setDragging(true); },
          onDragEnter: (e: React.DragEvent) => { e.preventDefault(); if (!uploading) setDragging(true); },
          onDragLeave: (e: React.DragEvent) => { e.preventDefault(); if (e.currentTarget === e.target) setDragging(false); },
          onDrop: onDropFile,
        }}
        dragging={dragging}
        pickers={<>
            {periodLabel && snapshotList.length === 0 && <span style={{ fontSize: 22, fontWeight: 800 }}>{periodLabel}</span>}
            {snapshotList.length > 0 && (
              <HeaderSelect
                value={reportMonth}
                onChange={setReportMonth}
                ariaLabel="Month"
                displayLabel={reportMonth ? ((m: string) => { const [yy, mm] = m.split("-"); return `${new Date(2000, parseInt(mm) - 1, 1).toLocaleString("en-US", { month: "long" })} ${yy}`; })(reportMonth) : "Month"}
              >
                {snapshotList.slice().reverse().map((s) => {
                  const [yy, mm] = s.month.split("-");
                  const label = `${new Date(2000, parseInt(mm) - 1, 1).toLocaleString("en-US", { month: "long" })} ${yy}`;
                  return <option key={s.month} value={s.month}>{label}</option>;
                })}
              </HeaderSelect>
            )}
            {reportMonth && !confirmDelete && (
              <button type="button" className="btn sm icon-tip" data-tip="Delete this month's import" aria-label="Delete this month's import"
                onClick={() => { setConfirmDelete(true); setDeleteError(null); }}>
                <Trash2 size={16} strokeWidth={1.75} aria-hidden />
              </button>
            )}
            {reportMonth && confirmDelete && (
              <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: "var(--fs-14)" }}>
                <span>Delete every property imported for {(() => { const [yy, mm] = reportMonth.split("-"); return `${new Date(2000, parseInt(mm) - 1, 1).toLocaleString("en-US", { month: "long" })} ${yy}`; })()}?</span>
                <button type="button" className="btn sm" onClick={() => deleteMonth(reportMonth)} disabled={deleting} style={{ color: "var(--c-b42318, #B42318)" }}>
                  {deleting ? "Deleting" : "Delete month"}
                </button>
                <button type="button" className="btn sm" onClick={() => setConfirmDelete(false)} disabled={deleting}>Cancel</button>
                {deleteError && <span style={{ color: "var(--c-b42318, #B42318)" }}>{deleteError}</span>}
              </span>
            )}
        </>}
        actions={<>
            <input
              ref={fileInputRef}
              type="file" data-import="Rent Roll"
              accept=".xlsx,.xls"
              style={{ display: "none" }}
              onChange={handleFileChange}
            />
            <button
              className="btn import"
              onClick={() => pickInto(fileInputRef.current, "rent-roll")}
              disabled={uploading}
              style={{ whiteSpace: "nowrap" }}
            >
              <Upload size={16} strokeWidth={1.75} aria-hidden style={{ flexShrink: 0 }} />{uploading ? "Importing" : "Import Rent Roll"}
            </button>
            <SharePullButton input={fileInputRef} spec={RENT_ROLL_PULL} disabled={uploading} />
          {((filteredRentroll && categoryRentroll) || snapshotList.length > 0) && (
            <button
              className="btn"
              onClick={handleStatusReport}
              disabled={generatingReport || (!reportMonth && (!filteredRentroll || !categoryRentroll))}
              style={{ whiteSpace: "nowrap" }}
            >
              <FileText size={16} strokeWidth={1.75} aria-hidden style={{ flexShrink: 0 }} />
              {generatingReport ? "Building Status Report" : "Status Report"}
            </button>
          )}
        </>}
        meta={<MetaLine at={rentroll?.uploadedAt} by={rentroll?.uploadedBy}>
          <ImportInstructionsButton nextMonth={(() => {
            // Next month to import = the month after the latest snapshot (or the
            // current calendar month when nothing has been imported yet).
            if (latestMonth) {
              const [y, m] = latestMonth.split("-").map(Number);
              const d = new Date(y, m, 1); // m is 1-based: first of the next month
              return { year: d.getFullYear(), month: d.getMonth() + 1 };
            }
            const now = new Date();
            return { year: now.getFullYear(), month: now.getMonth() + 1 };
          })()} />
          {!rentroll?.uploadedAt && <span>Import the Commercial Rent Roll, or drop the file on this header.</span>}
          {rollChanges && (
            <button type="button" className="text-link" onClick={() => setShowRollChanges(true)}
              style={{ background: "none", border: 0, padding: 0, cursor: "pointer", font: "inherit" }}>
              What changed in the last import ({rollChanges.suites.length})
            </button>
          )}
          {(user.id === "drew" || user.id === "admin") && (
            <button type="button" className="text-link" onClick={() => setShowFixLists(true)}
              style={{ background: "none", border: 0, padding: 0, cursor: "pointer", font: "inherit" }}>
              Skyline fix lists
            </button>
          )}
        </MetaLine>}
      >
        {reportMonth && Object.keys(carriedFrom).length > 0 && (() => {
          const byMonth = new Map<string, string[]>();
          for (const [c, m] of Object.entries(carriedFrom)) byMonth.set(m, [...(byMonth.get(m) ?? []), c]);
          const label = (m: string) => { const [yy, mm] = m.split("-"); return `${MONTHS_SHORT[parseInt(mm) - 1]} ${yy}`; };
          return (
            <p className="muted small" style={{ marginTop: 8 }}>
              Not in this month&apos;s import, so shown from the latest earlier roll:{" "}
              {[...byMonth.entries()].sort().map(([m, codes], i) => (
                <span key={m}>{i ? " · " : ""}{codes.sort().join(", ")} <b>({label(m)})</b></span>
              ))}
            </p>
          );
        })()}
        {uploadError && <div style={{ color: "var(--c-b42318)", fontSize: "var(--fs-13)", marginTop: 6 }}>{uploadError}</div>}
        {uploadNote && <div style={{ color: "var(--c-0b4a7d)", fontSize: "var(--fs-13)", marginTop: 6 }}>{uploadNote}</div>}
        {uploadChanges && (uploadChanges.newTenants.length > 0 || uploadChanges.vacated.length > 0) && (
          <div style={{ marginTop: 12, border: "1px solid var(--tint-brand-line, rgba(11,74,125,0.28))", borderRadius: 12, background: "var(--card)", overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "9px 14px", borderBottom: "1px solid var(--tint-brand-line, rgba(11,74,125,0.18))", background: "var(--tint-brand-bg, rgba(11,74,125,0.05))" }}>
              <span style={{ fontWeight: 800, color: "var(--c-0b4a7d)", fontSize: "var(--fs-13)", letterSpacing: "0.02em" }}>Changes vs last roll</span>
              <button onClick={() => setUploadChanges(null)} aria-label="Dismiss" style={{ background: "none", border: "none", cursor: "pointer", color: "var(--c-0b4a7d)", fontSize: 18, fontWeight: 700, lineHeight: 1, padding: 0 }}><X size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /></button>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
              <ChangeColumn
                title="New tenants" tone="var(--c-15803d)" rows={uploadChanges.newTenants}
                actions={[{ label: "Log commissions", href: isPathAllowed(user.id, "/commissions") ? "/commissions" : "/commissions/retail" }, { label: "Log security deposits", href: "/deposits" }]}
              />
              <ChangeColumn
                title="Vacated" tone="var(--c-b45309)" rows={uploadChanges.vacated} leftBorder
                actions={[{ label: "Return deposits", href: "/deposits" }, { label: "Close out", href: "/cam-recon/interim" }]}
              />
            </div>
          </div>
        )}
        {(loading || monthLoading) && <div style={{ color: "var(--muted)", fontSize: "var(--fs-13)", marginTop: 10 }}>Loading…</div>}
        {filteredRentroll && (
          <>
            {/* Category filter pills */}
            <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
              {CATEGORY_OPTIONS.map(({ label, color, activeColor }) => {
                const active = categoryFilter === label;
                return (
                  <button
                    key={label}
                    onClick={() => setCategoryFilter(label)}
                    style={{
                      flex: 1,
                      padding: "8px 4px",
                      borderRadius: 999,
                      fontSize: "var(--fs-13)",
                      fontWeight: active ? 700 : 500,
                      cursor: "pointer",
                      border: `1.5px solid ${active ? activeColor : "var(--border)"}`,
                      background: active
                        ? label === "All"
                          ? "rgba(15,23,42,0.08)"
                          : `color-mix(in srgb, ${activeColor} 9%, transparent)`
                        : "transparent",
                      color: active ? activeColor : "var(--muted)",
                      transition: "all 0.15s ease",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            <div className="pills" style={{ justifyContent: "flex-start", marginTop: 12, marginBottom: 0 }}>
              <StatPill label="Occupied"       value={sqftFmt(occupiedSqft)} />
              <StatPill label="Vacant"         value={sqftFmt(vacantSqft)} />
              <StatPill label="Total Sq Ft"    value={sqftFmt(totalSqft)} />
              <StatPill label="Properties"     value={String(categoryRentroll!.properties.length)} />
              {totalGross > 0 && <StatPill label="Gross Rent/mo" value={`$${Math.round(totalGross).toLocaleString()}`} />}
            </div>
            {/* Occupancy chart — driven by the category pills above */}
            {categoryRentroll!.properties.reduce((s, p) => s + p.totalSqft, 0) > 0 && (
              <OccupancyChart
                rentroll={categoryRentroll!}
                categoryFilter={categoryFilter}
              />
            )}
          </>
        )}
      </PageHeader>


      {/* ── Dashboard ─────────────────────────────────────────────────────── */}
      {filteredRentroll && categoryRentroll && (
        <div style={{ display: "flex", flexDirection: "column", gap: 24 }}>

          {/* Alerts */}
          <AlertsPanel rentroll={categoryRentroll} />

          {/* Per-property cards grouped by portfolio */}
          {(() => {
            const props = categoryRentroll.properties;
            const jvIII  = props.filter(p => JV_III_CODES.has(p.propertyCode.toUpperCase()));
            const niLLC  = props
              .filter(p => NI_LLC_CODES.has(p.propertyCode.toUpperCase()))
              .sort((a, b) => {
                const ai = NI_LLC_ORDER.indexOf(a.propertyCode.toUpperCase());
                const bi = NI_LLC_ORDER.indexOf(b.propertyCode.toUpperCase());
                return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
              });
            const sc     = props.filter(p => SC_CODES.has(p.propertyCode.toUpperCase()));
            const kh     = props.filter(p => KH_CODES.has(p.propertyCode.toUpperCase()));
            const allGrouped = new Set([...JV_III_CODES, ...NI_LLC_CODES, ...SC_CODES, ...KH_CODES]);
            const other  = props.filter(p => !allGrouped.has(p.propertyCode.toUpperCase()));
            return (
              <div style={{ display: "flex", flexDirection: "column", gap: 28 }}>
                <PortfolioGroup name="JV III LLC"         props={jvIII}  tenantMeta={tenantMeta} onBaseYearChange={updateBaseYear} vacatingUnitRefs={vacatingUnitRefs} />
                <PortfolioGroup name="NI LLC"             props={niLLC}  tenantMeta={tenantMeta} onBaseYearChange={updateBaseYear} vacatingUnitRefs={vacatingUnitRefs} />
                <PortfolioGroup name="Shopping Centers"   props={sc}     tenantMeta={tenantMeta} onBaseYearChange={updateBaseYear} vacatingUnitRefs={vacatingUnitRefs} />
                <PortfolioGroup name="Korman Homes"       props={kh}     tenantMeta={tenantMeta} onBaseYearChange={updateBaseYear} vacatingUnitRefs={vacatingUnitRefs} />
                {other.length > 0 && <PortfolioGroup name="Other Properties" props={other} tenantMeta={tenantMeta} onBaseYearChange={updateBaseYear} vacatingUnitRefs={vacatingUnitRefs} />}
              </div>
            );
          })()}
        </div>
      )}
      {showFixLists && <FixListModal onClose={() => setShowFixLists(false)} />}
      {showRollChanges && rollChanges && <RentRollChangesModal changes={rollChanges} onClose={() => setShowRollChanges(false)} />}
    </main>
    </DbaContext.Provider>
    </BaseYearResetsContext.Provider>
  );
}
