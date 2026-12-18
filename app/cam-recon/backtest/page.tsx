"use client";

// THE BACK-TEST (owner, 12/17/26: "make sure were really doing it all right
// and moving forward and not backwards"): the last closed year re-run the
// automated way — expenses and escrow off the GL, the gross-up off the year's
// occupancy, the tenants off the year's rent rolls — beside the statements as
// SENT. A building that ties proves the method; every difference is named.

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, CircleCheck, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/app/components/PageHeader";
import { MetaLine } from "@/app/components/LastImported";
import { StatusBanner } from "@/app/components/StatusBanner";
import { StatPill } from "@/app/components/Pill";
import LoadingState from "@/app/components/LoadingState";
import { th, thL, td, tdL } from "@/app/components/tableStyles";
import type { BacktestBuilding } from "@/lib/cam/office/backtest";

const money = (n: number) => (Math.round(n) === 0 ? "—" : n < 0 ? `(${Math.abs(Math.round(n)).toLocaleString("en-US")})` : Math.round(n).toLocaleString("en-US"));
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function statusOf(b: BacktestBuilding): { tone: "ok" | "warn" | "none"; text: string } {
  if (b.gl === "no-gl") return { tone: "none", text: `No ${b.year} GL in the portal — can't test` };
  if (b.gl === "partial") return { tone: "none", text: `GL only through ${MONTHS[b.glThrough - 1]} — import the full year` };
  if (b.ties) return { tone: "ok", text: "Ties to the statements as sent" };
  const t = b.tenants.filter((x) => Math.abs(x.diff) > 5).length;
  return { tone: "warn", text: `${t} ${t === 1 ? "tenant" : "tenants"} differ` };
}

export default function BacktestPage() {
  const [data, setData] = useState<{ year: number; buildings: BacktestBuilding[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    fetch("/api/cam-recon/backtest", { cache: "no-store" })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? `Couldn't load (${r.status})`); setData(j); })
      .catch((e) => setError((e as Error).message));
  }, []);

  const bs = data?.buildings ?? [];
  const judged = bs.filter((b) => b.gl === "ok");
  const tying = judged.filter((b) => b.ties).length;

  return (
    <div className="page">
      <PageHeader
        title="CAM Recon Back-Test"
        info={<>The last closed year re-run the automated way — expenses and escrow read from the GL, the 95% gross-up from the year&apos;s average occupancy, the tenant list from the year&apos;s rent rolls — beside the statements as they were sent. A building that ties proves the method for the next year; each difference names its expense line, escrow or gross-up. The tenants and their terms are held to what was sent, so a difference is the data, never the methodology.</>}
        meta={<MetaLine>{data ? <>{data.year} · {judged.length} of {bs.length} office buildings testable · <Link className="text-link" href="/cam-recon/review">Methodology Review <ChevronRight size={16} strokeWidth={1.75} /></Link></> : "Re-running the year…"}</MetaLine>}
      />
      {error && <StatusBanner tone="danger" title="Something went wrong">{error}</StatusBanner>}
      {!data && !error ? <LoadingState status="Re-running every office building's year" /> : data && (<>
        <div className="pills">
          <StatPill label="Tie" value={`${tying} of ${judged.length}`} />
          <StatPill label="Differ" value={String(judged.length - tying)} />
          <StatPill label="Can't Test" value={String(bs.length - judged.length)} />
        </div>
        <div className="card" style={{ padding: 0, overflowX: "auto", marginTop: 16 }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><th style={{ ...thL, width: 36 }} /><th style={thL}>Building</th><th style={thL}>Result</th><th style={th}>Gross-Up Sent</th><th style={th}>Gross-Up Auto</th><th style={thL}>Escrow</th></tr></thead>
            <tbody>
              {bs.map((b) => {
                const s = statusOf(b);
                const isOpen = open === b.code;
                return [
                  <tr key={b.code} className="task-row" onClick={() => setOpen(isOpen ? null : b.code)} style={{ cursor: "pointer" }}>
                    <td style={tdL}>{isOpen ? <ChevronDown size={16} strokeWidth={1.75} /> : <ChevronRight size={16} strokeWidth={1.75} />}</td>
                    <td style={tdL}><code>{b.code}</code> · <strong>{b.name}</strong></td>
                    <td style={{ ...tdL, color: s.tone === "ok" ? "var(--c-067647)" : s.tone === "warn" ? "var(--c-b54708)" : undefined }}>
                      <span style={{ display: "inline-flex", gap: 6, alignItems: "center" }}>
                        {s.tone === "ok" ? <CircleCheck size={16} strokeWidth={1.75} /> : s.tone === "warn" ? <TriangleAlert size={16} strokeWidth={1.75} /> : null}{s.text}
                      </span>
                    </td>
                    <td style={td}>{b.factor.workbook != null ? `×${b.factor.workbook.toFixed(3)}` : "—"}</td>
                    <td style={td}>{b.factor.auto != null ? `×${b.factor.auto.toFixed(3)}` : "—"}{b.factor.avgOccupancy != null ? <div className="small muted">{(b.factor.avgOccupancy * 100).toFixed(1)}% occ · {b.factor.months} mo</div> : null}</td>
                    <td style={tdL}><span className="small">{b.escrow === "ok" ? "From the GL" : b.escrow === "no-detail" ? "GL has no detail — totals only" : b.escrow === "partial" ? "GL part-year" : b.escrow === "no-gl" ? "No GL" : b.escrow}</span></td>
                  </tr>,
                  isOpen && <tr key={`${b.code}-d`}><td colSpan={6} style={{ ...tdL, background: "var(--c-f8fafc)", padding: 16 }}><Detail b={b} /></td></tr>,
                ];
              })}
            </tbody>
          </table>
        </div>
      </>)}
    </div>
  );
}

