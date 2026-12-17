"use client";

// CAM CHECKS — one status per building (owner, 12/17/26: "fold the CAM checks
// into one view … clean and simple … abbreviated but still specific"). Each row
// is a building: its terms (the Methodology Review), its expenses (the Pool
// Tracker) and ONE status. A row opens into the specific lines and the page
// that fixes them. The two detail pages stay, reached from here.

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight, CircleCheck, Clock, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/app/components/PageHeader";
import { HeaderSelect } from "@/app/components/HeaderSelect";
import { MetaLine } from "@/app/components/LastImported";
import { StatusBanner } from "@/app/components/StatusBanner";
import { StatPill } from "@/app/components/Pill";
import LoadingState from "@/app/components/LoadingState";
import { thL, tdL } from "@/app/components/tableStyles";
import type { BuildingCheck, CheckPart, CheckState } from "@/lib/cam/checks";

const thisYear = () => { const d = new Date(); return d.getFullYear() - (d.getMonth() < 5 ? 1 : 0); };
const COLOR: Record<CheckState, string> = { ready: "var(--c-067647)", look: "var(--c-b54708)", waiting: "var(--muted)" };
const WORD: Record<CheckState, string> = { ready: "Ready", look: "Needs a Look", waiting: "Waiting" };
const Icon = ({ s }: { s: CheckState }) =>
  s === "ready" ? <CircleCheck size={16} strokeWidth={1.75} /> : s === "look" ? <TriangleAlert size={16} strokeWidth={1.75} /> : <Clock size={16} strokeWidth={1.75} />;

export default function CamChecksPage() {
  const [year, setYear] = useState(thisYear());
  const [data, setData] = useState<BuildingCheck[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);

  useEffect(() => {
    setData(null); setError(null);
    fetch(`/api/cam-recon/checks?year=${year}`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? `Couldn't load (${r.status})`); setData(j.buildings); })
      .catch((e) => setError((e as Error).message));
  }, [year]);

  const bs = data ?? [];
  const count = (s: CheckState) => bs.filter((b) => b.state === s).length;
  const groups: { label: string; rows: BuildingCheck[] }[] = [
    { label: "Business Parks", rows: bs.filter((b) => b.kind === "office") },
    { label: "Shopping Centers", rows: bs.filter((b) => b.kind === "retail") },
  ].filter((g) => g.rows.length);

  return (
    <div className="page">
      <PageHeader
        title="CAM Checks"
        info={<>Every building&apos;s {year} reconciliation in one line: the tenants&apos; terms (signed off on the Methodology Review) and the recoverable expenses (journal-entry lines against their schedules, and known errors on the GL). Open a row for the specifics.</>}
        pickers={
          <HeaderSelect value={String(year)} onChange={(v) => setYear(Number(v))} displayLabel={String(year)} ariaLabel="Year">
            {[thisYear() + 1, thisYear(), thisYear() - 1].filter((y) => y <= new Date().getFullYear()).map((y) => <option key={y} value={y}>{y}</option>)}
          </HeaderSelect>
        }
        meta={<MetaLine>{data ? <>{bs.length} buildings · <Link className="text-link" href="/cam-recon">CAM Reconciliation <ChevronRight size={16} strokeWidth={1.75} /></Link></> : "Reading every building…"}</MetaLine>}
      />
      {error && <StatusBanner tone="danger" title="Something went wrong">{error}</StatusBanner>}
      {!data && !error ? <LoadingState status="Reading the review and each building's GL" /> : data && (<>
        <div className="pills">
          <StatPill label="Ready" value={String(count("ready"))} />
          <StatPill label="Needs a Look" value={String(count("look"))} />
          <StatPill label="Waiting" value={String(count("waiting"))} />
        </div>
        <div className="card" style={{ padding: 0, overflowX: "auto", marginTop: 16 }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 720 }}>
            <thead><tr>
              <th style={{ ...thL, width: 36 }} /><th style={thL}>Building</th><th style={thL}>Terms</th><th style={thL}>Expenses</th><th style={thL}>Status</th>
            </tr></thead>
            <tbody>
              {groups.map((g) => [
                <tr key={g.label}><td colSpan={5} style={{ ...tdL, background: "var(--c-f8fafc)", fontWeight: 700 }}>{g.label}</td></tr>,
                ...g.rows.map((b) => {
                  const isOpen = open === b.code;
                  const hasDetail = b.terms.detail.length + b.expenses.detail.length > 0;
                  return [
                    <tr key={b.code} className="task-row" style={{ cursor: "pointer" }} onClick={() => setOpen(isOpen ? null : b.code)}>
                      <td style={tdL}>{isOpen ? <ChevronDown size={16} strokeWidth={1.75} /> : <ChevronRight size={16} strokeWidth={1.75} />}</td>
                      <td style={tdL}><code>{b.code}</code> · <strong>{b.name}</strong></td>
                      <td style={{ ...tdL, color: b.terms.state === "look" ? COLOR.look : undefined }}>{b.terms.text}</td>
                      <td style={{ ...tdL, color: b.expenses.state === "look" ? COLOR.look : undefined }}>{b.expenses.text}</td>
                      <td style={{ ...tdL, color: COLOR[b.state] }}>
                        <span style={{ display: "inline-flex", gap: 6, alignItems: "center", fontWeight: 600 }}><Icon s={b.state} />{WORD[b.state]}</span>
                        {b.state !== "ready" && <div className="muted" style={{ fontSize: "var(--fs-13)", fontWeight: 400 }}>{b.next}</div>}
                      </td>
                    </tr>,
                    isOpen && (
                      <tr key={`${b.code}-d`}><td colSpan={5} style={{ ...tdL, background: "var(--c-f8fafc)", padding: 16 }}>
                        <div style={{ display: "grid", gap: 12 }}>
                          <Part title="Terms" part={b.terms} href="/cam-recon/review" link="Methodology Review" />
                          <Part title="Expenses" part={b.expenses} href="/cam-recon/pool" link="Pool Tracker" />
                          {!hasDetail && <div className="muted">Nothing specific to fix.</div>}
                        </div>
                      </td></tr>
                    ),
                  ];
                }),
              ])}
            </tbody>
          </table>
        </div>
      </>)}
    </div>
  );
}

function Part({ title, part, href, link }: { title: string; part: CheckPart; href: string; link: string }) {
  return (
    <div>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <span style={{ color: COLOR[part.state], display: "inline-flex" }}><Icon s={part.state} /></span>
        <strong>{title}:</strong> <span>{part.text}</span>
        <Link className="text-link" href={href} style={{ marginLeft: "auto" }}>{link} <ChevronRight size={16} strokeWidth={1.75} /></Link>
      </div>
      {part.detail.map((d, i) => <div key={i} className="muted" style={{ marginLeft: 24, marginTop: 2 }}>{d}</div>)}
    </div>
  );
}
