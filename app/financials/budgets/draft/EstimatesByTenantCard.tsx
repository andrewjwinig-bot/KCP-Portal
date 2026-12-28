"use client";

import { FileText } from "lucide-react";
import { CapexInfo } from "@/app/cam-recon/CapexInfo";

// CAM ESTIMATES BY TENANT — the review before the estimates go into Skyline as
// each tenant's monthly charges, and the answer when a tenant calls. Per
// tenant: the monthly CAM / INS / RET billed TODAY (rent roll), the last
// reconciliation's actual, what the budget sets, the change, and WHY — split
// into the catch-up to the reconciled actual and the budget's pool change
// (`estimatesByTenant.ts`). An estimate can be set by hand (Drew / Alison /
// admin), with a reason; the override IS the budget's figure for that tenant,
// so the recovery lines move with it. The Skyline import is the CAM recon's own
// recurring-charge CSV.

import { useEffect, useMemo, useState } from "react";
import { EstimateReviewPanel, EstimateSignoff } from "./EstimateReviewPanel";
import { SectionHead } from "./SectionHead";
import { DisplayMenu, MenuSection, CheckRow } from "@/app/components/DisplayMenu";
import { estimateReview, gateOf, gateText, PROPERTY_KEY, type SectionLite, type Signoffs } from "@/lib/financials/budgets/estimateReview";
import { figuresOf } from "@/lib/financials/budgets/signedFigures";
import { billedAtLock, layLock, type EstimateLock, type LockedRow } from "@/lib/financials/budgets/estimateLock";
import { createPortal } from "react-dom";
import { StatPill } from "@/app/components/Pill";
import { StatusBanner } from "@/app/components/StatusBanner";
import { HoverCard } from "@/app/components/HoverCard";
import { CurrentEstimate } from "@/app/components/CurrentEstimate";
import { DownloadMenu } from "@/app/components/DownloadMenu";
import { breakdownRows, monthsOf, type BRow } from "@/lib/financials/budgets/estimateBreakdown";
import { estimateSupportOf, estimateSupportPdf } from "@/lib/financials/budgets/estimateSupportPdf";
import { budgetNoteIndex, currentCost, lowEstimate, plainWhy, reconStanding, speculative } from "@/lib/financials/budgets/estimateWhy";
import WhyText from "@/app/components/WhyText";
import { EstimateBreakdownTable } from "@/app/components/EstimateBreakdownTable";
import { estimateSplitOf, splitMoved, type EstimateSplit } from "@/lib/financials/budgets/estimateSplit";
import { InfoPopover } from "@/app/components/InfoPopover";
import type { EstimatePart } from "@/lib/financials/budgets/estimateOverrides";
import { estimateRows, estimateTotals, skylineEstimateRows, type EstimateRow } from "@/lib/financials/budgets/estimatesByTenant";
import { buildEstimatesXlsx } from "@/lib/financials/budgets/estimatesExport";
import { chargeRowsToCSV } from "@/lib/cam/office/exports";
import type { TenantRevenueRow } from "@/lib/financials/budgets/draft";
import type { ReimbursementEstimate } from "@/lib/financials/budgets/reimbursementEstimate";
import { methodBasis } from "@/lib/financials/budgets/methodBasis";