function Detail({ b }: { b: BacktestBuilding }) {
  const tenants = b.tenants.filter((t) => Math.abs(t.diff) > 5);
  const lines = b.lines.filter((l) => Math.abs(l.diff) > 5);
  return (
    <div style={{ display: "grid", gap: 16 }}>
      {b.gl === "ok" && !tenants.length && !lines.length && <div className="small" style={{ color: "var(--c-067647)" }}>Every tenant and every expense line within $5 of what was sent.</div>}
      {tenants.length > 0 && (
        <div>
          <strong className="small">Tenants that differ</strong>
          <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 6 }}>
            <thead><tr><th style={thL}>Tenant</th><th style={th}>Sent</th><th style={th}>Automated</th><th style={th}>Difference</th><th style={thL}>Why</th></tr></thead>
            <tbody>{tenants.map((t) => (
              <tr key={t.unitRef}><td style={tdL}>{t.name}<div className="small muted"><code>{t.unitRef}</code></div></td><td style={td}>{money(t.workbook)}</td><td style={td}>{money(t.auto)}</td><td style={{ ...td, fontWeight: 600 }}>{money(t.diff)}</td><td style={tdL}><span className="small">{t.causes.join(" · ") || "—"}</span></td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {lines.length > 0 && (
        <div>
          <strong className="small">Expense lines: the workbook against the GL</strong>
          <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 6 }}>
            <thead><tr><th style={thL}>Line</th><th style={th}>Workbook</th><th style={th}>GL</th><th style={th}>Difference</th></tr></thead>
            <tbody>{lines.map((l) => (
              <tr key={l.account}><td style={tdL}>{l.label} <code className="small">{l.account}</code></td><td style={td}>{money(l.workbook)}</td><td style={td}>{money(l.gl)}</td><td style={{ ...td, fontWeight: 600 }}>{money(l.diff)}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {(b.roster.missing.length > 0 || b.roster.extra.length > 0) && (
        <div className="small">
          <strong>Tenant list from the {b.year} rent rolls</strong> ({b.roster.rollMonths} of 12 months imported)
          {b.roster.missing.length > 0 && <div>On the statements, not on the rolls: {b.roster.missing.map((x) => `${x.name} (${x.unitRef})`).join(", ")}</div>}
          {b.roster.extra.length > 0 && <div>On the rolls, not on the statements: {b.roster.extra.map((x) => `${x.name} (${x.unitRef})`).join(", ")}</div>}
        </div>
      )}
    </div>
  );
}
