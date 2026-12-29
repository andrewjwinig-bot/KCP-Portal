"use client";
// PREPAID HISTORY — how each property's Prepaid Insurance (1910) and Prepaid
// R.E. Taxes (1920) have actually been booked, month by month: paid in (+),
// amortized out (−), the month-end balance, and the pattern the credits show.
// Read-only. Reached from the Report Center.

import React, { useEffect, useState } from "react";
import { PageHeader } from "@/app/components/PageHeader";
import { HeaderSelect } from "@/app/components/HeaderSelect";
import LoadingState from "@/app/components/LoadingState";
import { StatusBanner } from "@/app/components/StatusBanner";
import { th, td, thL, tdL } from "@/app/components/tableStyles";
import type { PrepaidRow } from "@/lib/financials/operating-statements/prepaidHistory";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
type Prop = { key: string; name: string; through: number; rows: PrepaidRow[] };
const fmt = (n: number | null) => n == null ? "" : Math.abs(n) < 0.5 ? "—" : n < 0 ? `(${Math.round(-n).toLocaleString()})` : Math.round(n).toLocaleString();

export default function PrepaidHistoryPage() {
  const now = new Date().getFullYear();
  const [year, setYear] = useState(now);
  const [data, setData] = useState<Prop[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    setData(null); setError("");
    fetch(`/api/financials/prepaid-history?year=${year}`).then((r) => r.ok ? r.json() : Promise.reject(new Error(`Couldn't load (${r.status})`)))
      .then((j) => setData(j.properties ?? [])).catch((e) => setError(String(e.message ?? e)));
  }, [year]);

  return (
    <main style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <PageHeader
        title="Prepaid History"
        info="Each property's Prepaid Insurance (1910) and Prepaid R.E. Taxes (1920) off its GL: what was paid in, what was amortized out each month, and the balance — so you can see which months each prepaid is spread over."
        pickers={<HeaderSelect value={String(year)} onChange={(v) => setYear(Number(v))} displayLabel={String(year)} ariaLabel="Year">
          {[now, now - 1, now - 2].map((y) => <option key={y} value={y}>{y}</option>)}
        </HeaderSelect>}
      />
      {error && <StatusBanner tone="danger" title="Something went wrong">{error}</StatusBanner>}
      {!data && !error && <LoadingState status="Reading the prepaid accounts…" />}
      {data && !data.length && <StatusBanner tone="info" title={`No prepaid accounts in ${year}'s GLs`} />}
      {data && data.length > 0 && (
        <div className="card" style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>
              <th style={thL}>Property</th><th style={thL}>Prepaid</th><th style={thL}>Amortized</th>
              <th style={th}>Opening</th>
              {MONTHS.map((m) => <th key={m} style={th}>{m}</th>)}
              <th style={thL}>To check</th>
            </tr></thead>
            <tbody>
              {data.flatMap((p) => p.rows.map((r, i) => {
                const notes = [
                  r.gaps.length ? `No credit ${r.gaps.map((m) => MONTHS[m - 1]).join(", ")}` : "",
                  r.negativeMonths.length ? `Credit balance from ${MONTHS[r.negativeMonths[0] - 1]}` : "",
                ].filter(Boolean).join(" · ");
                return (
                  <React.Fragment key={`${p.key}-${r.kind}`}>
                    <tr>
                      <td style={tdL}>{i === 0 ? <><code>{p.key}</code> {p.name}</> : null}</td>
                      <td style={tdL}>{r.kind === "ins" ? "Insurance (1910)" : "R.E. Taxes (1920)"}</td>
                      <td style={tdL}>{r.pattern}{r.typicalCredit ? <div style={{ color: "var(--muted)", fontSize: "var(--fs-12)" }}>usually {fmt(r.typicalCredit)}/mo</div> : null}</td>
                      <td style={td}>{fmt(r.opening)}</td>
                      {r.nets.map((n, m) => (
                        <td key={m} style={{ ...td, color: m >= p.through ? "var(--muted)" : n > 0.5 ? "var(--c-067647)" : undefined }}>
                          {m < p.through ? fmt(n) : ""}
                          {m < p.through && r.balances[m] != null && <div style={{ color: (r.balances[m] ?? 0) <= -100 ? "var(--c-b42318)" : "var(--muted)", fontSize: "var(--fs-12)" }}>{fmt(r.balances[m])}</div>}
                        </td>
                      ))}
                      <td style={{ ...tdL, color: notes ? "var(--c-b54708)" : "var(--muted)" }}>{notes || "Ties"}</td>
                    </tr>
                  </React.Fragment>
                );
              }))}
            </tbody>
          </table>
          <div style={{ padding: "10px 4px 0", color: "var(--muted)", fontSize: "var(--fs-13)" }}>
            Each month: the net (green = paid in, parens = amortized out), the month-end balance under it.
          </div>
        </div>
      )}
    </main>
  );
}
