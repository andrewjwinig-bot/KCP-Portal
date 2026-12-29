"use client";

// Management Fees on Interest — the Liberty Bank accounts' interest for the
// year, LIK's fee on it (lib/financials/mgmtFeeInterest). Randy's December
// task: import Liberty's Credit Interest report once December's statements
// are out, check the year is complete, export.

import { useCallback, useEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { PageHeader } from "@/app/components/PageHeader";
import { HeaderSelect } from "@/app/components/HeaderSelect";
import { DownloadMenu } from "@/app/components/DownloadMenu";
import { MetaLine } from "@/app/components/LastImported";
import { StatusBanner } from "@/app/components/StatusBanner";
import { StatPill } from "@/app/components/Pill";
import LoadingState from "@/app/components/LoadingState";
import { pickInto } from "@/app/components/pickFiles";
import { th, td, thL, tdL } from "@/app/components/tableStyles";

type Account = {
  last4: string; code: string; name: string; feePct: number | null; disposition: string;
  months: (number | null)[]; interest: number; uo: number; uoFromGl: number | null; uoTyped: boolean; hasUo: boolean;
  income: number; applicable: number | null; fee: number | null; missing: number[];
};
type View = {
  year: number;
  accounts: Account[];
  totals: { interest: number; uo: number; income: number; applicable: number; fee: number };
  missing: { last4: string; month: number }[];
  balances: Record<string, { balance: number; asOf: string } | null>;
  doc: { updatedAt?: string | null; updatedBy?: string | null; lastImport?: { at: string; by: string | null; files: string[]; credits: number } | null };
  glThrough: number;
  checkRequests?: { key: string; kind: "transfer" | "fee"; last4: string; cashAccount: number; entity: string; entityName: string; amount: number; id: string | null; number: string | null; status: "pending" | "sent" | "past" | "deleted" }[];
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const cents = (n: number | null | undefined) => n == null || Math.abs(n) < 0.005 ? "—"
  : n < 0 ? `(${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})`
  : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dollars = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function EditCell({ value, typed, onSave }: { value: number | null; typed?: boolean; onSave: (v: string) => void }) {
  const [text, setText] = useState(value == null ? "" : value.toFixed(2));
  useEffect(() => { setText(value == null ? "" : value.toFixed(2)); }, [value]);
  return (
    <input value={text} inputMode="decimal" aria-label="Amount"
      onChange={(e) => setText(e.target.value)}
      onBlur={() => { const before = value == null ? "" : value.toFixed(2); if (text.trim() !== before) onSave(text.trim().replace(/[$,]/g, "")); }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
      style={{ width: "100%", minWidth: 80, textAlign: "right", background: "var(--input-cell)", border: 0, borderRadius: 6, padding: "6px 8px",
        fontVariantNumeric: "tabular-nums", fontWeight: typed ? 700 : 400, color: typed ? "var(--input-typed)" : undefined }} />
  );
}

export default function MgmtFeeInterestPage() {
  const thisYear = new Date().getFullYear();
  const [year, setYear] = useState(thisYear);
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ tone: "success" | "danger"; title: string; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(() => {
    setError(null);
    fetch(`/api/financials/mgmt-fee-interest?year=${year}`, { cache: "no-store" }).then(async (r) => {
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? "Couldn't load the schedule");
      setView(b);
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [year]);
  useEffect(() => { setView(null); load(); }, [load]);

  const save = async (body: Record<string, unknown>) => {
    const r = await fetch("/api/financials/mgmt-fee-interest", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ year, ...body }) });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) { setResult({ tone: "danger", title: "Not saved", text: b.error ?? "Try again." }); return; }
    setView(b.view);
  };

  const importFiles = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true); setResult(null);
    const fd = new FormData();
    fd.set("year", String(year));
    files.forEach((f) => fd.append("files", f));
    try {
      const r = await fetch("/api/financials/mgmt-fee-interest", { method: "POST", body: fd });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) { setResult({ tone: "danger", title: "Nothing imported", text: b.error ?? "The file couldn't be read." }); return; }
      setView(b.view);
      setResult({ tone: "success", title: `${b.credits.length} interest credit${b.credits.length === 1 ? "" : "s"} imported`, text: `${b.applied} account-months filled from ${files.length === 1 ? files[0].name : `${files.length} files`}.` });
    } finally { setBusy(false); }
  };

  const years = [thisYear + 1, thisYear, thisYear - 1, thisYear - 2].filter((y) => y >= 2026);
  const accounts = view?.accounts ?? [];
  const nameOf = (l4: string) => accounts.find((a) => a.last4 === l4)?.name ?? l4;
  const missingByAcct = new Map<string, number[]>();
  for (const m of view?.missing ?? []) missingByAcct.set(m.last4, [...(missingByAcct.get(m.last4) ?? []), m.month]);

  return (
    <main style={{ maxWidth: "none", width: "100%" }}>
      <PageHeader title="Mgmt Fees on Interest"
        info={<>LIK&apos;s management fee on the year&apos;s interest income in the Liberty Bank accounts — 6% (4% on NI LLC&apos;s security deposits), on the interest plus each property&apos;s U&amp;O income (GL 9190-8501). LIK&apos;s own accounts carry no fee. Each December, after the December credit: Liberty online banking → <b>Export</b> — tick the seven accounts on this page, Transaction Type <b>Deposit</b>, Description <b>Credit Interest</b>, Custom Range 01/01 through today, Download As <b>CSV</b> — and import the one file here.</>}
        pickers={<HeaderSelect value={String(year)} onChange={(v) => setYear(Number(v))} displayLabel={String(year)} ariaLabel="Year">
          {years.map((y) => <option key={y} value={y}>{y}</option>)}
        </HeaderSelect>}
        actions={<>
          <input ref={fileRef} type="file" data-import="Credit Interest Report" accept=".pdf,.xls,.xlsx,.csv" multiple hidden
            onChange={(e) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; importFiles(f); }} />
          <button className="btn import" disabled={busy} onClick={() => pickInto(fileRef.current, "credit-interest")}>
            <Upload size={16} strokeWidth={1.75} aria-hidden style={{ flexShrink: 0 }} /> {busy ? "Importing…" : "Import Credit Interest Report"}
          </button>
          <DownloadMenu label="Export" items={[{ label: "Excel", description: "The schedule, live formulas", href: `/api/financials/mgmt-fee-interest?year=${year}&format=xlsx` }]} />
        </>}
        meta={view && <MetaLine at={view.doc.lastImport?.at ?? view.doc.updatedAt ?? null} by={view.doc.lastImport?.by ?? view.doc.updatedBy ?? null} label={view.doc.lastImport ? "Imported" : "Updated"} />}
      />

      {error && <StatusBanner tone="danger" title="Something went wrong">{error}</StatusBanner>}
      {result && <StatusBanner tone={result.tone} title={result.title}>{result.text}</StatusBanner>}
      {!view && !error && <LoadingState status="Loading the schedule" />}

      {view && <>
        {view.missing.length > 0 ? (
          <StatusBanner tone="warning" icon="clock" title={`${view.missing.length} month${view.missing.length === 1 ? "" : "s"} of interest still to import`}>
            {Array.from(missingByAcct).map(([l4, ms]) => `${nameOf(l4)}: ${ms.length === 12 ? "all year" : ms.map((m) => MON[m - 1]).join(", ")}`).join(" · ")}
          </StatusBanner>
        ) : (
          <>
            <StatusBanner tone="success" title={`${year} is complete — ${dollars(view.totals.fee)} due LIK`}>
              Every account has twelve months of interest. Payable to KORM1.
            </StatusBanner>
            {(view.checkRequests ?? []).length > 0 && (() => {
              const crs = view.checkRequests ?? [];
              const open = crs.filter((c) => c.status === "pending");
              return (
                <StatusBanner compact tone={open.length ? "warning" : "success"}
                  title={open.length ? `${open.length} of ${crs.length} check requests ready to review` : `All ${crs.length} check requests sent`}>
                  {crs.map((c) => (
                    <div key={c.key}>
                      {c.id ? <a className="text-link" href={`/check-requests?id=${c.id}`}>{c.number}</a> : <span>{c.entity}</span>}
                      {` · ${c.entity} ${c.last4} · ${c.kind === "fee" ? "Mgmt fee to KORM1" : "Transfer to operating"} · Cash Acc # ${c.cashAccount} · ${c.status === "deleted" ? "deleted" : dollars(c.amount)}${c.status === "sent" ? " · sent" : ""}`}
                    </div>
                  ))}
                  {open.length > 0 && <div>Each carries its DR / CR entry and a backup page; nothing goes to AvidXchange until you press Send.</div>}
                </StatusBanner>
              );
            })()}
          </>
        )}

        <div className="pills" style={{ marginTop: 16 }}>
          <StatPill label="Interest" value={dollars(view.totals.interest)} sub="All seven accounts" />
          <StatPill label="U&O income" value={dollars(view.totals.uo)} sub="GL 9190-8501" />
          <StatPill label="Fee base" value={dollars(view.totals.applicable)} sub="LIK's own accounts out" />
          <StatPill label="Due LIK" value={dollars(view.totals.fee)} sub="Payable to KORM1" total />
        </div>

        <div className="card" style={{ marginTop: 16, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={thL}>{year}</th>
                {accounts.map((a) => (
                  <th key={a.last4} style={{ ...th, verticalAlign: "bottom" }}>
                    <code>{a.code} {a.last4}</code>
                    <div style={{ fontWeight: 600, textTransform: "none", letterSpacing: 0, color: "var(--muted)", fontSize: "var(--fs-13)" }}>{a.name}</div>
                  </th>
                ))}
                <th style={th}>Total</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td style={{ ...tdL, color: "var(--muted)" }}>Balance now</td>
                {accounts.map((a) => <td key={a.last4} style={{ ...td, color: "var(--muted)" }}>{view.balances[a.last4] ? Math.round(view.balances[a.last4]!.balance).toLocaleString("en-US") : "—"}</td>)}
                <td style={td} />
              </tr>
              {MON.map((mon, m) => (
                <tr key={mon}>
                  <td style={tdL}>Interest {mon}</td>
                  {accounts.map((a) => (
                    <td key={a.last4} style={{ ...td, color: a.missing.includes(m + 1) ? "var(--c-b54708)" : undefined }}>
                      {a.missing.includes(m + 1) ? "Missing" : cents(a.months[m])}
                    </td>
                  ))}
                  <td style={td}>{cents(accounts.reduce((s, a) => s + (a.months[m] ?? 0), 0))}</td>
                </tr>
              ))}
              <tr style={{ fontWeight: 700 }}>
                <td style={{ ...tdL, borderTop: "2px solid var(--border)" }}>Total interest</td>
                {accounts.map((a) => <td key={a.last4} style={{ ...td, borderTop: "2px solid var(--border)" }}>{cents(a.interest)}</td>)}
                <td style={{ ...td, borderTop: "2px solid var(--border)" }}>{cents(view.totals.interest)}</td>
              </tr>
              <tr>
                <td style={tdL}>+ U&amp;O income</td>
                {accounts.map((a) => (
                  <td key={a.last4} style={{ ...td, padding: "4px 6px" }}>
                    {!a.hasUo ? <span style={{ paddingRight: 8 }}>—</span>
                      : <EditCell value={a.uo} typed={a.uoTyped} onSave={(v) => save({ last4: a.last4, uo: v === "" ? null : v })} />}
                  </td>
                ))}
                <td style={td}>{cents(view.totals.uo)}</td>
              </tr>
              <tr style={{ fontWeight: 700 }}>
                <td style={tdL}>Total interest income</td>
                {accounts.map((a) => <td key={a.last4} style={td}>{cents(a.income)}</td>)}
                <td style={td}>{cents(view.totals.income)}</td>
              </tr>
              <tr>
                <td style={{ ...tdL, color: "var(--muted)" }}>Interest goes to</td>
                {accounts.map((a) => <td key={a.last4} style={{ ...td, color: "var(--muted)", fontVariantNumeric: "normal" }}>{a.disposition}</td>)}
                <td style={td} />
              </tr>
              <tr>
                <td style={tdL}>Mgmt fee</td>
                {accounts.map((a) => <td key={a.last4} style={td}>{a.feePct == null ? <span className="muted">No fee</span> : `${(a.feePct * 100).toFixed(0)}%`}</td>)}
                <td style={td} />
              </tr>
              <tr style={{ fontWeight: 800 }}>
                <td style={{ ...tdL, borderTop: "2px solid var(--border)" }}>Due LIK</td>
                {accounts.map((a) => <td key={a.last4} style={{ ...td, borderTop: "2px solid var(--border)" }}>{a.fee == null ? "—" : cents(a.fee)}</td>)}
                <td style={{ ...td, borderTop: "2px solid var(--border)" }}>{dollars(view.totals.fee)}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p className="muted" style={{ fontSize: "var(--fs-13)", marginTop: 10 }}>
          Interest by the month Liberty credited it (the 3rd–5th), from the import. U&amp;O income applies only to the Philadelphia U&amp;O properties (7010, 7300, 4500) and reads the GL{view.glThrough ? ` (posted through ${MON[view.glThrough - 1]})` : ""}; a figure typed over it shows in bold blue.
        </p>
      </>}
    </main>
  );
}
