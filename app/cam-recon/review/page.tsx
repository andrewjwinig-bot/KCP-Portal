"use client";

// THE COMING YEAR'S METHODOLOGY REVIEW (owner, 12/17/26). Every office and
// shopping-centre reconciliation, a band per building, a row per tenant on the
// year's rent rolls with the terms its recon will apply — share, base year and
// any reset, the stop, gross-up, snow, admin fee, exclusions, caps — read live
// from the unit pages. Tick a tenant once its terms match the lease; sign the
// building off. Corrections are made on the unit page (the tenant's name
// opens it). Expenses and estimates billed are not here: they settle when the
// year's GLs are in.

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/app/components/PageHeader";
import { HeaderSelect } from "@/app/components/HeaderSelect";
import { MetaLine } from "@/app/components/LastImported";
import { DownloadMenu } from "@/app/components/DownloadMenu";
import { DisplayMenu, CheckRow } from "@/app/components/DisplayMenu";
import { StatusBanner } from "@/app/components/StatusBanner";
import { RoundCheck } from "@/app/components/RoundCheck";
import LoadingState from "@/app/components/LoadingState";
import { HoverCard } from "@/app/components/HoverCard";
import { th, thL, td, tdL } from "@/app/components/tableStyles";
import type { ReviewBuildingWithMarks } from "@/lib/cam/reviewYearLoad";
import type { ReviewTenant } from "@/lib/cam/reviewYear";

const thisYear = () => { const d = new Date(); return d.getFullYear() - (d.getMonth() < 5 ? 1 : 0); };
const dateOf = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" });