const money0 = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");
const signed = (n: number) => (Math.abs(n) < 0.5 ? "–" : `${n > 0 ? "+" : "−"}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`);
const pctS = (n: number | null) => (n == null ? "new" : Math.abs(n) < 0.05 ? "0%" : `${n > 0 ? "+" : "−"}${Math.abs(n).toFixed(1)}%`);
const secLabel: React.CSSProperties = { fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" };
const th: React.CSSProperties = { ...secLabel, padding: "7px 8px", textAlign: "right", borderBottom: "1px solid var(--border)", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "9px 8px", fontSize: "var(--fs-13-5)", textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", borderBottom: "1px solid var(--border)" };
const SUITE: React.CSSProperties = { fontSize: "var(--fs-12)", fontWeight: 700, color: "var(--c-0b4a7d)", whiteSpace: "nowrap" };
const DIVIDE = "2px solid var(--border)";
const UP = "var(--c-b45309)", DOWN = "var(--c-15803d)";
// An increase is coloured only past 10% (owner, 12/2026: "only make it red if
// its over 10% increase"); a smaller one reads in plain ink. `pct` null = new
// from nothing, which counts as over. And only at $100+ a month (owner,
// 12/17/26: "nobody is worried about $20/mo total increase") — a small office
// recovery doubling is a big % of nothing.
const UP_FLOOR_PCT = 10;
const UP_FLOOR_DOLLARS = 100;
const PART_NAME: Record<EstimatePart, string> = { cam: "Common Area Maintenance", ins: "Insurance", ret: "Real Estate Taxes" };
const pctOf = (change: number, base: number | null | undefined) => (base && base > 0.5 ? (change / base) * 100 : null);
const tone = (n: number, pct: number | null, floor = UP_FLOOR_DOLLARS) =>
  (n > 0.5 ? ((pct == null || pct > UP_FLOOR_PCT) && n >= floor ? UP : "var(--text)") : n < -0.5 ? DOWN : "var(--muted)");
const LABEL = { cam: "CAM", ins: "INS", ret: "RET" } as const;


export function EstimatesByTenantCard({ rows, est, year, propertyName, propertyCode, canOverride, queued, onSaved, sections, notes }: {
  rows: TenantRevenueRow[]; est?: ReimbursementEstimate; year: number; propertyName: string; propertyCode: string;
  /** The draft's lines and their notes — a note on an expense driving the
   *  change is quoted in the tenant's reason. */
  sections?: Parameters<typeof budgetNoteIndex>[0]; notes?: Parameters<typeof budgetNoteIndex>[1];
  /** Drew / Alison / admin on a property tab (never the book roll-up). */
  canOverride: boolean;
  /** The draft page's write queue — every store write goes through it. */
  queued: <T>(fn: () => Promise<T>) => Promise<T>;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState<LockedRow | null>(null);
  const [showSpec, setShowSpec] = useState(false);
  const [showPrs, setShowPrs] = useState(false);
  const [shown, setShown] = useState(false);
  const every = useMemo(() => estimateRows(rows, est), [rows, est]);
  // Vacant suites and tenants not in yet are billed nothing on January 1 —
  // hidden unless asked for, and never in the Skyline import (owner).
  const specCount = useMemo(() => every.filter(speculative).length, [every]);
  const liveRows = useMemo(() => every.filter((e) => !speculative(e)), [every]);
  // Signed off is LOCKED (`estimateLock.ts`): the locked figures are what this
  // card shows and imports, the budget's own beside them where it has moved.
  const [lock, setLock] = useState<EstimateLock | null>(null);
  const laid = useMemo(() => layLock(every, lock), [every, lock]);
  const all = useMemo(() => laid.filter((e) => !e.added && !speculative(e)), [laid]);
  const listed = showSpec ? laid : laid.filter((e) => !speculative(e));
  const drifted = all.filter((e) => e.drift != null).length;
  const added = laid.filter((e) => e.added);
  const tot = useMemo(() => estimateTotals(all), [all]);
  const ry = est?.reconYear ?? null;
  const noteIndex = useMemo(() => budgetNoteIndex(sections, notes), [sections, notes]);
  // ONE SIGN-OFF BEFORE THE IMPORT (`estimateReview.ts`; owner: "a quick gut
  // check and sign off"). The checks run quietly and say only a known problem.
  const review = useMemo(() => estimateReview(every, rows, sections as unknown as SectionLite[], ry, est?.kind), [every, rows, sections, ry, est]);
  const [signoffs, setSignoffs] = useState<Signoffs>({});
  const [signBusy, setSignBusy] = useState(false);
  const [signErr, setSignErr] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`/api/financials/budgets/estimate-signoffs?year=${year}&code=${encodeURIComponent(propertyCode)}`)
      .then((r) => (r.ok ? r.json() : null)).then((j) => { if (live && j?.signoffs) { setSignoffs(j.signoffs); setLock(j.lock ?? null); } }).catch(() => {});
    return () => { live = false; };
  }, [year, propertyCode]);
  const gate = useMemo(() => gateOf(review, signoffs, figuresOf(liveRows)), [review, signoffs, liveRows]);
  const held = !lock && gate.blocked;
  const signPost = (body: object) => queued(async () => {
    setSignBusy(true); setSignErr(null);
    try {
      const r = await fetch("/api/financials/budgets/estimate-signoffs", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ year, code: propertyCode, ...body }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error ?? "Couldn't save the sign-off.");
      setSignoffs(j.signoffs ?? {});
      setLock(j.lock ?? null);
    } catch (x) { setSignErr(x instanceof Error ? x.message : "Couldn't save the sign-off."); }
    finally { setSignBusy(false); }
  });
  if (!all.length) return null;

  const save = (blob: Blob, name: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = name; a.click();
    URL.revokeObjectURL(url);
  };
  const why = (e: LockedRow) => e.lockedWhy ?? plainWhy(e, ry, noteIndex);
  // The property's snow line's 3-year average, for the PDF's standing note.
  const snowAverage = (sections ?? []).flatMap((sec) => sec.lines as { snowAverage?: { years: { year: number; from?: string; total: number }[]; average: number } }[])
    .find((l) => l.snowAverage)?.snowAverage ?? null;
  const supportOf = (e: LockedRow) => e.lockedSupport ?? estimateSupportOf(e, { year, reconYear: ry, propertyName, propertyCode, notes: noteIndex, snowAverage });
  const today = () => new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" });
  /** One tenant's backup, or every tenant a section each — what to hand a
   *  tenant who asks why their estimate moved. */
  const splitOf = (e: LockedRow) => (e.lockedWhy ? e.lockedSplit ?? null : estimateSplitOf(e));
  const downloadSupport = async (list: LockedRow[], split = false) => {
    const blob = await estimateSupportPdf(list.map((e) => ({ ...supportOf(e), ...(split ? { split: splitOf(e) } : {}) })), today());
    const one = list.length === 1 ? list[0] : null;
    save(blob, one ? `${one.unitRef} ${one.tenant || "Tenant"} ${year} CAM estimate.pdf` : `${propertyCode} ${year} CAM estimates - tenant backup.pdf`);
  };

  // The heading sits OUTSIDE the card like every section on the page, and the
  // section opens COLLAPSED (owner, 12/17/26). The sign-off rides in the
  // heading; the PRS and lease-up switches live in the one Display menu.
  const shownCount = (showPrs ? 1 : 0) + (showSpec ? 1 : 0);
  return (
    <>
    <SectionHead id="cam-estimates" title={`CAM Estimates by Tenant — ${year}`} open={shown} onToggle={() => setShown((v) => !v)}
      info={<InfoPopover label="How these are set">
          Each tenant&rsquo;s {year} monthly CAM, insurance and tax estimate, against what they are billed today. Click a tenant for the
          expense-by-expense breakdown{canOverride ? " or to set an estimate by hand" : ""}. A note left on a budget line is quoted in the reason.
          Estimates are rounded to the nearest $5.
        </InfoPopover>}
      summary={<>{money0(tot.now.total)} → {money0(tot.next.total)}/mo · <span style={{ color: tone(tot.change, tot.changePct) }}>{signed(tot.change)}</span> · {tot.tenants} tenants</>}
      status={<EstimateSignoff gate={gate} lock={lock} canSign={canOverride} busy={signBusy} error={signErr}
        onSign={() => signPost({ key: PROPERTY_KEY, fp: review.fp, figures: figuresOf(liveRows) })}
        onClear={() => signPost({ key: PROPERTY_KEY, clear: true })} />}
      actions={<>
        {shown && (
          <DisplayMenu badge={shownCount || undefined}>
            <MenuSection label="Show">
              <CheckRow label="Each tenant's share (PRS)" checked={showPrs} onChange={setShowPrs} />
              {specCount > 0 && <CheckRow label={`${specCount} not in yet (not in totals or import)`} checked={showSpec} onChange={setShowSpec} />}
            </MenuSection>
          </DisplayMenu>
        )}
        <DownloadMenu items={[
          { label: "Skyline import (.csv)", disabled: held,
            description: held ? `Held — ${gateText(gate)}` : `Monthly CAM / INS / RET charges, effective 1/1/${year} · ${lock ? "locked" : "reviewed"}`,
            onClick: () => save(new Blob([chargeRowsToCSV(lock ? billedAtLock(lock.tenants, review).flatMap((t) => t.charges) : skylineEstimateRows(all, year))], { type: "text/csv;charset=utf-8" }), `${propertyCode}_${year}_Estimates_Skyline.csv`) },
          { label: "Tenant backup (PDF)", description: `Every tenant: 3-year history and the main changes (no expense breakdown)`,
            onClick: () => downloadSupport(all) },
          { label: "Review workbook (.xlsx)", description: "Every tenant, with the why",
            onClick: async () => save(new Blob([await buildEstimatesXlsx({ propertyName, propertyCode, year, reconYear: ry, rows: all })]), `${propertyCode} ${year} CAM estimates review.xlsx`) },
        ]} />
      </>} />

    {shown && <div className="card" style={{ padding: 0 }}>
      <div className="pills" style={{ padding: "14px 16px 12px" }}>
        <StatPill label="Billed today" value={`${money0(tot.now.total)}/mo`} sub={`${tot.tenants} tenants`} />
        <StatPill label={`${year} estimates`} value={`${money0(tot.next.total)}/mo`} sub={tot.overridden ? `${tot.overridden} set by hand` : "CAM + insurance + taxes"} />
        <StatPill label="Change vs today" value={signed(tot.change)} sub={pctS(tot.changePct)} accent={tone(tot.change, tot.changePct)} />
      </div>

      {lock ? (drifted > 0 || added.length > 0) && (
        <div style={{ margin: "0 16px 10px" }}>
          <StatusBanner compact tone="info" title="The budget has changed since these were locked">
            {[drifted ? `${drifted} tenant${drifted === 1 ? "" : "s"} would be estimated differently now, shown in amber` : "",
              added.length ? `${added.map((e) => e.tenant).join(", ")} ${added.length === 1 ? "is" : "are"} not in the import` : ""].filter(Boolean).join(" · ")}. Unlock to follow the budget again.
          </StatusBanner>
        </div>
      ) : <EstimateReviewPanel gate={gate} />}

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={{ ...th, textAlign: "left", paddingLeft: 16 }}>Tenant</th>
              {showPrs && PARTS.map((p) => <th key={p} style={th}>{LABEL[p]} PRS</th>)}
              {ry != null && <th style={th}>{String(ry).slice(2)}*</th>}
              <th style={th}>{String(year - 1).slice(2)}</th>
              <th style={th}>{String(year).slice(2)}</th>
              <th style={th}>Change</th>
              <th style={{ ...th, textAlign: "left" }}>Why</th>
              <th style={{ ...th, width: 1, paddingRight: 16 }} aria-label="PDF" />
            </tr>
          </thead>
          <tbody>
            {listed.map((e) => (
              <Row key={e.unitRef + e.tenant} e={e} why={why(e)} year={year} ry={ry} showPrs={showPrs} onOpen={() => setOpen(e)} onPdf={() => downloadSupport([e])} />
            ))}
            <tr style={{ fontWeight: 800 }}>
              <td style={{ ...td, textAlign: "left", paddingLeft: 16, borderTop: DIVIDE }}>Total</td>
              {showPrs && PARTS.map((p) => <td key={p} style={{ ...td, borderTop: DIVIDE }}><PrsTotal rows={listed} part={p} /></td>)}
              {ry != null && <td style={{ ...td, borderTop: DIVIDE, color: "var(--muted)" }}>{money0(tot.recon.total)}</td>}
              <td style={{ ...td, borderTop: DIVIDE }}>{money0(tot.now.total)}</td>
              <td style={{ ...td, borderTop: DIVIDE }}>{money0(tot.next.total)}</td>
              <td style={{ ...td, borderTop: DIVIDE, color: tone(tot.change, tot.changePct) }}>{signed(tot.change)}</td>
              <td style={{ ...td, borderTop: DIVIDE }} />
              <td style={{ ...td, borderTop: DIVIDE }} />
            </tr>
          </tbody>
        </table>
      </div>
      {ry != null && (
        <div className="muted" style={{ padding: "8px 16px 12px", fontSize: "var(--fs-12)" }}>
          A month. * {ry} is the reconciled actual; {year - 1} and {year} are estimates.
        </div>
      )}

      {open && (
        <OverrideModal e={open} why={why(open)} year={year} ry={ry} propertyCode={propertyCode} queued={queued} canOverride={canOverride && !lock} locked={!!lock} notes={noteIndex}
          split={splitOf(open)} onDownload={(split) => downloadSupport([open], split)}
          onClose={() => setOpen(null)} onSaved={() => { setOpen(null); onSaved(); }} />
      )}
    </div>}
    </>
  );
}


