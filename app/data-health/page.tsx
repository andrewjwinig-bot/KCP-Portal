"use client";
// DATA HEALTH (owner, 12/2026: "just fix what's broken" — and no email).
// The portal's own cross-checks on one page: what is off leads, each with what
// to do and a link to the page that does it; what holds folds into one list.

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, ChevronDown, RefreshCw } from "lucide-react";
import { PageHeader } from "@/app/components/PageHeader";
import { StatusBanner } from "@/app/components/StatusBanner";
import { MetaLine } from "@/app/components/LastImported";
import LoadingState from "@/app/components/LoadingState";
import type { HealthCheck } from "@/lib/dataHealth/health";

type Data = { checks: HealthCheck[]; generatedAt: string };

const TONE = { bad: "danger", warn: "warning", unknown: "info", ok: "success" } as const;

export default function DataHealthPage() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showOk, setShowOk] = useState(false);

  const load = async () => {
    setLoading(true); setError(null);
    try {
      const res = await fetch("/api/data-health", { cache: "no-store" });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Request failed (${res.status})`);
      setData(await res.json());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);

  const off = data?.checks.filter((c) => c.status !== "ok") ?? [];
  const ok = data?.checks.filter((c) => c.status === "ok") ?? [];

  const header = (
    <PageHeader
      title="Data Health"
      info={<>The portal checks its own data: GLs in and tying to their balances, management fees tying between the buildings and 2010, every processed invoice batch reaching AvidXchange, the bank balances, Laser Statement and Credit Balance Report current, the quarterly CAM sent and advances repaid. Anything off is listed first with what to do.</>}
      actions={<button className="btn" onClick={load} disabled={loading}><RefreshCw size={16} strokeWidth={1.75} aria-hidden /> {loading ? "Checking…" : "Check Again"}</button>}
      meta={data && <MetaLine><span>Checked {new Date(data.generatedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span><span>· {data.checks.length} checks</span></MetaLine>}
    />
  );

  if (!data) return <main className="page">{header}{error ? <StatusBanner tone="danger" title="Something went wrong">{error}</StatusBanner> : <LoadingState status="Checking the portal's data…" columns={4} rows={6} />}</main>;

  return (
    <main className="page">
      {header}
      {error && <StatusBanner tone="danger" title="Couldn't refresh">{error}</StatusBanner>}
      {!off.length && <StatusBanner tone="success" title="Everything checks out">{`All ${ok.length} checks hold.`}</StatusBanner>}

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {off.map((c) => <CheckCard key={c.id} c={c} />)}
      </div>

      {ok.length > 0 && (
        <div className="card" style={{ marginTop: 16, padding: "6px 16px" }}>
          <button type="button" onClick={() => setShowOk((v) => !v)}
            style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", background: "none", border: "none", padding: "10px 0", cursor: "pointer", fontFamily: "inherit", color: "var(--text)", fontWeight: 700, fontSize: "var(--fs-14)" }}>
            {showOk ? <ChevronDown size={16} strokeWidth={1.75} aria-hidden /> : <ChevronRight size={16} strokeWidth={1.75} aria-hidden />}
            {ok.length} {ok.length === 1 ? "check holds" : "checks hold"}
          </button>
          {showOk && ok.map((c) => (
            <div key={c.id} className="task-row" style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "11px 2px", borderTop: "1px solid var(--hairline)" }}>
              <span style={{ fontWeight: 600 }}>{c.title}</span>
              <span className="muted">{c.summary}</span>
            </div>
          ))}
        </div>
      )}
    </main>
  );
}

function CheckCard({ c }: { c: HealthCheck }) {
  return (
    <div>
      <StatusBanner tone={TONE[c.status]} title={c.title}
        actions={<Link className="text-link" href={c.href}>Open <ChevronRight size={16} strokeWidth={1.75} aria-hidden /></Link>}>
        {c.summary}{c.todo ? ` · ${c.todo}` : ""}
      </StatusBanner>
      {c.items.length > 0 && (
        <div className="card" style={{ marginTop: 6, padding: "2px 16px" }}>
          {c.items.slice(0, 25).map((it, i) => (
            <div key={i} className="task-row" style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "11px 2px", borderTop: i ? "1px solid var(--hairline)" : "none" }}>
              <span style={{ fontWeight: 600 }}>{it.href ? <Link href={it.href} style={{ color: "var(--text)" }}>{it.label}</Link> : it.label}</span>
              {it.detail && <span className="muted" style={{ textAlign: "right" }}>{it.detail}</span>}
            </div>
          ))}
          {c.items.length > 25 && <div className="muted" style={{ padding: "8px 2px" }}>+ {c.items.length - 25} more</div>}
        </div>
      )}
    </div>
  );
}
