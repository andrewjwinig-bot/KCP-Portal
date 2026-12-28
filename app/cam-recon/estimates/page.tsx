"use client";

// CAM / RET ESTIMATES — EVERY office building and shopping centre (owner,
// 12/2026: "you only have 2025 and only have the office buildings? what about
// all the rest? … the 2026 rent roll charges are the estimates for 2026").
// Each tenant's estimate billed today (2026) beside the budget year's, the
// change and why in plain words, grouped by property — and ONE master Skyline
// charge import for all of them. The figures are each property's budget
// draft's own (keptEstimates.ts), kept when its draft is built — and the page
// rebuilds every property itself each time it opens (owner: "why do i have to
// 'build' cam estimates it should trickle down from budget and existing cam
// methodology"), showing the kept figures at once and replacing them as each
// property's budget comes back. No Build / Refresh button.

import WhyText from "@/app/components/WhyText";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, FileText, Lock } from "lucide-react";
import { PageHeader } from "@/app/components/PageHeader";
import { HeaderSelect } from "@/app/components/HeaderSelect";
import { MetaLine, titleName } from "@/app/components/LastImported";
import { DownloadMenu } from "@/app/components/DownloadMenu";
import { StatPill } from "@/app/components/Pill";
import { StatusBanner } from "@/app/components/StatusBanner";
import { SkylineLoadSteps } from "./SkylineLoadSteps";
import { HoverCard } from "@/app/components/HoverCard";
import { CurrentEstimate } from "@/app/components/CurrentEstimate";
import LoadingState from "@/app/components/LoadingState";
import { EstimateBreakdownTable } from "@/app/components/EstimateBreakdownTable";
import { splitMoved } from "@/lib/financials/budgets/estimateSplit";
import { th, thL, td, tdL } from "@/app/components/tableStyles";
import type { KeptProperty, KeptTenant } from "@/lib/financials/budgets/keptEstimates";
import { addedSince, driftOf, estimatesYear } from "@/lib/financials/budgets/estimateLock";
import { PROPERTY_KEY } from "@/lib/financials/budgets/estimateReview";
import { figuresOf, movedText } from "@/lib/financials/budgets/signedFigures";
import { UnlockButton } from "@/app/financials/budgets/draft/UnlockButton";
import { isBudgetAuthor } from "@/lib/financials/budgets/contributors";
import { useUser } from "@/app/components/UserProvider";
import { masterCsv, masterRows, masterXlsx } from "@/lib/financials/budgets/masterChargeImport";
import { estimateSupportPdf } from "@/lib/financials/budgets/estimateSupportPdf";
import { reviewSummary, reviewSummaryPdf, reviewSummaryXlsx } from "@/lib/financials/budgets/estimateReviewSummary";

type Prop = { code: string; name: string; book: string; kept: KeptProperty | null };

const money0 = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");
const num = (n: number | null | undefined) => (n == null || Math.abs(n) < 0.5 ? "—" : Math.round(n).toLocaleString("en-US"));
const signed = (n: number) => (Math.abs(n) < 0.5 ? "—" : `${n > 0 ? "+" : "−"}${Math.abs(Math.round(n)).toLocaleString("en-US")}`);
const pctS = (n: number | null) => (n == null ? "new" : `${n > 0 ? "+" : "−"}${Math.abs(n).toFixed(1)}%`);
// An increase is coloured only past 10% AND $100+ a month (owner, 12/2026;
// 12/17/26: "nobody is worried about $20/mo total increase"); a smaller one
// reads in plain ink. `pct` null = new from nothing, which counts as over.
const pctOf = (change: number, base: number) => (base > 0.5 ? (change / base) * 100 : null);
const tone = (n: number, pct: number | null) =>
  (n > 0.5 ? ((pct == null || pct > 10) && n >= 100 ? "var(--c-b45309)" : "var(--text)") : n < -0.5 ? "var(--c-067647)" : "var(--muted)");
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
 *  draws, from the data kept with the estimate. `split` adds the expense
 *  breakdown as a second page; only the tenant's own window asks for it. */
async function downloadSupport(ts: KeptTenant[], name: string, split = false) {
  const list = ts.flatMap((t) => (t.support ? [{ ...t.support, ...(split ? { split: t.split } : {}) }] : []));
  if (!list.length) return;
  save(await estimateSupportPdf(list, today()), name, "application/pdf");
}

