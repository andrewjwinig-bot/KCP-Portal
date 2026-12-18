"use client";

/**
 * A GL-priced budget item's vendor — every charge it has billed the property,
 * every year imported: the year by month, then each charge (owner, 12/2026:
 * "click on the line and see the historical charges from that vendor over
 * time … if we base it on actuals lets be able to pull up all the actuals").
 */
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import type { VendorHistory } from "@/lib/financials/budgets/vendorHistory";
import LoadingState from "@/app/components/LoadingState";
import { StatusBanner } from "@/app/components/StatusBanner";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const money = (n: number) => (Math.abs(n) < 0.005 ? "—" : n < 0 ? `(${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })})` : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const money0 = (n: number) => (Math.abs(n) < 0.5 ? "—" : `$${Math.round(n).toLocaleString("en-US")}`);
const cap: React.CSSProperties = { fontSize: "var(--fs-12)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" };
const th: React.CSSProperties = { ...cap, padding: "8px 8px", textAlign: "right", borderBottom: "1px solid var(--border)", whiteSpace: "nowrap" };
const td: React.CSSProperties = { padding: "10px 8px", fontSize: "var(--fs-14)", textAlign: "right", fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap", borderBottom: "1px solid var(--hairline)" };
const tdL: React.CSSProperties = { ...td, textAlign: "left", whiteSpace: "normal" };

export function VendorHistoryModal({ viewKey, vendor, item, accounts, budgetMonths, budgetYear, onClose }: {
  viewKey: string; vendor: string; item: string; accounts: string[];
  budgetMonths: number[]; budgetYear: number; onClose: () => void;
}) {
  const [data, setData] = useState<VendorHistory | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const qs = new URLSearchParams({ key: viewKey, vendor, accounts: accounts.join(",") });
    fetch(`/api/financials/budgets/vendor-history?${qs}`, { cache: "no-store" })
      .then((r) => r.json()).then((j) => (j.error ? setError(j.error) : setData(j)))
      .catch(() => setError("Couldn't load the charges."));
  }, [viewKey, vendor, accounts]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const budgetTotal = budgetMonths.reduce((a, v) => a + v, 0);
  const body = (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 100, background: "var(--scrim)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "48px 20px", overflow: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} className="card" style={{ maxWidth: 1240, width: "100%", padding: 20, display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
          <div>
            <div style={cap}>{item} · Charges from the GL</div>
            <div style={{ fontSize: 17, fontWeight: 800, marginTop: 2 }}>{vendor}</div>
            <div style={{ fontSize: "var(--fs-14)", color: "var(--muted)", marginTop: 2 }}>
              {accounts.length ? <>On <code>{accounts.join(", ")}</code> · </> : null}{budgetYear} budget {money0(budgetTotal)}
            </div>
          </div>
          <button className="btn sm" onClick={onClose} aria-label="Close"><X size={16} strokeWidth={1.75} /></button>
        </div>
        {error ? <StatusBanner tone="danger" compact title={error} /> : !data ? <LoadingState status="Reading every GL…" /> : !data.charges.length ? (
          <StatusBanner tone="info" compact title="No charges from this vendor on the line's accounts">A GL imported as monthly totals only carries no vendor detail.</StatusBanner>
        ) : (
          <>
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={{ ...th, textAlign: "left" }}>Year</th>{MONTHS.map((m) => <th key={m} style={th}>{m}</th>)}<th style={th}>Total</th></tr></thead>
                <tbody>
                  {data.years.map((y) => (
                    <tr key={y.year}>
                      <td style={{ ...tdL, fontWeight: 600 }}>{y.year} actual</td>
                      {y.months.map((v, i) => <td key={i} style={td}>{money(v)}</td>)}
                      <td style={{ ...td, fontWeight: 700 }}>{money0(y.total)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td style={{ ...tdL, fontWeight: 700, color: "var(--brand)" }}>{budgetYear} budget</td>
                    {budgetMonths.map((v, i) => <td key={i} style={{ ...td, fontWeight: 700, color: "var(--brand)" }}>{money(v)}</td>)}
                    <td style={{ ...td, fontWeight: 800, color: "var(--brand)" }}>{money0(budgetTotal)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div>
              <div style={{ ...cap, marginBottom: 6 }}>{data.charges.length} charges · newest first</div>
              <div style={{ overflowX: "auto", maxHeight: 420, overflowY: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead><tr>
                    <th style={{ ...th, textAlign: "left" }}>Date</th><th style={{ ...th, textAlign: "left" }}>Description</th>
                    <th style={{ ...th, textAlign: "left" }}>Ref</th><th style={{ ...th, textAlign: "left" }}>Acct</th><th style={th}>Amount</th>
                  </tr></thead>
                  <tbody>
                    {data.charges.map((c, i) => (
                      <tr key={i}>
                        <td style={{ ...tdL, whiteSpace: "nowrap" }}>{c.date ?? `${MONTHS[c.month - 1]} ${c.year}`}</td>
                        <td style={tdL}>{c.description}</td>
                        <td style={{ ...tdL, color: "var(--muted)" }}>{c.ref}</td>
                        <td style={tdL}><code>{c.account}</code></td>
                        <td style={td}>{money(c.amount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
  return typeof document === "undefined" ? null : createPortal(body, document.body);
}
