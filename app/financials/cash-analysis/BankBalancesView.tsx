"use client";
import { balanceSummary, changeOf as changeOfRows } from "@/lib/financials/bank-balances/summary";
import { StatusBanner } from "@/app/components/StatusBanner";
import { pickInto } from "@/app/components/pickFiles";
import { ChevronDown, ChevronRight, ChevronUp, Upload } from "lucide-react";

// Bank Balances — the bank-balance view (owner: "pivot from our more complex
// cash sheet … current balance and then another column for reserves to show
// net available cash"). Import the three banks' balance exports (Chase,
// Liberty, M&T PDFs); each line shows what its accounts hold, the reserve held
// back against it, and what is left. Security deposits are tenants' money and
// are held back in full. The GL cash-flow view is kept in page.tsx, hidden.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { StatPill, Pill, TONE_AMBER } from "@/app/components/Pill";
import { HoverCard } from "@/app/components/HoverCard";
import { useFileDrop } from "@/app/components/useFileDrop";
import { formatImportedAt, titleName, MetaLine } from "@/app/components/LastImported";
import { PageHeader } from "@/app/components/PageHeader";
import { InfoPopover } from "@/app/components/InfoPopover";
import { th, thL, td as tdBase, tdL as tdLBase } from "@/app/components/tableStyles";
import { DownloadMenu } from "@/app/components/DownloadMenu";
import { useImport } from "@/app/components/import/ImportProvider";
import { useUser } from "@/app/components/UserProvider";
import { CashForecastCard } from "./CashForecastCard";
import { BalanceTrendModal, type PortfolioPoint, type TrendMetric } from "./BalanceTrendModal";
import { ocrPdfs, pdfTextLayer } from "@/lib/ocr/pdfOcr";
import { unreadablePdfText } from "@/lib/financials/bank-balances/parse";

/** A PDF whose text layer reads as nothing (an "Adobe PDF" printout) — the
 *  server could not read it either, so it is OCR'd here first. A file that is
 *  not a PDF, or that pdf.js cannot open, goes to the server as it is. */
async function looksUnreadable(f: File): Promise<boolean> {
  try {
    const head = new TextDecoder("latin1").decode(await f.slice(0, 1024).arrayBuffer());
    if (!head.includes("%PDF")) return false;
    return unreadablePdfText(await pdfTextLayer(f));
  } catch {
    return false;
  }
}

type Account = { id: string; bank: string; last4: string; name: string; link: string | null; balance: number | null; available: number | null; asOf: string | null; prior: { balance: number; asOf: string } | null; rate?: { rate: number; asOf: string; source: string } | null };
const ratePct = (r: number) => `${(r * 100).toFixed(2)}%`;
type Row = {
  key: string; name: string; group: string; restricted: boolean; accounts: Account[];
  balance: number | null; reserves: number; reservesAuto: number; reservesOverridden: boolean; netAvailable: number | null;
  reservesCapex?: number; tenantCredits?: { total: number; asOf: string | null; tenants: { unitRef: string; tenantName: string; credit: number }[] } | null;
  change: number | null; priorBalance: number | null; priorAsOf: string | null;
  debt: number | null;
  debtService: number | null;
  loans: { lender: string; balance: number; ratePct: number; maturity: string; status: string; nextDate: string | null; nextOutlay: number | null }[];
  handsOff?: { accrued: boolean; anchor: { year: number; month: number; balance: number }; rate: number; monthlyFee: number };
};
type View = {
  ym: string; rows: Row[]; groups: string[]; canEdit: boolean; unplacedDebt: number; unplacedDebtService: number;
  tenantCredits?: { total: number; asOf: string | null };
  unmatched: { bank: string; last4: string; name: string; balance: number }[];
  byBank: { bank: string; asOf: string | null; importedAt: string | null; importedBy: string | null; accounts: number }[];
  /** The header tiles over time — one point per import date. */
  trend?: PortfolioPoint[];
};

