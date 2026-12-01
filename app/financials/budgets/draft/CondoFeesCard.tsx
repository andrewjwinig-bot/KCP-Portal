"use client";

// THE JV III CONDO'S ASSESSMENTS (condoFees.ts) — on the condo's draft tab
// and on each of its buildings'. Greg budgets the condo's expenses in the grid
// above; this card is what they come to: the year's assessments, each
// building's share and quarterly fee against last year, and Building 3 (not
// ours) called out as the one to INVOICE each quarter. The fees land on each
// owned building's Other-Condo Fee in Jan / Apr / Jul / Oct.

import { useState } from "react";
import { StatPill } from "@/app/components/Pill";
import { th, thL, td, tdL } from "@/app/components/tableStyles";
import { isBudgetAuthor } from "@/lib/financials/budgets/contributors";
import { CONDO_UNITS, type CondoFees } from "@/lib/financials/budgets/condoFees";
import type { UserId } from "@/lib/users";

const money = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
const num = (v: number) => (v === 0 ? "—" : v < 0 ? `(${Math.abs(Math.round(v)).toLocaleString("en-US")})` : Math.round(v).toLocaleString("en-US"));

/** Drew / Alison / admin and Greg (who budgets the condo) set the reserve. */
export const canEditCondoReserve = (u: UserId) => isBudgetAuthor(u) || u === "greg";

