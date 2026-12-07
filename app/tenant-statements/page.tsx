"use client";
import { SortTh as SharedSortTh, type Sort } from "@/app/components/SortTh";
import { SharePullButton } from "@/app/components/SharePullButton";
import { CREDIT_BALANCE_PULL, LASER_STATEMENT_PULL } from "@/lib/shareDrive/pullSpecs";
import { StatusBanner } from "@/app/components/StatusBanner";
import { pickInto } from "@/app/components/pickFiles";
import { UnitSelect } from "@/app/components/UnitSelect";
import { ChevronDown, ChevronRight, ChevronUp, Upload, X } from "lucide-react";

// Receivables (owner, 11/2026: Monthly Statements and Receipt Reconciliation
// folded into one page — "i dont really think i do anything with the monthly
// statements page itself aside from store the data"). Both imports live here;
// the statements roster and the tenant portal moved to
// /tenant-statements/statements, under Open.
//
// Receipt Reconciliation — a tenant paid an amount that doesn't line up with
// their statement; work out what they MEANT, tell them how it will be applied,
// and apply it by the hierarchy if they don't answer (owner, 11/2026: "get in
// the brain of the tenant and figure out what charges they meant to apply to
// … provide transparency via email"). Tami's page.
//
// Pick a tenant → their open charges, credit and net due (the laser statement,
// lib/statements) → type what they paid → the explanations, best first
// (lib/statements/receiptMatch.ts) → the standard email, typed in place → send.
// The tenant has two business days to answer; with no answer the plan stands
// and the receipt moves to "Ready to apply" — the entries to key in Skyline.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { StatPill, Pill, TONE_AMBER, TONE_BLUE, TONE_GREEN, TONE_NEUTRAL } from "@/app/components/Pill";
import { Calendar } from "@/app/components/Calendar";
import { th, td, thL, tdL } from "@/app/components/tableStyles";
import { signatureHtml, type EmailSignature } from "@/lib/emailSignature";
import { APPLICATION_LABEL, APPLICATION_ORDER, byHierarchy, creditUsage, renderReceiptEmail, type Account, type Explanation } from "@/lib/statements/receiptMatch";
import { HoverCard } from "@/app/components/HoverCard";
import { HeaderSelect } from "@/app/components/HeaderSelect";
import { PageHeader } from "@/app/components/PageHeader";
import { InfoPopover } from "@/app/components/InfoPopover";
import { ImportInstructions } from "@/app/components/ImportInstructions";
import { useCreditBalanceImport } from "./useCreditBalanceImport";
import { useLaserStatementImport } from "./useLaserStatementImport";
import { DownloadMenu } from "@/app/components/DownloadMenu";
import { MetaLine } from "@/app/components/LastImported";
import { changesHeadline } from "./LaserStatementChangesModal";
import { SentEmailModal } from "./SentEmailModal";
import { ago, srcOf, CorrespondencePanel, ReminderModal } from "./Correspondence";
import { KIND_LABEL, type CorrespondenceEntry } from "@/lib/statements/correspondence";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const periodLabel = (p: string) => `${MONTHS[Number(p.slice(5, 7)) - 1]} ${p.slice(0, 4)}`;
const money = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dateLabel = (iso: string | null) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}/${iso.slice(2, 4)}` : "—");
const longDate = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const todayISO = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const SECTION: React.CSSProperties = { fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" };

type AgingRun = { asOf: string; runAt: string | null };
type DataDates = { dataThrough: string | null; importedOn: string | null; stampRead?: boolean; source?: "aging" | "statement" };
const etStamp = (iso: string, withTime: boolean) => new Date(iso).toLocaleString("en-US", {
  timeZone: "America/New_York", weekday: "long", month: "long", day: "numeric", year: "numeric", ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}),
});
type TenantRow = { unitRef: string; tenantName: string; propertyCode: string; propertyName: string; gross: number; credit: number; net: number };
type Status = "draft" | "waiting" | "apply" | "posted";
type Receipt = {
  id: string; period: string; unitRef: string; tenantName: string; propertyCode: string; amount: number; receivedISO: string; checkNo: string | null;
  plan: Explanation; email: { to: string[]; subject: string; sentAt: string; sentBy: string | null; from?: string; archiveId?: string } | null; respondByISO: string | null;
  emailIds?: string[];
  reply: { at: string; by: string | null; note: string } | null; postedAt: string | null; postedBy: string | null; createdAt: string; createdBy: string | null;
  status: Status;
};
/** One email in the sent archive (the bytes are fetched when it is opened). */
type SentEmail = {
  id: string; receiptId: string; period: string; unitRef: string; tenantName: string; propertyCode: string; amount: number; planTitle: string;
  respondByISO: string | null; sentAt: string; sentBy: string | null; from: string; to: string[]; bcc: string | null; replyTo: string | null;
  subject: string; messageId: string | null; testMode: boolean; attachmentName: string | null;
};
type Detail = {
  period: string; asOf: string | null; dates: DataDates; aging?: AgingRun | null;
  tenant: { unitRef: string; tenantName: string; propertyCode: string; propertyName: string; suite: string; tiesOut: boolean };
  account: Account; explanations: Explanation[]; plan: Explanation | null; recipients: string[];
  draft: { subject: string; opening: string; closing: string; tableHtml: string; signature?: EmailSignature } | null; respondBy: string;
};

const STATUS_PILL: Record<Status, React.ReactNode> = {
  apply: <Pill tone={TONE_GREEN}>READY TO APPLY</Pill>,
  waiting: <Pill tone={TONE_AMBER}>WAITING ON TENANT</Pill>,
  draft: <Pill tone={TONE_NEUTRAL}>DRAFT · NOT SENT</Pill>,
  posted: <Pill tone={TONE_BLUE}>POSTED</Pill>,
};
const STATUS_ORDER: Status[] = ["apply", "waiting", "draft", "posted"];
const STATUS_BAND: Record<Status, string> = { apply: "Ready to apply in Skyline", waiting: "Waiting on the tenant", draft: "Drafts", posted: "Posted" };

function confidenceTone(e: Explanation) {
  if (e.fallback) return <Pill tone={TONE_NEUTRAL}>STANDARD ORDER</Pill>;
  if (e.confidence >= 85) return <Pill tone={TONE_GREEN}>MOST LIKELY</Pill>;
  if (e.exact) return <Pill tone={TONE_BLUE}>EXACT MATCH</Pill>;
  return <Pill tone={TONE_AMBER}>CLOSE</Pill>;
}

export default function ReceiptReconciliationPage() {
  const [period, setPeriod] = useState<string | null>(null);
  const [periods, setPeriods] = useState<string[]>([]);
  const [monthDates, setMonthDates] = useState<DataDates | null>(null);
  const [monthAging, setMonthAging] = useState<AgingRun | null>(null);
  const [tenants, setTenants] = useState<TenantRow[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [sentEmails, setSentEmails] = useState<SentEmail[]>([]);
  const [viewing, setViewing] = useState<string | null>(null);
  const [sentQuery, setSentQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  // The payment being worked.
  const [unit, setUnit] = useState<string>("");
  const [amountText, setAmountText] = useState("");
  const [received, setReceived] = useState(todayISO());
  const [checkNo, setCheckNo] = useState("");
  const [planId, setPlanId] = useState<string | null>(null);
  const [custom, setCustom] = useState<{ on: boolean; idx: Set<number>; credit: boolean }>({ on: false, idx: new Set(), credit: false });
  const [detail, setDetail] = useState<Detail | null>(null);
  const [subject, setSubject] = useState("");
  const [opening, setOpening] = useState("");
  const [closing, setClosing] = useState("");
  const [edited, setEdited] = useState(false);
  const [copied, setCopied] = useState(false);
  const [attach, setAttach] = useState(true);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [answering, setAnswering] = useState<Receipt | null>(null);
  /** A saved draft re-opened: sending it replaces the draft, not a second record. */
  const [draftId, setDraftId] = useState<string | null>(null);
  const [openRow, setOpenRow] = useState<string | null>(null);
  // The header tiles open their receipts: who was emailed, when, and the email.
  const [statusFilter, setStatusFilter] = useState<Status | null>(null);
  const receiptsRef = useRef<HTMLElement>(null);
  const showStatus = (st: Status) => {
    setStatusFilter((cur) => (cur === st ? null : st));
    setOpenRow(null);
    requestAnimationFrame(() => receiptsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const amount = Number(amountText.replace(/[$,\s]/g, ""));
  const validAmount = Number.isFinite(amount) && amount > 0;
  const effectivePlan = custom.on && custom.idx.size ? `custom${custom.credit ? "-net" : ""}:${[...custom.idx].sort((a, b) => a - b).join(",")}` : planId;

  const loadList = useCallback(async (p?: string | null) => {
    const r = await fetch(`/api/tenant-statements/receipts${p ? `?period=${p}` : ""}`, { cache: "no-store" }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    if (!j?.ok) { setError(j?.error ?? "Could not load the statements."); return; }
    setPeriod(j.period); setPeriods(j.periods); setMonthDates(j.dates ?? null); setMonthAging(j.aging ?? null); setTenants(j.tenants); setReceipts(j.receipts); setSentEmails(j.sentEmails ?? []);
  }, []);
  // The Credit Balance report, imported right here (owner: "tami should be
  // able to import that file on Receipt Reconciliation page as well").
  const creditFileRef = useRef<HTMLInputElement>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const importCredits = useCreditBalanceImport(useCallback(async () => { await loadList(period); setReloadKey((k) => k + 1); }, [loadList, period]));
  // The Laser Statement — the month every figure here reads — imports here too.
  const laserFileRef = useRef<HTMLInputElement>(null);
  const { importLaser, changesModal: laserChanges, lastChanges: laserLast, showChanges: showLaserChanges } =
    useLaserStatementImport(useCallback(async () => { await loadList(null); setReloadKey((k) => k + 1); }, [loadList]));

  // ?period=&unit= (from the Receivables dashboard) opens straight on a tenant.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const p = q.get("period"), u = q.get("unit");
    loadList(p && /^\d{4}-\d{2}$/.test(p) ? p : null);
    if (u) setUnit(u);
  }, [loadList]);

  // Re-read the tenant + explanations + draft whenever the inputs move.
  const seq = useRef(0);
  useEffect(() => {
    if (!period || !unit) { setDetail(null); return; }
    const my = ++seq.current;
    const t = setTimeout(async () => {
      const q = new URLSearchParams({ period, unit, received, ...(validAmount ? { amount: String(amount) } : {}), ...(checkNo ? { check: checkNo } : {}), ...(effectivePlan ? { plan: effectivePlan } : {}), attach: attach ? "1" : "0" });
      const r = await fetch(`/api/tenant-statements/receipts?${q}`, { cache: "no-store" }).catch(() => null);
      const j = r ? await r.json().catch(() => null) : null;
      if (my !== seq.current) return;
      if (!j?.ok) { setError(j?.error ?? "Could not read that tenant."); return; }
      setError(null); setDetail(j);
      if (!edited && j.draft) { setSubject(j.draft.subject); setOpening(j.draft.opening); setClosing(j.draft.closing); }
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, unit, amountText, received, checkNo, effectivePlan, attach, reloadKey]);

  // What we last sent this tenant — read before sending them another.
  const [history, setHistory] = useState<CorrespondenceEntry[]>([]);
  const [viewingEntry, setViewingEntry] = useState<CorrespondenceEntry | null>(null);
  // The tenant's correspondence and the balance reminder, here since Monthly
  // Statements folded into this page.
  const [showAllMail, setShowAllMail] = useState(false);
  const [reminding, setReminding] = useState(false);
  const [mailNonce, setMailNonce] = useState(0);
  useEffect(() => {
    if (!unit) { setHistory([]); return; }
    let live = true;
    fetch(`/api/tenant-statements/correspondence?unit=${encodeURIComponent(unit)}`, { cache: "no-store" })
      .then((r) => r.json()).then((j) => { if (live) setHistory(j?.ok ? j.entries : []); }).catch(() => {});
    return () => { live = false; };
  }, [unit, receipts, mailNonce]);

  // A new reading of the payment resets the wording to the standard one.
  useEffect(() => { setEdited(false); }, [effectivePlan, unit, amountText, attach]);

  const pickTenant = (u: string) => {
    setUnit(u); setPlanId(null); setCustom({ on: false, idx: new Set(), credit: false }); setExcluded(new Set()); setAnswering(null); setDraftId(null); setEdited(false);
  };
  const resetWork = () => { pickTenant(""); setAmountText(""); setCheckNo(""); setReceived(todayISO()); };

  // The tenant dropdown: grouped by property in statement order, A–Z within.

  const plan = detail?.plan ?? null;
  // Each charge's place in THIS tenant's application sequence (1 = first to
  // take a payment) under the master order — by type, oldest first within it.
  const orderSeq = useMemo(() => new Map(byHierarchy(detail?.account.charges ?? []).map((c, i) => [c.idx, i + 1])), [detail]);
  const [chSort, setChSort] = useState<ChSort>({ key: "date", dir: 1 });
  const sortedCharges = useMemo(() => {
    const xs = [...(detail?.account.charges ?? [])];
    const ap = new Map((detail?.plan?.lines ?? []).map((l) => [l.idx, l]));
    const val = (c: (typeof xs)[number]): number | string => {
      const a = ap.get(c.idx);
      switch (chSort.key) {
        case "date": return c.idx; // the Laser Statement's printed order (oldest first)
        case "charge": return c.description.toLowerCase();
        case "order": return orderSeq.get(c.idx) ?? 999;
        case "open": return c.amount;
        case "pay": return a?.fromPayment ?? 0;
        case "credit": return a?.fromCredit ?? 0;
        case "left": return c.amount - (a?.fromPayment ?? 0) - (a?.fromCredit ?? 0);
      }
    };
    return xs.sort((p, q) => { const x = val(p), y = val(q); return (x < y ? -1 : x > y ? 1 : p.idx - q.idx) * chSort.dir; });
  }, [detail, chSort, orderSeq]);
  /** The tenant's own data dates once one is picked, else the month's. */
  const dataDates: DataDates | null = detail?.dates ?? monthDates;
  /** The newer of the laser statement and the Credit Balance report. */
  const freshness = useMemo(() => {
    const opts: { label: string; at: string; exact: boolean }[] = [];
    const laserAt = dataDates?.dataThrough ?? dataDates?.importedOn;
    if (laserAt) opts.push({ label: dataDates?.source === "aging" ? "Credit Balance Report" : "Laser Statement", at: laserAt, exact: !!dataDates?.dataThrough });
    const ag = detail ? detail.aging : monthAging;
    if (ag) opts.push({ label: "Credit Balance Report", at: ag.runAt ?? `${ag.asOf}T12:00:00`, exact: !!ag.runAt });
    if (!opts.length) return null;
    const best = opts.sort((x, y) => new Date(y.at).getTime() - new Date(x.at).getTime())[0];
    const dayOf = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(d);
    const days = Math.max(0, Math.round((Date.parse(dayOf(new Date())) - Date.parse(dayOf(new Date(best.at)))) / 86_400_000));
    return { ...best, days };
  }, [dataDates, detail, monthAging]);
  /** A payment is typed and read — show what it covers. */
  const applying = !!(detail && validAmount && plan);
  const appliedByIdx = useMemo(() => new Map((plan?.lines ?? []).map((l) => [l.idx, l])), [plan]);
  const to = (detail?.recipients ?? []).filter((e) => !excluded.has(e.toLowerCase()));

  /** Copy the email WITH its table — as HTML for Outlook, text as fallback. */
  async function copyEmail() {
    if (!detail || !plan) return;
    const { html, text } = renderReceiptEmail({ acct: detail.account, plan, asOfISO: detail.asOf }, opening, closing, detail.draft?.signature);
    try {
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([`${subject}\n\n${text}`], { type: "text/plain" }) })]);
      } else {
        await navigator.clipboard.writeText(`${subject}\n\n${text}`);
      }
      setCopied(true); setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard blocked */ }
  }

  async function save(action: "send" | "draft") {
    if (!detail || !plan || !validAmount || !period) return;
    setBusy(true); setError(null);
    const r = await fetch("/api/tenant-statements/receipts", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, id: draftId ?? undefined, period, unitRef: detail.tenant.unitRef, amount, receivedISO: received, checkNo, plan: plan.id, subject, opening, closing, exclude: [...excluded], attachStatement: attach }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    setBusy(false); setConfirming(false);
    if (!j?.ok) { setError(j?.error ?? "That did not save."); return; }
    resetWork(); await loadList(period);
  }

  async function act(id: string, action: "confirm" | "posted" | "unposted", extra: Record<string, unknown> = {}) {
    setBusy(true);
    const r = await fetch("/api/tenant-statements/receipts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, id, ...extra }) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    setBusy(false);
    if (!j?.ok) { setError(j?.error ?? "That did not save."); return; }
    await loadList(period);
  }
  async function remove(id: string) {
    if (!window.confirm("Delete this receipt record? Nothing has been posted from it.")) return;
    await fetch("/api/tenant-statements/receipts", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) }).catch(() => null);
    await loadList(period);
  }

  // "The tenant answered" — open the payment in the worker with that record's
  // tenant and amount, and save the chosen plan as the confirmed one.
  function answer(rec: Receipt, asDraft = false) {
    if (rec.period !== period) setPeriod(rec.period);
    pickTenant(rec.unitRef);
    if (asDraft) setDraftId(rec.id); else setAnswering(rec);
    setAmountText(String(rec.amount)); setReceived(rec.receivedISO); setCheckNo(rec.checkNo ?? "");
    setPlanId(rec.plan.id);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  const counts = useMemo(() => {
    const c: Record<Status, number> = { apply: 0, waiting: 0, draft: 0, posted: 0 };
    for (const r of receipts) c[r.status]++;
    return c;
  }, [receipts]);

  return (
    <main style={{ display: "grid", gap: 14, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <PageHeader title="Receivables"
        info={<>Every tenant&rsquo;s open charges and credits, from the Laser Statement. Pick a tenant to work a payment that doesn&rsquo;t match their statement: find what they meant, tell them how it will be applied, and apply it if they don&rsquo;t answer.</>}
        pickers={period ? (
          <HeaderSelect value={period} onChange={(v) => { setPeriod(v); resetWork(); loadList(v); }} ariaLabel="Statement month" displayLabel={`${periodLabel(period)} statement`}>
            {periods.map((p) => <option key={p} value={p}>{periodLabel(p)} statement</option>)}
          </HeaderSelect>
        ) : undefined}
        actions={<>
          <input ref={laserFileRef} type="file" data-import="Laser Statement" accept=".pdf,.xls,.xlsx" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; importLaser(f); }} />
          <button className="btn import" onClick={() => pickInto(laserFileRef.current, "laser-statement")}><Upload size={16} strokeWidth={1.75} aria-hidden style={{ flexShrink: 0 }} /> Import Laser Statement</button>
          <SharePullButton input={laserFileRef} spec={LASER_STATEMENT_PULL} />
          <InfoPopover><ImportInstructions variant="statements" /></InfoPopover>
          <input ref={creditFileRef} type="file" data-import="Credit Balance Report" accept=".pdf,.xls,.xlsx" multiple hidden onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; importCredits(f); }} />
          <button className="btn import" onClick={() => pickInto(creditFileRef.current, "credit-balance")}><Upload size={16} strokeWidth={1.75} aria-hidden style={{ flexShrink: 0 }} /> Import Credit Balance Report</button>
          <SharePullButton input={creditFileRef} spec={CREDIT_BALANCE_PULL} />
          <InfoPopover><ImportInstructions variant="credit-balance" /></InfoPopover>
          <DownloadMenu label="Open" items={[
            { label: "Statements & Tenant Portal", description: "Every tenant's statement, A/R aging, portal links, payment instructions", href: "/tenant-statements/statements" },
            { label: "Open Credits", description: "Itemized credits from the Credit Balance Report", href: "/tenant-statements/credits" },
          ]} />
        </>}
        meta={laserLast ? (() => {
          const head = changesHeadline(laserLast);
          return (
            <MetaLine at={laserLast.at} by={laserLast.by} label="Laser Statement imported">
              <span style={{ color: head.tone === "warning" ? "var(--c-b54708)" : "var(--c-067647)", fontWeight: 600 }}>· {head.title}</span>
              <button type="button" className="text-link" onClick={showLaserChanges}
                style={{ background: "none", border: 0, padding: 0, font: "inherit", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 2 }}>
                What changed in the last import <ChevronRight size={16} strokeWidth={1.75} aria-hidden />
              </button>
            </MetaLine>
          );
        })() : undefined} />

      <div className="pills" style={{ margin: 0 }}>
        <StatPill label="Ready to apply" value={counts.apply} accent={counts.apply ? "var(--c-15803d)" : undefined} onClick={counts.apply ? () => showStatus("apply") : undefined} hint="Show who was emailed and what" />
        <StatPill label="Waiting on tenant" value={counts.waiting} accent={counts.waiting ? "var(--c-b45309)" : undefined} onClick={counts.waiting ? () => showStatus("waiting") : undefined} hint="Show who was emailed and what" />
      </div>

      {error && <StatusBanner tone="danger" title="Something went wrong">{error}</StatusBanner>}

      {/* How current the page is: the NEWER of the laser statement and the
          Credit Balance Report (owner: "whichever was imported last should
          be the most recent data"). Tight on purpose — one line, one action. */}
      {freshness && (
        <StatusBanner tone="warning" icon="clock"
          title={<>Most recent data: the {freshness.label}, {freshness.exact ? "run" : "imported"} {etStamp(freshness.at, freshness.exact)} · {freshness.days === 0 ? "today" : `${freshness.days} day${freshness.days === 1 ? "" : "s"} old`}</>}>
          To get current, import a fresh Credit Balance Report. Every tenant with a credit: <a className="text-link" href="/tenant-statements/credits">Open Credits</a>.
        </StatusBanner>
      )}

      {/* ── 1. The payment ───────────────────────────────────────────── */}
      <section className="card" style={{ display: "grid", gap: 14 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
          <div style={{ fontSize: 17, fontWeight: 800 }}>{answering ? `The tenant answered — ${answering.tenantName}` : "Work a payment"}</div>
          {(unit || answering) && <button className="btn sm" onClick={resetWork}>Clear</button>}
        </div>
        {answering && (
          <StatusBanner compact tone="info" title="The tenant answered">
            Pick the application they asked for (or keep ours), add what they said, and confirm. Nothing is emailed.
          </StatusBanner>
        )}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 14, alignItems: "end" }}>
          <label style={{ display: "grid", gap: 4, flex: "1 1 320px", minWidth: 0 }}>
            <span style={SECTION}>Tenant</span>
            {unit && detail ? (
              <div style={{ display: "flex", alignItems: "center", gap: 8, minHeight: 36 }}>
                <span style={{ fontWeight: 700 }}>{detail.tenant.tenantName}</span>
                <code className="muted" style={{ fontSize: "var(--fs-12)" }}>{detail.tenant.unitRef}</code>
                {!answering && <button className="btn sm" onClick={() => pickTenant("")}>Change</button>}
              </div>
            ) : (
              <UnitSelect brand value="" onChange={(u) => { if (u) pickTenant(u); }}
                units={tenants.map((t) => ({ unitRef: t.unitRef, tenant: t.tenantName, group: `${t.propertyCode} · ${t.propertyName}`, meta: t.net < 0 ? `(${money(-t.net)})` : money(t.net) }))} />
            )}
          </label>
          <label style={{ display: "grid", gap: 4, flex: "0 0 160px" }}>
            <span style={SECTION}>Amount paid</span>
            <input inputMode="decimal" placeholder="$0.00" value={amountText} disabled={!!answering} onChange={(e) => { setAmountText(e.target.value); setPlanId(null); setCustom((c) => ({ ...c, on: false })); }} style={{ fontWeight: 700, fontSize: 15 }} />
          </label>
          <div style={{ display: "grid", gap: 4, flex: "0 0 auto" }}>
            <span style={SECTION}>Received</span>
            <Calendar value={received} onChange={setReceived} variant="card" maxISO={todayISO()} />
          </div>
          <label style={{ display: "grid", gap: 4, flex: "0 0 130px" }}>
            <span style={SECTION}>Check #</span>
            <input value={checkNo} onChange={(e) => setCheckNo(e.target.value)} placeholder="optional" />
          </label>
        </div>

        {detail && (
          <>
            <div className="pills" style={{ justifyContent: "flex-start", margin: 0 }}>
              <StatPill label="Open charges" value={money(detail.account.gross)} sub={`${detail.account.charges.length} charge${detail.account.charges.length === 1 ? "" : "s"}`} />
              <StatPill label="Open credit" value={detail.account.credit ? `(${money(detail.account.credit)})` : "—"} accent={detail.account.credit ? "var(--c-15803d)" : undefined} />
              <StatPill label="Net due" value={money(detail.account.net)} total />
              {validAmount && <StatPill label="They paid" value={money(amount)} sub={amount === detail.account.net ? "exactly the balance" : `${money(amount - detail.account.net)} vs balance`} accent={Math.abs(amount - detail.account.net) < 0.005 ? "var(--c-15803d)" : "var(--c-b45309)"} />}
            </div>
            {!detail.tenant.tiesOut && <div className="small" style={{ color: "var(--c-b45309)", fontWeight: 600 }}>This tenant&rsquo;s statement did not tie out on import — check the charges below against Skyline before sending.</div>}
          </>
        )}
      </section>

      {/* ── 2. What did they mean? ───────────────────────────────────── */}
      {detail && validAmount && (
        <section className="card" style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <div style={{ fontSize: 17, fontWeight: 800 }}>What they most likely meant</div>
            <label className="small" style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={custom.on} onChange={(e) => setCustom((c) => ({ ...c, on: e.target.checked }))} /> Pick the charges myself
            </label>
          </div>
          {!custom.on && (
            <div style={{ display: "grid", gap: 8 }}>
              {detail.explanations.map((e) => {
                const on = (plan?.id ?? null) === e.id;
                return (
                  <button key={e.id} type="button" onClick={() => setPlanId(e.id)} style={{
                    textAlign: "left", cursor: "pointer", borderRadius: 12, padding: "10px 14px", display: "grid", gap: 4,
                    border: `1.5px solid ${on ? "var(--c-0b4a7d)" : "var(--border)"}`, background: on ? "var(--tint-brand-bg, rgba(11,74,125,0.05))" : "var(--card)",
                  }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <span aria-hidden style={{ width: 14, height: 14, borderRadius: 999, border: `2px solid ${on ? "var(--c-0b4a7d)" : "var(--muted)"}`, background: on ? "radial-gradient(#0b4a7d 45%, transparent 50%)" : "transparent", flex: "none" }} />
                      <span style={{ fontWeight: 700, fontSize: "var(--fs-14)" }}>{e.title}</span>
                      {confidenceTone(e)}
                    </div>
                    <div className="small" style={{ color: "var(--text)", marginLeft: 22 }}>{e.why}</div>
                    <div className="muted small" style={{ marginLeft: 22 }}>
                      {e.lines.length} charge{e.lines.length === 1 ? "" : "s"}
                      {e.creditUsed > 0 && <> · uses {money(e.creditUsed)} of the credit</>}
                      {e.unapplied > 0.005 && <> · {money(e.unapplied)} held as a credit</>}
                      {" · "}balance after {e.balanceAfter < 0 ? `${money(-e.balanceAfter)} credit` : money(e.balanceAfter)}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
          {custom.on && detail.account.credit > 0 && (
            <label className="small" style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <input type="checkbox" checked={custom.credit} onChange={(e) => setCustom((c) => ({ ...c, credit: e.target.checked }))} /> Use their {money(detail.account.credit)} credit first
            </label>
          )}

        </section>
      )}

      {/* ── Open charges & credits — as soon as a tenant is picked; once a
          payment is typed, what it covers is highlighted line by line. ── */}
      {detail && (
        <section className="card" style={{ display: "grid", gap: 10 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <div style={{ fontSize: 17, fontWeight: 800 }}>Open charges &amp; credits</div>
            {!applying && <div className="muted small">Type what they paid to see how it applies.</div>}
          </div>
          <div className="small" style={{ display: "flex", gap: 8, alignItems: "baseline", flexWrap: "wrap" }}>
            <span style={SECTION}>Last contact</span>
            {history.length ? (
              <>
                <span><b>{new Date(history[0].sentAt).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric" })}</b>
                  {" "}({ago(history[0].sentAt)}) · {KIND_LABEL[history[0].kind]}{history[0].summary ? ` — ${history[0].summary}` : ""}</span>
                <button className="btn sm" onClick={() => setViewingEntry(history[0])}>View</button>
                {history.length > 1 && <button className="btn sm" onClick={() => setShowAllMail((v) => !v)}>{showAllMail ? "Hide" : "All"} {history.length} emails</button>}
              </>
            ) : <span className="muted">Nothing emailed to this suite from the portal yet.</span>}
            {detail.account.net > 0.005 && <button className="btn sm" style={{ marginLeft: "auto" }} onClick={() => setReminding(true)}>Send balance reminder…</button>}
          </div>
          {showAllMail && <CorrespondencePanel unitRef={detail.tenant.unitRef} period={period} tenantName={detail.tenant.tenantName} owed={0} nonce={mailNonce} onSent={() => setMailNonce((n) => n + 1)} />}
          {reminding && <ReminderModal unitRef={detail.tenant.unitRef} period={period} tenantName={detail.tenant.tenantName} onClose={() => setReminding(false)} onSent={() => { setReminding(false); setMailNonce((n) => n + 1); }} />}
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr>
                {custom.on && applying && <th style={thL} />}
                <SortTh k="date" sort={chSort} setSort={setChSort} left>Date</SortTh>
                <SortTh k="charge" sort={chSort} setSort={setChSort} left>Charge</SortTh>
                <SortTh k="order" sort={chSort} setSort={setChSort} left>
                  <HoverCard title="Master order of application" width={300} rows={[]} body={
                    <ol style={{ margin: 0, paddingLeft: 20, fontSize: "var(--fs-12-5)", lineHeight: 1.6, textTransform: "none", letterSpacing: 0, fontWeight: 500 }}>
                      {APPLICATION_ORDER.map((x) => <li key={x.key}>{x.label}{x.code ? <span className="muted"> · {x.code}</span> : null}</li>)}
                      <li style={{ listStyle: "none", marginLeft: -20, marginTop: 4 }} className="muted">Oldest first within each.</li>
                    </ol>
                  }>
                    <span style={{ cursor: "help", borderBottom: "1px dotted currentColor" }}>Order</span>
                  </HoverCard>
                </SortTh>
                <SortTh k="open" sort={chSort} setSort={setChSort}>Open</SortTh>
                {applying && <>
                  <SortTh k="pay" sort={chSort} setSort={setChSort}>From payment</SortTh>
                  <SortTh k="credit" sort={chSort} setSort={setChSort}>From credit</SortTh>
                  <SortTh k="left" sort={chSort} setSort={setChSort}>Still open</SortTh>
                </>}
              </tr></thead>
              <tbody>
                {sortedCharges.map((ch) => {
                  const a = appliedByIdx.get(ch.idx);
                  const left = ch.amount - (a?.fromPayment ?? 0) - (a?.fromCredit ?? 0);
                  return (
                    <tr key={ch.idx} style={{ borderTop: "1px solid var(--border)", background: a ? "var(--tint-green-bg, rgba(22,163,74,0.06))" : undefined }}>
                      {custom.on && applying && <td style={tdL}><input type="checkbox" checked={custom.idx.has(ch.idx)} onChange={(e) => setCustom((c) => { const s = new Set(c.idx); if (e.target.checked) s.add(ch.idx); else s.delete(ch.idx); return { ...c, idx: s }; })} /></td>}
                      <td style={tdL}>{dateLabel(ch.dateISO)}</td>
                      <td style={{ ...tdL, whiteSpace: "normal" }}>{ch.description}</td>
                      <td style={{ ...tdL, whiteSpace: "nowrap" }}>
                        {/* THIS tenant's sequence: the order its charges take a payment under the master order. */}
                        <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", minWidth: 22, height: 22, padding: "0 6px", borderRadius: 999, background: a ? "var(--c-15803d)" : "var(--tint-brand-bg, rgba(11,74,125,0.10))", color: a ? "#fff" : "var(--c-0b4a7d)", fontSize: "var(--fs-12)", fontWeight: 800, marginRight: 8 }}>{orderSeq.get(ch.idx)}</span>
                        <span className="muted small">{APPLICATION_LABEL[ch.appClass]}</span>
                      </td>
                      <td style={td}>{money(ch.amount)}</td>
                      {applying && <>
                      <td style={{ ...td, fontWeight: a?.fromPayment ? 700 : 400, color: a?.fromPayment ? "var(--c-15803d)" : "var(--muted)" }}>{a?.fromPayment ? money(a.fromPayment) : "—"}</td>
                      <td style={{ ...td, color: a?.fromCredit ? "var(--c-15803d)" : "var(--muted)" }}>{a?.fromCredit ? money(a.fromCredit) : "—"}</td>
                      <td style={{ ...td, color: left > 0.005 ? "var(--text)" : "var(--muted)" }}>{left > 0.005 ? money(left) : "—"}</td>
                      </>}
                    </tr>
                  );
                })}
                {detail.account.creditLines.map((cl, i) => (
                  <tr key={`c${i}`} style={{ borderTop: "1px solid var(--border)" }}>
                    {custom.on && applying && <td />}
                    <td style={tdL}>{dateLabel(cl.dateISO)}</td>
                    <td style={tdL}>{cl.description}</td>
                    <td style={tdL}><span className="muted small">Credit{cl.dateISO && detail.asOf ? ` · open ${Math.max(0, Math.round((Date.parse(`${detail.asOf}T12:00:00Z`) - Date.parse(`${cl.dateISO}T12:00:00Z`)) / 86_400_000))} days` : ""}</span></td>
                    <td style={{ ...td, color: "var(--c-15803d)" }}>({money(cl.amount)})</td>
                    {applying && plan && (() => {
                      // How much of this credit the plan applies, and what is LEFT on account.
                      const u = creditUsage(detail.account, plan.creditUsed)[i];
                      return <>
                        <td style={td} />
                        <td style={{ ...td, fontWeight: u.used ? 700 : 400, color: u.used ? "var(--c-15803d)" : "var(--muted)" }}>{u.used ? `${money(u.used)} applied` : "—"}</td>
                        <td style={{ ...td, fontWeight: u.left ? 700 : 400, color: u.left ? "var(--c-15803d)" : "var(--muted)" }}>{u.left ? `(${money(u.left)}) left` : "fully applied"}</td>
                      </>;
                    })()}
                  </tr>
                ))}
                <tr style={{ borderTop: "2px solid var(--border)" }}>
                  {custom.on && applying && <td />}
                  <td style={tdL} /><td style={{ ...tdL, fontWeight: 700 }}>{applying ? "Total" : "Balance due"}</td><td style={tdL} />
                  <td style={{ ...td, fontWeight: 800 }}>{money(detail.account.net)}</td>
                  {applying && plan && (() => {
                    const fromPay = plan.lines.reduce((a, l) => a + l.fromPayment, 0);
                    const fromCredit = plan.lines.reduce((a, l) => a + l.fromCredit, 0);
                    // Nets the credit left on account — negative = a credit the account keeps.
                    const stillOpen = detail.account.gross - fromPay - fromCredit - (detail.account.credit - plan.creditUsed);
                    return <>
                      <td style={{ ...td, fontWeight: 800, color: "var(--c-15803d)" }}>{money(fromPay)}</td>
                      <td style={{ ...td, fontWeight: 800, color: fromCredit ? "var(--c-15803d)" : "var(--muted)" }}>{fromCredit ? money(fromCredit) : "—"}</td>
                      <td style={{ ...td, fontWeight: 800, color: stillOpen < -0.005 ? "var(--c-15803d)" : undefined }}>{stillOpen > 0.005 ? money(stillOpen) : stillOpen < -0.005 ? `(${money(-stillOpen)}) credit` : "—"}</td>
                    </>;
                  })()}
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* The email step is visible from the moment a tenant is picked, so it
          is never a mystery where the draft is — it fills in once a payment is typed. */}
      {detail && !applying && !answering && (
        <section className="card" style={{ display: "grid", gap: 6 }}>
          <div style={{ fontSize: 17, fontWeight: 800 }}>Draft email to the tenant</div>
          <div className="muted small">Type the amount they paid above — the email drafts itself from how the payment applies, ready to edit and send.</div>
        </section>
      )}

      {/* ── 3. Tell the tenant ───────────────────────────────────────── */}
      {detail && validAmount && plan && !answering && (
        <section className="card" style={{ display: "grid", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
            <div style={{ fontSize: 17, fontWeight: 800 }}>Draft email to the tenant</div>
            <div className="muted small">They have until <b>{longDate(detail.respondBy)}</b> to answer; after that it applies as shown.</div>
          </div>
          <div style={{ display: "grid", gap: 6 }}>
            <span style={SECTION}>To</span>
            {detail.recipients.length ? detail.recipients.map((e) => (
              <label key={e} className="small" style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input type="checkbox" checked={!excluded.has(e.toLowerCase())} onChange={(ev) => setExcluded((s) => { const n = new Set(s); if (ev.target.checked) n.delete(e.toLowerCase()); else n.add(e.toLowerCase()); return n; })} />
                {e}
              </label>
            )) : <div className="small" style={{ color: "var(--c-b45309)", fontWeight: 600 }}>No email on file for this suite — add a contact on the <a href={`/units/${detail.tenant.unitRef}`}>unit page</a>, or save it as a draft.</div>}
          </div>
          <label className="small" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <input type="checkbox" checked={attach} onChange={(e) => setAttach(e.target.checked)} />
            Attach their {period ? periodLabel(period) : ""} statement (PDF)
            <a href={`/api/tenant-statements/receipts?period=${period}&unit=${encodeURIComponent(detail.tenant.unitRef)}&pdf=1`} target="_blank" rel="noreferrer">Preview</a>
          </label>
          <div style={{ border: "1px solid var(--border)", borderRadius: 12, overflow: "hidden" }}>
            <input value={subject} onChange={(e) => { setSubject(e.target.value); setEdited(true); }} aria-label="Subject"
              style={{ width: "100%", border: 0, borderBottom: "1px solid var(--border)", borderRadius: 0, padding: "10px 14px", fontWeight: 700, background: "transparent" }} />
            <textarea value={opening} onChange={(e) => { setOpening(e.target.value); setEdited(true); }} aria-label="Opening" rows={Math.max(5, opening.split("\n").length + 1)}
              style={{ width: "100%", border: 0, borderRadius: 0, padding: "12px 14px", fontFamily: "inherit", fontSize: "var(--fs-13-5)", lineHeight: 1.55, resize: "vertical", background: "transparent" }} />
            {/* The table is generated from the plan (the server re-renders it
                on send) — what the tenant reads, exactly; not editable. */}
            {detail.draft && (
              <div style={{ padding: "0 14px", background: "var(--c-ffffff)", color: "var(--c-111827)", overflowX: "auto" }} title="Generated from the charges above — not editable"
                dangerouslySetInnerHTML={{ __html: detail.draft.tableHtml }} />
            )}
            <textarea value={closing} onChange={(e) => { setClosing(e.target.value); setEdited(true); }} aria-label="Closing" rows={Math.max(8, closing.split("\n").length + 4)}
              style={{ width: "100%", border: 0, borderRadius: 0, padding: "12px 14px", fontFamily: "inherit", fontSize: "var(--fs-13-5)", lineHeight: 1.55, resize: "vertical", background: "transparent" }} />
            {/* The signature is added on send — shown as it goes, not editable. */}
            {detail.draft?.signature && (
              <div style={{ padding: "0 14px 12px", background: "var(--c-ffffff)", color: "var(--c-111827)" }}
                dangerouslySetInnerHTML={{ __html: signatureHtml(detail.draft.signature) }} />
            )}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div className="muted small">
              The standard wording, with this tenant&rsquo;s figures. Edit freely{edited && <> · <button className="btn sm" onClick={() => setEdited(false)}>Reset to standard wording</button></>}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn" onClick={() => copyEmail()}>{copied ? "Copied" : "Copy email"}</button>
              <button className="btn" disabled={busy} onClick={() => save("draft")}>Save draft</button>
              <button className="btn primary" disabled={busy || !to.length} onClick={() => setConfirming(true)} title={!to.length ? "No email on file for this suite" : undefined}>Send email…</button>
            </div>
          </div>
        </section>
      )}

      {answering && detail && plan && validAmount && (
        <AnswerCard rec={answering} plan={plan} busy={busy} onConfirm={async (note) => { await act(answering.id, "confirm", { plan: plan.id, note }); resetWork(); }} />
      )}

      {/* ── Receipts in progress ─────────────────────────────────────── */}
      <section ref={receiptsRef} className="card" style={{ padding: 0, scrollMarginTop: 16 }}>
        <div style={{ padding: "14px 18px 6px", display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}>
          <div style={{ fontSize: 17, fontWeight: 800 }}>Receipts</div>
          {statusFilter && <>
            <span className="muted small">Showing {STATUS_BAND[statusFilter]}</span>
            <button className="btn sm" onClick={() => setStatusFilter(null)}>Show all</button>
          </>}
        </div>
        {!receipts.length ? <div className="muted small" style={{ padding: "6px 18px 16px" }}>None yet — work a payment above.</div> : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr>
                <th style={thL}>Tenant</th><th style={thL}>Received</th><th style={th}>Paid</th><th style={thL}>Applied as</th><th style={thL}>Status</th><th style={thL} />
              </tr></thead>
              <tbody>
                {STATUS_ORDER.filter((s) => !statusFilter || s === statusFilter).map((s) => {
                  const rows = receipts.filter((r) => r.status === s);
                  if (!rows.length) return null;
                  return (
                    <Fragment key={s}>
                      <tr style={{ background: "var(--tint-brand-bg, rgba(11,74,125,0.07))" }}><td colSpan={6} style={{ ...tdL, fontWeight: 800 }}>{STATUS_BAND[s]} <span className="muted" style={{ fontWeight: 500, fontSize: "var(--fs-12)" }}>· {rows.length}</span></td></tr>
                      {rows.map((r) => {
                        const isOpen = openRow === r.id;
                        return (
                          <Fragment key={r.id}>
                            <tr style={{ borderTop: "1px solid var(--border)", cursor: "pointer" }} onClick={() => setOpenRow(isOpen ? null : r.id)}>
                              <td style={{ ...tdL, whiteSpace: "normal" }}><span className="muted" style={{ fontSize: "var(--fs-10)", marginRight: 6 }}>{isOpen ? <ChevronDown size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /> : <ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} />}</span><b>{r.tenantName}</b> <code className="muted" style={{ fontSize: "var(--fs-12)" }}>{r.unitRef}</code>
                                {r.email && <div className="muted small" style={{ marginTop: 2 }}>Emailed {new Date(r.email.sentAt).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}{r.email.sentBy ? ` by ${r.email.sentBy}` : ""} to {r.email.to.join(", ")}</div>}</td>
                              <td style={tdL}>{dateLabel(r.receivedISO)}{r.checkNo ? <span className="muted small"> · #{r.checkNo}</span> : null}</td>
                              <td style={{ ...td, fontWeight: 700 }}>{money(r.amount)}</td>
                              <td style={{ ...tdL, whiteSpace: "normal" }}>{r.plan.title}</td>
                              <td style={tdL}>
                                {STATUS_PILL[r.status]}
                                {r.status === "waiting" && r.respondByISO && <div className="muted small" style={{ marginTop: 2 }}>answer by {longDate(r.respondByISO)}</div>}
                                {r.status === "apply" && <div className="muted small" style={{ marginTop: 2 }}>{r.reply ? `tenant answered ${dateLabel(r.reply.at.slice(0, 10))}` : "no answer — applies as emailed"}</div>}
                              </td>
                              <td style={{ ...td, whiteSpace: "nowrap" }} onClick={(e) => e.stopPropagation()}>
                                {(r.emailIds?.length ?? 0) > 0 && <><button className="btn sm" onClick={() => setViewing(r.emailIds![r.emailIds!.length - 1])}>View email</button>{" "}</>}
                                {r.status === "waiting" && <button className="btn sm" onClick={() => answer(r)}>Tenant answered…</button>}
                                {r.status === "draft" && <button className="btn sm" onClick={() => answer(r, true)}>Open</button>}{" "}
                                {r.status === "apply" && <button className="btn sm primary" disabled={busy} onClick={() => act(r.id, "posted")}>Mark posted</button>}
                                {r.status === "posted" && <button className="btn sm" disabled={busy} onClick={() => act(r.id, "unposted")}>Undo</button>}
                                {r.status !== "posted" && <> <button className="btn sm" onClick={() => remove(r.id)} title="Delete"><X size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /></button></>}
                              </td>
                            </tr>
                            {isOpen && (
                              <tr><td colSpan={6} style={{ padding: "4px 18px 16px", background: "var(--tint-brand-faint, rgba(11,74,125,0.025))", maxWidth: 0 }}>
                                <div style={{ display: "grid", gap: 8 }}>
                                  <div style={SECTION}>Key in Skyline</div>
                                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                                    <thead><tr><th style={thL}>Charge date</th><th style={thL}>Charge</th><th style={th}>Payment</th><th style={th}>Credit</th></tr></thead>
                                    <tbody>{r.plan.lines.map((l, i) => (
                                      <tr key={i} style={{ borderTop: "1px solid var(--border)" }}>
                                        <td style={tdL}>{dateLabel(l.dateISO)}</td><td style={tdL}>{l.description}</td>
                                        <td style={td}>{l.fromPayment ? money(l.fromPayment) : "—"}</td><td style={td}>{l.fromCredit ? money(l.fromCredit) : "—"}</td>
                                      </tr>
                                    ))}
                                    {r.plan.unapplied > 0.005 && <tr style={{ borderTop: "1px solid var(--border)" }}><td style={tdL} /><td style={tdL}>Held as a credit on account</td><td style={td}>{money(r.plan.unapplied)}</td><td style={td} /></tr>}
                                    </tbody>
                                  </table>
                                  <div className="muted small">
                                    {(r.emailIds?.length ?? 0) > 0 && (
                                      <span style={{ marginRight: 8 }}>
                                        {r.emailIds!.map((eid, i) => <button key={eid} className="btn sm" style={{ marginRight: 6 }} onClick={() => setViewing(eid)}>{r.emailIds!.length > 1 ? `View sent email ${i + 1}` : "View sent email"}</button>)}
                                      </span>
                                    )}
                                    {r.email ? <>Emailed {new Date(r.email.sentAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}{r.email.sentBy ? ` by ${r.email.sentBy}` : ""}{r.email.from ? ` from ${r.email.from}` : ""} to {r.email.to.join(", ")}.</> : "Not emailed."}
                                    {r.reply && <> Tenant&rsquo;s answer recorded by {r.reply.by ?? "—"}{r.reply.note ? `: “${r.reply.note}”` : ""}.</>}
                                    {r.postedAt && <> Posted {dateLabel(r.postedAt.slice(0, 10))}{r.postedBy ? ` by ${r.postedBy}` : ""}.</>}
                                  </div>
                                </div>
                              </td></tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ── The sent-email archive — proof each tenant was asked ─────── */}
      <section className="card" style={{ padding: 0 }}>
        <div style={{ padding: "14px 18px 6px", display: "flex", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
          <div style={{ fontSize: 17, fontWeight: 800 }}>Sent Emails</div>
          <div className="muted small" style={{ flex: 1, minWidth: 220 }}>Every receipt email, kept exactly as it went — kept even if its receipt is deleted.</div>
          {sentEmails.length > 8 && <input type="search" placeholder="Search tenant, suite, recipient…" value={sentQuery} onChange={(e) => setSentQuery(e.target.value)} style={{ width: 240 }} />}
        </div>
        {!sentEmails.length ? <div className="muted small" style={{ padding: "6px 18px 16px" }}>None sent yet.</div> : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead><tr><th style={thL}>Sent</th><th style={thL}>Tenant</th><th style={th}>Payment</th><th style={thL}>To</th><th style={thL}>Answer by</th><th style={thL} /></tr></thead>
              <tbody>
                {sentEmails.filter((e) => {
                  const q = sentQuery.trim().toLowerCase();
                  return !q || [e.tenantName, e.unitRef, e.subject, ...e.to].some((x) => x.toLowerCase().includes(q));
                }).map((e) => (
                  <tr key={e.id} style={{ borderTop: "1px solid var(--border)", cursor: "pointer" }} onClick={() => setViewing(e.id)}>
                    <td style={tdL}>{new Date(e.sentAt).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" })}{e.sentBy ? <span className="muted small"> · {e.sentBy}</span> : null}</td>
                    <td style={{ ...tdL, whiteSpace: "normal" }}><b>{e.tenantName}</b> <code className="muted" style={{ fontSize: "var(--fs-12)" }}>{e.unitRef}</code></td>
                    <td style={{ ...td, fontWeight: 700 }}>{money(e.amount)}</td>
                    <td style={{ ...tdL, whiteSpace: "normal" }} className="small">{e.to.join(", ")}</td>
                    <td style={tdL}>{e.respondByISO ? longDate(e.respondByISO) : "—"}</td>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>
                      {e.testMode && <Pill tone={TONE_AMBER}>TEST</Pill>}{" "}
                      <button className="btn sm" onClick={(ev) => { ev.stopPropagation(); setViewing(e.id); }}>View</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {viewingEntry && <SentEmailModal src={srcOf(viewingEntry)} onClose={() => setViewingEntry(null)} />}
      {viewing && <SentEmailModal src={`/api/tenant-statements/receipts?email=${encodeURIComponent(viewing)}`} onClose={() => setViewing(null)} />}

      {confirming && detail && plan && (
        <ConfirmSend to={to} subject={subject} tenant={detail.tenant.tenantName} amount={amount} plan={plan} respondBy={detail.respondBy} busy={busy}
          onCancel={() => setConfirming(false)} onSend={() => save("send")} />
      )}
      {laserChanges}
    </main>
  );
}

function AnswerCard({ rec, plan, busy, onConfirm }: { rec: Receipt; plan: Explanation; busy: boolean; onConfirm: (note: string) => void }) {
  const [note, setNote] = useState("");
  return (
    <section className="card" style={{ display: "grid", gap: 10 }}>
      <div style={{ fontSize: 17, fontWeight: 800 }}>Record the tenant&rsquo;s answer</div>
      <div className="small">Apply {money(rec.amount)} as: <b>{plan.title}</b>{plan.id !== rec.plan.id ? <span className="muted"> (emailed: {rec.plan.title})</span> : null}</div>
      <textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What they said, e.g. “Apply it to the September CAM — we dispute the late fee.”" />
      <div><button className="btn primary" disabled={busy} onClick={() => onConfirm(note)}>Confirm — ready to apply</button></div>
    </section>
  );
}

function ConfirmSend({ to, subject, tenant, amount, plan, respondBy, busy, onCancel, onSend }: {
  to: string[]; subject: string; tenant: string; amount: number; plan: Explanation; respondBy: string; busy: boolean; onCancel: () => void; onSend: () => void;
}) {
  if (typeof document === "undefined") return null;
  return createPortal(
    <div role="dialog" aria-modal="true" onClick={onCancel} style={{ position: "fixed", inset: 0, background: "rgba(15,23,42,0.45)", display: "grid", placeItems: "center", zIndex: 1000, padding: 16 }}>
      <div className="card" onClick={(e) => e.stopPropagation()} style={{ width: "min(520px, 100%)", display: "grid", gap: 12 }}>
        <div style={{ fontSize: 18, fontWeight: 800 }}>Send to {tenant}?</div>
        <div className="pills" style={{ justifyContent: "flex-start", margin: 0 }}>
          <StatPill label="Payment" value={money(amount)} />
          <StatPill label="Applied as" value={plan.lines.length} sub={`charge${plan.lines.length === 1 ? "" : "s"}`} />
          <StatPill label="Answer by" value={longDate(respondBy)} />
        </div>
        <div className="small"><b>{plan.title}</b></div>
        <div style={{ display: "grid", gap: 4 }}>
          <span style={SECTION}>To</span>
          {to.map((e) => <div key={e} className="small">{e}</div>)}
        </div>
        <div className="small"><span style={SECTION}>Subject</span><div>{subject}</div></div>
        <div className="muted small">From Tami Tomlinson (ttomlinson@kormancommercial.com); replies come back to her, and she gets a blind copy for the record. If they don&rsquo;t answer by {longDate(respondBy)}, the receipt moves to Ready to apply.</div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button className="btn" onClick={onCancel} disabled={busy}>Cancel</button>
          <button className="btn primary" onClick={onSend} disabled={busy}>{busy ? "Sending…" : `Send to ${to.length} recipient${to.length === 1 ? "" : "s"}`}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

type ChSortKey = "date" | "charge" | "order" | "open" | "pay" | "credit" | "left";
type ChSort = Sort<ChSortKey>;
const MONEY_KEYS: ChSortKey[] = ["open", "pay", "credit", "left"];
function SortTh(props: { k: ChSortKey; sort: ChSort; setSort: (f: (s: ChSort) => ChSort) => void; left?: boolean; children: React.ReactNode }) {
  return <SharedSortTh {...props} firstDir={MONEY_KEYS.includes(props.k) ? -1 : 1} />;
}
