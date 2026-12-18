"use client";
import { StatusBanner } from "@/app/components/StatusBanner";
import { PageHeader } from "@/app/components/PageHeader";
import { ChevronRight } from "lucide-react";

// Two-factor (TOTP) enrollment — admin tier first. Scan the QR (or type the
// key) into Authy / Google Authenticator, then confirm a code to turn it on.

import { useEffect, useState } from "react";
import { Pill, TONE_GREEN, TONE_NEUTRAL } from "@/app/components/Pill";
import { PasswordCard, PasswordResetCard } from "./PasswordCards";
import { AuditKeyCard } from "./AuditKeyCard";
import { USERS, type UserId } from "@/lib/users";

type Status = { user: string | null; enabled: boolean; required: boolean; disabled: boolean };
type Enrollment = { otpauthUri: string; secret: string; manualKey: string; qrDataUrl: string };
type ReqUser = { id: string; label: string; required: boolean };

export default function SecurityPage() {
  const [status, setStatus] = useState<Status | null>(null);
  const [enroll, setEnroll] = useState<Enrollment | null>(null);
  const [code, setCode] = useState("");
  const [currentCode, setCurrentCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [reqUsers, setReqUsers] = useState<ReqUser[] | null>(null); // admin-only; null = not admin / not loaded
  const loadStatus = () => fetch("/api/2fa/status").then((r) => r.json()).then(setStatus).catch(() => {});
  useEffect(() => {
    loadStatus();
    // Admins get the required-users manager; non-admins get 403 and skip it.
    fetch("/api/2fa/required").then((r) => (r.ok ? r.json() : null)).then((j) => j && setReqUsers(j.users)).catch(() => {});
  }, []);

  async function toggleRequired(id: string, on: boolean) {
    if (!reqUsers) return;
    const next = reqUsers.map((u) => (u.id === id ? { ...u, required: on } : u));
    setReqUsers(next);
    await fetch("/api/2fa/required", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ users: next.filter((u) => u.required).map((u) => u.id) }) }).catch(() => {});
  }

  async function startEnroll() {
    setBusy(true); setMsg(null);
    try {
      const j = await fetch("/api/2fa/enroll", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: currentCode }) }).then((r) => r.json());
      if (j.error) setMsg(j.error); else { setEnroll(j); setCode(""); }
    } finally { setBusy(false); }
  }
  async function confirm() {
    setBusy(true); setMsg(null);
    try {
      const j = await fetch("/api/2fa/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code }) }).then((r) => r.json());
      if (j.ok) {
        setEnroll(null);
        setMsg("Two-factor authentication is on.");
        // The server confirmed enablement — reflect it immediately rather than
        // relying on a status read that can lag the blob write.
        setStatus((s) => (s ? { ...s, enabled: true } : s));
      } else setMsg(j.error ?? "Could not verify the code.");
    } finally { setBusy(false); }
  }
  async function resetUser(id: string, label: string) {
    if (!window.confirm(`Clear ${label}'s two-factor? They sign in with their password alone until they set it up again.`)) return;
    const r = await fetch("/api/2fa/reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: id }) });
    setMsg(r.ok ? `${label}'s two-factor was reset.` : "Could not reset it.");
  }
  async function disable() {
    setBusy(true); setMsg(null);
    try {
      const j = await fetch("/api/2fa/disable", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: currentCode }) }).then((r) => r.json()).catch(() => ({ error: "Could not turn it off." }));
      if (j.error) { setMsg(j.error); return; }
      setMsg("Two-factor authentication is off.");
      setCurrentCode("");
      setStatus((s) => (s ? { ...s, enabled: false } : s));
    } finally { setBusy(false); }
  }

  const step: React.CSSProperties = { fontSize: "var(--fs-14)", lineHeight: 1.6 };
  return (
    <main style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 640 }}>
      <PageHeader title="Security" info="Choose your own password and set up two-factor authentication for signing in to the portal." />

      {status?.required && !status?.enabled && !status?.disabled && (
        <StatusBanner tone="warning" title="Two-factor authentication is required">Set it up below to continue using the portal.</StatusBanner>
      )}

      <PasswordCard userId={status?.user ?? null} label={status?.user ? USERS[status.user as UserId]?.label : undefined} />

      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
          <div>
            <div style={{ fontSize: 16, fontWeight: 800 }}>Two-factor authentication</div>
            <div className="muted small" style={{ marginTop: 2 }}>
              A 6-digit code from your authenticator app (Authy, Google/Microsoft Authenticator) at login.
            </div>
          </div>
          <Pill tone={status?.enabled ? TONE_GREEN : TONE_NEUTRAL}>{status?.enabled ? "ON" : "OFF"}</Pill>
        </div>

        {status?.disabled && (
          <StatusBanner compact tone="info" title="2FA is globally disabled">
            Set by the <code>SITE_2FA_DISABLED</code> env var — enrollment won&apos;t be enforced until that&apos;s removed.
          </StatusBanner>
        )}

        {msg && <StatusBanner compact tone={/^(Enter|Could not|That code|Start)/.test(msg) ? "danger" : "success"} title={msg} />}

        {!enroll && !status?.enabled && (
          <button className="btn primary" disabled={busy} onClick={startEnroll} style={{ alignSelf: "flex-start", fontSize: "var(--fs-14)", padding: "9px 16px", fontWeight: 700 }}>
            Set up two-factor authentication
          </button>
        )}

        {!enroll && status?.enabled && (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <input value={currentCode} onChange={(e) => setCurrentCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode="numeric" placeholder="Current code" aria-label="Current 6-digit code"
              style={{ width: 150, textAlign: "center", letterSpacing: 2 }} />
            <button className="btn" disabled={busy || currentCode.length !== 6} onClick={startEnroll} style={{ fontSize: "var(--fs-13)", padding: "8px 14px", fontWeight: 700 }}>Re-enroll (new device)</button>
            <button className="btn" disabled={busy || currentCode.length !== 6} onClick={disable} style={{ fontSize: "var(--fs-13)", padding: "8px 14px", fontWeight: 700, borderColor: "var(--tint-red-line, rgba(180,35,24,0.45))", color: "var(--c-b42318)" }}>Turn off</button>
          </div>
        )}

        {enroll && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <ol style={{ ...step, margin: 0, paddingLeft: 18 }}>
              <li>
                Install <b>Authy</b> on your phone if you don&apos;t have it:{" "}
                <a href="https://apps.apple.com/app/twilio-authy/id494168017" target="_blank" rel="noreferrer">iPhone (App Store)</a>
                {" · "}
                <a href="https://play.google.com/store/apps/details?id=com.authy.authy" target="_blank" rel="noreferrer">Android (Google Play)</a>
              </li>
              <li>Open Authy → <b>＋ Add Account</b> <ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /> <b>Scan QR Code</b>.</li>
              <li>Scan the QR code below. (No camera? Tap <b>Enter key manually</b> and type the key shown.)</li>
              <li>Authy now shows a 6-digit code for &ldquo;KCP Portal&rdquo; that changes every 30 seconds.</li>
              <li>Type that current code below and press <b>Confirm &amp; turn on</b>.</li>
            </ol>
            <div style={{ display: "flex", gap: 16, alignItems: "center", flexWrap: "wrap" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={enroll.qrDataUrl} alt="2FA QR code" width={180} height={180} style={{ border: "1px solid var(--border)", borderRadius: 8 }} />
              <div>
                <div className="muted small" style={{ fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em" }}>Manual key</div>
                <code style={{ fontSize: "var(--fs-14)", letterSpacing: 1 }}>{enroll.manualKey}</code>
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                inputMode="numeric" placeholder="123456" autoFocus
                style={{ fontSize: 18, letterSpacing: 4, width: 130, textAlign: "center" }} />
              <button className="btn primary" disabled={busy || code.length !== 6} onClick={confirm} style={{ fontSize: "var(--fs-14)", padding: "9px 16px", fontWeight: 700 }}>Confirm & turn on</button>
            </div>
          </div>
        )}
      </div>
      {reqUsers && (
        <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 800 }}>Require two-factor (admin)</div>
            <div className="muted small" style={{ marginTop: 2 }}>
              A required user is walked through setup automatically the next time they log in — no manual onboarding.
            </div>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {reqUsers.map((u) => (
              <div key={u.id} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: "var(--fs-14)" }}>
                <label style={{ display: "flex", alignItems: "center", gap: 10, cursor: "pointer", flex: 1 }}>
                  <input type="checkbox" checked={u.required} onChange={(e) => toggleRequired(u.id, e.target.checked)} />
                  <span style={{ fontWeight: 600 }}>{u.label}</span>
                  <span className="muted small">{u.id}</span>
                </label>
                <button className="btn sm" onClick={() => resetUser(u.id, u.label)}>Reset 2FA</button>
              </div>
            ))}
          </div>
        </div>
      )}

      <PasswordResetCard />

      <AuditKeyCard />

      <p className="muted small" style={{ margin: 0 }}>Lost your device? Ask an admin to reset your two-factor, then set it up again.</p>
    </main>
  );
}
