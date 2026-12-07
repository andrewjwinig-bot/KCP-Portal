"use client";

// CAM / RET ESTIMATES — EVERY office building and shopping centre (owner,
// 12/2026: "you only have 2025 and only have the office buildings? what about
// all the rest? … the 2026 rent roll charges are the estimates for 2026").
// Each tenant's estimate billed today (2026) beside the budget year's, the
// change and why in plain words, grouped by property — and ONE master Skyline
// charge import for all of them. The figures are each property's budget
// draft's own (keptEstimates.ts), kept when its draft is built; "Refresh"
// rebuilds them.

import WhyText from "@/app/components/WhyText";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Download, RefreshCw } from "lucide-react";
import { PageHeader } from "@/app/components/PageHeader";
import { HeaderSelect } from "@/app/components/HeaderSelect";
import { MetaLine } from "@/app/components/LastImported";
import { DownloadMenu } from "@/app/components/DownloadMenu";
import { StatPill } from "@/app/components/Pill";
import { StatusBanner } from "@/app/components/StatusBanner";
import { HoverCard } from "@/app/components/HoverCard";
import LoadingState from "@/app/components/LoadingState";
import { th, thL, td, tdL } from "@/app/components/tableStyles";
import type { KeptProperty, KeptTenant } from "@/lib/financials/budgets/keptEstimates";
import { masterCsv, masterRows, masterXlsx } from "@/lib/financials/budgets/masterChargeImport";
import { estimateSupportPdf } from "@/lib/financials/budgets/estimateSupportPdf";

type Prop = { code: string; name: string; book: string; kept: KeptProperty | null };

const money0 = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");
const num = (n: number | null | undefined) => (n == null || Math.abs(n) < 0.5 ? "—" : Math.round(n).toLocaleString("en-US"));
const signed = (n: number) => (Math.abs(n) < 0.5 ? "—" : `${n > 0 ? "+" : "−"}${Math.abs(Math.round(n)).toLocaleString("en-US")}`);
const pctS = (n: number | null) => (n == null ? "new" : `${n > 0 ? "+" : "−"}${Math.abs(n).toFixed(1)}%`);
const tone = (n: number) => (n > 0.5 ? "var(--c-b45309)" : n < -0.5 ? "var(--c-067647)" : "var(--muted)");
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const LABEL = { cam: "CAM", ins: "INS", ret: "RET" } as const;