const PARTS = ["cam", "ins", "ret"] as const;

/** A tenant's share of one pool, as the estimate used it: SF ÷ the GLA the
 *  pool is divided over, or the PRS the LEASE stipulates where that differs
 *  (owner, 12/2026: "i need to know what the tenants PRS is for these
 *  estimates … i should be able to check the PRS calculations"). */
function prsOf(e: EstimateRow, p: EstimatePart) {
  const b = methodBasis(e.method)?.[p];
  if (!b || b.flat) return null;
  const bySf = b.gla > 0 ? (b.sf / b.gla) * 100 : null;
  const stipulated = bySf == null || Math.abs(bySf - b.prs) >= 0.01;
  return { prs: b.prs, sf: b.sf, gla: b.gla, bySf, stipulated, adminPct: b.adminPct, discountPct: b.discountPct };
}
const pctP = (n: number) => `${n.toFixed(2)}%`;

function PrsCell({ e, part }: { e: EstimateRow; part: EstimatePart }) {
  const x = prsOf(e, part);
  if (!x) return <span className="muted">–</span>;
  const rows = [
    { label: "Tenant SF", value: Math.round(x.sf).toLocaleString("en-US") },
    ...(x.gla > 0 ? [{ label: "÷ GLA of the pool", value: Math.round(x.gla).toLocaleString("en-US") }] : []),
    ...(x.bySf != null ? [{ label: "= SF share", value: pctP(x.bySf) }] : []),
    ...(x.stipulated ? [{ label: "Lease sets the share at", value: pctP(x.prs), color: "var(--c-b54708)" }] : []),
    ...(part === "cam" && x.adminPct ? [{ label: "Admin fee", value: `${x.adminPct}%` }] : []),
    ...(part === "ret" && x.discountPct ? [{ label: "RET discount", value: `${x.discountPct}%` }] : []),
  ];
  return (
    <HoverCard title={`${e.tenant} · ${LABEL[part]} share`} rows={rows}>
      <span style={x.stipulated ? { color: "var(--c-b54708)" } : undefined}>{pctP(x.prs)}{x.stipulated ? "*" : ""}</span>
    </HoverCard>
  );
}

