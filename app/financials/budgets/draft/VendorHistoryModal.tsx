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
import { StatPill } from "@/app/components/Pill";
import { ChartTooltip, HoverBands } from "@/app/components/ChartTooltip";
import { tightScale } from "@/lib/charts/tightScale";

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
  const stats = data?.charges.length ? vendorStats(data) : null;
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
            {stats && (
              <div className="pills">
                <StatPill label={`Latest bill · ${stats.latestLabel}`} value={money0(stats.latest)} />
                <StatPill label="Last 12 months" value={money0(stats.last12)} sub={`${stats.bills} bills`} />
                <StatPill label="Avg / month billed" value={money0(stats.avg)} />
                <StatPill total label={`${budgetYear} budget`} value={money0(budgetTotal)}
                  sub={stats.last12 ? `${budgetTotal >= stats.last12 ? "+" : "-"}${money0(Math.abs(budgetTotal - stats.last12))} vs last 12 months` : undefined} />
              </div>
            )}
            <YearChart years={data.years} budget={budgetMonths} budgetYear={budgetYear} />
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead><tr><th style={{ ...th, textAlign: "left" }}>Year</th>{MONTHS.map((m) => <th key={m} style={th}>{m}</th>)}<th style={th}>Total</th></tr></thead>
                <tbody>
                  {data.years.map((y) => (
                    <tr key={y.year}>
                      <td style={{ ...tdL, fontWeight: 600 }}>{y.year} actual</td>
                      {y.months.map((v, i) => <td key={i} style={td}>{i < y.postedThrough ? money(v) : ""}</td>)}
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

/** The tiles: the latest month billed, the last twelve months, the usual bill. */
function vendorStats(data: VendorHistory) {
  const ym = (c: { year: number; month: number }) => c.year * 12 + c.month - 1;
  const byYm = new Map<number, number>();
  for (const c of data.charges) byYm.set(ym(c), (byYm.get(ym(c)) ?? 0) + c.amount);
  const last = Math.max(...Array.from(byYm.keys()));
  let last12 = 0, bills = 0;
  byYm.forEach((v, k) => { if (k > last - 12 && v > 0.005) { last12 += v; bills++; } });
  return {
    latest: byYm.get(last) ?? 0, latestLabel: `${MONTHS[last % 12]} ${String(Math.floor(last / 12)).slice(2)}`,
    last12, bills, avg: bills ? last12 / bills : 0,
  };
}

/** Each year's bills by month as a line, the budget dashed over them — the
 *  rhythm (monthly, quarterly, a one-off) and the trend read at a glance. */
function YearChart({ years, budget, budgetYear }: { years: VendorHistory["years"]; budget: number[]; budgetYear: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const W = 1180, H = 240, L = 56, R = 16, T = 14, B = 28;
  const shown = years.slice(-4); // the newest four years keep the chart readable
  const series = [
    ...shown.map((y, i) => ({ label: `${y.year}`, months: y.months, upTo: y.postedThrough, color: `var(--series-${((shown.length - 1 - i) % 6) + 1})`, dash: undefined as string | undefined, width: i === shown.length - 1 ? 2.5 : 1.75 })),
    { label: `${budgetYear} budget`, months: budget, upTo: 12, color: "var(--brand)", dash: "6 4", width: 2.25 },
  ];
  const all = series.flatMap((s) => s.months.slice(0, s.upTo));
  const sc = tightScale(Math.min(0, ...all), Math.max(1, ...all));
  const xAt = (i: number) => L + (i * (W - L - R)) / 11;
  const yAt = (v: number) => T + (H - T - B) * (1 - (v - sc.min) / (sc.max - sc.min || 1));
  const ticks: number[] = [];
  for (let v = sc.min; v <= sc.max + 1e-6; v += sc.step) ticks.push(v);
  return (
    <div>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontSize: "var(--fs-13)", color: "var(--muted)", marginBottom: 4 }}>
        {series.map((s) => (
          <span key={s.label} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <svg width={22} height={8}><line x1={1} x2={21} y1={4} y2={4} stroke={s.color} strokeWidth={s.width} strokeDasharray={s.dash} /></svg>{s.label}
          </span>
        ))}
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} onMouseLeave={() => setHover(null)}>
        {ticks.map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={yAt(v)} y2={yAt(v)} stroke="var(--hairline)" />
            <text x={L - 8} y={yAt(v) + 4} textAnchor="end" fontSize={12} fill="var(--muted)">{v >= 1000 ? `$${(v / 1000).toFixed(v % 1000 ? 1 : 0)}k` : `$${Math.round(v)}`}</text>
          </g>
        ))}
        {MONTHS.map((m, i) => <text key={m} x={xAt(i)} y={H - 8} textAnchor="middle" fontSize={12} fill="var(--muted)">{m}</text>)}
        {series.map((s) => (
          <g key={s.label}>
            <polyline fill="none" stroke={s.color} strokeWidth={s.width} strokeDasharray={s.dash} strokeLinejoin="round"
              points={s.months.slice(0, s.upTo).map((v, i) => `${xAt(i)},${yAt(v)}`).join(" ")} />
            {s.months.map((v, i) => i < s.upTo && (Math.abs(v) > 0.005 || hover === i) && (
              <circle key={i} cx={xAt(i)} cy={yAt(v)} r={hover === i ? 4.5 : 2.5} fill={s.dash ? "var(--card)" : s.color} stroke={s.color} strokeWidth={1.5} />
            ))}
          </g>
        ))}
        <HoverBands n={12} xAt={xAt} x0={L} x1={W - R} top={T} height={H - T - B} active={hover} onHover={setHover} />
        {hover != null && (
          <ChartTooltip x={xAt(hover)} y={T} chartW={W} title={MONTHS[hover]}
            rows={series.filter((s) => hover < s.upTo).map((s) => ({ label: s.label, value: Math.abs(s.months[hover]) < 0.005 ? "—" : `$${s.months[hover].toLocaleString("en-US", { maximumFractionDigits: 2 })}`, color: s.color }))} />
        )}
      </svg>
    </div>
  );
}
