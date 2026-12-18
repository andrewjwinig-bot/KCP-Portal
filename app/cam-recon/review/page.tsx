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
import { MetaLine, titleName } from "@/app/components/LastImported";
import { DownloadMenu } from "@/app/components/DownloadMenu";
import { DisplayMenu, CheckRow } from "@/app/components/DisplayMenu";
import { StatusBanner } from "@/app/components/StatusBanner";
import { RoundCheck } from "@/app/components/RoundCheck";
import { TabButton } from "@/app/components/TabButton";
import { useUser } from "@/app/components/UserProvider";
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
  // Nancy reviews the business parks, Harry the centres; everyone else picks.
  const { user } = useUser();
  const [kind, setKind] = useState<"office" | "retail">(user?.id === "harry" ? "retail" : "office");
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
          {rollThrough ? <> · rent rolls through {new Date(`${rollThrough}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric" })}</> : null}
          {" · "}<Link className="text-link" href="/cam-recon">CAM Reconciliation <ChevronRight size={16} strokeWidth={1.75} /></Link>{" · "}<Link className="text-link" href="/cam-recon/backtest">{year - 1} Back-Test <ChevronRight size={16} strokeWidth={1.75} /></Link>
        </> : "Reading the year's rent rolls…"}</MetaLine>}
      />

      {error && <StatusBanner tone="danger" title="Something went wrong">{error}</StatusBanner>}
      {!buildings ? <LoadingState status="Reading the year's rent rolls and the unit pages" /> : !buildings.length ? (
        <StatusBanner tone="info" title={`No ${year} rent rolls yet`}>The review lists the tenants on the year&apos;s rent rolls — import one to start.</StatusBanner>
      ) : (<>
        <div style={{ display: "flex", gap: 6, margin: "4px 0 12px" }}>
          {(["office", "retail"] as const).map((k) => {
            const bs = buildings.filter((b) => b.kind === k);
            const open = bs.reduce((n, b) => n + b.tenants.filter((t) => t.todo.length).length, 0);
            return <TabButton key={k} active={kind === k} onClick={() => setKind(k)}>{k === "office" ? "Business Parks" : "Shopping Centers"}{open ? ` · ${open} to settle` : ""}</TabButton>;
          })}
        </div>
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed", minWidth: kind === "office" ? 980 : 1100 }}>
            <colgroup>
              <col style={{ width: 44 }} />
              <col style={{ width: kind === "office" ? "30%" : "24%" }} />
              <col style={{ width: 76 }} />
              <col style={{ width: 128 }} />
              {COLS[kind].map((c) => <col key={c.label} style={{ width: c.width }} />)}
            </colgroup>
            <thead>
              <tr>
                <th style={thL} />
                <th style={thL}>Tenant</th>
                <th style={th}>SF</th>
                <th style={thL}>Occupancy</th>
                {COLS[kind].map((c) => <th key={c.label} style={c.right ? th : thL}>{c.head}</th>)}
              </tr>
            </thead>
            <tbody>
              {buildings.filter((b) => b.kind === kind).map((b) => {
                const rows = onlyOpen ? b.tenants.filter((t) => t.todo.length) : b.tenants;
                if (onlyOpen && !rows.length) return null;
                const so = b.marks.signoff;
                const signed = so && so.fp === b.fingerprint;
                const open = b.tenants.filter((t) => t.todo.length).length;
                const ticked = b.tenants.filter((t) => b.marks.ticks[t.unitRef]).length;
                return [
                  <tr key={b.code}>
                    <td colSpan={4 + COLS[kind].length} style={{ ...tdL, padding: "12px 14px", background: "var(--c-f8fafc)" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: "var(--fs-14)" }}><code>{b.code}</code> · {b.name}</strong>
                        <span className="muted small">{ticked} of {b.tenants.length} checked{open ? ` · ${open} to settle` : ""}</span>
                        <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
                          {signed
                            ? <span className="small" style={{ color: "var(--c-067647)", fontWeight: 600 }}>Signed off by {titleName(so!.by)} · {dateOf(so!.at)}</span>
                            : so ? <span className="small" style={{ color: "var(--c-b54708)", fontWeight: 600 }}>Changed since signed off</span> : null}
                          {signed
                            ? <button className="btn sm" disabled={busy === b.code} onClick={() => post({ property: b.code, signoff: false }, b.code)}>Undo</button>
                            : <button className="btn sm primary" disabled={busy === b.code} onClick={() => post({ property: b.code, signoff: true }, b.code)}>Sign Off</button>}
                        </span>
                      </div>
                      {b.gone.length ? <div className="muted small" style={{ marginTop: 4 }}>Left before {year}: {b.gone.map((g) => g.name).join(", ")}</div> : null}
                    </td>
                  </tr>,
                  ...rows.map((t) => <TenantRow key={`${b.code}-${t.unitRef}-${t.name}`} t={t} kind={kind} mark={b.marks.ticks[t.unitRef]} busy={busy === `${b.code}-${t.unitRef}`}
                    onToggle={() => post({ property: b.code, unitRef: t.unitRef, ticked: !b.marks.ticks[t.unitRef] }, `${b.code}-${t.unitRef}`)} />),
                ];
              })}
            </tbody>
          </table>
        </div>
      </>)}
    </div>
  );
}

type Col = { label: string; head: string; width: number | string; right?: boolean };
/** One column per term the recon applies; anything else rides under the tenant. */
const COLS: Record<"office" | "retail", Col[]> = {
  office: [
    { label: "Share", head: "Share", width: 80, right: true },
    { label: "Base year", head: "Base Year", width: 190 },
    { label: "Stop", head: "Stop", width: 110 },
    { label: "Gross-up", head: "Gross-Up", width: 84 },
    { label: "Snow", head: "Snow", width: 150 },
  ],
  retail: [
    { label: "CAM share", head: "CAM", width: 76, right: true },
    { label: "INS share", head: "INS", width: 76, right: true },
    { label: "RET share", head: "RET", width: 76, right: true },
    { label: "Admin fee", head: "Admin", width: 70, right: true },
    { label: "Excluded lines", head: "Excluded Lines", width: "22%" },
  ],
};

function TenantRow({ t, kind, mark, busy, onToggle }: { t: ReviewTenant; kind: "office" | "retail"; mark?: { by: string; at: string }; busy: boolean; onToggle: () => void }) {
  const cols = COLS[kind];
  const inCols = new Set([...cols.map((c) => c.label), "SF"]);
  const extra = t.terms.filter((x) => !inCols.has(x.label));
  const sfTerm = t.terms.find((x) => x.label === "SF");
  const cell = (label: string, right?: boolean) => {
    const x = t.terms.find((y) => y.label === label);
    if (!x) return <td key={label} style={right ? td : tdL}><span className="muted">—</span></td>;
    // "2025 (reset 7/1/2025 from 2019)" → the figure, its explanation under it.
    const m = x.value.match(/^(.*?) \((.*)\)$/);
    const v = <span style={{ color: x.flag ? "var(--c-b54708)" : undefined, fontWeight: x.flag ? 600 : undefined }}>
      {m ? <>{m[1]}<div className="small muted" style={{ fontWeight: 400 }}>{m[2][0].toUpperCase() + m[2].slice(1)}</div></> : x.value}
    </span>;
    return <td key={label} style={{ ...(right ? td : tdL), verticalAlign: "top", whiteSpace: "normal", overflowWrap: "anywhere" }}>{x.hint ? <HoverCard title={x.label} rows={[{ label: x.value, value: "" }]} body={<div className="small">{x.hint}</div>}>{v}</HoverCard> : v}</td>;
  };
  return (
    <tr className="task-row" style={{ opacity: t.notReconciled ? 0.65 : 1 }}>
      <td style={{ ...tdL, verticalAlign: "top" }}>
        <span style={{ opacity: busy ? 0.5 : 1 }}><RoundCheck done={!!mark} onToggle={onToggle} label={`Terms checked for ${t.name}`} /></span>
      </td>
      <td style={{ ...tdL, verticalAlign: "top" }}>
        <Link href={`/units/${encodeURIComponent(t.unitRef)}`} style={{ fontWeight: 600, color: "inherit", textDecoration: "none" }}>{t.name}</Link>
        <div className="small muted"><code>{t.unitRef}</code>{t.status === "new" ? " · New" : ""}{mark ? ` · Checked by ${titleName(mark.by)} ${dateOf(mark.at)}` : ""}</div>
        {extra.map((x) => (
          <div key={x.label + x.value} className="small" style={{ marginTop: 3, color: x.flag ? "var(--c-b54708)" : undefined }}>
            <span className="muted">{x.label === "Lease" ? "Lease:" : `${x.label}:`}</span> {x.value}
          </div>
        ))}
        {t.todo.map((x) => (
          <div key={x} className="small" style={{ color: "var(--c-b54708)", display: "flex", gap: 6, alignItems: "flex-start", marginTop: 4, fontWeight: 600 }}>
            <TriangleAlert size={16} strokeWidth={1.75} style={{ flex: "none" }} />{x}
          </div>
        ))}
      </td>
      <td style={{ ...td, verticalAlign: "top" }}>
        {Math.round(t.sqft).toLocaleString("en-US")}
        {sfTerm ? <HoverCard title="SF changed" rows={[{ label: sfTerm.value, value: "" }]} body={sfTerm.hint ? <div className="small">{sfTerm.hint}</div> : undefined}><div className="small" style={{ color: "var(--c-b54708)" }}>was {sfTerm.value.split(" →")[0]}</div></HoverCard> : null}
      </td>
      <td style={{ ...tdL, verticalAlign: "top" }}><span className="small">{t.occupancy}</span></td>
      {t.notReconciled
        ? <td colSpan={cols.length} style={{ ...tdL, verticalAlign: "top" }}><span className="muted">{t.notReconciled}</span></td>
        : cols.map((c) => cell(c.label, c.right))}
    </tr>
  );
}
