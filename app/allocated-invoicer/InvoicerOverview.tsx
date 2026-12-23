"use client";
import { InsuranceBillBackCard } from "./InsuranceBillBackCard";
import { ChevronDown, ChevronRight, Download, FileText } from "lucide-react";

// THE INVOICER'S FRONT PAGE, now that it runs itself (owner: "right now the
// page as it is doesnt really do anything"). Allocated Expenses go to
// AvidXchange on their own when the 2000 G&A GL is imported on Operating
// Statements, so the page answers three questions instead of offering an
// import:
//
//   1. WAS IT SENT — the latest month, big and green, with when / who / how
//      much underneath; click it for that month's invoices. A month that was
//      prepared but not sent (held, or a failed send) says so in amber.
//   2. WHAT IS STILL OPEN — the carried-forward balances by property: G&A
//      allocated under the $250-per-account threshold, held until it crosses
//      it (December bills everything).
//   3. EVERY PRIOR MONTH — one row each; click for the by-building split and
//      the invoice PDFs exactly as they were sent (view one, or the month as
//      a ZIP — `/api/allocation/invoices`).
//
// Every row answers "did it reach AvidXchange?" with ONE status from the
// history route: sent · sent in a batch (a Jan–Aug send covers August) ·
// finalized with NO send on record (closed by the old manual Finalize — check
// AvidXchange) · NOT SENT, which carries a Send button, because a month that
// hasn't gone must be sendable from right here.

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { StatPill, Pill, TONE_AMBER, TONE_NEUTRAL, TONE_GREEN } from "@/app/components/Pill";
import { th, thL, td, tdL } from "@/app/components/tableStyles";
import { HoverCard } from "@/app/components/HoverCard";
import { StatusBanner } from "@/app/components/StatusBanner";
import type { PropertyCarry } from "@/lib/allocated-invoicer/carryover";
import { periodKey } from "@/lib/invoicing/unsent";
import { RepairCard } from "./RepairCard";
import { RecoverCard } from "./RecoverCard";
import { ThresholdWhatIfCard } from "./ThresholdWhatIfCard";
import { ChargesAllocated } from "./ChargesAllocated";

type HistoryPeriod = {
  period: string; label: string; sentAt: string | null; sentBy: string | null;
  total: number | null; invoiceCount: number | null;
  byProperty: { code: string; name: string; amount: number }[];
  invoices: { fileName: string; propertyLabel: string }[] | null;
  staged?: boolean;
  status: "sent" | "sent-in-batch" | "finalized" | "not-sent" | "run-only";
  batch?: string | null;
  sendable?: boolean;
  reconstructed?: boolean;
  reconstructedAt?: string | null;
  checks?: { code: string; name: string; rebuilt: number; original: number | null }[] | null;
  rebuildable?: boolean;
};

type SendPreview = {
  period: string;
  byProperty: { code: string; name: string; amount: number }[];
  total: number;
  invoiceCount: number;
  months: { statementMonth: string; label: string; total: number; supplemental?: boolean }[];
  nothingToSend: boolean;
  label: string;
  prior?: { month: string; accountCode: string; accountName: string; amount: number; count: number }[];
  duplicates?: { date: string; accountCode: string; description: string; ref: string; amount: number; note: string }[];
  thin?: { month: string; entries: number }[];
  /** Invoices far above their building's usual; a send far bigger than usual. */
  outliers?: { invoices: { code: string; name: string; amount: number; usual: number | null; reason: string }[]; batch: string[] };
};