const BANK_LABEL: Record<string, string> = { "JPM-Chase": "Chase", "Liberty Bank": "Liberty", "M&T": "M&T" };
const money0 = (n: number | null) => {
  if (n == null) return "—";
  const v = Math.round(n);
  const s = Math.abs(v).toLocaleString("en-US");
  return v < 0 ? `($${s})` : `$${s}`;
};
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** Month ends passed since an anchor month's first day — the charges taken. */
const monthsSince = (a: { year: number; month: number }) => { const d = new Date(); return Math.max(0, d.getFullYear() * 12 + d.getMonth() + 1 - (a.year * 12 + a.month)); };
const money2 = (n: number | null) => (n == null ? "—" : n.toLocaleString("en-US", { style: "currency", currency: "USD" }));
const dateLabel = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "—");
const sum = (rs: Row[], f: (r: Row) => number | null) => rs.reduce((s, r) => s + (f(r) ?? 0), 0);
const changeOf = (rs: Row[]) => changeOfRows(rs);
const shortDate = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—");

/** Week over week: green up, red down, an arrow so it reads in black and white too. */
function ChangeCell({ change, prior, priorAsOf, now, bold }: { change: number | null; prior: number | null; priorAsOf: string | null; now: number | null; bold?: boolean }) {
  if (change == null) return <span className="muted">—</span>;
  const rounded = Math.round(change);
  const color = rounded > 0 ? "var(--c-15803d)" : rounded < 0 ? "var(--c-b91c1c)" : "var(--muted)";
  const arrow = rounded > 0 ? "▲ " : rounded < 0 ? "▼ " : "";
  const pct = prior ? (change / Math.abs(prior)) * 100 : null;
  return (
    <HoverCard title="Week over week"
      rows={[
        { label: `Balance ${shortDate(priorAsOf)}`, value: money0(prior) },
        { label: "Balance now", value: money0(now) },
      ]}
      footer={{ label: pct != null ? `Change (${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%)` : "Change", value: money0(change), color }}>
      <span style={{ color, fontWeight: bold ? 700 : 600 }}>{arrow}{money0(Math.abs(change))}</span>
    </HoverCard>
  );
}
/** The rows that can be compared, and their figures. */
/** The reserve hover: the Big Projects part and the tenants' net credits,
 *  the largest five tenants named (owner: "on a hover show breakdown between
 *  credits and capex items"). The total leads, in the title (owner: "so it
 *  stands out vs the itemized components").
 */
function reserveRows(r: Row): { label: string; value: string; color?: string }[] {
  const capex = r.reservesCapex ?? r.reserves;
  const out: { label: string; value: string; color?: string }[] = [
    { label: r.reservesOverridden ? "Big Projects · typed over" : "Big Projects · next 3 months", value: money0(capex), color: r.reservesOverridden ? "var(--input-typed)" : undefined },
  ];
  const tc = r.tenantCredits;
  if (tc && tc.total > 0) {
    out.push({ label: `Tenant credits${tc.asOf ? ` · as of ${shortDate(tc.asOf)}` : ""}`, value: money0(tc.total) });
    for (const t of tc.tenants.slice(0, 5)) out.push({ label: `  ${t.tenantName}`, value: money0(t.credit), color: "var(--muted)" });
    if (tc.tenants.length > 5) out.push({ label: `  ${tc.tenants.length - 5} others`, value: money0(tc.tenants.slice(5).reduce((a, t) => a + t.credit, 0)), color: "var(--muted)" });
  }
  return out;
}


// The Rent Roll's table type (owner: "more like the rent roll … font size and
// styles"): 13px cells, the name at 600, account numbers as 12px <code> the way
// a unit ref reads, muted 12px secondary text, totals at 700 under a 2px rule.
const td: React.CSSProperties = { ...tdBase, fontSize: "var(--fs-13)" };
const tdL: React.CSSProperties = { ...tdLBase, fontSize: "var(--fs-13)" };
const band: React.CSSProperties = { background: "var(--tint-neutral-bg, rgba(15,23,42,0.04))", borderTop: "1px solid var(--border)", cursor: "pointer" };
const bandCell: React.CSSProperties = { ...td, fontWeight: 700 };
const netCol: React.CSSProperties = { ...td, fontWeight: 600, background: "var(--tint-brand-bg, rgba(11,74,125,0.06))" };
const reserveInput: React.CSSProperties = { width: 110, fontSize: "var(--fs-13)", textAlign: "right", fontVariantNumeric: "tabular-nums", backgroundColor: "var(--input-cell)" };

