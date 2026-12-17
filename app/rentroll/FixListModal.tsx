"use client";

// THE MONTHLY FIX LIST, ON DEMAND (owner, 12/17/26: "can you send it to me
// first so i can review"). Each person's list off the current roll: email
// both to Drew as a preview, then send each to Harry / Nancy once read.
// Drew / admin only (the route checks the signed-in login).

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Mail, Send } from "lucide-react";
import { StatusBanner } from "@/app/components/StatusBanner";
import LoadingState from "@/app/components/LoadingState";

type List = { group: "sc" | "office"; person: string; items: number; suites: number; sentAt: string | null };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthLabel = (ym: string) => { const [y, m] = ym.split("-").map(Number); return `${MONTHS[m - 1]} ${y}`; };
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function FixListModal({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<{ month: string; lists: List[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [confirm, setConfirm] = useState<List | null>(null);

  const load = () => fetch("/api/rentroll/fix-list", { cache: "no-store" })
    .then(async (r) => { const j = await r.json(); if (!r.ok) throw new Error(j.error ?? "Couldn't read the rent roll"); setData(j); })
    .catch((e) => setError(String(e.message ?? e)));
  useEffect(() => { load(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const post = async (body: object, key: string) => {
    setBusy(key); setNote(null);
    try {
      const r = await fetch("/api/rentroll/fix-list", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Not sent");
      return j;
    } finally { setBusy(null); }
  };

  const preview = () => post({ action: "preview" }, "preview").then((j) => {
    const failed = (j.results ?? []).filter((x: any) => !x.ok);
    const sent = (j.results ?? []).filter((x: any) => x.ok && x.items);
    setNote(failed.length ? { tone: "danger", text: `Not sent: ${failed.map((x: any) => x.error).join("; ")}` }
      : { tone: "success", text: sent.length ? `Sent to you — ${sent.length} email${sent.length === 1 ? "" : "s"}, marked PREVIEW.` : "Nothing to fix, so nothing was sent." });
  }).catch((e) => setNote({ tone: "danger", text: String(e.message ?? e) }));

  const send = (l: List) => post({ action: "send", group: l.group }, l.group).then(() => {
    setConfirm(null); setNote({ tone: "success", text: `Sent to ${l.person}, Bcc you.` }); load();
  }).catch((e) => { setConfirm(null); setNote({ tone: "danger", text: String(e.message ?? e) }); });

  const body = (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 120, background: "var(--scrim)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "90px 16px", overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Fix lists"
        style={{ background: "var(--card)", borderRadius: 12, width: "100%", maxWidth: 620, boxShadow: "0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>Skyline Fix Lists{data ? ` · ${monthLabel(data.month)}` : ""}</div>
            <div className="muted" style={{ fontSize: "var(--fs-14)", marginTop: 2 }}>From the current rent roll · preview to you first, then send</div>
          </div>
          <button type="button" className="btn sm" onClick={onClose}>Close</button>
        </div>
        <div style={{ padding: "12px 18px 18px", display: "grid", gap: 12 }}>
          {error ? <StatusBanner tone="danger" compact title="Couldn't load">{error}</StatusBanner>
            : !data ? <LoadingState status="Checking the rent roll" card={false} rows={2} />
            : <>
              {data.lists.map((l) => (
                <div key={l.group} className="task-row" style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 2px", borderBottom: "1px solid var(--hairline)" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 16, fontWeight: 600 }}>{l.person} · {l.items ? `${l.items} item${l.items === 1 ? "" : "s"} to fix` : "Nothing to fix"}</div>
                    <div className="muted" style={{ fontSize: "var(--fs-14)" }}>
                      {l.suites} suites checked{l.sentAt ? ` · last sent ${when(l.sentAt)}` : " · not sent"}
                    </div>
                  </div>
                  {confirm?.group === l.group ? (
                    <span style={{ display: "inline-flex", gap: 6 }}>
                      <button type="button" className="btn sm primary" disabled={!!busy} onClick={() => send(l)}>{busy === l.group ? "Sending" : `Send ${l.items} to ${l.person}`}</button>
                      <button type="button" className="btn sm" disabled={!!busy} onClick={() => setConfirm(null)}>Cancel</button>
                    </span>
                  ) : (
                    <button type="button" className="btn sm" disabled={!l.items || !!busy} onClick={() => setConfirm(l)}>
                      <Send size={16} strokeWidth={1.75} aria-hidden />Send to {l.person}
                    </button>
                  )}
                </div>
              ))}
              {note && <StatusBanner tone={note.tone} compact title={note.tone === "success" ? "Done" : "Not sent"}>{note.text}</StatusBanner>}
              <div style={{ display: "flex", justifyContent: "flex-end" }}>
                <button type="button" className="btn primary" disabled={!!busy || !data.lists.some((l) => l.items)} onClick={preview}>
                  <Mail size={16} strokeWidth={1.75} aria-hidden />{busy === "preview" ? "Sending" : "Email Me a Preview"}
                </button>
              </div>
            </>}
        </div>
      </div>
    </div>
  );
  return createPortal(body, document.body);
}