export function CondoFeesCard({ fees, propertyCode, canEdit, onSaved }: { fees: CondoFees; propertyCode: string; canEdit: boolean; onSaved: () => void }) {
  const [reserve, setReserve] = useState(String(fees.reserve || ""));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const isCondo = /^(3610A|PIIICO|CONDO)$/i.test(propertyCode);
  const mine = fees.units.find((u) => u.code === propertyCode);

  const saveReserve = async () => {
    const v = Number(reserve.replace(/[$,]/g, "")) || 0;
    if (v === fees.reserve) return;
    setBusy(true); setErr(null);
    const r = await fetch("/api/financials/budgets/condo-fees", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ year: fees.year, reserve: v }),
    }).then((x) => x.json()).catch(() => ({ error: "Couldn't save — check your connection." }));
    setBusy(false);
    if (r.error) setErr(r.error); else onSaved();
  };

  return (
    <section className="card" style={{ display: "grid", gap: 14, padding: "18px 22px" }}>
      <div>
        <div style={{ fontSize: 17, fontWeight: 800 }}>{fees.year} Condo Fees · Neshaminy III Condominium Association</div>
        <div className="muted" style={{ fontSize: "var(--fs-14)", marginTop: 2 }}>
          {isCondo
            ? "Set by the expenses above: they, the reserve and the 3% management fee are split 6 : 7 : 7 : 7 among the four buildings and billed quarterly — January, April, July and October."
            : mine
              ? `${mine.name}'s quarterly fee is its Other-Condo Fee in this budget — ${money(mine.quarterly)} in January, April, July and October, set by the condo's budget.`
              : "Set by the condo's budget."}
        </div>
      </div>

      <div className="pills" style={{ justifyContent: "flex-start" }}>
        <StatPill label="Condo expenses" value={money(fees.expenses)} sub="management fee aside" />
        <StatPill label="Management fee" value={money(fees.mgmtFee)} sub={`${fees.mgmtPct}% of the assessments`} />
        <StatPill label="Capital reserve" value={money(fees.reserve)} sub={fees.reserve ? "contribution this year" : "none budgeted"} />
        <StatPill label="Assessments · year" value={money(fees.total)} sub={`${money(fees.total / 4)} a quarter, all four buildings`} />
      </div>

      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thL}>Building</th><th style={th}>Condo SF</th><th style={th}>Parts</th><th style={th}>Share</th>
              <th style={th}>Quarterly</th><th style={th}>Annual</th><th style={th}>{fees.year - 1} Quarterly</th><th style={th}>Change / Qtr</th>
              <th style={thL}>Billing</th>
            </tr>
          </thead>
          <tbody>
            {fees.units.map((u) => (
              <tr key={u.code} style={u.code === propertyCode ? { fontWeight: 700 } : undefined}>
                <td style={tdL}><code>{u.code}</code> · {u.name}</td>
                <td style={td}>{u.sf.toLocaleString("en-US")}</td>
                <td style={td}>{CONDO_UNITS.find((c) => c.code === u.code)?.parts ?? "—"}</td>
                <td style={td}>{(u.pct * 100).toFixed(2)}%</td>
                <td style={td}>{num(u.quarterly)}</td>
                <td style={td}>{num(u.annual)}</td>
                <td style={td}>{u.prior == null ? "—" : num(u.prior)}</td>
                <td style={td}>{u.prior == null ? "—" : num(u.quarterly - u.prior)}</td>
                <td style={tdL}>{u.owned
                  ? <span className="muted">Other-Condo Fee in its budget</span>
                  : <span style={{ color: "var(--c-b45309)", fontWeight: 700 }}>Jefferson's — invoiced {money(u.quarterly)} each quarter (to Drew first)</span>}
                  {!u.owned && <> · <a className="text-link" href={`/api/financials/budgets/condo-fees?invoice=1&year=${fees.year}&quarter=1`} target="_blank" rel="noreferrer">Q1 invoice PDF</a></>}</td>
              </tr>
            ))}
            <tr>
              <td style={{ ...tdL, fontWeight: 800, borderTop: "2px solid var(--border)" }}>Total</td>
              <td style={{ ...td, fontWeight: 800, borderTop: "2px solid var(--border)" }}>{fees.units.reduce((a, u) => a + u.sf, 0).toLocaleString("en-US")}</td>
              <td style={{ ...td, fontWeight: 800, borderTop: "2px solid var(--border)" }}>{CONDO_UNITS.reduce((a, c) => a + c.parts, 0)}</td>
              <td style={{ ...td, fontWeight: 800, borderTop: "2px solid var(--border)" }}>100.00%</td>
              <td style={{ ...td, fontWeight: 800, borderTop: "2px solid var(--border)" }}>${num(fees.total / 4)}</td>
              <td style={{ ...td, fontWeight: 800, borderTop: "2px solid var(--border)" }}>${num(fees.total)}</td>
              <td style={{ ...td, fontWeight: 800, borderTop: "2px solid var(--border)" }}>{fees.units.every((u) => u.prior != null) ? `$${num(fees.units.reduce((a, u) => a + (u.prior ?? 0), 0))}` : "—"}</td>
              <td style={{ ...td, fontWeight: 800, borderTop: "2px solid var(--border)" }}>{fees.units.every((u) => u.prior != null) ? num(fees.total / 4 - fees.units.reduce((a, u) => a + (u.prior ?? 0), 0)) : "—"}</td>
              <td style={{ ...tdL, borderTop: "2px solid var(--border)" }} />
            </tr>
          </tbody>
        </table>
      </div>

      {isCondo && canEdit && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", fontSize: "var(--fs-14)" }}>
          <span className="muted">Capital reserve contribution for {fees.year}</span>
          <input value={reserve} onChange={(e) => setReserve(e.target.value)} onBlur={saveReserve} onKeyDown={(e) => { if (e.key === "Enter") saveReserve(); }}
            inputMode="decimal" placeholder="0" style={{ width: 130, background: "var(--input-cell)" }} disabled={busy} />
          {busy && <span className="muted">Saving…</span>}
          {err && <span style={{ color: "var(--c-b91c1c)", fontWeight: 700 }}>{err}</span>}
        </div>
      )}
      <div className="muted" style={{ fontSize: "var(--fs-13)" }}>
        Rounding leaves {money(fees.surplus)} over the year. The split is 6 : 7 : 7 : 7 — Building 1 is the smaller — roughly each building's square feet.
      </div>
    </section>
  );
}
