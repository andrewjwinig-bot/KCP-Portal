"use client";
// LIK'S INSURANCE, BILLED BACK ONCE (owner, 12/21/26: "bill it once and recoup
// it all at once … less headache and coding and room for mistakes"), on the
// ALLOCATED INVOICER (owner: "might be weird for the payroll budget to be the
// source of insurance invoice allocations"). The policies on Howden's invoice,
// split by the payroll budget's allocation weighted by pay (`billBackSplit`,
// on the server), one invoice per property to AvidXchange. Workers comp's
// amount IS the payroll budget's premium — typed here, it saves there.

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { FileText, Send } from "lucide-react";
import { StatusBanner } from "@/app/components/StatusBanner";
import { StatPill } from "@/app/components/Pill";
import { th, thL, td, tdL } from "@/app/components/tableStyles";
import { policyYearLabel, type BillBackSplit, type InsuranceBill } from "@/lib/financials/budgets/insuranceBillBack";

const money = (n: number) => "$" + (Number(n) || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money0 = (n: number) => "$" + Math.round(Number(n) || 0).toLocaleString("en-US");
const num2 = (n: number) => (Math.abs(n) < 0.005 ? "–" : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });
const secLabel: React.CSSProperties = { fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" };
const totalRow: React.CSSProperties = { fontWeight: 800, borderTop: "2px solid var(--border)" };

type Sent = { at: string; by: string | null; invoiceCount: number; billed: number; allDelivered: boolean };
type ServerSplit = Omit<BillBackSplit, "properties"> & { properties: (BillBackSplit["properties"][number] & { name: string; invoiceNumber: string })[] };

function AmountCell({ value, onSave, locked }: { value: number; onSave: (v: number) => void; locked: boolean }) {
  const [open, setOpen] = useState(false);
  const [v, setV] = useState("");
  if (locked) return <td style={td}>{num2(value)}</td>;
  return (
    <td style={{ ...td, background: "var(--input-cell)", cursor: "text", minWidth: 110 }} onClick={() => { if (!open) { setV(value ? String(value) : ""); setOpen(true); } }}>
      {open ? (
        <input autoFocus value={v} inputMode="decimal" style={{ width: "100%", textAlign: "right" }}
          onFocus={(e) => e.currentTarget.select()} onChange={(e) => setV(e.target.value)}
          onBlur={() => { setOpen(false); const n = Number(v.replace(/[\s$,]/g, "")); if (Number.isFinite(n) && n >= 0) onSave(Math.round(n * 100) / 100); }}
          onKeyDown={(e) => { if (e.key === "Enter" || e.key === "Tab") (e.currentTarget as HTMLInputElement).blur(); if (e.key === "Escape") setOpen(false); }} />
      ) : num2(value)}
    </td>
  );
}

export function InsuranceBillBackCard({ year: yearProp }: { year?: number }) {
  const [data, setData] = useState<{ year: number; bill: InsuranceBill; split: ServerSplit } | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);
  const [confirm, setConfirm] = useState<ServerSplit | null>(null);
  const [busy, setBusy] = useState<"preview" | "send" | null>(null);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  // Everything is read off the SERVER's split — the payroll allocation never
  // reaches this page, only what each property is billed.
  const load = () => fetch(`/api/financials/budgets/payroll/insurance${yearProp ? `?year=${yearProp}` : ""}`, { cache: "no-store" })
    .then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (r.status === 403) return { forbidden: true };
      if (!r.ok) throw new Error(j?.error ?? "Couldn't load the insurance bill.");
      return j;
    });
  const refresh = () => load().then((j) => {
    if (j.forbidden || !j.bill) { setMissing(true); return; }
    setData({ year: j.year, bill: j.bill, split: j.split }); setSent(j.sent ?? null);
  }).catch((e) => setError(e.message));
  useEffect(() => {
    setData(null); setMissing(false); setError(null);
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [yearProp]);

  if (missing) return null;
  if (error) return <StatusBanner tone="danger" title="Couldn't load the insurance bill" compact>{error}</StatusBanner>;
  if (!data) return null;
  const { year, bill: live, split } = data;
  const locked = !!sent;

  // Workers comp's amount IS the payroll budget's premium — saved there, it
  // fills the Work Comp column by pay.
  const savePolicy = (id: string, amount: number) => {
    const next = { ...live, policies: live.policies.map((x) => (x.id === id ? { ...x, amount } : x)) };
    setData({ ...data, bill: next });
    fetch("/api/financials/budgets/payroll/insurance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "save", year, bill: next }) })
      .then(async (r) => { if (!r.ok) { const j = await r.json().catch(() => ({})); setError(j?.error ?? "Couldn't save."); } else refresh(); });
  };

  // The confirm reads the SERVER's split — the figures read are the figures sent.
  const openConfirm = async () => {
    setBusy("preview"); setResult(null);
    try { const j = await load(); setConfirm(j.split as ServerSplit); } catch (e: any) { setResult({ ok: false, text: e.message }); }
    setBusy(null);
  };
  const send = async () => {
    setBusy("send");
    const r = await fetch("/api/financials/budgets/payroll/insurance", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "send", year }) }).catch(() => null);
    const j = await r?.json().catch(() => ({}));
    setBusy(null); setConfirm(null);
    if (!r?.ok) { setResult({ ok: false, text: j?.error ?? "Couldn't send." }); return; }
    const res = j.result;
    setResult(res.allDelivered
      ? { ok: true, text: `${j.invoiceCount} invoices, ${money(j.billed)}, sent to AvidXchange.` }
      : { ok: false, text: `${res.avidSent + res.alreadySent} of ${j.invoiceCount} reached AvidXchange — send again to finish.` });
    refresh();
  };

  const wcOf = (lines: { policyId: string; amount: number }[]) => lines.filter((l) => live.policies.find((p) => p.id === l.policyId)?.kind === "workComp").reduce((a, l) => a + l.amount, 0);
  const wcTotal = live.policies.filter((p) => p.kind === "workComp").reduce((a, p) => a + p.amount, 0);

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ fontSize: 16, fontWeight: 800 }}>Insurance Bill-Back <span className="muted" style={{ fontWeight: 400, fontSize: "var(--fs-14)" }}>· {live.vendor} #{live.invoiceNo} · policy year {policyYearLabel(live)}</span></div>
      {sent && sent.allDelivered && (
        <StatusBanner tone="success" title="Sent to AvidXchange" compact>
          {day(sent.at)}{sent.by ? ` by ${sent.by}` : ""} · {sent.invoiceCount} invoices · {money(sent.billed)}
        </StatusBanner>
      )}
      {sent && !sent.allDelivered && (
        <StatusBanner tone="warning" title="Not every invoice reached AvidXchange" compact
          actions={<button type="button" className="btn sm" onClick={openConfirm} disabled={!!busy}><Send size={16} strokeWidth={1.75} aria-hidden /> Send again</button>}>
          Tried {day(sent.at)} — sending again goes only to the ones that didn't go.
        </StatusBanner>
      )}
      {result && <StatusBanner tone={result.ok ? "success" : "danger"} title={result.ok ? "Sent" : "Not sent"} compact>{result.text}</StatusBanner>}

      <div className="pills">
        <StatPill label="Invoice total" value={money0(split.total)} />
        <StatPill label="Billed to properties" value={money0(split.billed)} sub={`${split.properties.length} invoices`} total />
        {split.retainedTotal >= 0.01 && <StatPill label="Not invoiced" value={money0(split.retainedTotal)} sub="No property to bill" />}
      </div>

      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr>
            <th style={thL}>Policy</th><th style={thL}>Carrier · Policy #</th><th style={thL}>Account</th><th style={th}>Amount</th>
          </tr></thead>
          <tbody>
            {live.policies.map((p) => (
              <tr key={p.id} className="task-row">
                <td style={{ ...tdL, fontWeight: 600 }}>{p.line}{p.kind === "workComp" && <div className="muted" style={{ fontSize: "var(--fs-12)", fontWeight: 400 }}>Fills the payroll budget&rsquo;s Work Comp column by pay</div>}</td>
                <td style={{ ...tdL, color: "var(--muted)" }}>{p.carrier} · <code>{p.policyNo}</code></td>
                <td style={tdL}>{p.kind === "workComp" ? <span className="muted">Follows the salary</span> : <code>6510-8501</code>}</td>
                <AmountCell value={p.amount} locked={locked} onSave={(v) => savePolicy(p.id, v)} />
              </tr>
            ))}
            <tr style={totalRow}><td style={tdL} colSpan={3}>Total</td><td style={td}>{money(split.total)}</td></tr>
          </tbody>
        </table>
      </div>

      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr>
            <th style={thL}>Property</th><th style={th}>Workers&rsquo; comp</th><th style={th}>Corporate policies</th><th style={th}>Total</th><th style={th}>Share</th><th style={thL}>Invoice</th>
          </tr></thead>
          <tbody>
            {split.properties.map((p) => {
              const wc = wcOf(p.lines);
              return (
                <tr key={p.code} className="task-row">
                  <td style={tdL}><code>{p.code}</code> {p.name}</td>
                  <td style={td}>{num2(wc)}</td>
                  <td style={td}>{num2(p.total - wc)}</td>
                  <td style={{ ...td, fontWeight: 700 }}>{num2(p.total)}</td>
                  <td style={{ ...td, color: "var(--muted)" }}>{(p.share * 100).toFixed(2)}%</td>
                  <td style={tdL}>
                    <a className="text-link" href={`/api/financials/budgets/payroll/insurance?year=${year}&pdf=${encodeURIComponent(p.code)}`} target="_blank" rel="noreferrer">
                      <FileText size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px" }} /> PDF
                    </a>
                  </td>
                </tr>
              );
            })}
            {split.retained.map((r) => (
              <tr key={r.label} className="task-row" style={{ color: "var(--muted)" }}>
                <td style={tdL}>{r.label} · not invoiced</td><td style={td} colSpan={2} /><td style={td}>{num2(r.amount)}</td><td style={td} colSpan={2} />
              </tr>
            ))}
            <tr style={totalRow}>
              <td style={tdL}>Total</td>
              <td style={td}>{num2(split.properties.reduce((a, p) => a + wcOf(p.lines), 0))}</td>
              <td style={td}>{num2(split.billed - split.properties.reduce((a, p) => a + wcOf(p.lines), 0))}</td>
              <td style={td}>{money(split.total)}</td><td style={td} colSpan={2} />
            </tr>
          </tbody>
        </table>
        <div className="muted" style={{ padding: "10px 14px", fontSize: "var(--fs-13)" }}>
          Each policy is split by the {year} payroll allocation, weighted by pay. Workers&rsquo; comp ({money(wcTotal)}) lands where the salaries it insures do — maintenance on 6030-8502, LIK Management on 8000-9900; the corporate policies on 6510-8501 Insurance (non-recoverable), the "Allocated LIK Policies" row in each property's budget. Invoices are payable to LIKM4.
        </div>
      </div>

      {!locked && (
        <div style={{ display: "flex", justifyContent: "flex-end" }}>
          <button type="button" className="btn primary" onClick={openConfirm} disabled={!!busy || !split.properties.length}>
            <Send size={16} strokeWidth={1.75} aria-hidden /> Send {split.properties.length} invoices ({money0(split.billed)}) to AvidXchange
          </button>
        </div>
      )}

      {confirm && typeof document !== "undefined" && createPortal(
        <div onClick={() => !busy && setConfirm(null)} style={{ position: "fixed", inset: 0, zIndex: 120, background: "var(--scrim)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "60px 16px", overflowY: "auto" }}>
          <div onClick={(ev) => ev.stopPropagation()} role="dialog" aria-label="Send insurance invoices"
            style={{ background: "var(--card)", borderRadius: 12, width: "100%", maxWidth: 680, boxShadow: "0 20px 60px rgba(0,0,0,0.35)" }}>
            <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)" }}>
              <div style={secLabel}>Insurance bill-back · {policyYearLabel(live)}</div>
              <div style={{ fontSize: 17, fontWeight: 800, marginTop: 2 }}>Send {confirm.properties.length} invoices to AvidXchange</div>
              <div className="muted" style={{ fontSize: "var(--fs-13)", marginTop: 2 }}>One email per invoice to kormancommercial@avidbill.com, vendor LIKM4. Marie gets one summary, Drew copied.</div>
            </div>
            <div style={{ padding: "12px 18px" }}>
              <div className="pills" style={{ marginBottom: 10 }}>
                <StatPill label="Total" value={money0(confirm.billed)} total />
                <StatPill label="Invoices" value={String(confirm.properties.length)} />
                {confirm.retainedTotal >= 0.01 && <StatPill label="Not invoiced" value={money0(confirm.retainedTotal)} />}
              </div>
              <div style={{ maxHeight: 320, overflowY: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr><th style={thL}>Invoice #</th><th style={thL}>Property</th><th style={th}>Amount</th></tr></thead>
                  <tbody>
                    {confirm.properties.map((p) => (
                      <tr key={p.code} className="task-row"><td style={tdL}><code>{p.invoiceNumber}</code></td><td style={tdL}>{p.code} · {p.name}</td><td style={td}>{num2(p.total)}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div style={{ padding: "12px 18px", borderTop: "1px solid var(--border)", display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button type="button" className="btn" onClick={() => setConfirm(null)} disabled={!!busy}>Cancel</button>
              <button type="button" className="btn primary" onClick={send} disabled={!!busy}>
                <Send size={16} strokeWidth={1.75} aria-hidden /> {busy === "send" ? "Sending…" : `Send ${confirm.properties.length} invoices (${money0(confirm.billed)}) to AvidXchange`}
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