/** The shares added up: past 100% the pool is recovered more than once over
 *  (before admin fees) — the first thing to look at when a pool over-recovers. */
function PrsTotal({ rows, part }: { rows: EstimateRow[]; part: EstimatePart }) {
  const xs = rows.map((e) => ({ e, x: prsOf(e, part) })).filter((r) => r.x && r.x.prs > 0) as { e: EstimateRow; x: NonNullable<ReturnType<typeof prsOf>> }[];
  if (!xs.length) return <span className="muted">–</span>;
  const sum = xs.reduce((a, r) => a + r.x.prs, 0);
  const over = sum > 100.05;
  const glas = [...new Set(xs.map((r) => Math.round(r.x.gla)).filter((g) => g > 0))];
  return (
    <HoverCard title={`${LABEL[part]} shares added up`} rows={[
      { label: "Tenants sharing", value: String(xs.length) },
      { label: "Shares add to", value: pctP(sum), ...(over ? { color: "var(--c-b42318)" } : {}) },
      ...(glas.length ? [{ label: glas.length > 1 ? "GLAs used" : "GLA used", value: glas.map((g) => g.toLocaleString("en-US")).join(" · ") }] : []),
      { label: "Stipulated by lease", value: String(xs.filter((r) => r.x.stipulated).length) },
    ]} footer={{ label: over ? "Over 100% — the pool is billed more than once" : sum < 99.95 ? "Under 100% — vacancy / excluded space is not recovered" : "Exactly 100%", value: "" }}>
      <span style={over ? { color: "var(--c-b42318)" } : undefined}>{pctP(sum)}</span>
    </HoverCard>
  );
}

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The words after the suite: new tenant, not in yet and from when, a renewal /
 *  lease-up assumed, or billed by the quarter. */
function metaOf(e: EstimateRow, ry: number | null): string {
  const parts: string[] = [];
  if (reconStanding(e, ry) || !e.now) parts.push("new tenant");
  const leaseUp = e.status === "lease-up" || e.status === "vacant";
  if (e.assumed && (leaseUp || e.starts == null)) parts.push(leaseUp ? "assumed lease-up" : `renewal assumed from ${MON[e.assumedFrom ?? 0]}`);
  if (e.starts != null) parts.push(`starts ${MON[e.starts]}, not billed until then`);
  if (e.quarterly) parts.push("billed quarterly");
  return parts.length ? ` · ${parts.join(" · ")}` : "";
}