export default function MethodologyReviewPage() {
  const [year, setYear] = useState(thisYear());
  const [buildings, setBuildings] = useState<ReviewBuildingWithMarks[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const r = await fetch(`/api/cam-recon/review?year=${year}`, { cache: "no-store" });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `Couldn't load (${r.status})`);
      setBuildings(j.buildings);
    } catch (e) { setError((e as Error).message); setBuildings([]); }
  }, [year]);
  useEffect(() => { setBuildings(null); load(); }, [load]);

  const post = async (body: Record<string, unknown>, key: string) => {
    setBusy(key);
    try {
      const r = await fetch("/api/cam-recon/review", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ year, ...body }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Couldn't save");
      setBuildings((bs) => bs?.map((b) => (b.code === body.property ? { ...b, marks: j.marks } : b)) ?? bs);
    } catch (e) { setError((e as Error).message); }
    finally { setBusy(null); }
  };

  const totals = useMemo(() => {
    const ts = (buildings ?? []).flatMap((b) => b.tenants);
    return {
      tenants: ts.length,
      toSettle: ts.filter((t) => t.todo.length).length,
      fresh: ts.filter((t) => t.status === "new").length,
      signed: (buildings ?? []).filter((b) => b.marks.signoff?.fp === b.fingerprint).length,
    };
  }, [buildings]);
  const rollThrough = buildings?.find((b) => b.rollThrough)?.rollThrough ?? null;

  return (
    <div className="page">
      <PageHeader
        title="Methodology Review"
        info={<>The terms each {year} CAM / RET reconciliation will apply, tenant by tenant, before the year closes — read from the unit pages and last year&apos;s reconciliation, for every tenant on a {year} rent roll (movers included). Tick a tenant once its terms match the lease; correct a term on its unit page. Expenses and estimates billed settle once the year&apos;s GLs are in.</>}
        pickers={
          <HeaderSelect value={String(year)} onChange={(v) => setYear(Number(v))} displayLabel={`${year} Reconciliation`} ariaLabel="Reconciliation year">
            {[thisYear() + 1, thisYear(), thisYear() - 1].map((y) => <option key={y} value={y}>{y} Reconciliation</option>)}
          </HeaderSelect>
        }
        actions={<>
          <DisplayMenu badge={onlyOpen ? 1 : undefined}>
            <CheckRow label="Only tenants to settle" checked={onlyOpen} onChange={setOnlyOpen} />
          </DisplayMenu>
          <DownloadMenu label="Export" items={[
            { label: "Review sheet (PDF) — every building", href: `/api/cam-recon/review?year=${year}&format=pdf` },
            ...(buildings ?? []).map((b) => ({ label: `${b.code} · ${b.name}`, href: `/api/cam-recon/review?year=${year}&format=pdf&property=${encodeURIComponent(b.code)}` })),
          ]} />
        </>}
        meta={<MetaLine>{buildings ? <>
          {totals.tenants} tenants · {totals.fresh} new · {totals.toSettle} to settle · {totals.signed} of {buildings.length} buildings signed off
          {rollThrough ? <> · rent rolls through {rollThrough}</> : null}
          {" · "}<Link className="text-link" href="/cam-recon">CAM Reconciliation <ChevronRight size={16} strokeWidth={1.75} /></Link>
        </> : "Reading the year's rent rolls…"}</MetaLine>}
      />

      {error && <StatusBanner tone="danger" title="Something went wrong">{error}</StatusBanner>}
      {!buildings ? <LoadingState status="Reading the year's rent rolls and the unit pages" /> : !buildings.length ? (
        <StatusBanner tone="info" title={`No ${year} rent rolls yet`}>The review lists the tenants on the year&apos;s rent rolls — import one to start.</StatusBanner>
      ) : (
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={{ ...thL, width: 44 }} />
                <th style={thL}>Tenant</th>
                <th style={th}>SF</th>
                <th style={thL}>Occupancy</th>
                <th style={thL}>Terms</th>
              </tr>
            </thead>
            <tbody>
              {buildings.map((b) => {
                const rows = onlyOpen ? b.tenants.filter((t) => t.todo.length) : b.tenants;
                if (onlyOpen && !rows.length) return null;
                const so = b.marks.signoff;
                const signed = so && so.fp === b.fingerprint;
                const open = b.tenants.filter((t) => t.todo.length).length;
                return [
                  <tr key={b.code} style={{ background: "var(--c-f8fafc)" }}>
                    <td colSpan={5} style={{ ...tdL, padding: "12px 14px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: "var(--fs-14)" }}><code>{b.code}</code> · {b.name}</strong>
                        <span className="muted small">{b.tenants.length} tenants{open ? ` · ${open} to settle` : ""}</span>
                        <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
                          {signed
                            ? <span className="small" style={{ color: "var(--c-067647)", fontWeight: 600 }}>Signed off by {so!.by} · {dateOf(so!.at)}</span>
                            : so ? <span className="small" style={{ color: "var(--c-b54708)", fontWeight: 600 }}>Changed since signed off</span> : null}
                          {signed
                            ? <button className="btn sm" disabled={busy === b.code} onClick={() => post({ property: b.code, signoff: false }, b.code)}>Undo</button>
                            : <button className="btn sm primary" disabled={busy === b.code} onClick={() => post({ property: b.code, signoff: true }, b.code)}>Terms look good — sign off</button>}
                        </span>
                      </div>
                      {b.gone.length ? <div className="muted small" style={{ marginTop: 4 }}>On the {year - 1} reconciliation, not on a {year} rent roll: {b.gone.map((g) => g.name).join(", ")}</div> : null}
                    </td>
                  </tr>,
                  ...rows.map((t) => <TenantRow key={`${b.code}-${t.unitRef}-${t.name}`} t={t} mark={b.marks.ticks[t.unitRef]} busy={busy === `${b.code}-${t.unitRef}`}
                    onToggle={() => post({ property: b.code, unitRef: t.unitRef, ticked: !b.marks.ticks[t.unitRef] }, `${b.code}-${t.unitRef}`)} />),
                ];
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function TenantRow({ t, mark, busy, onToggle }: { t: ReviewTenant; mark?: { by: string; at: string }; busy: boolean; onToggle: () => void }) {
  return (
    <tr className="task-row" style={{ opacity: t.notReconciled ? 0.65 : 1 }}>
      <td style={{ ...tdL, verticalAlign: "top" }}>
        <span style={{ opacity: busy ? 0.5 : 1 }}><RoundCheck done={!!mark} onToggle={onToggle} label={`Terms checked for ${t.name}`} /></span>
      </td>
      <td style={{ ...tdL, verticalAlign: "top", minWidth: 220 }}>
        <Link href={`/units/${encodeURIComponent(t.unitRef)}`} style={{ fontWeight: 600, color: "inherit" }}>{t.name}</Link>
        <div className="small muted"><code>{t.unitRef}</code>{t.status === "new" ? " · New" : ""}{mark ? ` · Checked by ${mark.by} ${dateOf(mark.at)}` : ""}</div>
        {t.todo.map((x) => (
          <div key={x} className="small" style={{ color: "var(--c-b54708)", display: "flex", gap: 6, alignItems: "flex-start", marginTop: 4 }}>
            <TriangleAlert size={16} strokeWidth={1.75} style={{ flex: "none" }} />{x}
          </div>
        ))}
      </td>
      <td style={{ ...td, verticalAlign: "top" }}>{Math.round(t.sqft).toLocaleString("en-US")}</td>
      <td style={{ ...tdL, verticalAlign: "top", whiteSpace: "nowrap" }}>{t.occupancy}</td>
      <td style={{ ...tdL, verticalAlign: "top" }}>
        {t.notReconciled ? <span className="muted">{t.notReconciled}</span> : (
          <div style={{ display: "flex", flexWrap: "wrap", gap: "4px 16px", fontSize: "var(--fs-13)" }}>
            {t.terms.map((x) => {
              const cell = <span><span className="muted">{x.label}</span> <strong style={{ color: x.flag ? "var(--c-b54708)" : undefined }}>{x.value}</strong></span>;
              return <span key={x.label}>{x.hint ? <HoverCard title={x.label} rows={[{ label: x.value, value: "" }]} body={<div className="small">{x.hint}</div>}>{cell}</HoverCard> : cell}</span>;
            })}
          </div>
        )}
      </td>
    </tr>
  );
}
