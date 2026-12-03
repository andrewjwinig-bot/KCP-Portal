"use client";

// The 2000 charges behind an allocated send, in its detail window (owner,
// 12/3/26: "when I click on the detail I need to see the list of charges as
// well … what the allocation data is actually on"). Prior-period entries —
// posted to a month already billed — lead, each saying so.

import { useEffect, useState } from "react";
import { TriangleAlert } from "lucide-react";
import { th, thL, td, tdL } from "@/app/components/tableStyles";
import LoadingState from "@/app/components/LoadingState";

type Row = {
  status: "this-month" | "prior-new" | "prior-removed" | "prior-account";
  note: string; month: string; date: string; accountCode: string; accountName: string;
  jrn: string; ref: string; description: string; amount: number;
};

const money = (n: number) => (n < 0 ? `(${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const monthShort = (ym: string) => new Date(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1).toLocaleString("en-US", { month: "short", year: "numeric" });

export function ChargesAllocated({ period }: { period: string }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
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
  const section = (title: string, list: Row[], flagged: boolean) => list.length > 0 && (
    <>
      <tr><td colSpan={5} style={{ ...tdL, fontWeight: 800, background: "var(--canvas, #F4F6F9)" }}>
        {flagged && <TriangleAlert size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", marginRight: 6, color: "var(--c-b54708)" }} />}
        {title} · {list.length} {list.length === 1 ? "entry" : "entries"} · ${money(sum(list))}
      </td></tr>
      {list.map((r, i) => (
        <tr key={`${title}-${i}`}>
          <td style={{ ...tdL, whiteSpace: "nowrap" }}>{monthShort(r.month)}<div className="small muted">{r.date}</div></td>
          <td style={tdL}><code>{r.accountCode}</code><div className="small muted">{r.accountName}</div></td>
          <td style={tdL}>{r.description}{r.ref ? <span className="muted"> · {r.ref}</span> : null}</td>
          <td style={{ ...tdL, color: flagged ? "var(--c-b54708)" : "var(--muted)", fontWeight: flagged ? 700 : 400 }}>
            {r.status === "this-month" ? "This send's month" : r.status === "prior-removed" ? "Prior period · removed — credit" : r.status === "prior-new" ? "Prior period · new since billed" : "Prior period"}
          </td>
          <td style={td}>{money(r.amount)}</td>
        </tr>
      ))}
    </>
  );

  return (
    <div style={{ padding: "6px 0 12px" }}>
      <div style={{ padding: "0 18px 6px", display: "flex", alignItems: "baseline", gap: 10 }}>
        <span style={{ fontSize: 15, fontWeight: 800 }}>Charges Allocated</span>
        <a className="text-link small" href={`/api/allocation/pending-send?period=${encodeURIComponent(period)}&transactions=1`}>Excel</a>
      </div>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr><th style={thL}>Month</th><th style={thL}>Account</th><th style={thL}>Description</th><th style={thL}>Status</th><th style={th}>Amount</th></tr></thead>
          <tbody>
            {section("Prior-period entries — months already billed", prior, true)}
            {section("This send's month", current, false)}
          </tbody>
        </table>
      </div>
    </div>
  );
}