function Row({ e, why, year, ry, showPrs, onOpen, onPdf }: { e: LockedRow; why: string[]; year: number; ry: number | null; showPrs?: boolean; onOpen: () => void; onPdf: () => void }) {
  const split = (x: EstimateRow["next"] | null) => x ? (["cam", "ins", "ret"] as const).filter((p) => Math.abs(x[p]) >= 0.5)
    .map((p) => ({ label: LABEL[p], value: money0(x[p]) })) : [];
  const atRecon = (["cam", "ins", "ret"] as const).filter((p) => e.annual?.[p]);
  return (
    <tr onClick={onOpen} style={{ cursor: "pointer" }} className="task-row">
      <td style={{ ...td, textAlign: "left", whiteSpace: "normal", minWidth: 180, paddingLeft: 16 }}>
        <div style={{ fontWeight: 600 }}>{e.tenant || "Spec tenant"}{e.overridden && <span style={{ color: "var(--brand)", fontWeight: 700, fontSize: "var(--fs-12)" }}> · set by hand</span>}</div>
        {/* One muted meta line, status in words (owner: the amber "New"
            line "doesnt fit any of the formatting guidelines"). */}
        <div className="muted" style={{ fontSize: "var(--fs-12)" }}><code style={SUITE}>{e.unitRef}</code>{metaOf(e, ry)}{e.added && <span style={{ color: UP }}> · added since the lock, not in the import</span>}</div>
      </td>
      {showPrs && PARTS.map((p) => <td key={p} style={td} onClick={(ev) => ev.stopPropagation()}><PrsCell e={e} part={p} /></td>)}
      {ry != null && <td style={{ ...td, color: "var(--muted)" }}>{e.recon && e.recon.total >= 0.5
        ? <HoverCard title={`${e.tenant} · ${ry} actual (reconciled)`} rows={split(e.recon)}>{money0(e.recon.total)}</HoverCard> : "–"}</td>}
      <td style={{ ...td, color: "var(--muted)" }}>{e.now ? <CurrentEstimate tenant={e.tenant} year={year - 1} text={money0(e.now.total)} rows={split(e.now)} actual={currentCost(e)} low={!!lowEstimate(e)} /> : "–"}</td>
      <td style={{ ...td, fontWeight: 700, ...(e.overridden ? { color: "var(--brand)" } : {}) }}>
        <HoverCard title={`${e.tenant} · ${year}`} rows={[...split(e.next), ...atRecon.map((p) => (e.quarterly
          ? { label: `${LABEL[p]} billed quarterly`, value: `${money0(e.annual![p]!)}/yr` }
          : { label: `${LABEL[p]} at reconciliation`, value: `${money0(e.annual![p]!)} in May` }))]}>
          {Math.abs(e.next.total) < 0.5 ? "–" : money0(e.next.total)}
        </HoverCard>
        {e.drift != null && <div style={{ fontSize: "var(--fs-12)", fontWeight: 600, color: UP }}>budget {money0(e.drift)}</div>}
      </td>
      <td style={{ ...td, fontWeight: 700, color: tone(e.change, e.changePct) }}>
        {signed(e.change)}{e.changePct != null && Math.abs(e.change) >= 0.5 && <div style={{ fontSize: "var(--fs-12)", fontWeight: 600 }}>{pctS(e.changePct)}</div>}
      </td>
      <td style={{ ...td, textAlign: "left", whiteSpace: "normal", minWidth: 260, fontSize: "var(--fs-13-5)", lineHeight: 1.4 }}>
        {why.map((w, i) => <div key={i}><WhyText text={w} /></div>)}
      </td>
      <td style={{ ...td, paddingRight: 16 }} onClick={(ev) => ev.stopPropagation()}>
        <button type="button" className="doc-chip icon-tip" data-tip="PDF for tenant" aria-label={`PDF for ${e.tenant || "the tenant"}`} onClick={onPdf}>
          <FileText size={16} strokeWidth={1.75} aria-hidden />
        </button>
      </td>
    </tr>
  );
}

/** What makes up the estimate, one expense a row, a month: this tenant's part
 *  of it in the last reconciliation and in the budget, the expense's own
 *  change, and the budget line's note where one was left. */
