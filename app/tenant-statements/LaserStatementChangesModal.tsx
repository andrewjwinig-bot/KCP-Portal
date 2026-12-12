"use client";

// WHAT A LASER STATEMENT IMPORT CHANGED — AND WHAT TO CHECK (owner, 12/2026:
// "do the same for the laser statement import … this is just to help catch
// potential errors and duplicates"). Opens from the import report and from
// "What changed in the last import" on Receivables. The checks and the
// comparison are the import route's (lib/statements/importDiff.ts).

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight } from "lucide-react";
import { StatPill } from "@/app/components/Pill";
import { StatusBanner } from "@/app/components/StatusBanner";
import { propertyLabel } from "@/app/components/HeaderSelect";
import { th, thL, td, tdL } from "@/app/components/tableStyles";
import { PROPERTY_DEFS } from "@/lib/properties/data";
import type { StatementChanges, StatementIssueKind, StatementLine, TenantChangeKind, TenantStatementChange } from "@/lib/statements/importDiff";

const NAME = new Map(PROPERTY_DEFS.map((p) => [p.id, p.name]));
const num = (v: number) => (Math.abs(v) < 0.005 ? "—" : v < 0 ? `(${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const usd = (v: number) => `${v < 0 ? "−" : ""}$${Math.abs(Math.round(v)).toLocaleString("en-US")}`;
const signed = (v: number) => (Math.abs(v) < 0.005 ? "—" : `${v > 0 ? "+" : "−"}${Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });
const md = (iso: string | null) => { if (!iso) return "Undated"; const [y, m, d] = iso.split("-").map(Number); return `${m}/${d}/${String(y).slice(2)}`; };
const monthLabel = (ym: string) => { const [y, m] = ym.split("-").map(Number); return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" }); };

const ISSUE: Record<StatementIssueKind, { label: string; color: string }> = {
  duplicate: { label: "Possible Duplicate", color: "var(--c-b42318)" },
  untied: { label: "Doesn't Tie", color: "var(--c-b42318)" },
  "off-roll": { label: "Not on Rent Roll", color: "var(--c-b54708)" },
  "over-roll": { label: "Over Rent Roll", color: "var(--c-b54708)" },
};
const KIND: Record<TenantChangeKind, string> = { new: "New on the statement", changed: "Changed", cleared: "Paid in full", same: "No change" };

/** What the import report says about the checks — one line. */
export function changesHeadline(c: StatementChanges): { tone: "success" | "warning"; title: string; subtitle: string } {
  const flagged = c.tenants.filter((t) => t.issues.length);
  const moved = c.tenants.filter((t) => t.kind !== "same").length;
  if (!flagged.length) {
    return { tone: "success", title: "No duplicates or errors found",
      subtitle: `${c.checked} tenant${c.checked === 1 ? "" : "s"} checked · ${moved} changed since the last statement` };
  }
  const n = (k: StatementIssueKind) => flagged.filter((t) => t.issues.some((i) => i.kind === k)).length;
  const parts = [
    n("duplicate") && `${n("duplicate")} possible duplicate${n("duplicate") === 1 ? "" : "s"}`,
    n("untied") && `${n("untied")} don't tie`,
    n("off-roll") && `${n("off-roll")} not on the rent roll`,
    n("over-roll") && `${n("over-roll")} over the rent roll`,
  ].filter(Boolean);
  return { tone: "warning", title: `${flagged.length} tenant${flagged.length === 1 ? "" : "s"} to check`, subtitle: parts.join(" · ") };
}

export function LaserStatementChangesModal({ changes, onClose }: { changes: StatementChanges; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const flagged = changes.tenants.filter((t) => t.issues.length);
  const moved = changes.tenants.filter((t) => t.kind !== "same");
  const head = changesHeadline(changes);
  const before = moved.reduce((a, t) => a + (t.before ?? 0), 0);
  const after = moved.reduce((a, t) => a + t.after, 0);

  const body = (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 120, background: "var(--scrim)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "70px 16px", overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Laser Statement import checks"
        style={{ background: "var(--card)", borderRadius: 12, width: "100%", maxWidth: 1000, boxShadow: "0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>Laser Statement · {monthLabel(changes.period)}</div>
            <div className="muted" style={{ fontSize: "var(--fs-14)", marginTop: 2 }}>
              Imported {when(changes.at)}{changes.by ? ` by ${changes.by}` : ""} · {changes.files.length} file{changes.files.length === 1 ? "" : "s"} · each tenant against their last statement on file
            </div>
          </div>
          <button type="button" className="btn sm" onClick={onClose}>Close</button>
        </div>

        <div style={{ padding: "14px 18px 18px", display: "grid", gap: 14 }}>
          <StatusBanner tone={head.tone} compact title={head.title}>{head.subtitle}</StatusBanner>

          <div className="pills" style={{ justifyContent: "flex-start" }}>
            <StatPill label="Tenants checked" value={String(changes.checked)} />
            <StatPill label="To check" value={String(flagged.length)} accent={flagged.length ? "var(--c-b42318)" : "var(--c-067647)"} />
            <StatPill label="Changed" value={String(moved.length)}
              sub={`${moved.filter((t) => t.kind === "new").length} new · ${moved.filter((t) => t.kind === "cleared").length} paid in full`} />
            <StatPill label="Balance change" value={`${after - before >= 0 ? "+" : "−"}${usd(Math.abs(after - before))}`} sub={`${usd(before)} → ${usd(after)}`} />
          </div>

          {!!flagged.length && (
            <Section title="Check These" rows={flagged} showIssues />
          )}
          {!!moved.length && (
            <Section title="What Changed" rows={moved} showIssues={false} />
          )}
          <div className="muted" style={{ fontSize: "var(--fs-13)" }}>
            Duplicates: the same kind of charge for the same amount twice in a month, or a suite printed twice. Rent roll: this month&apos;s rent, CAM, RE tax, insurance and U&amp;O against the suite&apos;s monthly charges — only over, since paid charges drop off the report.
          </div>
        </div>
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(body, document.body) : null;
}

function Section({ title, rows, showIssues }: { title: string; rows: TenantStatementChange[]; showIssues: boolean }) {
  const props = [...new Set(rows.map((r) => r.propertyCode))];
  return (
    <div>
      <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 6 }}>{title}</div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thL}>Tenant</th>
              <th style={thL}>{showIssues ? "What to Check" : "What Changed"}</th>
              <th style={th}>Before</th>
              <th style={th}>Now</th>
              <th style={th}>Change</th>
            </tr>
          </thead>
          <tbody>
            {props.map((p) => (
              <PropertyRows key={p} code={p} rows={rows.filter((r) => r.propertyCode === p)} showIssues={showIssues} />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PropertyRows({ code, rows, showIssues }: { code: string; rows: TenantStatementChange[]; showIssues: boolean }) {
  return (
    <>
      <tr style={{ background: "var(--canvas)" }}>
        <td style={{ ...tdL, fontWeight: 800 }} colSpan={5}>{propertyLabel(code, NAME.get(code))}</td>
      </tr>
      {rows.map((r) => <TenantRow key={r.unitRef} r={r} showIssues={showIssues} />)}
    </>
  );
}

function TenantRow({ r, showIssues }: { r: TenantStatementChange; showIssues: boolean }) {
  const [open, setOpen] = useState(false);
  const lines = r.added.length + r.removed.length;
  const change = r.after - (r.before ?? 0);
  return (
    <>
      <tr className="task-row" style={{ cursor: lines ? "pointer" : undefined }} onClick={() => lines && setOpen((o) => !o)}>
        <td style={{ ...tdL, whiteSpace: "normal", minWidth: 190 }}>
          <div style={{ fontWeight: 600 }}>{r.tenant}</div>
          <div style={{ fontSize: "var(--fs-12)" }}>
            <code style={{ fontSize: "var(--fs-12)" }}>{r.unitRef}</code>
            <span className="muted"> · {KIND[r.kind]}</span>
          </div>
        </td>
        <td style={{ ...tdL, whiteSpace: "normal", minWidth: 280 }}>
          {showIssues
            ? r.issues.map((i, k) => (
              <div key={k}><span style={{ color: ISSUE[i.kind].color, fontWeight: 700 }}>{ISSUE[i.kind].label}</span> · {i.text}</div>
            ))
            : <Summary r={r} />}
          {lines > 0 && (
            <div className="text-link" style={{ fontSize: "var(--fs-13)", display: "inline-flex", alignItems: "center", gap: 2, marginTop: 2 }}>
              {open ? <ChevronDown size={16} strokeWidth={1.75} aria-hidden /> : <ChevronRight size={16} strokeWidth={1.75} aria-hidden />}
              {open ? "Hide" : "Show"} the {lines} line{lines === 1 ? "" : "s"}
            </div>
          )}
        </td>
        <td style={{ ...td, color: "var(--muted)" }}>{r.before == null ? "—" : num(r.before)}</td>
        <td style={td}>{num(r.after)}</td>
        <td style={{ ...td, fontWeight: 700 }}>{r.before == null ? "—" : signed(change)}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={5} style={{ padding: "4px 12px 12px 28px", maxWidth: 0 }}>
            <Lines title="On now" lines={r.added} />
            <Lines title={r.kind === "cleared" ? "Off the statement — paid" : "Gone since"} lines={r.removed} />
          </td>
        </tr>
      )}
    </>
  );
}

function Summary({ r }: { r: TenantStatementChange }) {
  const sum = (ls: StatementLine[]) => ls.reduce((a, l) => a + l.amount, 0);
  if (r.kind === "cleared") return <div>No longer on the statement — paid in full</div>;
  if (r.kind === "new") return <div>New on the statement · {r.added.length} open line{r.added.length === 1 ? "" : "s"}</div>;
  const parts: string[] = [];
  if (r.added.length) parts.push(`${r.added.length} new line${r.added.length === 1 ? "" : "s"} ${usd(sum(r.added))}`);
  if (r.removed.length) parts.push(`${r.removed.length} gone ${usd(sum(r.removed))}`);
  return <div>{parts.join(" · ") || "Balance moved"}{r.comparedWith ? <span className="muted"> · vs {monthLabel(r.comparedWith)}</span> : null}</div>;
}

function Lines({ title, lines }: { title: string; lines: StatementLine[] }) {
  if (!lines.length) return null;
  return (
    <div style={{ marginTop: 6 }}>
      <div className="muted" style={{ fontSize: "var(--fs-12)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em" }}>{title}</div>
      {lines.map((l, i) => (
        <div key={i} style={{ display: "flex", gap: 12, fontSize: "var(--fs-13)", padding: "2px 0", borderBottom: "1px solid var(--hairline)" }}>
          <span style={{ width: 70, color: "var(--muted)" }}>{md(l.date)}</span>
          <span style={{ flex: 1 }}>{l.description}</span>
          <span style={{ fontVariantNumeric: "tabular-nums" }}>{num(l.amount)}</span>
        </div>
      ))}
    </div>
  );
}
