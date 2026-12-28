"use client";

// A tenant's monthly estimate, expense by expense, in the tenant's own dollars
// (owner, 12/28/26: "of the $65 CAM estimate, snow is $X of that"). Made to be
// shown TO the tenant: no building cost, no share, no comparison. One table for
// the CAM / RET Estimates page and the budget's CAM Estimates window
// (`estimateSplit.ts`).

import { Fragment } from "react";
import { StatusBanner } from "./StatusBanner";
import { td, tdL } from "./tableStyles";
import { SPLIT_NAME, splitDetail, splitMoved, type EstimateSplit } from "@/lib/financials/budgets/estimateSplit";

const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd0 = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const RULE = "2px solid var(--border)";

export function EstimateBreakdownTable({ split }: { split: EstimateSplit }) {
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {splitMoved(split) && (
        <StatusBanner compact tone="warning" title="The budget has moved since this was locked">
          The locked amount no longer matches the budget&rsquo;s expenses, so the difference is its own line. Unlock and sign off again before showing it to the tenant.
        </StatusBanner>
      )}
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <tbody>
          {split.parts.map((p) => {
            const billed = Math.abs(p.monthly) >= 0.5;
            return (
              <Fragment key={p.part}>
                <tr style={{ background: "var(--canvas, #F4F6F9)" }}>
                  <td style={{ ...tdL, fontWeight: 700, whiteSpace: "normal" }}>
                    {SPLIT_NAME[p.part]}
                    {billed && p.basis && <div className="muted" style={{ fontSize: "var(--fs-12)", fontWeight: 400 }}>{p.basis}</div>}
                  </td>
                  <td style={{ ...td, fontWeight: 700 }}>
                    {billed ? usd(p.monthly) : <span className="muted" style={{ fontWeight: 500 }}>{split.quarterly ? "Billed quarterly" : "Settled at reconciliation"} · {usd0(p.year ?? 0)}/yr</span>}
                  </td>
                </tr>
                {splitDetail(p).map((l) => (
                  <tr key={l.label}>
                    <td style={{ ...tdL, paddingLeft: 24, whiteSpace: "normal" }} className={l.kind && l.kind !== "admin" ? "muted" : undefined}>{l.label}</td>
                    <td style={td} className={l.kind && l.kind !== "admin" ? "muted" : undefined}>{usd(l.monthly)}</td>
                  </tr>
                ))}
              </Fragment>
            );
          })}
          <tr style={{ fontWeight: 800 }}>
            <td style={{ ...tdL, borderTop: RULE }}>Total a Month</td>
            <td style={{ ...td, borderTop: RULE }}>{usd(split.total)}</td>
          </tr>
        </tbody>
      </table>
      {split.notes?.map((n) => <div key={n} className="muted" style={{ fontSize: "var(--fs-13)" }}>{n}</div>)}
    </div>
  );
}