function EstimateBreakdown({ e, year, ry, notes }: { e: EstimateRow; year: number; ry: number | null; notes: ReturnType<typeof budgetNoteIndex> }) {
  const rows = useMemo(() => breakdownRows(e.method, e.why), [e]);
  if (!rows.length) return null;
  const mo = (annual: number, p: EstimatePart) => annual / monthsOf(e.why, p);
  // Settled at reconciliation: in the cost, never on the monthly bill.
  const recOnly = (p: EstimatePart) => e.why.find((x) => x.part === p)?.annual != null;
  // Beside THIS year's cost (owner, 12/22/26: vs 2025 "just makes it very
  // confusing"); an office tenant's lines carry none.
  const hasPrior = rows.some((r) => r.last != null);
  const live = rows.filter((r) => !r.struck && (Math.abs(r.annual) >= 0.5 || Math.abs(r.last ?? 0) >= 0.5))
    .sort((x, y) => Math.abs(mo(y.annual, y.part) - (y.last ?? 0) / 12) - Math.abs(mo(x.annual, x.part) - (x.last ?? 0) / 12));
  const struck = rows.filter((r) => r.struck);
  const acct = (label: string) => methodBasis(e.method)?.cam?.lines?.find((l) => l.label === label)?.glAccount;
  const noteOf = (r: BRow) => {
    const label = r.label.replace(/ \*$/, "");
    return notes.find(r.part === "ins" ? "Insurance" : r.part === "ret" ? "Real Estate Taxes" : label, r.part === "cam" ? acct(label) : undefined);
  };
  const pct = (r: BRow) => (r.lastPool && r.pool != null && r.lastPool > 0 ? ((r.pool - r.lastPool) / r.lastPool) * 100 : null);
  const totNow = live.reduce((a, r) => a + mo(r.annual, r.part), 0);
  const totPrior = live.reduce((a, r) => a + (r.last ?? 0) / 12, 0);
  // Grouped by category (CAM, INS, RET) so today's bill — one figure per
  // category — sits beside the expenses it covers (owner, 12/2026: "should
  // also have 2026 not just 2025 and 2027").
  const groups = (["cam", "ins", "ret"] as const)
    .map((part) => ({ part, rows: live.filter((r) => r.part === part) }))
    .filter((g) => g.rows.length);
  const totToday = groups.reduce((a, g) => a + (e.why.find((x) => x.part === g.part)?.now ?? 0), 0);
  return (
    <div style={{ display: "grid", gap: 6 }}>
      <div style={{ maxHeight: 380, overflow: "auto", border: "1px solid var(--border)", borderRadius: 8 }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead style={{ position: "sticky", top: 0, background: "var(--card)", zIndex: 1 }}>
            <tr>
              <th style={{ ...th, textAlign: "left" }}>Expense</th>
              {hasPrior && <th style={th}>{year - 1} cost</th>}
              <th style={th}>{year - 1} billed</th>
              <th style={th}>{year}</th>
              {hasPrior && <th style={th}>vs {year - 1}</th>}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => {
              const nowOf = e.why.find((x) => x.part === g.part)?.now ?? 0;
              const line = (r: BRow, indent: boolean, nowCell: number | null) => {
                const c = r.last == null ? null : mo(r.annual, r.part) - r.last / 12;
                const pc = pct(r);
                const note = recOnly(r.part) ? [e.quarterly ? "Billed quarterly, not monthly" : "Settled at recon, not billed monthly", noteOf(r)].filter(Boolean).join(" · ") : noteOf(r) ?? r.note;
                return (
                  <tr key={r.key}>
                    <td style={{ ...td, textAlign: "left", whiteSpace: "normal", paddingLeft: indent ? 22 : td.paddingLeft }}>
                      {r.label.replace(/ \*$/, "")}
                      {r.part === "cam" && <span style={{ marginLeft: 6, verticalAlign: "middle" }}><CapexInfo label={r.label.replace(/ \*$/, "")} year={year} /></span>}
                      {(pc != null || note) && (
                        <div className="muted" style={{ fontSize: "var(--fs-12)" }}>
                          {pc != null && <span style={{ color: tone(pc, pc, 0) }}>expense {pctS(pc)}</span>}{pc != null && note ? " · " : ""}{note}
                        </div>
                      )}
                    </td>
                    {hasPrior && <td style={{ ...td, color: "var(--muted)" }}>{r.last == null ? "–" : money0(r.last / 12)}</td>}
                    <td style={{ ...td, color: "var(--muted)" }}>{nowCell == null ? "" : money0(nowCell)}</td>
                    <td style={{ ...td, fontWeight: 700 }}>{money0(mo(r.annual, r.part))}</td>
                    {hasPrior && <td style={{ ...td, fontWeight: 700, color: c == null ? "var(--muted)" : tone(c, pctOf(c, r.last == null ? null : r.last / 12)) }}>{c == null ? "–" : signed(c)}</td>}
                  </tr>
                );
              };
              // One row: the category's line carries what is billed now. Several
              // (retail CAM line by line): a subtotal with today's bill, its
              // lines under it — today's estimate is one figure per category,
              // so a line has no "now" of its own.
              if (g.rows.length === 1) return line(g.rows[0], false, nowOf);
              const prior = g.rows.reduce((a, r) => a + (r.last ?? 0) / 12, 0);
              const next = g.rows.reduce((a, r) => a + mo(r.annual, r.part), 0);
              return [
                <tr key={`${g.part}-sub`} style={{ fontWeight: 800, background: "var(--c-f8fafc)" }}>
                  <td style={{ ...td, textAlign: "left" }}>{PART_NAME[g.part]}</td>
                  {hasPrior && <td style={td}>{money0(prior)}</td>}
                  <td style={td}>{money0(nowOf)}</td>
                  <td style={td}>{money0(next)}</td>
                  {hasPrior && <td style={{ ...td, color: tone(next - prior, pctOf(next - prior, prior)) }}>{signed(next - prior)}</td>}
                </tr>,
                ...g.rows.map((r) => line(r, true, null)),
              ];
            })}
            <tr style={{ fontWeight: 800 }}>
              <td style={{ ...td, textAlign: "left", borderTop: DIVIDE }}>{live.some((r) => recOnly(r.part)) ? `Total cost (billed monthly: ${money0(e.next.total)})` : "Total"}</td>
              {hasPrior && <td style={{ ...td, borderTop: DIVIDE }}>{money0(totPrior)}</td>}
              <td style={{ ...td, borderTop: DIVIDE }}>{money0(totToday)}</td>
              <td style={{ ...td, borderTop: DIVIDE }}>{money0(totNow)}</td>
              {hasPrior && <td style={{ ...td, borderTop: DIVIDE, color: tone(totNow - totPrior, pctOf(totNow - totPrior, totPrior)) }}>{signed(totNow - totPrior)}</td>}
            </tr>
          </tbody>
        </table>
      </div>
      {struck.length > 0 && <div className="muted" style={{ fontSize: "var(--fs-12)" }}>Not charged under this lease: {struck.map((r) => r.label.replace(/ \*$/, "")).join(", ")}.</div>}
      {hasPrior && <div className="muted" style={{ fontSize: "var(--fs-12)" }}>{year - 1} cost = this tenant&rsquo;s share of what each expense is running this year.</div>}
    </div>
  );
}