export default function BankBalancesView() {
  const [data, setData] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [trendOpen, setTrendOpen] = useState<TrendMetric | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { startImport } = useImport();
  const { user } = useUser();

  const load = useCallback(() => fetch("/api/financials/bank-balances", { cache: "no-store" })
    .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j?.error ?? "Could not load balances"); setData(j); })
    .catch((e) => setError(e.message)), []);
  useEffect(() => { load(); }, [load]);

  // The SHARED import modal (`useImport`) — the uploading animation and the
  // completion report every other import shows. One request for the batch:
  // the cash-position email decides on the whole import.
  async function importFiles(files: File[]) {
    if (!files.length) return;
    setBusy(true); setError(null); setNotice(null);
    type Result = { file: string; bank: string | null; accounts: number; total: number; error?: string; ocr?: boolean; totalCheck?: { ties: boolean; what: string } | null };
    try {
      await startImport({
        kind: "bank-balances",
        title: (n) => `Importing ${n} bank balance export${n === 1 ? "" : "s"}`,
        subtitle: "Chase · Liberty · M&T accounts pages · PDF",
        files,
        by: user?.label,
        uploadAll: async (all, { signal }) => {
          const fd = new FormData();
          // A PDF printed through "Adobe PDF" has no readable text: read it
          // here by OCR and send the TEXT (parsed server-side by the same
          // parse.ts). Anything that goes wrong sends the file as it is, and the
          // server says it couldn't be read.
          const needOcr: File[] = [];
          for (const f of all) {
            if (await looksUnreadable(f)) needOcr.push(f);
            else fd.append("files", f);
          }
          if (needOcr.length) {
            try {
              const texts = await ocrPdfs(needOcr);
              needOcr.forEach((f, i) => fd.append("ocr", JSON.stringify({ file: f.name, text: texts[i] })));
            } catch {
              for (const f of needOcr) fd.append("files", f);
            }
          }
          const res = await fetch("/api/financials/bank-balances", { method: "POST", body: fd, signal });
          const j = await res.json().catch(() => ({}));
          const results: Result[] = j.results ?? [];
          if (!results.length && !res.ok) throw new Error(j?.error ?? "Import failed");
          return {
            raw: j,
            files: all.map((f, i) => {
              const r = results.find((x) => x.file === f.name) ?? results[i];
              if (!r || r.error) return { status: "failed" as const, error: r?.error ?? j?.error ?? "Import failed" };
              return {
                status: "done" as const,
                entity: BANK_LABEL[r.bank ?? ""] ?? r.bank ?? f.name,
                detail: money0(r.total),
                count: r.accounts,
                countLabel: r.accounts === 1 ? "account" : "accounts",
                // Read off the page image: say so, and whether the accounts
                // add up to the total the bank printed.
                ...(r.ocr ? {
                  note: r.totalCheck?.ties ? `Read by OCR — ties to the bank's printed ${r.totalCheck.what}` : "Read by OCR — check the figures",
                  noteTone: r.totalCheck?.ties ? ("ok" as const) : ("warn" as const),
                } : {}),
              };
            }),
          };
        },
        report: (rows, raw) => {
          const j = (raw ?? {}) as { results?: Result[]; email?: { sent?: boolean; to?: string[]; reason?: string } };
          const ok = (j.results ?? []).filter((r) => !r.error);
          const stats = [
            { value: String(ok.length), label: ok.length === 1 ? "bank" : "banks" },
            { value: String(ok.reduce((t, r) => t + r.accounts, 0)), label: "accounts" },
            { value: money0(ok.reduce((t, r) => t + r.total, 0)), label: "imported" },
          ];
          // Whether the Monday cash position went out on this import — and if
          // not, why (it waits for every bank this week; once a week only).
          if (j.email?.sent) stats.push({ value: `Sent to ${j.email.to?.length ?? 0}`, label: "cash position email" });
          else if (j.email) stats.push({ value: "Not sent", label: `cash position email · ${j.email.reason ?? "not sent"}` });
          return { stats };
        },
      });
      await load();
    } finally {
      setBusy(false);
    }
  }
  // Any file: Chrome names "Save as PDF" after the page title, so Chase's export
  // arrives as "Accounts - chase.com" — Windows reads ".com" as the type. The
  // server checks the file IS a PDF by its content, not its name.
  const drop = useFileDrop(importFiles, { disabled: !data?.canEdit || busy });

  const saveReserve = (row: Row, raw: string) => {
    const t = raw.replace(/[$,\s]/g, "");
    const value = t === "" ? null : Number(t);
    if (value != null && !Number.isFinite(value)) return;
    if (value === (row.reservesOverridden ? row.reserves : null)) return;
    // The cell shows the WHOLE reserve; what is stored is the Big Projects part
    // (typed − the tenants' credits), so the credits keep moving with the reports.
    const credits = row.tenantCredits?.total ?? 0;
    const capex = value == null ? null : Math.max(0, Math.round(value - credits));
    fetch("/api/financials/cash-sheet", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ym: data?.ym, code: row.key, kind: "reserves", value: capex }),
    }).then((r) => { if (r.ok) { setDraft((d) => { const n = { ...d }; delete n[row.key]; return n; }); load(); } }).catch(() => {});
  };

  const rows = data?.rows ?? [];
  const groups = useMemo(() => (data?.groups ?? []).map((g) => ({ g, rows: rows.filter((r) => r.group === g) })).filter((x) => x.rows.length), [data]); // eslint-disable-line react-hooks/exhaustive-deps
  // The tiles' totals — the same function Alison's dashboard card reads.
  const { totalCash, deposits: restricted, reserves, net, handsOff, wow, debt, debtService, asOf } =
    balanceSummary({ rows, groups: data?.groups ?? [], byBank: data?.byBank ?? [], unplacedDebt: data?.unplacedDebt, unplacedDebtService: data?.unplacedDebtService, tenantCredits: data?.tenantCredits });
  const missing = rows.filter((r) => r.balance == null);
  const toggle = (set: Set<string>, k: string, f: (s: Set<string>) => void) => { const n = new Set(set); n.has(k) ? n.delete(k) : n.add(k); f(n); };

  return (
    <main style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <PageHeader title="Bank Balances"
        info={<>Each bank account&apos;s balance from the latest import, less reserves and tenants&apos; security deposits, is the cash available. To import, save each bank&apos;s accounts page as a PDF — Chase, Liberty and M&amp;T — and drop them on this header. Each import updates only that bank&apos;s accounts.</>}
        dropHandlers={drop.dropHandlers} dragging={drop.dragging}
        actions={<>
          {data?.canEdit && (
            <>
              <button className="btn import" disabled={busy} onClick={() => pickInto(fileRef.current, "bank-balances")} style={{ whiteSpace: "nowrap" }}>
                <Upload size={16} strokeWidth={1.75} aria-hidden style={{ flexShrink: 0 }} />{busy ? "Importing" : drop.dragging ? "Drop to import" : "Import Bank Balances"}
              </button>
              <input ref={fileRef} type="file" data-import="Bank Balances" multiple style={{ display: "none" }}
                onChange={(e) => { const f = Array.from(e.target.files ?? []); e.target.value = ""; importFiles(f); }} />
            </>
          )}
          {data && data.byBank.length > 0 && (
            <DownloadMenu label="Export" items={[
              { label: "PDF", description: "The cash position to send ownership", href: "/api/financials/bank-balances/export?format=pdf" },
              { label: "Excel (.xlsx)", description: "Live totals, plus every account behind them", href: "/api/financials/bank-balances/export?format=xlsx" },
            ]} />
          )}
        </>}
        meta={
          <MetaLine>
            {asOf && <span>Balances as of {dateLabel(asOf)}</span>}
            {(data?.byBank ?? []).map((b) => (
              <HoverCard key={b.bank} title={BANK_LABEL[b.bank] ?? b.bank}
                rows={[
                  { label: "Balances as of", value: dateLabel(b.asOf) },
                  { label: "Imported", value: b.importedAt ? formatImportedAt(b.importedAt) : "—" },
                  ...(b.importedBy ? [{ label: "By", value: titleName(b.importedBy) }] : []),
                ]}>
                <span>· {BANK_LABEL[b.bank] ?? b.bank} {shortDate(b.asOf)}</span>
              </HoverCard>
            ))}
          </MetaLine>
        }>
        {notice && <StatusBanner compact tone="success" style={{ marginTop: 8 }} title={notice} />}
        {error && <div style={{ marginTop: 8, color: "var(--c-b91c1c)", fontWeight: 600, fontSize: "var(--fs-14)" }}>{error}</div>}
      </PageHeader>

      {data && (
        <div className="pills">
          <StatPill label="Cash in bank" value={money0(totalCash)} onClick={() => setTrendOpen("cash")} hint="Cash in bank over time"
            sub={wow.change != null ? `${wow.change >= 0 ? "Up" : "Down"} ${money0(Math.abs(wow.change))} since ${shortDate(wow.priorAsOf)}` : undefined} />
          <StatPill label="Security deposits" value={money0(restricted)} sub="Tenants' money" onClick={() => setTrendOpen("deposits")} hint="Security deposits over time" />
          <StatPill label="Reserves" value={money0(reserves)}
            sub={[(data.tenantCredits?.total ?? 0) > 0 ? `Incl. ${money0(data.tenantCredits!.total)} tenant credits` : "Big Projects, next 3 months", handsOff ? `${money0(handsOff)} hands off` : ""].filter(Boolean).join(" · ")} />
          <StatPill label="Net available" value={money0(net)} total onClick={() => setTrendOpen("net")} hint="Net available over time" />
          <StatPill label="Debt service / mo" value={money0(debtService)} sub={`${money0(debt)} principal · not netted`} />
        </div>
      )}

      {data && trendOpen && (
        <BalanceTrendModal trend={data.trend ?? []} metric={trendOpen} onMetric={setTrendOpen}
          operatingReserves={reserves - handsOff} onClose={() => setTrendOpen(null)} />
      )}

      {data && missing.length > 0 && data.byBank.length > 0 && (
        <div className="small" style={{ color: "var(--c-b45309)", fontWeight: 600 }}>
          No balance imported yet for {missing.map((r) => r.name).join(", ")}.
        </div>
      )}

      {data && (
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>
              <th style={thL}>Property / Entity</th>
              <th style={th}>Current balance</th>
              <th style={th}>Wk / Wk Change</th>
              <th style={th}>Reserves</th>
              <th style={th}>Net available</th>
              <th style={th}>Debt Service / Mo</th>
            </tr></thead>
            <tbody>
              {groups.map(({ g, rows: gr }) => {
                const isOpen = !collapsed.has(g);
                const restrictedGroup = gr.every((r) => r.restricted);
                return (
                  <Fragment key={g}>
                    <tr style={band} onClick={() => toggle(collapsed, g, setCollapsed)}>
                      <td style={{ ...tdL, fontWeight: 700, fontSize: "var(--fs-12)", textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" }}>
                        <span style={{ display: "inline-block", width: 14 }}>{isOpen ? <ChevronDown size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /> : <ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} />}</span>{g}
                        <span style={{ fontWeight: 400, textTransform: "none", letterSpacing: 0, marginLeft: 8 }}>{gr.length} {gr.length === 1 ? "line" : "lines"}</span>
                      </td>
                      <td style={bandCell}>{money0(sum(gr, (r) => r.balance))}</td>
                      <td style={td}>{(() => { const g = changeOf(gr); return <ChangeCell change={g.change} prior={g.prior} now={g.now} priorAsOf={g.priorAsOf} bold />; })()}</td>
                      <td style={bandCell}>{money0(sum(gr, (r) => (r.balance == null ? 0 : r.reserves)))}</td>
                      <td style={bandCell}>{restrictedGroup ? "—" : money0(sum(gr, (r) => r.netAvailable))}</td>
                      <td style={{ ...bandCell, color: "var(--muted)" }}>{gr.some((r) => r.debtService != null) ? money0(sum(gr, (r) => r.debtService)) : "—"}</td>
                    </tr>
                    {isOpen && gr.map((r) => {
                      // One account: nothing to open — the line IS the account.
                      const multi = r.accounts.length > 1;
                      const expanded = multi && open.has(r.key);
                      return (
                        <Fragment key={r.key}>
                          <tr style={{ borderTop: "1px solid var(--border)", opacity: r.balance == null ? 0.55 : 1 }}>
                            <td style={{ ...tdL, fontWeight: 600, cursor: multi ? "pointer" : undefined }} onClick={multi ? () => toggle(open, r.key, setOpen) : undefined}>
                              <span style={{ display: "inline-block", width: 14, color: "var(--muted)" }}>{multi ? (expanded ? <ChevronDown size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /> : <ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} />) : ""}</span>{r.name}
                              <span style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 2, paddingLeft: 14, fontWeight: 400 }} onClick={(e) => e.stopPropagation()}>
                                {r.accounts.map((a) => (
                                  <a key={a.id} href={a.link ?? undefined} target="_blank" rel="noreferrer"
                                    style={{ fontSize: "var(--fs-12)", color: "var(--muted)", textDecoration: "none" }}>
                                    {BANK_LABEL[a.bank] ?? a.bank} <code style={{ fontSize: "var(--fs-12)" }}>{a.last4}</code>{a.rate ? <RateTag r={a.rate} /> : null}{a.link ? <span aria-hidden style={{ fontSize: "var(--fs-10)", opacity: 0.7 }}> ↗</span> : null}
                                  </a>
                                ))}
                              </span>
                            </td>
                            <td style={td}>
                              {r.handsOff?.accrued ? (
                                <HoverCard title={`${r.name} — accrued`} width={320}
                                  rows={[
                                    { label: `Statement · ${MONTHS[r.handsOff.anchor.month - 1]} ${r.handsOff.anchor.year}`, value: money2(r.handsOff.anchor.balance) },
                                    { label: `+ Interest ${(r.handsOff.rate * 100).toFixed(2)}%`, value: money2((r.balance ?? 0) - r.handsOff.anchor.balance + r.handsOff.monthlyFee * monthsSince(r.handsOff.anchor)), color: "var(--c-15803d)" },
                                    ...(r.handsOff.monthlyFee ? [{ label: "− Bank charges", value: money2(-r.handsOff.monthlyFee * monthsSince(r.handsOff.anchor)), color: "var(--c-b91c1c)" }] : []),
                                  ]}
                                  footer={{ label: "Estimated today", value: money2(r.balance) }}>
                                  <span style={{ fontStyle: "italic" }}>{money0(r.balance)}</span>
                                </HoverCard>
                              ) : money0(r.balance)}
                            </td>
                            <td style={td}><ChangeCell change={r.change} prior={r.priorBalance} now={r.balance} priorAsOf={r.priorAsOf} /></td>
                            <td style={td}>
                              {r.handsOff ? (
                                <HoverCard title="Hands off — held in full" rows={[{ label: r.name, value: money0(r.balance) }]} footer={{ label: "LIK money, not available to operations", value: "" }}>
                                  <span>{money0(r.balance)}</span>
                                </HoverCard>
                              ) : r.restricted ? (
                                <HoverCard title="Held in full" rows={[{ label: "Tenant security deposits", value: money0(r.balance) }]} footer={{ label: "Not available to operations", value: "" }}>
                                  <span>{money0(r.balance)}</span>
                                </HoverCard>
                              ) : data.canEdit ? (
                                <HoverCard title={`Reserve · ${money0(r.reserves)}`} rows={reserveRows(r)}
                                  footer={{ label: "Blank it to go back to the budget", value: "" }}>
                                  <input value={draft[r.key] ?? (r.reserves ? Math.round(r.reserves).toLocaleString("en-US") : "")} placeholder="—"
                                    onChange={(e) => setDraft((d) => ({ ...d, [r.key]: e.target.value }))}
                                    onBlur={(e) => saveReserve(r, e.target.value)}
                                    onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                                    style={{ ...reserveInput, fontWeight: r.reservesOverridden ? 700 : 400, color: r.reservesOverridden ? "var(--input-typed)" : undefined }} />
                                </HoverCard>
                              ) : r.tenantCredits ? (
                                <HoverCard title={`Reserve · ${money0(r.reserves)}`} rows={reserveRows(r)}><span>{money0(r.reserves)}</span></HoverCard>
                              ) : money0(r.reserves)}
                            </td>
                            <td style={netCol}>{r.restricted ? "—" : money0(r.netAvailable)}</td>
                            <td style={{ ...td, color: "var(--muted)" }}>
                              {r.debt == null ? "—" : (
                                <HoverCard title={`${r.name} — debt`} width={320}
                                  rows={[
                                    ...r.loans.map((l) => ({ label: `${l.lender} · ${l.ratePct}%`, value: l.nextOutlay != null ? `${money0(l.nextOutlay)} / mo` : "—" })),
                                    { label: "Principal outstanding", value: money0(r.loans.reduce((a, l) => a + (l.balance || 0), 0)), color: "var(--muted)" },
                                  ]}
                                  footer={{ label: "Monthly debt service", value: money0(r.debtService) }}>
                                  <span>{money0(r.debtService)}</span>
                                </HoverCard>
                              )}
                            </td>
                          </tr>
                          {expanded && r.accounts.map((a) => (
                            <tr key={a.id} style={{ background: "var(--tint-neutral-faint, rgba(15,23,42,0.02))" }}>
                              <td style={{ ...tdL, paddingLeft: 40, fontSize: "var(--fs-12)" }}>
                                {a.name}<span className="muted"> · {BANK_LABEL[a.bank] ?? a.bank} <code style={{ fontSize: "var(--fs-12)" }}>{a.last4}</code>{a.rate ? <> · {ratePct(a.rate.rate)}</> : null} · as of {dateLabel(a.asOf)}</span>
                              </td>
                              <td style={{ ...td, fontSize: "var(--fs-12)" }}>
                                {a.balance != null && a.available != null && Math.abs(a.available - a.balance) >= 0.01 ? (
                                  <HoverCard title={`${BANK_LABEL[a.bank] ?? a.bank} ${a.last4}`}
                                    rows={[{ label: "Balance", value: money2(a.balance) }, { label: "Available", value: money2(a.available) }]}
                                    footer={{ label: "Difference (holds / float)", value: money2(a.balance - a.available) }}>
                                    <span>{money2(a.balance)}</span>
                                  </HoverCard>
                                ) : money2(a.balance)}
                              </td>
                              <td style={{ ...td, fontSize: "var(--fs-12)" }}>
                                <ChangeCell change={a.balance != null && a.prior ? a.balance - a.prior.balance : null} prior={a.prior?.balance ?? null} now={a.balance} priorAsOf={a.prior?.asOf ?? null} />
                              </td>
                              <td style={td} /><td style={td} /><td style={td} />
                            </tr>
                          ))}
                        </Fragment>
                      );
                    })}
                  </Fragment>
                );
              })}
              <tr style={{ borderTop: "2px solid var(--border)", fontWeight: 700 }}>
                <td style={{ ...tdL, fontSize: "var(--fs-12)", color: "var(--muted)" }}>Total</td>
                <td style={{ ...td, fontWeight: 700 }}>{money0(totalCash)}</td>
                <td style={td}><ChangeCell change={wow.change} prior={wow.prior} now={wow.now} priorAsOf={wow.priorAsOf} bold /></td>
                <td style={{ ...td, fontWeight: 700 }}>{money0(reserves + restricted)}</td>
                <td style={{ ...netCol, fontWeight: 700 }}>{money0(net)}</td>
                <td style={{ ...td, fontWeight: 700, color: "var(--muted)" }}>{money0(debtService)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {data && data.byBank.length > 0 && <CashForecastCard />}

      {data && data.unmatched.length > 0 && (
        <div className="card">
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <Pill tone={TONE_AMBER}>NOT MAPPED</Pill>
            <span style={{ fontWeight: 700 }}>Imported accounts that match no property</span>
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 8 }}>
            <tbody>
              {data.unmatched.map((u) => (
                <tr key={`${u.bank}${u.last4}`}>
                  <td style={tdL}>{BANK_LABEL[u.bank] ?? u.bank} {u.last4}</td>
                  <td style={tdL}>{u.name}</td>
                  <td style={td}>{money2(u.balance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="muted small" style={{ marginTop: 6 }}>Not counted in the totals above until the account is added to the bank account list.</div>
        </div>
      )}
    </main>
  );
}

/** An account's interest rate beside its number, the source on hover. */
function RateTag({ r }: { r: { rate: number; asOf: string; source: string } }) {
  return (
    <HoverCard title="Interest rate" width={280}
      rows={[{ label: "Rate", value: `${ratePct(r.rate)} APR, compounded daily` }, { label: "As of", value: dateLabel(r.asOf) }, { label: "Source", value: r.source }]}>
      <span> · {ratePct(r.rate)}</span>
    </HoverCard>
  );
}
