"use client";

// The 2000 charges behind an allocated send, in its detail window (owner,
// 12/3/26: "when I click on the detail I need to see the list of charges as
// well … what the allocation data is actually on"). Prior-period entries —
// posted to a month already billed — lead, each saying so.

import { Fragment as FragmentRows, useEffect, useState } from "react";
import { TriangleAlert, ChevronRight, ChevronDown, ArrowRight } from "lucide-react";
import { th, thL, td, tdL } from "@/app/components/tableStyles";
import LoadingState from "@/app/components/LoadingState";
import { HoverCard } from "@/app/components/HoverCard";
import { priorWhy, type TxRow } from "@/lib/allocated-invoicer/transactions";

type Row = {
  status: "this-month" | "prior-new" | "prior-removed" | "prior-account";
  note: string; month: string; date: string; accountCode: string; accountName: string;
  jrn: string; ref: string; description: string; amount: number; cameFrom?: string; cameFromKind?: "reclass" | "against"; duplicate?: string;
};

const money = (n: number) => (n < 0 ? `(${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const shortDate = (d: string) => { const m = d.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[2]}/${m[3]}/${m[1].slice(2)}`; return d; };

export function ChargesAllocated({ period }: { period: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const toggle = (k: string) => setOpenGroups((g) => { const n = new Set(g); if (n.has(k)) n.delete(k); else n.add(k); return n; });
  useEffect(() => {
    let live = true;
    setRows(null); setError(null);
    fetch(`/api/allocation/pending-send?period=${encodeURIComponent(period)}&transactions=1&format=json`, { cache: "no-store" })
      .then(async (r) => { const j = await r.json().catch(() => ({})); if (!live) return; if (r.ok) setRows(j.rows ?? []); else setError(j.error || `Couldn't load the charges (${r.status}).`); })
      .catch(() => { if (live) setError("Couldn't load the charges."); });
    return () => { live = false; };
  }, [period]);

  if (error) return <div className="small muted" style={{ padding: "8px 18px 16px" }}>{error}</div>;
  if (!rows) return <div style={{ padding: "8px 18px" }}><LoadingState status="Reading the charges…" /></div>;
  if (!rows.length) return <div className="small muted" style={{ padding: "8px 18px 16px" }}>No 2000 charges on file for this send.</div>;

  const prior = rows.filter((r) => r.status !== "this-month");
  const current = rows.filter((r) => r.status === "this-month");
  const sum = (l: Row[]) => l.reduce((s, r) => s + r.amount, 0);
  // Grouped by ACCOUNT NAME (owner: "sort the list by Account Names and group
  // the like charges"), a subtotal per group, the entries behind a click.
  const section = (title: string, list: Row[], flagged: boolean) => {
    if (!list.length) return null;
    const groups = new Map<string, Row[]>();
    for (const r of list) {
      const k = r.accountName || r.accountCode;
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    const sorted = [...groups].sort((a, b) => a[0].localeCompare(b[0]));
    return (
      <>
        <tr><td colSpan={4} style={{ ...tdL, fontWeight: 800, background: "var(--canvas, #F4F6F9)" }}>
          {flagged && <TriangleAlert size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", marginRight: 6, color: "var(--c-b54708)" }} />}
          {title} · {list.length} {list.length === 1 ? "entry" : "entries"} · ${money(sum(list))}
        </td></tr>
        {sorted.map(([name, items]) => {
          const gk = `${title}|${name}`;
          const isOpen = openGroups.has(gk);
          const codes = [...new Set(items.map((r) => r.accountCode))].sort();
          const Chev = isOpen ? ChevronDown : ChevronRight;
          return (
            <FragmentRows key={gk}>
              <tr onClick={() => toggle(gk)} style={{ cursor: "pointer" }}>
                <td style={{ ...tdL, fontWeight: 700 }} colSpan={3}>
                  <Chev size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", marginRight: 4 }} />
                  {name}
                  <span style={{ fontWeight: 400, marginLeft: 8 }}>{codes.map((c) => <code key={c} style={{ marginRight: 4 }}>{c}</code>)}</span>
                  <span className="muted" style={{ fontWeight: 400, marginLeft: 6 }}>· {items.length} {items.length === 1 ? "entry" : "entries"}</span>
                </td>
                <td style={{ ...td, fontWeight: 700, whiteSpace: "nowrap" }}>{money(sum(items))}</td>
              </tr>
              {isOpen && [...items].sort((a, b) => a.date.localeCompare(b.date)).map((r, i) => (
                <tr key={`${gk}-${i}`}>
                  <td style={{ ...tdL, whiteSpace: "nowrap", paddingLeft: 30 }}>{shortDate(r.date)}</td>
                  <td style={{ ...tdL, whiteSpace: "nowrap" }}>
                    {r.cameFrom && r.cameFromKind !== "against"
                      ? <HoverCard title="Reclassed" rows={[{ label: "From", value: r.cameFrom }, { label: "To", value: r.accountCode }]}>
                          <span><code>{r.cameFrom.match(/^(?:\d{4} )?\d{4}-\d{4}/)?.[0] ?? r.cameFrom}</code><ArrowRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", margin: "0 4px" }} /><code>{r.accountCode}</code></span>
                        </HoverCard>
                      : <code>{r.accountCode}</code>}
                  </td>
                  <td style={tdL}>
                    {r.description || r.ref || <span className="muted">No description</span>}
                    {r.description && r.ref ? <span className="muted"> · {r.ref}</span> : null}
                    {r.status === "prior-removed" && <span style={{ color: "var(--c-b42318)", fontWeight: 700 }}> · Removed — credit</span>}
                    {(() => {
                      const why = priorWhy({ ...r, suffix: r.accountCode.slice(-4) } as TxRow);
                      return why ? <div className="small" style={{ color: r.duplicate ? "var(--c-b42318)" : "var(--c-b54708)", fontWeight: r.duplicate ? 700 : 400 }}>{r.duplicate && <TriangleAlert size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", marginRight: 4 }} />}{why}</div> : null;
                    })()}
                  </td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>{money(r.amount)}</td>
                </tr>
              ))}
            </FragmentRows>
          );
        })}
      </>
    );
  };

  return (
    <div style={{ padding: "6px 0 12px" }}>
      <div style={{ padding: "0 18px 6px", display: "flex", alignItems: "baseline", gap: 10 }}>
        <span style={{ fontSize: 15, fontWeight: 800 }}>Charges Allocated</span>
        <a className="text-link small" href={`/api/allocation/pending-send?period=${encodeURIComponent(period)}&transactions=1`}>Excel</a>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
          <colgroup><col style={{ width: 110 }} /><col style={{ width: 240 }} /><col /><col style={{ width: 120 }} /></colgroup>
          <thead><tr><th style={thL}>Date</th><th style={thL}>Account</th><th style={thL}>Description</th><th style={th}>Amount</th></tr></thead>
          <tbody>
            {section("Prior-period entries — months already billed", prior, true)}
            {section("This send's month", current, false)}
          </tbody>
        </table>
      </div>
    </div>
  );
}