function save(data: BlobPart, name: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

const sum = (ts: KeptTenant[], k: "now" | "next" | "recon") => ts.reduce((a, t) => a + (t[k]?.total ?? 0), 0);
const today = () => new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
/** A tenant's backup PDF — the same one the budget's CAM Estimates card
 *  draws, from the data kept with the estimate. */
async function downloadSupport(ts: KeptTenant[], name: string) {
  const list = ts.map((t) => t.support).filter((x): x is NonNullable<KeptTenant["support"]> => !!x);
  if (!list.length) return;
  save(await estimateSupportPdf(list, today()), name, "application/pdf");
}

export default function CamEstimatesPage() {
  const year = new Date().getFullYear() + 1;
  const [props, setProps] = useState<Prop[] | null>(null);
  const [book, setBook] = useState("all");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<{ done: number; total: number; on: string } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  const load = useCallback(() => {
    fetch(`/api/cam-recon/estimates?year=${year}`).then((r) => r.json()).then((j) => setProps(j.properties ?? [])).catch(() => setProps([]));
  }, [year]);
  useEffect(() => { load(); }, [load]);

  const refresh = async (codes: string[]) => {
    setErrors([]);
    const errs: string[] = [];
    for (let i = 0; i < codes.length; i++) {
      setBusy({ done: i, total: codes.length, on: codes[i] });
      const r = await fetch("/api/cam-recon/estimates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ year, code: codes[i] }) })
        .then(async (x) => ({ ok: x.ok, j: await x.json().catch(() => ({})) })).catch(() => ({ ok: false, j: { error: "Couldn't reach the server." } }));
      if (!r.ok) errs.push(`${codes[i]}: ${r.j?.error ?? "failed"}`);
      else setProps((ps) => ps?.map((p) => (p.code === codes[i] ? { ...p, kept: r.j.kept ?? p.kept } : p)) ?? ps);
    }
    setBusy(null);
    setErrors(errs);
  };

  const books = useMemo(() => [...new Set((props ?? []).map((p) => p.book))], [props]);
  const shown = (props ?? []).filter((p) => book === "all" || p.book === book);
  const ready = shown.filter((p) => p.kept);
  const tenants = ready.flatMap((p) => p.kept!.tenants);
  const rows = useMemo(() => masterRows(ready.map((p) => p.kept!)), [ready]);
  const missing = shown.filter((p) => !p.kept);
  const oldest = ready.map((p) => p.kept!.at).sort()[0];
  const now = sum(tenants, "now"), next = sum(tenants, "next");
  const withSupport = tenants.filter((t) => t.support);
  // Kept before the PDF data was — Refresh fills it.
  const noSupport = ready.filter((p) => p.kept!.tenants.length && !p.kept!.tenants.some((t) => t.support));

  if (!props) return <main><LoadingState status="Loading estimates" /></main>;

  const scope = book === "all" ? "All" : book.replace(/\s+/g, "");
  return (
    <main style={{ display: "grid", gap: 14, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <PageHeader
        title="CAM / RET Estimates"
        info={<>Every office building and shopping centre&rsquo;s monthly CAM, insurance and tax estimate per tenant: {year - 1} is what each tenant is billed today, {year} is its budget&rsquo;s. Export builds ONE Skyline charge import for every property shown — no header row, vacant suites, assumed lease-ups and $0 lines left off, effective 1/1/{year}. Figures come from each property&rsquo;s budget draft; Refresh rebuilds them after the budgets change.</>}
        pickers={
          <HeaderSelect value={book} onChange={setBook} displayLabel={book === "all" ? "All Properties" : book} ariaLabel="Properties">
            <option value="all">All Properties</option>
            {books.map((b) => <option key={b} value={b}>{b}</option>)}
          </HeaderSelect>
        }
        actions={<>
          <button type="button" className="btn" disabled={!!busy} onClick={() => refresh(shown.map((p) => p.code))}>
            <RefreshCw size={16} strokeWidth={1.75} /> {busy ? `Refreshing ${busy.on} (${busy.done + 1} of ${busy.total})` : missing.length ? `Build ${missing.length} Missing` : "Refresh"}
          </button>
          <DownloadMenu label="Export" disabled={!rows.length} items={[
            { label: "Tenant backup (PDF)", description: noSupport.length ? `Refresh ${noSupport.length} ${noSupport.length === 1 ? "property" : "properties"} first to include them` : "Every tenant: 3-year history, why it changed, the expenses and notes",
              onClick: () => downloadSupport(withSupport, `${scope} ${year} CAM Estimates - Tenant Backup.pdf`) },
            { label: "Master Skyline import (.xlsx)", description: `${rows.length} charges · ${ready.length} properties · effective 1/1/${year}`,
              onClick: async () => save(await masterXlsx(rows), `${scope} ${year} CAM Estimates - Skyline Import.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") },
            { label: "Master Skyline import (.csv)", description: "The same rows as CSV",
              onClick: () => save(masterCsv(rows), `${scope} ${year} CAM Estimates - Skyline Import.csv`, "text/csv;charset=utf-8") },
          ]} />
        </>}
        meta={<MetaLine at={oldest ?? null} label="Built from the budgets">{missing.length ? <> · {missing.length} not built yet</> : null}</MetaLine>}
      >
        <div className="pills" style={{ justifyContent: "flex-start" }}>
          <StatPill label={`${year - 1} · billed today`} value={`${money0(now)}/mo`} sub={`${tenants.filter((t) => t.now).length} tenants`} />
          <StatPill label={`${year} estimates`} value={`${money0(next)}/mo`} sub={`${ready.length} of ${shown.length} properties`} />
          <StatPill label="Change" value={`${next - now >= 0 ? "+" : "−"}${money0(Math.abs(next - now))}`} sub={now ? pctS(((next - now) / now) * 100) + " a month" : ""} accent={tone(next - now)} />
          <StatPill label="Charges to import" value={String(rows.length)} sub="current tenants only" />
        </div>
      </PageHeader>

      <StatusBanner tone="warning" icon="clock" title={`Before importing: stop each tenant's ${year - 1} CAM, INS and RET charges in Skyline`}>
        End them 12/31/{year - 1}, then import the master file — otherwise {year} bills on top of {year - 1}.
      </StatusBanner>

      {errors.length > 0 && (
        <StatusBanner tone="danger" title="Some properties couldn't be built">{errors.join(" · ")}</StatusBanner>
      )}

      <section className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ ...thL, paddingLeft: 16 }}>Tenant</th>
              <th style={th}>{String(year - 2).slice(2)}*</th>
              <th style={th}>{String(year - 1).slice(2)}</th>
              <th style={th}>{String(year).slice(2)}</th>
              <th style={th}>Change</th>
              <th style={thL}>Why</th>
              <th style={{ ...th, width: 1, paddingRight: 16 }} aria-label="PDF" />
            </tr>
          </thead>
          <tbody>
            {shown.map((p) => {
              const ts = p.kept?.tenants ?? [];
              const pn = sum(ts, "now"), px = sum(ts, "next"), pr = sum(ts, "recon");
              const isOpen = !!open[p.code];
              return (
                <Fragment key={p.code}>
                  <tr onClick={() => p.kept && setOpen((o) => ({ ...o, [p.code]: !o[p.code] }))}
                    style={{ background: "var(--canvas, #F4F6F9)", cursor: p.kept ? "pointer" : "default" }}>
                    <td style={{ ...tdL, fontWeight: 800, paddingLeft: 16 }}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                        {p.kept ? (isOpen ? <ChevronDown size={16} strokeWidth={1.75} /> : <ChevronRight size={16} strokeWidth={1.75} />) : <span style={{ width: 16 }} />}
                        <code>{p.code}</code> {p.name}
                        <span className="muted" style={{ fontWeight: 500, fontSize: "var(--fs-13)" }}>· {p.kept ? `${ts.length} tenants` : "not built yet"}</span>
                      </span>
                    </td>
                    {p.kept ? <>
                      <td style={{ ...td, fontWeight: 700, color: "var(--muted)" }}>{num(pr)}</td>
                      <td style={{ ...td, fontWeight: 700 }}>{num(pn)}</td>
                      <td style={{ ...td, fontWeight: 700 }}>{num(px)}</td>
                      <td style={{ ...td, fontWeight: 700, color: tone(px - pn) }}>{signed(px - pn)}</td>
                      <td style={tdL} className="muted">Updated {when(p.kept.at)}</td>
                      <td style={{ ...td, paddingRight: 16, whiteSpace: "nowrap" }} onClick={(e) => e.stopPropagation()}>
                        {ts.some((t) => t.support)
                          ? <button type="button" className="btn sm icon-tip" aria-label="Download PDF for every tenant" data-tip="Download PDF for every tenant" onClick={() => downloadSupport(ts, `${p.code} ${year} CAM Estimates - Tenant Backup.pdf`)}>
                              <Download size={16} strokeWidth={1.75} aria-hidden />
                            </button>
                          : ts.length > 0 && <button type="button" className="btn sm" disabled={!!busy} onClick={() => refresh([p.code])}>Refresh for PDFs</button>}
                      </td>
                    </> : (
                      <td colSpan={6} style={{ ...tdL, paddingRight: 16 }}>
                        <button type="button" className="btn sm" disabled={!!busy} onClick={(e) => { e.stopPropagation(); refresh([p.code]); }}>Build</button>
                      </td>
                    )}
                  </tr>
                  {isOpen && ts.map((t) => <TenantRow key={t.unitRef + t.tenant} t={t} year={year} />)}
                </Fragment>
              );
            })}
            <tr style={{ fontWeight: 800 }}>
              <td style={{ ...tdL, paddingLeft: 16, borderTop: "2px solid var(--border)" }}>Total</td>
              <td style={{ ...td, borderTop: "2px solid var(--border)", color: "var(--muted)" }}>${num(sum(tenants, "recon"))}</td>
              <td style={{ ...td, borderTop: "2px solid var(--border)" }}>${num(now)}</td>
              <td style={{ ...td, borderTop: "2px solid var(--border)" }}>${num(next)}</td>
              <td style={{ ...td, borderTop: "2px solid var(--border)", color: tone(next - now) }}>{signed(next - now)}</td>
              <td style={{ ...tdL, borderTop: "2px solid var(--border)" }} />
              <td style={{ ...tdL, borderTop: "2px solid var(--border)" }} />
            </tr>
          </tbody>
        </table>
        <div className="muted" style={{ padding: "8px 16px 12px", fontSize: "var(--fs-12)" }}>
          A month. * {year - 2} is the reconciled actual; {year - 1} and {year} are estimates.
        </div>
      </section>
    </main>
  );
}

function TenantRow({ t, year }: { t: KeptTenant; year: number }) {
  const split = (x: KeptTenant["next"] | null) => (x ? (["cam", "ins", "ret"] as const).filter((k) => Math.abs(x[k]) >= 0.5).map((k) => ({ label: LABEL[k], value: money0(x[k]) })) : []);
  return (
    <tr className="task-row">
      <td style={{ ...tdL, whiteSpace: "normal", minWidth: 200, paddingLeft: 38 }}>
        <div style={{ fontWeight: 600 }}>{t.tenant || "Spec tenant"}{t.overridden && <span style={{ color: "var(--brand)", fontWeight: 700, fontSize: "var(--fs-12)" }}> · set by hand</span>}</div>
        <div className="muted" style={{ fontSize: "var(--fs-12)" }}><code>{t.unitRef}</code>{t.skip ? ` · not imported — ${t.skip.toLowerCase()}` : ""}</div>
      </td>
      <td style={{ ...td, color: "var(--muted)" }}>{t.recon && t.recon.total >= 0.5 ? <HoverCard title={`${t.tenant} · ${year - 2} actual (reconciled)`} rows={split(t.recon)}>{num(t.recon.total)}</HoverCard> : "—"}</td>
      <td style={{ ...td, color: "var(--muted)" }}>{t.now ? <HoverCard title={`${t.tenant} · billed today`} rows={split(t.now)}>{num(t.now.total)}</HoverCard> : "—"}</td>
      <td style={{ ...td, fontWeight: 700 }}><HoverCard title={`${t.tenant} · ${year}`} rows={split(t.next)}>{num(t.next.total)}</HoverCard></td>
      <td style={{ ...td, fontWeight: 700, color: tone(t.change) }}>
        {signed(t.change)}{t.changePct != null && Math.abs(t.change) >= 0.5 && <div style={{ fontSize: "var(--fs-12)", fontWeight: 600 }}>{pctS(t.changePct)}</div>}
      </td>
      <td style={{ ...tdL, whiteSpace: "normal", minWidth: 260, fontSize: "var(--fs-13-5)", lineHeight: 1.4 }}>
        {t.why.map((w, i) => <div key={i}><WhyText text={w} /></div>)}
      </td>
      <td style={{ ...td, paddingRight: 16 }}>
        {t.support && (
          <button type="button" className="btn sm icon-tip" aria-label="Download PDF" data-tip="Download PDF"
            onClick={() => downloadSupport([t], `${t.unitRef} ${t.tenant || "Tenant"} ${year} CAM estimate.pdf`)}>
            <Download size={16} strokeWidth={1.75} aria-hidden />
          </button>
        )}
      </td>
    </tr>
  );
}