export default function CamEstimatesPage() {
  const year = estimatesYear();
  const [props, setProps] = useState<Prop[] | null>(null);
  const [book, setBook] = useState("all");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  // The tenant whose breakdown is open: property code + tenant, so it follows
  // the property as its budget comes back.
  const [detail, setDetail] = useState<{ code: string; unitRef: string; tenant: string } | null>(null);
  // Properties still being rebuilt from their budgets, and how many are done.
  const [pending, setPending] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);

  /** Rebuild each property from its budget draft — three at a time — and lay
   *  each result in as it lands. */
  const refresh = useCallback(async (codes: string[]) => {
    setErrors([]);
    setPending(new Set(codes));
    setProgress({ done: 0, total: codes.length });
    const errs: string[] = [];
    const queue = [...codes];
    let done = 0;
    const worker = async () => {
      for (let code = queue.shift(); code; code = queue.shift()) {
        const r = await fetch("/api/cam-recon/estimates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ year, code }) })
          .then(async (x) => ({ ok: x.ok, j: await x.json().catch(() => ({})) })).catch(() => ({ ok: false, j: { error: "Couldn't reach the server." } }));
        if (!r.ok) errs.push(`${code}: ${r.j?.error ?? "failed"}`);
        else setProps((ps) => ps?.map((p) => (p.code === code ? { ...p, kept: r.j.kept ?? p.kept } : p)) ?? ps);
        done++;
        setProgress({ done, total: codes.length });
        setPending((s) => { const n = new Set(s); n.delete(code!); return n; });
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setProgress(null);
    setErrors(errs);
  }, [year]);

  useEffect(() => {
    let live = true;
    fetch(`/api/cam-recon/estimates?year=${year}`).then((r) => r.json()).then((j) => {
      if (!live) return;
      const ps: Prop[] = j.properties ?? [];
      setProps(ps);
      // Always current with the budgets: rebuild every property on open.
      if (ps.length) refresh(ps.map((p) => p.code));
    }).catch(() => live && setProps([]));
    return () => { live = false; };
  }, [year, refresh]);
  const updating = !!progress;
  const [lockBusy, setLockBusy] = useState(false);
  const [signBusy, setSignBusy] = useState(false);
  const { user } = useUser();
  const canSign = isBudgetAuthor(user.id);
  /** Note that a master import carried these locked figures ("exported"), or
   *  reopen a property's sign-off ("unlock"). */
  const setLock = async (codes: string[], action: "exported" | "unlock") => {
    if (!codes.length) return;
    setLockBusy(true);
    const r = await fetch("/api/cam-recon/estimates", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ year, action, codes }) })
      .then(async (x) => ({ ok: x.ok, j: await x.json().catch(() => ({})) })).catch(() => ({ ok: false, j: { error: "Couldn't reach the server." } }));
    setLockBusy(false);
    if (!r.ok) { setErrors([r.j?.error ?? "Couldn't save."]); return; }
    setProps((ps) => ps?.map((p) => (r.j.kept?.[p.code] ? { ...p, kept: r.j.kept[p.code] } : p)) ?? ps);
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
  const unlocked = ready.filter((p) => !p.kept!.locked);
  // THE REVIEW GATE (`estimateReview.ts`): a property not signed off, or whose
  // tenants' estimates moved since, holds the WHOLE master import — no tenant
  // goes to Skyline from a file part of which no one has checked.
  const held = unlocked.filter((p) => p.kept!.gate?.blocked);
  const heldText = held.length ? `Waiting on sign-off — ${held.map((p) => p.code).join(", ")}` : "";
  /** Sign properties off right here, on the figures shown. */
  const signable = held.filter((p) => p.kept!.review?.fp && !p.kept!.gate?.issues?.length);
  const signOff = async (ps: Prop[]) => {
    setSignBusy(true);
    const failed: string[] = [];
    for (const p of ps) {
      const ok = await fetch("/api/financials/budgets/estimate-signoffs", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year, code: p.code, key: PROPERTY_KEY, fp: p.kept!.review!.fp, figures: figuresOf(p.kept!.tenants) }),
      }).then((r) => r.ok).catch(() => false);
      if (!ok) { failed.push(p.code); continue; }
    }
    // The sign-off locked them: read them back as locked.
    const j = await fetch(`/api/cam-recon/estimates?year=${year}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    if (j?.properties) setProps(j.properties);
    setSignBusy(false);
    setErrors(failed.length ? [`Couldn't save the sign-off for ${failed.join(", ")} — try again.`] : []);
  };
  const lockedCount = ready.length - unlocked.length;
  /** Download the master import and remember what it carried. */
  const exportImport = async (file: () => Promise<BlobPart> | BlobPart, name: string, type: string) => {
    save(await file(), name, type);
    await setLock(ready.filter((p) => p.kept!.locked).map((p) => p.code), "exported");
  };

  const detailOf = detail ? props?.find((p) => p.code === detail.code)?.kept?.tenants.find((t) => t.unitRef === detail.unitRef && t.tenant === detail.tenant) : undefined;

  if (!props) return <main><LoadingState status="Loading estimates" /></main>;

  const scope = book === "all" ? "All" : book.replace(/\s+/g, "");
  const scopeName = book === "all" ? "All Properties" : book;
  return (
    <main style={{ display: "grid", gap: 14, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <PageHeader
        title="CAM / RET Estimates"
        info={<>Every office building and shopping centre&rsquo;s monthly CAM, insurance and tax estimate per tenant: {year - 1} is what each tenant is billed today, {year} is its budget&rsquo;s. Export builds ONE Skyline charge import for every property shown — no header row; vacant suites, tenants not in until later in the year and $0 lines left off; effective 1/1/{year}. Click a tenant for their estimate expense by expense, in their own dollars, to show them. Figures follow each property&rsquo;s budget draft until it is signed off. Signing off LOCKS that property&rsquo;s estimates: the import carries the locked figures, and a later budget change only shows beside them. Unlock reopens the sign-off. Once a {year} rent roll bills the import, the property reads &ldquo;In Skyline&rdquo;.</>}
        pickers={
          <HeaderSelect value={book} onChange={setBook} displayLabel={book === "all" ? "All Properties" : book} ariaLabel="Properties">
            <option value="all">All Properties</option>
            {books.map((b) => <option key={b} value={b}>{b}</option>)}
          </HeaderSelect>
        }
        actions={<>
          <DownloadMenu label="Export" disabled={!rows.length || updating} items={[
            { label: "Review summary (PDF)", description: "For the review meeting: every property and tenant, biggest change first, big changes flagged",
              onClick: async () => save(await reviewSummaryPdf(reviewSummary(ready.map((p) => p.kept!), year), scopeName, today()), `${scope} ${year} CAM Estimates - Review Summary.pdf`, "application/pdf") },
            { label: "Review summary (Excel)", description: "The same, as a workbook — a property sheet and a tenant sheet",
              onClick: async () => save(await reviewSummaryXlsx(reviewSummary(ready.map((p) => p.kept!), year), scopeName), `${scope} ${year} CAM Estimates - Review Summary.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") },
            { label: "Tenant backup (PDF)", description: "Every tenant: 3-year history and the main changes",
              onClick: () => downloadSupport(withSupport, `${scope} ${year} CAM Estimates - Tenant Backup.pdf`) },
            { label: "Master Skyline import (.xlsx)", disabled: held.length > 0, description: held.length ? heldText : `${rows.length} charges · ${ready.length} properties · effective 1/1/${year} · reviewed`,
              onClick: () => exportImport(() => masterXlsx(rows), `${scope} ${year} CAM Estimates - Skyline Import.xlsx`, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet") },
            { label: "Master Skyline import (.csv)", disabled: held.length > 0, description: held.length ? heldText : "The same rows as CSV",
              onClick: () => exportImport(() => masterCsv(rows), `${scope} ${year} CAM Estimates - Skyline Import.csv`, "text/csv;charset=utf-8") },
          ]} />
        </>}
        meta={updating
          ? <span className="muted" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <span className="spin-dot" aria-hidden /> Updating from the budgets · {progress!.done} of {progress!.total}
            </span>
          : <MetaLine at={oldest ?? null} label="From the budgets">
              {lockedCount > 0 && <> · {lockedCount} of {ready.length} locked</>}
              {missing.length ? <> · {missing.length} without a budget</> : null}
            </MetaLine>}
      >
        <div className="pills" style={{ justifyContent: "flex-start" }}>
          <StatPill label={`${year - 1} · billed today`} value={`${money0(now)}/mo`} sub={`${tenants.filter((t) => t.now).length} tenants`} />
          <StatPill label={`${year} estimates`} value={`${money0(next)}/mo`} sub={`${ready.length} of ${shown.length} properties`} />
          <StatPill label="Change" value={`${next - now >= 0 ? "+" : "−"}${money0(Math.abs(next - now))}`} sub={now ? pctS(((next - now) / now) * 100) + " a month" : ""} accent={tone(next - now, pctOf(next - now, now))} />
          <StatPill label="Charges to import" value={String(rows.length)} sub="current tenants only" />
        </div>
      </PageHeader>

      <SkylineLoadSteps year={year} done={!updating && ready.length > 0 && ready.every((p) => p.kept!.locked?.seen)}
        totals={!updating && rows.length ? { charges: rows.length, monthly: rows.reduce((a, r) => a + r.amount, 0) } : null} />

      {!updating && held.length > 0 && (
        <StatusBanner tone="warning" title={`${held.length} propert${held.length === 1 ? "y" : "ies"} to sign off`}
          actions={canSign && signable.length > 1
            ? <button type="button" className="btn primary" disabled={signBusy} onClick={() => signOff(signable)}>Sign Off All {signable.length}</button> : undefined}>
          <div style={{ display: "grid", gap: 6, marginTop: 4 }}>
            {held.map((p) => <HeldRow key={p.code} p={p} busy={signBusy} onSign={canSign && signable.includes(p) ? () => signOff([p]) : undefined} />)}
          </div>
        </StatusBanner>
      )}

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
                        <span className="muted" style={{ fontWeight: 500, fontSize: "var(--fs-13)" }}>· {p.kept ? `${ts.length} tenants` : pending.has(p.code) ? "updating" : "no budget"}</span>
                      </span>
                    </td>
                    {p.kept ? <>
                      <td style={{ ...td, fontWeight: 700, color: "var(--muted)" }}>{num(pr)}</td>
                      <td style={{ ...td, fontWeight: 700 }}>{num(pn)}</td>
                      <td style={{ ...td, fontWeight: 700 }}>{num(px)}</td>
                      <td style={{ ...td, fontWeight: 700, color: tone(px - pn, pctOf(px - pn, pn)) }}>{signed(px - pn)}</td>
                      <td style={{ ...tdL, whiteSpace: "normal", minWidth: 260 }} className="muted" onClick={(e) => p.kept!.locked && e.stopPropagation()}>
                        {p.kept.locked
                          ? <LockStatus p={p.kept} busy={lockBusy} onUnlock={canSign ? () => setLock([p.code], "unlock") : undefined} />
                          : pending.has(p.code) ? "Updating…"
                          : p.kept.gate?.blocked
                            ? <span style={{ color: "var(--c-b54708)", fontWeight: 600 }}>{p.kept.gate.text.replace(/^./, (c) => c.toUpperCase())}</span>
                            : `Following the budget · reviewed · ${when(p.kept.at)}`}
                      </td>
                      <td style={{ ...td, paddingRight: 16, whiteSpace: "nowrap" }} onClick={(e) => e.stopPropagation()}>
                        {ts.some((t) => t.support) && (
                          <button type="button" className="doc-chip icon-tip" data-tip="PDF for every tenant" aria-label="PDF for every tenant" onClick={() => downloadSupport(ts, `${p.code} ${year} CAM Estimates - Tenant Backup.pdf`)}>
                            <FileText size={16} strokeWidth={1.75} aria-hidden />
                          </button>
                        )}
                      </td>
                    </> : (
                      <td colSpan={6} style={{ ...tdL, paddingRight: 16 }} className="muted">
                        {pending.has(p.code) ? "Updating from the budget…" : "No budget to build estimates from"}
                      </td>
                    )}
                  </tr>
                  {isOpen && ts.map((t) => <TenantRow key={t.unitRef + t.tenant} t={t} year={year} drift={p.kept?.locked ? driftOf(t, p.kept.live?.tenants) : null}
                    onOpen={() => setDetail({ code: p.code, unitRef: t.unitRef, tenant: t.tenant })} />)}
                </Fragment>
              );
            })}
            <tr style={{ fontWeight: 800 }}>
              <td style={{ ...tdL, paddingLeft: 16, borderTop: "2px solid var(--border)" }}>Total</td>
              <td style={{ ...td, borderTop: "2px solid var(--border)", color: "var(--muted)" }}>${num(sum(tenants, "recon"))}</td>
              <td style={{ ...td, borderTop: "2px solid var(--border)" }}>${num(now)}</td>
              <td style={{ ...td, borderTop: "2px solid var(--border)" }}>${num(next)}</td>
              <td style={{ ...td, borderTop: "2px solid var(--border)", color: tone(next - now, pctOf(next - now, now)) }}>{signed(next - now)}</td>
              <td style={{ ...tdL, borderTop: "2px solid var(--border)" }} />
              <td style={{ ...tdL, borderTop: "2px solid var(--border)" }} />
            </tr>
          </tbody>
        </table>
        <div className="muted" style={{ padding: "8px 16px 12px", fontSize: "var(--fs-12)" }}>
          A month. * {year - 2} is the reconciled actual; {year - 1} and {year} are estimates.
        </div>
      </section>
      {detail && detailOf && <TenantWindow t={detailOf} year={year} updating={pending.has(detail.code)} onClose={() => setDetail(null)} />}
    </main>
  );
}

/** One property waiting on its sign-off: whose estimate moved since the last
 *  one, old figure to new — or that it has never been signed. */
function HeldRow({ p, busy, onSign }: { p: Prop; busy: boolean; onSign?: () => void }) {
  const g = p.kept!.gate!;
  const moved = g.moved ?? [];
  const [all, setAll] = useState(false);
  const list = all ? moved : moved.slice(0, 3);
  return (
    <div style={{ display: "flex", gap: 12, alignItems: "baseline", flexWrap: "wrap" }}>
      <div style={{ flex: "1 1 420px", minWidth: 0 }}>
        <span style={{ fontWeight: 700, color: "var(--text)" }}><code>{p.code}</code> {p.name}</span>
        {" · "}
        {g.issues?.length ? g.issues.join(" ")
          : !g.signed ? "not signed off yet"
          : !moved.length ? g.text
          : <>since {titleName(g.signed.by)} signed off {when(g.signed.at)}: {list.map(movedText).join(" · ")}
              {moved.length > 3 && <> <button type="button" className="text-link" onClick={() => setAll((v) => !v)}>{all ? "Show less" : `${moved.length - 3} more`}</button></>}</>}
      </div>
      {onSign && <button type="button" className="btn sm" disabled={busy} onClick={onSign}>Sign Off</button>}
    </div>
  );
}

/** A locked property's one line: signed off by whom, whether the import has
 *  gone out and Skyline bills it, and what the budget has moved since. */
function LockStatus({ p, busy, onUnlock }: { p: KeptProperty; busy: boolean; onUnlock?: () => void }) {
  const l = p.locked!;
  const moved = p.tenants.filter((t) => driftOf(t, p.live?.tenants) != null).length;
  const added = addedSince(p.tenants, p.live?.tenants);
  const amber = { color: "var(--c-b45309)" } as const;
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <HoverCard title="Locked estimates" rows={[
        { label: "Signed off", value: `${titleName(l.by)} · ${when(l.at)}` },
        { label: "Import downloaded", value: l.exported ? when(l.exported.at) : "Not yet" },
        { label: "Billed in Skyline", value: l.seen ?? "Not seen yet" }]}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <Lock size={16} strokeWidth={1.75} aria-hidden style={{ color: "var(--c-067647)", flexShrink: 0 }} />
          <span><b style={{ color: "var(--text)", fontWeight: 600 }}>Locked</b> · {titleName(l.by)} {new Date(l.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })} · {l.seen ? "in Skyline" : l.exported ? "in the import" : "not in an import yet"}</span>
        </span>
      </HoverCard>
      {moved > 0 && <span style={amber}>· budget changed for {moved}</span>}
      {added.length > 0 && <span style={amber}>· not in the import: {added.map((a) => a.tenant).join(", ")}</span>}
      {onUnlock && <UnlockButton link busy={busy} onUnlock={onUnlock} />}
    </span>
  );
}

/** One tenant's estimate, expense by expense — made to be shown to them. */
function TenantWindow({ t, year, updating, onClose }: { t: KeptTenant; year: number; updating: boolean; onClose: () => void }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);
  const name = t.tenant || "Tenant";
  return createPortal(
    <div className="modalOverlay" onClick={onClose}>
      <div className="card" role="dialog" aria-label={`${name} ${year} estimate`} onClick={(e) => e.stopPropagation()}
        style={{ width: "min(640px, 100%)", maxHeight: "calc(100vh - 60px)", overflowY: "auto", display: "grid", gap: 16, padding: 20 }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 700 }}>{name} <code>{t.unitRef}</code></div>
          <div className="muted" style={{ fontSize: "var(--fs-14)" }}>What makes up the {year} estimate, a month</div>
        </div>
        <div className="pills" style={{ margin: 0, justifyContent: "flex-start" }}>
          <StatPill label={`${year - 1} · billed now`} value={t.now ? money0(t.now.total) : "—"} sub="a month" />
          <StatPill total label={`${year} estimate`} value={money0(t.next.total)} sub="a month" />
        </div>
        {t.split ? <EstimateBreakdownTable split={t.split} />
          : <div className="muted">{updating ? "Updating from the budget…" : "No breakdown for this tenant. It comes from the property's budget."}</div>}
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          <button type="button" className="btn" onClick={onClose}>Close</button>
          {t.support && t.split && (
            <button type="button" className="btn primary" disabled={splitMoved(t.split)}
              onClick={() => downloadSupport([t], `${t.unitRef} ${name} ${year} CAM estimate - breakdown.pdf`, true)}>
              <FileText size={16} strokeWidth={1.75} aria-hidden /> PDF with Breakdown
            </button>
          )}
        </div>
      </div>
    </div>, document.body);
}

function TenantRow({ t, year, drift, onOpen }: { t: KeptTenant; year: number; drift: number | null; onOpen: () => void }) {
  const split = (x: KeptTenant["next"] | null) => (x ? (["cam", "ins", "ret"] as const).filter((k) => Math.abs(x[k]) >= 0.5).map((k) => ({ label: LABEL[k], value: money0(x[k]) })) : []);
  return (
    <tr className="task-row" onClick={onOpen} style={{ cursor: "pointer" }}>
      <td style={{ ...tdL, whiteSpace: "normal", minWidth: 200, paddingLeft: 38 }}>
        <div style={{ fontWeight: 600 }}>{t.tenant || "Spec tenant"}{t.overridden && <span style={{ color: "var(--brand)", fontWeight: 700, fontSize: "var(--fs-12)" }}> · set by hand</span>}</div>
        <div className="muted" style={{ fontSize: "var(--fs-12)" }}><code>{t.unitRef}</code>{t.skip ? ` · not imported — ${t.skip.toLowerCase()}` : ""}</div>
      </td>
      <td style={{ ...td, color: "var(--muted)" }}>{t.recon && t.recon.total >= 0.5 ? <HoverCard title={`${t.tenant} · ${year - 2} actual (reconciled)`} rows={split(t.recon)}>{num(t.recon.total)}</HoverCard> : "—"}</td>
      <td style={{ ...td, color: "var(--muted)" }}>{t.now ? <CurrentEstimate tenant={t.tenant} year={year - 1} text={num(t.now.total)} rows={split(t.now)} actual={t.actual ?? t.low} low={!!t.low} /> : "—"}</td>
      <td style={{ ...td, fontWeight: 700 }}>
        <HoverCard title={`${t.tenant} · ${year}`} rows={split(t.next)}>{num(t.next.total)}</HoverCard>
        {drift != null && (
          <HoverCard title="Budget changed since the lock" rows={[{ label: "Locked", value: money0(t.next.total) }, { label: "Budget now", value: money0(drift) }]}
            footer={{ label: "Difference", value: signed(drift - t.next.total) }}>
            <div style={{ fontSize: "var(--fs-12)", fontWeight: 600, color: "var(--c-b45309)" }}>budget {num(drift)}</div>
          </HoverCard>
        )}
      </td>
      <td style={{ ...td, fontWeight: 700, color: tone(t.change, t.changePct) }}>
        {signed(t.change)}{t.changePct != null && Math.abs(t.change) >= 0.5 && <div style={{ fontSize: "var(--fs-12)", fontWeight: 600 }}>{pctS(t.changePct)}</div>}
      </td>
      <td style={{ ...tdL, whiteSpace: "normal", minWidth: 260, fontSize: "var(--fs-13-5)", lineHeight: 1.4 }}>
        {t.why.map((w, i) => <div key={i}><WhyText text={w} /></div>)}
      </td>
      <td style={{ ...td, paddingRight: 16 }} onClick={(e) => e.stopPropagation()}>
        {t.support && (
          <button type="button" className="doc-chip icon-tip" data-tip="PDF for tenant" aria-label={`PDF for ${t.tenant || "the tenant"}`}
            onClick={() => downloadSupport([t], `${t.unitRef} ${t.tenant || "Tenant"} ${year} CAM estimate.pdf`)}>
            <FileText size={16} strokeWidth={1.75} aria-hidden />
          </button>
        )}
      </td>
    </tr>
  );
}