/** Set a tenant's monthly estimate by hand — with the reason the tenant will be given. */
function OverrideModal({ e, why, year, ry, propertyCode, queued, canOverride, locked, notes, split, onDownload, onClose, onSaved }: {
  /** Signed off: the figures are read-only until the property is unlocked. */
  locked?: boolean;
  e: LockedRow; why: string[]; year: number; ry: number | null; propertyCode: string; canOverride: boolean; notes: ReturnType<typeof budgetNoteIndex>;
  /** The estimate expense by expense, in the tenant's own dollars. */
  split: EstimateSplit | null;
  /** The tenant's backup PDF, with the expense breakdown when asked for. */
  onDownload: (split: boolean) => void;
  queued: <T>(fn: () => Promise<T>) => Promise<T>; onClose: () => void; onSaved: () => void;
}) {
  const parts = (["cam", "ins", "ret"] as const);
  const [vals, setVals] = useState<Record<string, string>>(() => Object.fromEntries(parts.map((p) => [p, String(e.next[p] || "")])));
  const [note, setNote] = useState(e.overrideNote ?? "");
  // A category nobody pays in any column is left off the window.
  const shownParts = parts.filter((p) => {
    const w = e.why.find((x) => x.part === p);
    return !!w && (Math.abs(w.now) >= 0.5 || Math.abs(w.recon ?? 0) >= 0.5 || Math.abs(w.next) >= 0.5 || Math.abs(w.computed ?? 0) >= 0.5);
  });
  // Typing over a figure is what asks for a reason and a Save.
  const changed = parts.some((p) => {
    const w = e.why.find((x) => x.part === p);
    const n = Number((vals[p] || "0").replace(/[$,\s]/g, "")) || 0;
    return Math.round(n) !== Math.round(w?.computed ?? w?.next ?? 0);
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const post = (body: object) => queued(async () => {
    const r = await fetch("/api/financials/budgets/estimate-overrides", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ year, propertyCode, unitRef: e.unitRef, ...body }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error ?? "Couldn't save.");
  });
  const submit = async (clear = false) => {
    setBusy(true); setErr(null);
    try {
      if (clear) await post({ clear: true });
      else {
        // Only the categories that differ from the computed figure are overridden.
        const body: Record<string, unknown> = { note };
        for (const p of parts) {
          const n = Number(vals[p].replace(/[$,\s]/g, "") || 0);
          const w = e.why.find((x) => x.part === p);
          const computed = w?.computed ?? w?.next ?? 0;
          if (w?.overridden || Math.round(n) !== Math.round(computed)) body[p] = n;
        }
        await post(body);
      }
      onSaved();
    } catch (x) { setErr(x instanceof Error ? x.message : "Couldn't save."); setBusy(false); }
  };
  const cost = currentCost(e), low = lowEstimate(e);
  const body = (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 120, background: "rgba(15,23,42,0.45)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "40px 16px", overflowY: "auto" }}>
      <div onClick={(ev) => ev.stopPropagation()} role="dialog" aria-label="Set estimate"
        style={{ background: "var(--card)", borderRadius: 12, width: "100%", maxWidth: 900, boxShadow: "0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding: "16px 20px", borderBottom: "1px solid var(--border)" }}>
          <div style={{ fontSize: 17, fontWeight: 800 }}>{e.tenant || "Spec tenant"} · <code style={SUITE}>{e.unitRef}</code></div>
          <div style={{ marginTop: 6, display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 28, fontWeight: 800, color: tone(e.change, e.changePct) }}>{signed(e.change)} a month</span>
            <span className="muted" style={{ fontSize: "var(--fs-14)", fontWeight: 600 }}>
              {e.changePct != null ? `${pctS(e.changePct)} · ` : ""}{money0(e.now?.total ?? 0)} today → {money0(e.next.total)} in {year}
            </span>
          </div>
        </div>
        <div style={{ padding: "16px 20px", display: "grid", gap: 16 }}>
          {/* The whole story in three figures (owner, 12/2026: "simplify this
              even more … bolder and digestible at a glance"): what they pay
              now, what the recon year actually cost, what they pay next year. */}
          <div className="pills" style={{ margin: 0 }}>
            {ry != null && e.recon && <StatPill label={`${ry} actual cost`} value={money0(e.recon.total)} sub="a month" />}
            <StatPill label={`${year - 1} estimate · billed now`} value={money0(e.now?.total ?? 0)}
              sub={cost ? `${low ? "LOW · " : ""}costing ${money0(cost.cost)}` : ry != null && e.recon && e.now && Math.abs(e.now.total - e.recon.total) >= 1 ? `${signed(e.now.total - e.recon.total)} vs ${ry}` : "a month"} />
            <StatPill total label={`${year} estimate`} value={money0(e.next.total)} sub={`${locked ? "locked · " : ""}${signed(e.change)} vs ${year - 1}`} />
          </div>

          {why.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6, fontSize: 15, lineHeight: 1.45 }}>
              {why.map((w, i) => <li key={i}><WhyText text={w} /></li>)}
            </ul>
          )}

          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>
              <th style={{ ...th, textAlign: "left" }}>A month</th>
              {ry != null && <th style={th}>{ry} actual</th>}
              <th style={th}>{year - 1} now</th>
              <th style={th}>{year}</th>
            </tr></thead>
            <tbody>
              {shownParts.map((p) => {
                const w = e.why.find((x) => x.part === p);
                const computed = w?.computed ?? w?.next ?? 0;
                const typed = Number((vals[p] || "0").replace(/[$,\s]/g, "")) || 0;
                return (
                  <tr key={p}>
                    <td style={{ ...td, textAlign: "left", fontWeight: 700, fontSize: 15 }}>{LABEL[p]}</td>
                    {ry != null && <td style={{ ...td, fontSize: 15 }}>{w?.recon != null ? money0(w.recon) : "–"}</td>}
                    <td style={{ ...td, fontSize: 15 }}>{money0(w?.now ?? 0)}</td>
                    {canOverride ? (
                      <td style={{ ...td, background: "var(--input-cell)" }}>
                        <input value={vals[p]} inputMode="decimal" aria-label={`${LABEL[p]} ${year} monthly estimate`}
                          onChange={(ev) => setVals((s) => ({ ...s, [p]: ev.target.value }))}
                          style={{ width: 100, textAlign: "right", fontWeight: 800 }} />
                        {Math.round(typed) !== Math.round(computed) && (
                          <div className="muted" style={{ fontSize: "var(--fs-12)" }}>calculated {money0(computed)}</div>
                        )}
                        {w?.held != null && Math.round(typed) === Math.round(computed) && (
                          <div className="muted" style={{ fontSize: "var(--fs-12)" }}>held at today · budget {money0(w.held)}</div>
                        )}
                      </td>
                    ) : <td style={{ ...td, fontWeight: 800, fontSize: 15 }}>{money0(w?.next ?? 0)}
                      {w?.held != null && <div className="muted" style={{ fontSize: "var(--fs-12)", fontWeight: 400 }}>held at today · budget {money0(w.held)}</div>}</td>}
                  </tr>
                );
              })}
              {/* The total, under a 2px rule — a typed-over figure counts as typed. */}
              {shownParts.length > 1 && (() => {
                const typedTotal = shownParts.reduce((a, p) => a + (canOverride ? Number((vals[p] || "0").replace(/[$,\s]/g, "")) || 0 : e.next[p]), 0);
                return (
                  <tr style={{ fontWeight: 800 }}>
                    <td style={{ ...td, textAlign: "left", fontSize: 15, borderTop: DIVIDE }}>Total</td>
                    {ry != null && <td style={{ ...td, fontSize: 15, borderTop: DIVIDE }}>{e.recon ? money0(e.recon.total) : "–"}</td>}
                    <td style={{ ...td, fontSize: 15, borderTop: DIVIDE }}>{money0(e.now?.total ?? 0)}</td>
                    <td style={{ ...td, fontSize: 15, borderTop: DIVIDE, paddingRight: canOverride ? 28 : undefined }}>{money0(typedTotal)}</td>
                  </tr>
                );
              })()}
            </tbody>
          </table>

          {split && (
            <div style={{ display: "grid", gap: 6 }}>
              <span style={secLabel}>What makes up the {year} estimate · a month</span>
              <EstimateBreakdownTable split={split} />
            </div>
          )}

          <details>
            <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: "var(--fs-14)" }}>Expense by expense · vs {ry ?? "last year"}{e.drift != null ? ` · as the budget stands now (${money0(e.drift)} a month)` : ""}</summary>
            <div style={{ marginTop: 8 }}><EstimateBreakdown e={e} year={year} ry={ry} notes={notes} /></div>
          </details>

          {canOverride && (changed || e.overridden) && <label style={{ display: "grid", gap: 4 }}>
            <span style={secLabel}>Reason for setting it by hand — the tenant will be told (required)</span>
            <textarea value={note} onChange={(ev) => setNote(ev.target.value)} rows={2}
              placeholder="e.g. Taxes reassessed on appeal; phase the increase in over two years" />
          </label>}
          {err && <div className="small" style={{ color: "var(--c-b91c1c)" }}>{err}</div>}
        </div>
        <div style={{ padding: "12px 18px", borderTop: "1px solid var(--border)", display: "flex", gap: 8, justifyContent: "flex-end" }}>
          <button type="button" className="btn sm" onClick={() => onDownload(false)}><FileText size={16} strokeWidth={1.75} aria-hidden style={{ flexShrink: 0 }} /> PDF for Tenant</button>
          {split && <button type="button" className="btn sm" disabled={splitMoved(split)} onClick={() => onDownload(true)}><FileText size={16} strokeWidth={1.75} aria-hidden style={{ flexShrink: 0 }} /> PDF with Breakdown</button>}
          {canOverride && e.overridden && <button type="button" className="btn sm" disabled={busy} onClick={() => submit(true)}>Back to computed</button>}
          <span style={{ flex: 1 }} />
          <button type="button" className="btn sm" onClick={onClose}>{canOverride && changed ? "Cancel" : "Close"}</button>
          {canOverride && (changed || e.overridden) && <button type="button" className="btn sm primary" disabled={busy || !note.trim()} onClick={() => submit()}>{busy ? "Saving…" : "Save estimate"}</button>}
        </div>
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(body, document.body) : null;
}

