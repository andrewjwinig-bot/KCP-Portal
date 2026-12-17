"use client";

// THE MONTHLY FIX LIST, ON DEMAND (owner, 12/17/26: "let me preview the list
// before sending … just show me the list in here"). Each person's list off the
// current roll, item by item, then sent to Harry / Nancy once read.
// Drew / admin only (the route checks the signed-in login).

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, Send } from "lucide-react";
import { StatusBanner } from "@/app/components/StatusBanner";
import LoadingState from "@/app/components/LoadingState";

type Issue = { unitRef: string; suite: string; tenant: string; text: string };
type List = { group: "sc" | "office"; person: string; items: number; suites: number; sentAt: string | null; props: { code: string; name: string; issues: Issue[] }[] };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const monthLabel = (ym: string) => { const [y, m] = ym.split("-").map(Number); return `${MONTHS[m - 1]} ${y}`; };
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function FixListModal({ onClose }: { onClose: () => void }) {
  const [data, setData] = useState<{ month: string; lists: List[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [confirm, setConfirm] = useState<List | null>(null);
  const [open, setOpen] = useState<string | null>(null);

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

  const send = (l: List) => post({ action: "send", group: l.group }, l.group).then(() => {
    setConfirm(null); setNote({ tone: "success", text: `Sent to ${l.person}, Bcc you.` }); load();
  }).catch((e) => { setConfirm(null); setNote({ tone: "danger", text: String(e.message ?? e) }); });

  const body = (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 120, background: "var(--scrim)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "90px 16px", overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Fix lists"
        style={{ background: "var(--card)", borderRadius: 12, width: "100%", maxWidth: 820, boxShadow: "0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>Skyline Fix Lists{data ? ` · ${monthLabel(data.month)}` : ""}</div>
            <div className="muted" style={{ fontSize: "var(--fs-14)", marginTop: 2 }}>From the current rent roll · read each list, then send it</div>
          </div>
          <button type="button" className="btn sm" onClick={onClose}>Close</button>
        </div>
        <div style={{ padding: "12px 18px 18px", display: "grid", gap: 12 }}>
          {error ? <StatusBanner tone="danger" compact title="Couldn't load">{error}</StatusBanner>
            : !data ? <LoadingState status="Checking the rent roll" card={false} rows={2} />
            : <>
              {data.lists.map((l) => (
                <div key={l.group} style={{ borderBottom: "1px solid var(--hairline)" }}>
                <div className="task-row" style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 2px" }}>
                  <button type="button" onClick={() => setOpen(open === l.group ? null : l.group)} disabled={!l.items}
                    style={{ flex: 1, minWidth: 0, display: "flex", gap: 8, alignItems: "flex-start", background: "none", border: 0, padding: 0, textAlign: "left", cursor: l.items ? "pointer" : "default", font: "inherit", color: "inherit" }}>
                  {l.items ? (open === l.group ? <ChevronDown size={20} strokeWidth={1.75} aria-hidden style={{ marginTop: 1 }} /> : <ChevronRight size={20} strokeWidth={1.75} aria-hidden style={{ marginTop: 1 }} />) : <span style={{ width: 20 }} />}
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 16, fontWeight: 600 }}>{l.person} · {l.items ? `${l.items} item${l.items === 1 ? "" : "s"} to fix` : "Nothing to fix"}</div>
                    <div className="muted" style={{ fontSize: "var(--fs-14)" }}>
                      {l.suites} suites checked{l.sentAt ? ` · last sent ${when(l.sentAt)}` : " · not sent"}
                    </div>
                  </div>
                  </button>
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
                {open === l.group && (
                  <div style={{ padding: "0 2px 12px 30px", display: "grid", gap: 12 }}>
                    {l.props.filter((p) => p.issues.length).map((p) => (
                      <div key={p.code}>
                        <div style={{ fontSize: "var(--fs-14)", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.04em", marginBottom: 4 }}>{p.code} · {p.name}</div>
                        {p.issues.map((i, k) => (
                          <div key={k} style={{ display: "flex", gap: 12, padding: "7px 0", borderTop: k ? "1px solid var(--hairline)" : undefined }}>
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <a className="text-link" href={`/units/${encodeURIComponent(i.unitRef)}`} target="_blank" rel="noreferrer" style={{ fontWeight: 600 }}>{i.tenant}</a>
                              <div style={{ fontSize: "var(--fs-14)" }}>{i.text}</div>
                            </div>
                            <code style={{ fontSize: "var(--fs-13)", whiteSpace: "nowrap" }}>{i.unitRef}</code>
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
                </div>
              ))}
              {note && <StatusBanner tone={note.tone} compact title={note.tone === "success" ? "Done" : "Not sent"}>{note.text}</StatusBanner>}
            </>}
        </div>
      </div>
    </div>
  );
  return createPortal(body, document.body);
}
