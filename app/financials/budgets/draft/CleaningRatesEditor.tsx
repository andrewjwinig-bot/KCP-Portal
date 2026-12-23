"use client";
// The office cleaning rates (cleaningRates.ts) — an ⓘ on the Cleaning &
// Supplies line: hover for the rates in use, click (budget authors) to type
// new ones. One set per budget year, for EVERY office building (owner: "these
// should apply to all the office buildings but allow us to edit the input
// rates"). A blank field goes back to its default — 2026's rate, held flat.

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { HoverCard } from "@/app/components/HoverCard";
import { SourceIconButton } from "./SourceIcon";
import { titleName } from "@/app/components/LastImported";
import type { CleaningBudget, CleaningRateKey } from "@/lib/financials/budgets/cleaningRates";

const FIELDS: { key: CleaningRateKey; label: string; unit: string; dp: number }[] = [
  { key: "cleaning", label: "Cleaning", unit: "$/SF/mo · occupied", dp: 4 },
  { key: "supply", label: "Supply", unit: "$/SF/mo · occupied", dp: 4 },
  { key: "vacant", label: "Vacant space", unit: "$/SF/mo · vacant", dp: 4 },
  { key: "porter", label: "Porter", unit: "$/mo · both parks", dp: 2 },
];

const fmt = (n: number, dp: number) => (dp === 2 ? "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "$" + n.toFixed(dp));
const secLabel: React.CSSProperties = { fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" };

export function CleaningRatesEditor({ c, year, canEdit, onSaved }: { c: CleaningBudget; year: number; canEdit: boolean; onSaved: () => void }) {
  const [open, setOpen] = useState(false);
  const r = c.rates;
  const rows = [
    ...FIELDS.map((f) => ({ label: `${f.label}${r.typed.includes(f.key) ? " · typed" : ""}`, value: fmt(r[f.key], f.dp) })),
    { label: `This building's porter (${(c.porterShare * 100).toFixed(2)}%)`, value: fmt(c.porterMonthly, 2) },
  ];
  return (
    <>
      <HoverCard title={`Cleaning Rates · ${year}`} rows={rows}
        footer={canEdit ? { label: "Click to change", value: "every office building" } : { label: "Default", value: "2026 rate, held flat" }} width={320} help={false}>
        <SourceIconButton kind="info" label={canEdit ? "Edit the cleaning rates" : "Cleaning rates"} onClick={canEdit ? () => setOpen(true) : undefined} />
      </HoverCard>
      {open && <RatesDialog c={c} year={year} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); onSaved(); }} />}
    </>
  );
}

function RatesDialog({ c, year, onClose, onSaved }: { c: CleaningBudget; year: number; onClose: () => void; onSaved: () => void }) {
  const r = c.rates;
  const [vals, setVals] = useState<Record<CleaningRateKey, string>>(() => Object.fromEntries(
    FIELDS.map((f) => [f.key, r.typed.includes(f.key) ? String(r[f.key]) : ""])) as Record<CleaningRateKey, string>);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = async (reset = false) => {
    const body: Record<string, unknown> = { year };
    for (const f of FIELDS) {
      const t = reset ? "" : vals[f.key].replace(/[$,\s]/g, "");
      if (t === "") { body[f.key] = null; continue; }
      const n = Number(t);
      if (!Number.isFinite(n) || n < 0) { setErr(`${f.label} must be a number, $0 or more.`); return; }
      body[f.key] = n;
    }
    setBusy(true); setErr(null);
    const res = await fetch("/api/financials/budgets/cleaning-rates", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    }).then((x) => x.json()).catch(() => ({ error: "Couldn't save — check your connection." }));
    setBusy(false);
    if (res.error) setErr(res.error); else onSaved();
  };

  const body = (
    <div className="modalOverlay" onClick={onClose} style={{ zIndex: 120, padding: "80px 16px", overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Cleaning rates"
        style={{ background: "var(--card)", borderRadius: 12, width: "100%", maxWidth: 480, boxShadow: "0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
          <div>
            <div style={secLabel}>Every office building · {year}</div>
            <div style={{ fontSize: 17, fontWeight: 800, marginTop: 2 }}>Cleaning Rates</div>
          </div>
          <button type="button" className="btn sm" onClick={onClose}>Cancel</button>
        </div>
        <div style={{ padding: "14px 18px", display: "grid", gap: 12 }}>
          {FIELDS.map((f) => (
            <label key={f.key} style={{ display: "grid", gridTemplateColumns: "1fr 150px", alignItems: "center", gap: 10 }}>
              <span>
                <span style={{ fontWeight: 700 }}>{f.label}</span>
                <span className="muted" style={{ display: "block", fontSize: "var(--fs-12)" }}>{f.unit} · default {fmt(r.defaults[f.key], f.dp)}</span>
              </span>
              <input value={vals[f.key]} inputMode="decimal" placeholder={r.defaults[f.key].toFixed(f.dp)} aria-label={`${f.label} rate`}
                onChange={(e) => setVals((v) => ({ ...v, [f.key]: e.target.value }))}
                onKeyDown={(e) => { if (e.key === "Enter") save(); }}
                style={{ textAlign: "right" }} />
            </label>
          ))}
          <div className="muted" style={{ fontSize: "var(--fs-12)" }}>
            Blank = default (the 2026 budgeted rate, held flat). Porter is split by each building&apos;s share.
            {r.by && <> Last set by {titleName(r.by)}.</>}
          </div>
          {err && <div style={{ color: "var(--c-b91c1c)", fontWeight: 700, fontSize: "var(--fs-13)" }}>{err}</div>}
          <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
            <span>{r.typed.length > 0 && <button type="button" className="btn sm" disabled={busy} onClick={() => save(true)}>Back to defaults</button>}</span>
            <button type="button" className="btn sm primary" disabled={busy} onClick={() => save()}>{busy ? "Saving…" : "Save rates"}</button>
          </div>
        </div>
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(body, document.body) : null;
}
