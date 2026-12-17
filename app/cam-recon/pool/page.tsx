"use client";

// THE CAM POOL TRACKER (owner, 12/17/26: "build the CAM checks"): every
// reconciled building's recoverable pool, checked all year — each journal-entry
// line against its own schedule, and the flags on recoverable lines. No budget
// comparison (owner): an expense is justified by its backup, not a plan. A row opens
// into its lines, checks and flags.

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, CircleCheck, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/app/components/PageHeader";
import { HeaderSelect } from "@/app/components/HeaderSelect";
import { MetaLine } from "@/app/components/LastImported";
import { StatusBanner } from "@/app/components/StatusBanner";
import { StatPill } from "@/app/components/Pill";
import LoadingState from "@/app/components/LoadingState";
import { th, thL, td, tdL } from "@/app/components/tableStyles";
import type { PoolBuilding } from "@/lib/cam/poolTracker";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const money = (n: number) => (Math.round(n) === 0 ? "—" : n < 0 ? `(${Math.abs(Math.round(n)).toLocaleString("en-US")})` : Math.round(n).toLocaleString("en-US"));
const STATUS: Record<PoolBuilding["status"], { text: string; color?: string }> = {
  "on-track": { text: "On track", color: "var(--c-067647)" },
  check: { text: "To check", color: "var(--c-b42318)" },
  "no-gl": { text: "No GL yet" },
};

export default function PoolTrackerPage() {
  const [year, setYear] = useState(new Date().getFullYear());
  const [data, setData] = useState<PoolBuilding[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    setData(null); setError(null);
    fetch(`/api/cam-recon/pool?year=${year}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? `Couldn't load (${r.status})`); setData(j.buildings); })
      .catch((e) => setError((e as Error).message));
  }, [year]);

  const bs = data ?? [];
  const toCheck = bs.filter((b) => b.status === "check").length;
  const through = Math.max(0, ...bs.map((b) => b.through));

  return (
    <div className="page">
      <PageHeader
        title="CAM Pool Tracker"
        info={<>Each reconciled building&apos;s recoverable expenses to date. The lines a journal entry books have no invoice in AvidXchange, so each is checked against its own schedule: the management fee against its rate on revenue, the condo fee against the condo budget, insurance and taxes against the prepaid schedule. Plus the flags already raised on a recoverable line. Invoiced expenses are tied to AvidXchange at reconciliation.</>}
        pickers={
          <HeaderSelect value={String(year)} onChange={(v) => setYear(Number(v))} displayLabel={String(year)} ariaLabel="Year">
            {[new Date().getFullYear(), new Date().getFullYear() - 1].map((y) => <option key={y} value={y}>{y}</option>)}
          </HeaderSelect>
        }
        meta={<MetaLine>{data ? <>Actuals through {through ? MONTHS[through - 1] : "—"} · {bs.length} buildings · <Link className="text-link" href="/cam-recon">CAM Reconciliation <ChevronRight size={16} strokeWidth={1.75} /></Link></> : "Reading every building…"}</MetaLine>}
      />
      {error && <StatusBanner tone="danger" title="Something went wrong">{error}</StatusBanner>}
      {!data && !error ? <LoadingState status="Reading each building's GL" /> : data && (<>
        <div className="pills">
          <StatPill label="On Track" value={String(bs.filter((b) => b.status === "on-track").length)} />
          <StatPill label="To Check" value={String(toCheck)} />
        </div>
        <div className="card" style={{ padding: 0, overflowX: "auto", marginTop: 16 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 700 }}>
            <thead><tr>
              <th style={{ ...thL, width: 36 }} /><th style={thL}>Building</th>
              <th style={th}>Pool YTD</th><th style={th}>Billed YTD</th><th style={thL}>Status</th>
            </tr></thead>
            <tbody>
              {bs.map((b) => {
                const isOpen = open === b.code;
                const s = STATUS[b.status];
                const fails = b.checks.filter((c) => !c.ok).length + b.issues.filter((i) => i.tier === "fix").length;
                return [
                  <tr key={b.code} className="task-row" style={{ cursor: "pointer" }} onClick={() => setOpen(isOpen ? null : b.code)}>
                    <td style={tdL}>{isOpen ? <ChevronDown size={16} strokeWidth={1.75} /> : <ChevronRight size={16} strokeWidth={1.75} />}</td>
                    <td style={tdL}><code>{b.code}</code> · <strong>{b.name}</strong></td>
                    <td style={td}>{money(b.pool.ytdActual)}</td>
                    <td style={td}>{money(b.recoveries.ytdBilled)}</td>
                    <td style={{ ...tdL, color: s.color }}>
                      <span style={{ display: "inline-flex", gap: 6, alignItems: "center", fontWeight: 600 }}>
                        {b.status === "on-track" ? <CircleCheck size={16} strokeWidth={1.75} /> : b.status === "no-gl" ? null : <TriangleAlert size={16} strokeWidth={1.75} />}
                        {s.text}{b.status === "check" ? ` · ${fails}` : ""}
                      </span>
                    </td>
                  </tr>,
                  isOpen && <tr key={`${b.code}-d`}><td colSpan={5} style={{ ...tdL, background: "var(--c-f8fafc)", padding: 16 }}><Detail b={b} /></td></tr>,
                ];
              })}
            </tbody>
          </table>
        </div>
      </>)}
    </div>
  );
}

function Detail({ b }: { b: PoolBuilding }) {
  return (
    <div style={{ display: "grid", gap: 16 }}>
      {b.checks.length > 0 && (
        <div>
          <strong className="small">Journal-entry lines against their schedules</strong>
          {b.checks.map((c) => (
            <div key={c.what} className="small" style={{ display: "flex", gap: 6, marginTop: 4, color: c.ok ? undefined : "var(--c-b42318)" }}>
              {c.ok ? <CircleCheck size={16} strokeWidth={1.75} color="var(--c-067647)" /> : <TriangleAlert size={16} strokeWidth={1.75} />}
              <span><strong>{c.what}:</strong> {c.detail}</span>
            </div>
          ))}
        </div>
      )}
      {b.issues.length > 0 && (
        <div>
          <strong className="small">Flags on recoverable lines</strong>
          {b.issues.slice(0, 12).map((i, k) => (
            <div key={k} className="small" style={{ marginTop: 4, color: i.tier === "fix" ? "var(--c-b42318)" : "var(--c-b54708)" }}>
              <strong>{i.line}{i.month ? ` · ${i.month}` : ""}:</strong> {i.why}
            </div>
          ))}
          {b.issues.length > 12 && <div className="small muted" style={{ marginTop: 4 }}>+ {b.issues.length - 12} more on <Link className="text-link" href="/financials/operating-statements/review">Flags to Investigate</Link></div>}
        </div>
      )}
      <div>
        <strong className="small">Recoverable lines to date</strong>
        <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 6 }}>
          <thead><tr><th style={thL}>Line</th><th style={th}>YTD</th></tr></thead>
          <tbody>{b.lines.map((l) => (
            <tr key={l.label}><td style={tdL}>{l.label}</td><td style={td}>{money(l.ytdActual)}</td></tr>
          ))}</tbody>
        </table>
      </div>
    </div>
  );
}