/** A row's month (`YYYY-MM`) — a full-year send is keyed by its range. */
/** The month an invoice bills, read off its file name ("2026-11 - 4080 - …" → "November"). */
const invoiceMonthName = (fileName: string) => {
  const m = fileName.match(/(\d{4})-(\d{2})/);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, 1).toLocaleString("en-US", { month: "long" }) : "Month";
};
const monthOfRow = (p: { period: string }) => { const r = p.period.match(/(\d{4}-\d{2})$/); return r ? r[1] : p.period; };
const money = (n: number | null | undefined) => n == null ? "—" : "$" + (Math.round(n * 100) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (iso: string | null) => iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
const GREEN = "var(--c-15803d)";
const secLabel: React.CSSProperties = { fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" };

export function InvoicerOverview({ carryover, propName, onLoadGl, loadableMonth, onSent, toolbar }: {
  carryover: Record<string, PropertyCarry>;
  propName: (id: string) => string;
  /** Load the imported 2000 GL into the page (review a held month, or
   *  regenerate a month that predates the archive). */
  onLoadGl: () => void;
  /** The statement month that GL is for (`YYYY-MM`), if one is imported. */
  loadableMonth: string | null;
  /** After a send from here — the page refreshes its carryover. */
  onSent?: () => void;
  toolbar?: React.ReactNode;
}) {
  const [periods, setPeriods] = useState<HistoryPeriod[] | null>(null);
  const [open, setOpen] = useState<HistoryPeriod | null>(null);
  const [openProp, setOpenProp] = useState<string | null>(null);

  const [sending, setSending] = useState<string | null>(null);
  const [sendMsg, setSendMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const loadHistory = () => fetch("/api/allocation/history", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => { const list: HistoryPeriod[] = j?.periods ?? []; setPeriods(list); return list; })
    .catch(() => { setPeriods([]); return [] as HistoryPeriod[]; });
  useEffect(() => { loadHistory(); }, []);

  // The Send button opens a CONFIRM that previews the send — a dry run of the
  // very computation the send makes (`?preview=1`), so the buildings and amounts
  // read before sending are the ones that go. A send is irreversible: Avid
  // starts paying invoices once they land.
  const [confirm, setConfirm] = useState<{ p: HistoryPeriod; preview: SendPreview | null; error: string | null } | null>(null);
  function askSend(p: HistoryPeriod) {
    setConfirm({ p, preview: null, error: null });
    fetch(`/api/allocation/pending-send?period=${encodeURIComponent(p.period)}&preview=1`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json().catch(() => ({})); return r.ok ? { preview: j.preview as SendPreview, error: null } : { preview: null, error: j.error || `Couldn't prepare the send (${r.status}).` }; })
      .catch((e) => ({ preview: null, error: e instanceof Error ? e.message : "Couldn't prepare the send." }))
      .then((res) => {
        setConfirm((c) => (c && c.p.period === p.period ? { ...c, ...res } : c));
        // Nothing left to bill — the server just closed it; refresh the rows.
        if (res.preview?.nothingToSend) loadHistory();
      });
  }
  async function send(p: HistoryPeriod) {
    setSending(p.period); setSendMsg(null);
    try {
      const r = await fetch("/api/allocation/pending-send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ period: p.period }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) setSendMsg({ ok: false, text: j.error || `Send failed (${r.status}).` });
      else setSendMsg({ ok: true, text: `${p.label} sent to AvidXchange.` });
      setConfirm(null);
      const list = await loadHistory();
      setOpen((o) => (o ? list.find((x) => x.period === o.period) ?? null : o));
      onSent?.();
    } catch (e) {
      setSendMsg({ ok: false, text: e instanceof Error ? e.message : "Send failed." });
    } finally { setSending(null); }
  }
  // REBUILD the PDFs of months sent before the archive existed (owner:
  // "something better than nothing"): replayed from the imported full-year GL,
  // stamped as reconstructed, and checked building by building against what
  // the original run recorded. Non-destructive — never replaces originals.
  const [rebuilding, setRebuilding] = useState(false);
  const [rebuildMsg, setRebuildMsg] = useState<{ ok: boolean; text: string } | null>(null);
  async function rebuild(months: string[]) {
    setRebuilding(true); setRebuildMsg(null);
    try {
      const r = await fetch("/api/allocation/invoices/rebuild", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ months }) });
      const j = await r.json().catch(() => ({}));
      const results: { ok: boolean; month?: string; error?: string }[] = j.results ?? [];
      const failed = results.filter((x) => !x.ok);
      setRebuildMsg(!r.ok ? { ok: false, text: j.error || `Rebuild failed (${r.status}).` }
        : failed.length ? { ok: false, text: `Rebuilt ${results.length - failed.length} of ${results.length}. ${failed[0].error ?? ""}` }
        : { ok: true, text: `Rebuilt ${results.length} month${results.length === 1 ? "" : "s"} from the GL.` });
      const list = await loadHistory();
      setOpen((o) => (o ? list.find((x) => monthOfRow(x) === monthOfRow(o)) ?? null : o));
    } catch (e) {
      setRebuildMsg({ ok: false, text: e instanceof Error ? e.message : "Rebuild failed." });
    } finally { setRebuilding(false); }
  }
  const missing = (periods ?? []).filter((p) => p.rebuildable && !p.invoices);
  const sendBtn = (p: HistoryPeriod, primary = true) => (
    <button type="button" className={`btn sm${primary ? " primary" : ""}`} disabled={!!sending}
      onClick={(e) => { e.stopPropagation(); askSend(p); }} style={{ whiteSpace: "nowrap" }}>
      {sending === p.period ? "Sending…" : "Send to AvidXchange"}
    </button>
  );
  const statusCell = (p: HistoryPeriod) => {
    switch (p.status) {
      case "sent": return <>{fmtDate(p.sentAt)}{p.sentBy ? <span className="muted"> · {p.sentBy}</span> : null}</>;
      case "sent-in-batch": return <>{fmtDate(p.sentAt)}<span className="muted"> · in the {p.batch} batch</span></>;
      case "finalized": return <HoverCard title="Finalized — no send on record" rows={[]} width={300}
        body={<div style={{ fontSize: "var(--fs-12-5)", lineHeight: 1.45 }}>Carryover closed, but no send on record — check AvidXchange.</div>}>
        <Pill tone={TONE_NEUTRAL}>FINALIZED · NO SEND RECORD</Pill></HoverCard>;
      case "not-sent": return <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}><Pill tone={TONE_AMBER}>NOT SENT</Pill>{sendBtn(p, false)}</span>;
      default: return <span className="muted">Processed — never staged to send</span>;
    }
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !confirm) setOpen(null); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, confirm]);

  // The hero names a MONTH ("August 2026 has been sent"), not a range row.
  // The headline is the newest send that BILLED something — a $0 run (every
  // change held under $250) sent nothing to AvidXchange and must not read as
  // "sent" over the send that did (12/3/26).
  const billedSomething = (p: HistoryPeriod) => !!p.sentAt && ((p.invoiceCount ?? 1) > 0) && ((p.total ?? 1) !== 0);
  const lastSent = periods?.find((p) => billedSomething(p)) ?? null;
  const staged = periods?.filter((p) => p.status === "not-sent") ?? [];

  // Open balances: each property's held accounts, largest first.
  const balances = useMemo(() => Object.values(carryover)
    .map((pc) => {
      const accounts = Object.values(pc.accounts).filter((a) => a.heldTotal > 0.005).sort((a, b) => b.heldTotal - a.heldTotal);
      return { id: pc.propertyId, accounts, total: accounts.reduce((s, a) => s + a.heldTotal, 0),
        since: accounts.map((a) => a.sinceMonth).sort()[0] ?? null };
    })
    .filter((b) => b.total > 0.005)
    .sort((a, b) => b.total - a.total), [carryover]);
  const heldTotal = balances.reduce((s, b) => s + b.total, 0);

  return (
    <>
      <RepairCard onApplied={() => { loadHistory(); onSent?.(); }} />
      <RecoverCard onApplied={() => { loadHistory(); onSent?.(); }} />
      {/* 1 — WAS IT SENT */}
      <div style={{ display: "grid", gap: 10 }}>
        {periods === null ? (
          <div className="card muted small" style={{ padding: "18px 20px" }}>Loading…</div>
        ) : lastSent ? (
          <StatusBanner tone="success" title={<>{lastSent.label} has been sent to AvidXchange</>}>
            <button type="button" className="stb-link" onClick={() => setOpen(lastSent)}>
              Sent {fmtDate(lastSent.sentAt)}{lastSent.sentBy ? ` by ${lastSent.sentBy}` : ""}{lastSent.batch ? ` in the ${lastSent.batch} batch` : ""}{lastSent.total != null ? <> · <b>{money(lastSent.total)}</b></> : null}
              {lastSent.invoiceCount ? ` · ${lastSent.invoiceCount} invoice${lastSent.invoiceCount === 1 ? "" : "s"}` : ""}
              <span className="text-link" style={{ marginLeft: 8 }}>View invoices<ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /></span>
            </button>
          </StatusBanner>
        ) : (
          <StatusBanner tone="info" icon="clock" title="Nothing sent to AvidXchange yet">
            The invoices send themselves when the month&rsquo;s 2000 G&amp;A GL is imported on Operating Statements.
          </StatusBanner>
        )}
        {staged.map((p) => (
          <StatusBanner key={p.period} tone="warning" title={<>{p.label} hasn&rsquo;t been sent to AvidXchange</>}
            actions={<>
              {loadableMonth && periodKey(loadableMonth) === periodKey(p.period) && (
                <button type="button" className="btn sm" onClick={onLoadGl}>Review first</button>
              )}
              {sendBtn(p)}
            </>}>
            Prepared · <b>{money(p.total)}</b>{p.invoiceCount ? ` · ${p.invoiceCount} invoice${p.invoiceCount === 1 ? "" : "s"}` : ""} · not sent
          </StatusBanner>
        ))}
        {sendMsg && (
          <StatusBanner compact tone={sendMsg.ok ? "success" : "danger"} title={sendMsg.text} />
        )}
      </div>

      {/* 2 — WHAT IS STILL OPEN */}
      <div className="card" style={{ padding: 0 }}>
        <div style={{ padding: "12px 14px", display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: 16, fontWeight: 800 }}>Open Balances by Property</span>
          <span className="muted small">Allocated under $250 per account — held and carried forward until it crosses $250; December bills everything.</span>
        </div>
        {balances.length === 0 ? (
          <div className="muted small" style={{ padding: "0 14px 14px" }}>Nothing carried forward — every allocation has been billed.</div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><th style={thL}>Property</th><th style={th}>Accounts</th><th style={th}>Held since</th><th style={th}>Open balance</th></tr></thead>
            <tbody>
              {balances.map((b) => [
                <tr key={b.id} onClick={() => setOpenProp((p) => (p === b.id ? null : b.id))} style={{ cursor: "pointer" }}>
                  <td style={tdL}>
                    <span className="muted" style={{ display: "inline-block", width: 14 }}>{openProp === b.id ? <ChevronDown size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /> : <ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} />}</span>
                    <code style={{ fontSize: "var(--fs-12)", fontWeight: 700, color: "var(--brand)", marginRight: 6 }}>{b.id}</code>{propName(b.id)}
                  </td>
                  <td style={td}>{b.accounts.length}</td>
                  <td style={td}>{b.since ?? "—"}</td>
                  <td style={{ ...td, fontWeight: 700 }}>{money(b.total)}</td>
                </tr>,
                ...(openProp === b.id ? b.accounts.map((a) => (
                  <tr key={`${b.id}-${a.accountCode}`} style={{ background: "var(--tint-neutral-faint, rgba(15,23,42,0.025))" }}>
                    <td style={{ ...tdL, paddingLeft: 40 }}><code style={{ fontSize: "var(--fs-11-5)" }}>{a.accountCode}</code> {a.accountName}</td>
                    <td style={{ ...td, color: "var(--muted)" }}>{a.months.length} mo</td>
                    <td style={{ ...td, color: "var(--muted)" }}>{a.sinceMonth}</td>
                    <td style={td}>{money(a.heldTotal)}</td>
                  </tr>
                )) : []),
              ])}
              <tr style={{ fontWeight: 800 }}>
                <td style={{ ...tdL, borderTop: "2px solid var(--border)" }}>Total</td>
                <td style={{ ...td, borderTop: "2px solid var(--border)" }} /><td style={{ ...td, borderTop: "2px solid var(--border)" }} />
                <td style={{ ...td, borderTop: "2px solid var(--border)" }}>{money(heldTotal)}</td>
              </tr>
            </tbody>
          </table>
        )}
      </div>

      <ThresholdWhatIfCard />

      {/* 3 — EVERY PRIOR MONTH */}
      <div className="card" style={{ padding: 0 }}>
        <div style={{ padding: "12px 14px", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ fontSize: 16, fontWeight: 800 }}>Monthly History</span>
          <span className="muted small" style={{ flex: 1 }}>Click a month for its split by building and the invoices as sent.</span>
          {missing.length > 0 && (
            <button type="button" className="btn sm" disabled={rebuilding} onClick={() => rebuild(missing.map(monthOfRow).sort())}
              style={{ fontWeight: 700, whiteSpace: "nowrap" }}>
              {rebuilding ? "Rebuilding…" : `Rebuild missing invoices (${missing.length})`}
            </button>
          )}
          <a className="btn sm" style={{ textDecoration: "none", whiteSpace: "nowrap" }} href={`/api/allocation/history/new-entries?year=${new Date().getFullYear()}`}>
            New Entries Since Billed (Excel)
          </a>
          {toolbar}
        </div>
        {rebuildMsg && <StatusBanner compact tone={rebuildMsg.ok ? "success" : "danger"} style={{ margin: "0 14px 10px" }} title={rebuildMsg.text} />}
        {periods && periods.length > 0 ? (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr><th style={thL}>Month</th><th style={thL}>Sent to AvidXchange</th><th style={th}>Invoices</th><th style={th}>Total</th></tr></thead>
            <tbody>
              {/* A run that billed nothing (every change held under $250) sent
                  nothing to AvidXchange — it is not a row of history. */}
              {periods.filter((p) => !(p.sentAt && p.invoiceCount === 0 && (p.total ?? 0) === 0)).map((p) => (
                <tr key={p.period} onClick={() => setOpen(p)} style={{ cursor: "pointer" }}>
                  <td style={{ ...tdL, fontWeight: 700 }}>{p.label}</td>
                  <td style={tdL}>{statusCell(p)}</td>
                  <td style={td}>
                    {p.reconstructed && <HoverCard title="Rebuilt from the GL" rows={[]} width={280}
                      body={<div style={{ fontSize: "var(--fs-12-5)", lineHeight: 1.45 }}>Originals not on file — rebuilt from the GL{p.reconstructedAt ? ` ${fmtDate(p.reconstructedAt)}` : ""}.</div>}>
                      <span style={{ marginRight: 6 }}><Pill tone={TONE_AMBER}>REBUILT</Pill></span></HoverCard>}
                    {p.invoiceCount ?? p.invoices?.length ?? "—"}
                  </td>
                  <td style={{ ...td, fontWeight: 700 }}>{money(p.total)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : periods ? (
          <div className="muted small" style={{ padding: "0 14px 14px" }}>No months yet.</div>
        ) : null}
      </div>

      {open && typeof document !== "undefined" && createPortal(
        <div onClick={() => setOpen(null)} style={{ position: "fixed", inset: 0, zIndex: 120, background: "rgba(15,23,42,0.45)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "60px 16px", overflowY: "auto" }}>
          <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`${open.label} allocated invoices`}
            style={{ background: "var(--card)", borderRadius: 12, width: "100%", maxWidth: 1180, boxShadow: "0 20px 60px rgba(0,0,0,0.35)" }}>
            <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "flex-start", gap: 10 }}>
              <div style={{ flex: 1 }}>
                <div style={secLabel}>Allocated Expenses</div>
                <div style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>{open.label}</div>
              </div>
              <a className="btn sm" style={{ textDecoration: "none" }} href={`/api/allocation/pending-send?period=${encodeURIComponent(open.period)}&transactions=1`}>Transactions (Excel)</a>
              {open.invoices && open.invoices.length > 0 && (
                <a className="btn sm primary" style={{ textDecoration: "none" }} href={`/api/allocation/invoices?period=${encodeURIComponent(open.period)}`}>Download all (ZIP)</a>
              )}
              <button type="button" className="btn sm" onClick={() => setOpen(null)}>Close</button>
            </div>
            <div className="pills" style={{ padding: "12px 18px 0" }}>
              <StatPill label="Total" value={money(open.total)} total />
              <StatPill label="Invoices" value={String(open.invoiceCount ?? open.invoices?.length ?? "—")} />
              <StatPill label="Sent to AvidXchange" value={open.sentAt ? fmtDate(open.sentAt) : open.status === "finalized" ? "No record" : "Not sent"}
                sub={open.batch ? `in the ${open.batch} batch` : open.sentBy ?? undefined} />
            </div>
            {open.status === "not-sent" && (
              <StatusBanner compact tone="warning" style={{ margin: "12px 18px 0" }} title="Not sent to AvidXchange" actions={sendBtn(open)}>
                This month hasn&rsquo;t gone to AvidXchange.
              </StatusBanner>
            )}
            {open.status === "finalized" && (
              <div className="small" style={{ margin: "12px 18px 0", color: "var(--muted)" }}>
                Finalized, but the portal has no record of these invoices reaching AvidXchange — check AvidXchange for this month.
              </div>
            )}
            <div style={{ padding: "12px 0 6px" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={thL}>Property</th><th style={th}>{open.reconstructed ? "Rebuilt" : "Allocated"}</th>{open.reconstructed && <th style={th}>Original run</th>}<th style={th}>Invoice</th></tr></thead>
                <tbody>
                  {(open.reconstructed && open.checks?.length ? open.checks.map((c) => ({ code: c.code, name: c.name, amount: c.rebuilt, original: c.original }))
                    : open.byProperty.length ? open.byProperty : (open.invoices ?? []).map((i) => ({ code: i.propertyLabel.split(" ")[0], name: i.propertyLabel.split(" — ")[1] ?? "", amount: NaN })))
                    .map((b: { code: string; name: string; amount: number; original?: number | null }, i) => {
                      // A property can carry TWO invoices in one send — the month's
                      // (AE) and the late-charge true-up (TU, "SUPPLEMENTAL").
                      const invs = open.invoices?.filter((x) => x.propertyLabel.startsWith(`${b.code} `)) ?? [];
                      return (
                        <tr key={`${b.code}-${i}`}>
                          <td style={tdL}><code style={{ fontSize: "var(--fs-12)", fontWeight: 700, color: "var(--brand)", marginRight: 6 }}>{b.code}</code>{b.name || propName(b.code)}</td>
                          <td style={td}>{Number.isFinite(b.amount) ? money(b.amount) : "—"}</td>
                          {open.reconstructed && (
                            <td style={{ ...td, whiteSpace: "nowrap" }}>
                              {b.original == null ? <span className="muted">No record</span>
                                : Math.abs(b.original - b.amount) < 0.01 ? <Pill tone={TONE_GREEN}>MATCHES</Pill>
                                : <HoverCard title="Differs from the original run" rows={[{ label: "Rebuilt", value: money(b.amount) }, { label: "Original run", value: money(b.original) }]}
                                    footer={{ label: "Difference", value: money(b.amount - b.original) }}>
                                    <Pill tone={TONE_AMBER}>{money(b.original)}</Pill>
                                  </HoverCard>}
                            </td>
                          )}
                          <td style={{ ...td, whiteSpace: "nowrap" }}>
                            {invs.length ? (() => {
                              // ONE document per property, as every invoice reads from 12/3/26:
                              // its invoice(s) as sent, then the Supporting Detail.
                              const pUrl = `/api/allocation/invoices?period=${encodeURIComponent(open.period)}&property=${encodeURIComponent(b.code)}`;
                              const parts = [...new Set(invs.map((inv) => /SUPPLEMENTAL/i.test(inv.fileName) ? "New / Reclassed" : invoiceMonthName(inv.fileName)))];
                              return (
                                <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                                  <span className="muted" style={{ marginRight: 4 }}>{parts.join(" + ")}{open.reconstructed ? "" : " + Backup"}</span>
                                  <a className="btn sm" style={{ textDecoration: "none" }} href={pUrl} target="_blank" rel="noreferrer"><FileText size={16} strokeWidth={1.75} /> View</a>
                                  <a className="btn sm icon-tip" style={{ textDecoration: "none" }} href={`${pUrl}&download=1`} aria-label="Download PDF" data-tip="Download PDF"><Download size={16} strokeWidth={1.75} /></a>
                                </span>
                              );
                            })()
                            : <span className="muted">—</span>}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
            <ChargesAllocated period={open.period} />
            {open.reconstructed && (
              <StatusBanner compact tone="warning" style={{ margin: "4px 18px 16px" }} title="Rebuilt from the GL — not the original invoices">
                The exact invoices sent to AvidXchange for this month aren&rsquo;t on file. These were rebuilt{open.reconstructedAt ? ` on ${fmtDate(open.reconstructedAt)}` : ""} by replaying the GL from January
                and are stamped as copies. A building that doesn&rsquo;t match the original run usually took a late posting since it was sent; the original invoice numbers can&rsquo;t be recovered.
              </StatusBanner>
            )}
            {!open.invoices && (
              <div className="small" style={{ padding: "4px 18px 16px", color: "var(--muted)", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <Pill tone={TONE_NEUTRAL}>No PDFs on file</Pill>
                <span style={{ flex: 1, minWidth: 220 }}>This month went out before invoices were saved — every month from now on keeps its PDFs here.{open.rebuildable ? " They can be rebuilt from the imported GL, marked as copies." : ""}</span>
                {open.rebuildable && (
                  <button type="button" className="btn sm primary" disabled={rebuilding} onClick={() => rebuild([monthOfRow(open)])}>
                    {rebuilding ? "Rebuilding…" : "Rebuild from the GL"}
                  </button>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body,
      )}
      {confirm && typeof document !== "undefined" && createPortal(
        <div onClick={() => !sending && setConfirm(null)} style={{ position: "fixed", inset: 0, zIndex: 130, background: "rgba(15,23,42,0.55)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "60px 16px", overflowY: "auto" }}>
          <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Send ${confirm.p.label} to AvidXchange`}
            style={{ background: "var(--card)", borderRadius: 12, width: "100%", maxWidth: 640, boxShadow: "0 20px 60px rgba(0,0,0,0.35)" }}>
            <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
              <div style={secLabel}>Send to AvidXchange</div>
              <div style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>Allocated Expenses · {confirm.preview?.label || confirm.p.label}</div>
            </div>
            {confirm.error ? (
              <div className="small" style={{ padding: "16px 18px", color: "var(--c-b91c1c)", fontWeight: 700 }}>{confirm.error}</div>
            ) : !confirm.preview ? (
              <div className="muted small" style={{ padding: "16px 18px" }}>Working out what will be billed…</div>
            ) : confirm.preview.nothingToSend ? (
              <div className="small" style={{ padding: "16px 18px" }}>Nothing left to bill — every charge in this period was already allocated when its month was finalized, so there is nothing to send. It now reads &ldquo;Finalized · no send record&rdquo; in the history; check AvidXchange for those months&rsquo; invoices.</div>
            ) : (
              <>
                <div className="pills" style={{ padding: "12px 18px 0" }}>
                  <StatPill label="Total to bill" value={money(confirm.preview.total)} total />
                  <StatPill label="Invoices" value={String(confirm.preview.invoiceCount)} sub="one email each" />
                  <StatPill label="Buildings" value={String(confirm.preview.byProperty.length)} />
                </div>
                {(confirm.preview.months.length > 1 || confirm.preview.months.some((m) => m.supplemental)) && (
                  <div className="small muted" style={{ padding: "10px 18px 0" }}>
                    {confirm.preview.months.map((m) => `${m.label} ${money(m.total)}`).join(" · ")} — months already billed aren&rsquo;t billed again; only charges posted to them since are.
                  </div>
                )}
                {(!!confirm.preview.outliers?.invoices.length || !!confirm.preview.outliers?.batch.length) && (
                  <div style={{ padding: "12px 18px 0" }}>
                    <StatusBanner compact tone="danger"
                      title={confirm.preview.outliers!.invoices.length
                        ? `${confirm.preview.outliers!.invoices.length} invoice${confirm.preview.outliers!.invoices.length === 1 ? "" : "s"} far above normal — check before sending`
                        : "Bigger than a usual send — check before sending"}>
                      {[...confirm.preview.outliers!.batch, ...confirm.preview.outliers!.invoices.map((i) => `${i.code} ${i.name || propName(i.code)}: ${i.reason}`)].join("; ")}.
                    </StatusBanner>
                  </div>
                )}
                {!!confirm.preview.duplicates?.length && (
                  <div style={{ padding: "12px 18px 0" }}>
                    <StatusBanner compact tone="danger" title={`${confirm.preview.duplicates.length} possibly billed twice — same ref and amount elsewhere in the GL`}>
                      {confirm.preview.duplicates.map((d) => `${d.accountCode} ${d.description} · ref ${d.ref} · ${money(d.amount)} (${d.date})`).join("; ")}. Check each before sending.
                    </StatusBanner>
                  </div>
                )}
                {!!confirm.preview.thin?.length && (
                  <div style={{ padding: "12px 18px 0" }}>
                    <StatusBanner compact tone="warning" icon="clock" title={`${confirm.preview.thin.map((t) => new Date(Number(t.month.slice(0, 4)), Number(t.month.slice(5, 7)) - 1, 1).toLocaleString("en-US", { month: "long" })).join(", ")} looks unposted`}>
                      Only {confirm.preview.thin.map((t) => t.entries).join(", ")} 2000 {confirm.preview.thin.length === 1 && confirm.preview.thin[0].entries === 1 ? "entry" : "entries"} of its own (shared office aside). Its charges will arrive later as New / Reclassed.
                    </StatusBanner>
                  </div>
                )}
                {confirm.preview.prior && confirm.preview.prior.length > 0 && (
                  <div style={{ padding: "12px 18px 0" }}>
                    <StatusBanner compact tone="warning"
                      title={`Includes prior-period entries — ${money(confirm.preview.prior.reduce((s, r) => s + r.amount, 0))} posted to months already billed`}
                    >Check each one is new to 2000 before sending; every entry is on the Transactions tab.</StatusBanner>
                    <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 8 }}>
                      <thead><tr><th style={thL}>Month</th><th style={thL}>Account</th><th style={th}>Entries</th><th style={th}>Gross Change</th></tr></thead>
                      <tbody>
                        {confirm.preview.prior.map((r) => (
                          <tr key={`${r.month}|${r.accountCode}`}>
                            <td style={tdL}>{new Date(Number(r.month.slice(0, 4)), Number(r.month.slice(5, 7)) - 1, 1).toLocaleString("en-US", { month: "short", year: "numeric" })}</td>
                            <td style={tdL}><code>{r.accountCode}</code> {r.accountName}</td>
                            <td style={td}>{r.count}</td>
                            <td style={td}>{money(r.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <a className="text-link small" href={`/api/allocation/pending-send?period=${encodeURIComponent(confirm.p.period)}&transactions=1`}>
                      Every entry (Excel)<ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px" }} />
                    </a>
                  </div>
                )}
                <div style={{ padding: "12px 0 4px" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead><tr><th style={thL}>Property</th><th style={th}>Amount</th></tr></thead>
                    <tbody>
                      {confirm.preview.byProperty.map((b) => (
                        <tr key={b.code}>
                          <td style={tdL}><code style={{ fontSize: "var(--fs-12)", fontWeight: 700, color: "var(--brand)", marginRight: 6 }}>{b.code}</code>{b.name || propName(b.code)}</td>
                          <td style={td}>
                            {money(b.amount)}
                            {(() => {
                              const off = confirm.preview!.outliers?.invoices.find((i) => i.code === b.code);
                              return off ? <div className="small" style={{ color: "var(--c-b42318)", fontWeight: 700 }}>{off.usual ? `usually ~${money(off.usual)}` : "no history"}</div> : null;
                            })()}
                          </td>
                        </tr>
                      ))}
                      <tr style={{ fontWeight: 800 }}>
                        <td style={{ ...tdL, borderTop: "2px solid var(--border)" }}>Total</td>
                        <td style={{ ...td, borderTop: "2px solid var(--border)" }}>{money(confirm.preview.total)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div className="small" style={{ padding: "6px 18px 0", color: "var(--muted)", lineHeight: 1.5 }}>
                  Each invoice PDF goes to <b style={{ color: "var(--text)" }}>kormancommercial@avidbill.com</b> as its own email; Marie, Drew and Harry get one summary.
                  Amounts under $250 per account stay held and carry forward. Sending finalizes the month — it can&rsquo;t be undone.
                </div>
              </>
            )}
            <div style={{ padding: "14px 18px", display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn sm" disabled={!!sending} onClick={() => setConfirm(null)}>Cancel</button>
              {confirm.preview && !confirm.preview.nothingToSend && (
                <button type="button" className="btn sm primary" disabled={!!sending} onClick={() => send(confirm.p)}>
                  {sending ? "Sending…" : `Send ${confirm.preview.invoiceCount} invoice${confirm.preview.invoiceCount === 1 ? "" : "s"} · ${money(confirm.preview.total)}`}
                </button>
              )}
            </div>
          </div>
        </div>,
        document.body,
      )}
      {/* LIK'S INSURANCE, BILLED BACK ONCE A YEAR — only for those who can see
          the payroll budget it is split by (the card hides itself otherwise). */}
      <div id="insurance" style={{ marginTop: 8 }}><InsuranceBillBackCard /></div>
    </>
  );
}
