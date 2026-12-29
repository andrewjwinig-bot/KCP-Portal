"use client";

// The 2000 charges behind an allocated send, in its detail window (owner,
// 12/3/26: "when I click on the detail I need to see the list of charges as
// well … what the allocation data is actually on"). Prior-period entries —
// posted to a month already billed — lead, each saying so.

import { useEffect, useState } from "react";
import { TriangleAlert, ChevronRight, ChevronDown, ArrowRight, Download } from "lucide-react";
import { thDetail, thDetailL, tdDetail, tdDetailL } from "@/app/components/tableStyles";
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
  const monthOf = (ym: string) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleString("en-US", { month: "long", year: "numeric" });
  const currentMonths = [...new Set(current.map((r) => r.month))].sort();
  const secLabel: React.CSSProperties = { fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" };

  // Grouped by the expense line (owner: "group the like charges"); a group's
  // entries open in place, under their own column headings.
  const section = (key: string, title: string, list: Row[], meta: React.ReactNode) => {
    if (!list.length) return null;
    const groups = new Map<string, Row[]>();
    for (const r of list) {
      const k = r.accountName || r.accountCode;
      groups.set(k, [...(groups.get(k) ?? []), r]);
    }
    const sorted = [...groups].sort((a, b) => a[0].localeCompare(b[0]));
    return (
      <div style={{ marginTop: 18 }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 10, paddingBottom: 6, borderBottom: "2px solid var(--border)" }}>
          <span style={secLabel}>{title}</span>
          <span className="muted" style={{ fontSize: "var(--fs-14)" }}>{meta}</span>
          <span style={{ marginLeft: "auto", fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>${money(sum(list))}</span>
        </div>
        {sorted.map(([name, items]) => {
          const gk = `${key}|${name}`;
          const isOpen = openGroups.has(gk);
          const codes = [...new Set(items.map((r) => r.accountCode))].sort();
          const Chev = isOpen ? ChevronDown : ChevronRight;
          const flagged = items.some((r) => r.duplicate);
          return (
            <div key={gk} style={{ borderBottom: "1px solid var(--hairline)" }}>
              <button type="button" onClick={() => toggle(gk)} aria-expanded={isOpen}
                style={{ all: "unset", boxSizing: "border-box", width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "11px 2px", cursor: "pointer" }}>
                <Chev size={16} strokeWidth={1.75} aria-hidden style={{ color: "var(--muted)", flex: "none" }} />
                <span style={{ fontWeight: 600 }}>{name}</span>
                <span style={{ display: "inline-flex", gap: 4 }}>{codes.map((c) => <code key={c}>{c}</code>)}</span>
                <span className="muted" style={{ fontSize: "var(--fs-14)" }}>{items.length} {items.length === 1 ? "entry" : "entries"}</span>
                {flagged && <span style={{ color: "var(--c-b42318)", fontWeight: 700, fontSize: "var(--fs-14)", display: "inline-flex", alignItems: "center", gap: 4 }}><TriangleAlert size={16} strokeWidth={1.75} aria-hidden />Check</span>}
                <span style={{ marginLeft: "auto", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{money(sum(items))}</span>
              </button>
              {isOpen && (
                <div style={{ padding: "0 0 10px 24px", overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", tableLayout: "fixed" }}>
                    <colgroup><col style={{ width: 96 }} /><col style={{ width: 220 }} /><col /><col style={{ width: 120 }} /></colgroup>
                    <thead><tr><th style={thDetailL}>Date</th><th style={thDetailL}>Account</th><th style={thDetailL}>Vendor / Description</th><th style={thDetail}>Amount</th></tr></thead>
                    <tbody>
                      {[...items].sort((a, b) => a.date.localeCompare(b.date)).map((r, i) => {
                        const why = priorWhy({ ...r, suffix: r.accountCode.slice(-4) } as TxRow);
                        return (
                          <tr key={`${gk}-${i}`}>
                            <td style={{ ...tdDetailL, whiteSpace: "nowrap", verticalAlign: "top" }}>{shortDate(r.date)}</td>
                            <td style={{ ...tdDetailL, whiteSpace: "nowrap", verticalAlign: "top" }}>
                              {r.cameFrom && r.cameFromKind !== "against"
                                ? <HoverCard title="Reclassed" rows={[{ label: "From", value: r.cameFrom }, { label: "To", value: r.accountCode }]}>
                                    <span><code>{r.cameFrom.match(/^(?:\d{4} )?\d{4}-\d{4}/)?.[0] ?? r.cameFrom}</code><ArrowRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", margin: "0 4px" }} /><code>{r.accountCode}</code></span>
                                  </HoverCard>
                                : <code>{r.accountCode}</code>}
                            </td>
                            <td style={{ ...tdDetailL, verticalAlign: "top" }}>
                              {r.description || r.ref || <span className="muted">No description</span>}
                              {r.description && r.ref ? <span className="muted"> · {r.ref}</span> : null}
                              {why && <div style={{ fontSize: "var(--fs-13)", marginTop: 2, color: r.duplicate ? "var(--c-b42318)" : "var(--c-b54708)", fontWeight: r.duplicate ? 700 : 400 }}>{why}</div>}
                            </td>
                            <td style={{ ...tdDetail, whiteSpace: "nowrap", verticalAlign: "top" }}>{money(r.amount)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div style={{ padding: "10px 18px 18px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 800 }}>Charges Allocated</div>
          <div className="muted" style={{ fontSize: "var(--fs-14)" }}>{rows.length} entries from the 2000 GL · ${money(sum(rows))}</div>
        </div>
        <a className="btn sm" style={{ marginLeft: "auto", textDecoration: "none" }} href={`/api/allocation/pending-send?period=${encodeURIComponent(period)}&transactions=1`}>
          <Download size={16} strokeWidth={1.75} /> Excel
        </a>
      </div>
      {section("prior", "From months already billed", prior,
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--c-b54708)" }}><TriangleAlert size={16} strokeWidth={1.75} aria-hidden />{prior.length} {prior.length === 1 ? "entry" : "entries"} · each says why it bills now</span>)}
      {section("current", currentMonths.length ? `${currentMonths.map(monthOf).join(", ")} charges` : "This send's month", current,
        <>{current.length} {current.length === 1 ? "entry" : "entries"}</>)}
    </div>
  );
}
