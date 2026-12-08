"use client";

// THE REVIEW BEFORE THE SKYLINE IMPORT (owner, 12/2026: "how critical this is
// and how we need it to be right"). Every tenant the checks flag
// (`estimateReview.ts`) with what was found, in figures, and a sign-off —
// who, when, on which figures. A failed check needs a reason to sign off.
// The tie-out to the budget's recovery lines sits on top. While anything is
// open the Skyline import is held.

import { useState } from "react";
import { CircleCheck, TriangleAlert, ChevronDown, ChevronRight } from "lucide-react";
import { StatusBanner } from "@/app/components/StatusBanner";
import { gateText, tieText, TIE_KEY, type EstimateReview, type Gate, type Signoffs, type TenantReview } from "@/lib/financials/budgets/estimateReview";

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const RED = "var(--c-b42318)", AMBER = "var(--c-b54708)", GREEN = "var(--c-067647)";

export function EstimateReviewPanel({ review, gate, signoffs, canSign, busy, error, onSign, onClear, onOpenTenant }: {
  review: EstimateReview; gate: Gate; signoffs: Signoffs; canSign: boolean; busy: boolean; error: string | null;
  onSign: (key: string, fp: string, note: string, errors: boolean) => void;
  onClear: (key: string) => void;
  onOpenTenant: (unitRef: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const total = review.tenants.length;
  const tone = gate.errors > 0 || gate.tieOpen ? "danger" : gate.blocked ? "warning" : "success";
  const title = gate.blocked
    ? `Skyline import held — ${gateText(gate)}`
    : total ? `Reviewed — all ${total} flagged tenant${total === 1 ? "" : "s"} signed off; estimates tie to the budget` : "Every estimate checks out and ties to the budget";
  return (
    <div style={{ margin: "0 16px 10px" }}>
      <StatusBanner compact tone={tone} title={title}
        actions={(total > 0 || !review.tie.ties) ? (
          <button type="button" className="btn sm" onClick={() => setOpen((v) => !v)}>
            {open ? <ChevronDown size={16} strokeWidth={1.75} aria-hidden /> : <ChevronRight size={16} strokeWidth={1.75} aria-hidden />}
            {open ? "Hide review" : gate.blocked ? `Review ${gate.open.length + (gate.tieOpen ? 1 : 0)}` : "Show review"}
          </button>
        ) : undefined}>
        Each estimate recomputed a second way, checked against the budget lines and the rent roll, and tied to the recovery lines.
      </StatusBanner>
      {error && <div style={{ color: RED, fontSize: "var(--fs-13)", marginTop: 6 }}>{error}</div>}
      {open && (
        <div style={{ marginTop: 8, border: "1px solid var(--border)", borderRadius: 12 }}>
          <TieBlock review={review} gate={gate} signoffs={signoffs} canSign={canSign} busy={busy} onSign={onSign} onClear={onClear} />
          {review.tenants.map((t) => (
            <TenantBlock key={t.key} t={t} s={signoffs[t.key]} canSign={canSign} busy={busy} onSign={onSign} onClear={onClear} onOpen={() => onOpenTenant(t.unitRef)} />
          ))}
        </div>
      )}
    </div>
  );
}

function TieBlock({ review, gate, signoffs, canSign, busy, onSign, onClear }: {
  review: EstimateReview; gate: Gate; signoffs: Signoffs; canSign: boolean; busy: boolean;
  onSign: (key: string, fp: string, note: string, errors: boolean) => void; onClear: (key: string) => void;
}) {
  const s = signoffs[TIE_KEY];
  const accepted = !review.tie.ties && s?.fp === review.tie.fp;
  return (
    <div className="task-row" style={{ padding: "11px 14px", borderBottom: "1px solid var(--hairline)" }}>
      <div style={{ fontWeight: 700, fontSize: 15, display: "flex", alignItems: "center", gap: 8 }}>
        {review.tie.ties ? <CircleCheck size={16} strokeWidth={1.75} color={GREEN} aria-hidden /> : <TriangleAlert size={16} strokeWidth={1.75} color={accepted ? AMBER : RED} aria-hidden />}
        Tie-out to the budget&rsquo;s recovery lines (a year)
      </div>
      <div style={{ display: "grid", gap: 4, marginTop: 6, fontSize: "var(--fs-14)" }}>
        {review.tie.parts.map((p) => <div key={p.part} style={{ color: p.ties ? undefined : RED }}>{tieText(p)}</div>)}
      </div>
      {!review.tie.ties && (accepted
        ? <Signed s={s!} canSign={canSign} busy={busy} onClear={() => onClear(TIE_KEY)} label="Gap accepted" />
        : gate.tieOpen && canSign && <SignForm busy={busy} required label="Accept the gap" placeholder="Why the recovery lines differ from the estimates (required)"
            onSign={(note) => onSign(TIE_KEY, review.tie.fp, note, true)} />)}
    </div>
  );
}

function TenantBlock({ t, s, canSign, busy, onSign, onClear, onOpen }: {
  t: TenantReview; s?: Signoffs[string]; canSign: boolean; busy: boolean;
  onSign: (key: string, fp: string, note: string, errors: boolean) => void; onClear: (key: string) => void; onOpen: () => void;
}) {
  const errors = t.items.some((i) => i.severity === "error");
  const signed = s?.fp === t.fp;
  const stale = !!s && !signed;
  return (
    <div className="task-row" style={{ padding: "11px 14px", borderBottom: "1px solid var(--hairline)" }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="text-link" onClick={onOpen} style={{ fontWeight: 700, fontSize: 15 }}>{t.tenant || "Tenant"}</button>
        <code style={{ fontSize: "var(--fs-12)" }}>{t.unitRef}</code>
        {signed && <span style={{ color: GREEN, fontWeight: 700, fontSize: "var(--fs-13)" }}>Signed off</span>}
        {stale && <span style={{ color: AMBER, fontWeight: 700, fontSize: "var(--fs-13)" }}>Signed off on earlier figures — sign again</span>}
      </div>
      <ul style={{ margin: "6px 0 0", paddingLeft: 0, listStyle: "none", display: "grid", gap: 4 }}>
        {t.items.map((i, k) => (
          <li key={k} style={{ display: "flex", gap: 8, fontSize: "var(--fs-14)", lineHeight: 1.4 }}>
            <TriangleAlert size={16} strokeWidth={1.75} color={i.severity === "error" ? RED : AMBER} aria-hidden style={{ flexShrink: 0, marginTop: 2 }} />
            <span style={i.severity === "error" ? { color: RED } : undefined}>{i.severity === "error" ? <b>Check failed: </b> : null}{i.text}</span>
          </li>
        ))}
      </ul>
      {signed
        ? <Signed s={s!} canSign={canSign} busy={busy} onClear={() => onClear(t.key)} label="Signed off" />
        : canSign && <SignForm busy={busy} required={errors} label="Sign off"
            placeholder={errors ? "A check failed — why is the figure right? (required)" : "Note (optional)"}
            onSign={(note) => onSign(t.key, t.fp, note, errors)} />}
    </div>
  );
}

function Signed({ s, canSign, busy, onClear, label }: { s: Signoffs[string]; canSign: boolean; busy: boolean; onClear: () => void; label: string }) {
  return (
    <div className="muted" style={{ marginTop: 6, fontSize: "var(--fs-13)", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
      <CircleCheck size={16} strokeWidth={1.75} color={GREEN} aria-hidden />
      <span>{label} by {s.by} · {when(s.at)}{s.note ? ` — ${s.note}` : ""}</span>
      {canSign && <button type="button" className="text-link" disabled={busy} onClick={onClear}>Reopen</button>}
    </div>
  );
}

function SignForm({ busy, required, label, placeholder, onSign }: { busy: boolean; required: boolean; label: string; placeholder: string; onSign: (note: string) => void }) {
  const [note, setNote] = useState("");
  return (
    <div style={{ marginTop: 8, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder={placeholder} aria-label={placeholder} style={{ flex: "1 1 280px" }} />
      <button type="button" className="btn sm primary" disabled={busy || (required && !note.trim())} onClick={() => onSign(note.trim())}>{label}</button>
    </div>
  );
}
