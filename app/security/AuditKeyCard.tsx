"use client";
// The DATA AUDIT key (admin only): lets an audit agent read the portal, GET
// only, as Drew's login — `/api/data-audit`, `/api/site/audit-key`. The key
// is shown ONCE; only its hash is kept. Paste it into the agent's secure form.
import { useEffect, useState } from "react";
import { Copy } from "lucide-react";
import { StatusBanner } from "@/app/components/StatusBanner";

type Status = { last4: string; createdAt: string; createdBy: string } | null;
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
const title = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

export function AuditKeyCard() {
  const [status, setStatus] = useState<Status | undefined>(undefined);
  const [issued, setIssued] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirmRevoke, setConfirmRevoke] = useState(false);

  const load = () => fetch("/api/site/audit-key", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null)).then((j) => setStatus(j ? j.key : undefined)).catch(() => {});
  useEffect(() => { load(); }, []);
  if (status === undefined) return null; // not admin

  async function create() {
    setBusy(true); setErr(null); setIssued(null); setCopied(false);
    try {
      const r = await fetch("/api/site/audit-key", { method: "POST" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.key) { setErr(j.error ?? "Couldn't create a key."); return; }
      setIssued(j.key); load();
    } finally { setBusy(false); }
  }
  async function revoke() {
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/site/audit-key", { method: "DELETE" });
      if (!r.ok) { setErr("Couldn't revoke the key."); return; }
      setIssued(null); setConfirmRevoke(false); load();
    } finally { setBusy(false); }
  }

  return (
    <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div>
        <div style={{ fontSize: 17, fontWeight: 700 }}>Data Audit Key (admin)</div>
        <div className="muted small" style={{ marginTop: 2 }}>
          Lets Claude read the portal to audit it: read-only, as Drew&apos;s login, never payroll by employee, investors or security.
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <button className="btn" disabled={busy} onClick={create}>{status ? "Replace Key" : "Create Key"}</button>
        {status && !confirmRevoke && <button className="btn" disabled={busy} onClick={() => setConfirmRevoke(true)}>Revoke</button>}
        {status && confirmRevoke && (
          <>
            <span className="small">Stop the key now?</span>
            <button className="btn primary" disabled={busy} onClick={revoke}>Revoke Key</button>
            <button className="btn" onClick={() => setConfirmRevoke(false)}>Cancel</button>
          </>
        )}
        <span className="muted small">
          {status ? `Key …${status.last4} · created ${when(status.createdAt)} by ${title(status.createdBy)}` : "No key"}
        </span>
      </div>
      {err && <StatusBanner compact tone="danger" title={err} />}
      {issued && (
        <StatusBanner compact tone="success" title="New audit key — shown once"
          actions={<button className="btn sm" onClick={() => { navigator.clipboard?.writeText(issued).then(() => setCopied(true)).catch(() => {}); }}><Copy size={16} strokeWidth={1.75} aria-hidden /> {copied ? "Copied" : "Copy"}</button>}>
          <code style={{ fontSize: "var(--fs-13)", wordBreak: "break-all" }}>{issued}</code> — paste it into Claude&apos;s secure form. Any earlier key stopped working.
        </StatusBanner>
      )}
    </div>
  );
}
