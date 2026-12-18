"use client";

// A subdivide study's FIT-OUT ESTIMATE (lib/testfits/fitoutCost.ts): what the
// study's walls, doors, finishes and added suites cost, the cost a rentable SF
// and the months of rent it takes to earn back. Rates are one set for every
// suite (Rates…, Drew / Alison / admin); the asking rent is the suite's own,
// starting from its last tenant's $/SF.

import { useEffect, useMemo, useState } from "react";
import { Settings2, X } from "lucide-react";
import { StatPill } from "@/app/components/Pill";
import { th, td, thL, tdL } from "@/app/components/tableStyles";
import { FITOUT_RATE_FIELDS, estimateFitout, type FitoutChanges, type FitoutEstimate, type FitoutRates } from "@/lib/testfits/fitoutCost";

export type FitoutSettings = { rates: FitoutRates; rentPsf: number | null; ratesSavedBy?: string | null; ratesSavedAt?: string | null };

const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const rate = (n: number) => n % 1 ? n.toFixed(2) : n.toLocaleString("en-US");

export function useFitoutEstimate(
  changes: FitoutChanges | null,
  suites: { usable: number; rsf: number }[],
  settings: FitoutSettings | null,
  rentPsf: number | null,
  suiteRsf: number | null,
): FitoutEstimate | null {
  return useMemo(() => settings ? estimateFitout(changes, suites, settings.rates, { suiteRsf, rentPsf }) : null,
    [changes, suites, settings, rentPsf, suiteRsf]);
}

export default function FitoutEstimateCard({ unitRef, estimate, settings, rentPsf, rentFromLast, editable, onRent, onRates }: {
  unitRef: string;
  estimate: FitoutEstimate;
  settings: FitoutSettings;
  /** The asking rent in use: the suite's own, else its last tenant's. */
  rentPsf: number | null;
  rentFromLast: boolean;
  editable: boolean;
  onRent: (v: number) => void;
  onRates: (r: FitoutRates) => Promise<string | null>;
}) {
  const [rentText, setRentText] = useState(rentPsf ? String(rentPsf) : "");
  useEffect(() => { setRentText(rentPsf ? String(rentPsf) : ""); }, [rentPsf, unitRef]);
  const [open, setOpen] = useState(false);
  const commitRent = () => {
    const v = Number(rentText.replace(/[$,\s]/g, ""));
    if (Number.isFinite(v) && v > 0 && v !== rentPsf) onRent(v);
  };
  const e = estimate;
  return (
    <div style={{ marginTop: 22 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div style={{ fontSize: 17, fontWeight: 700 }}>Fit-Out Estimate</div>
        <div style={{ flex: 1 }} />
        <label style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: "var(--fs-14)" }}>
          Asking rent
          <input value={rentText} inputMode="decimal" placeholder="$/SF" aria-label="Asking rent a square foot a year"
            disabled={!editable} onChange={(ev) => setRentText(ev.target.value)} onBlur={commitRent}
            onKeyDown={(ev) => { if (ev.key === "Enter") commitRent(); }}
            style={{ width: 90, textAlign: "right", background: editable ? "var(--input-cell)" : undefined }} />
          <span className="muted">$/SF/yr</span>
        </label>
        {editable && (
          <button type="button" className="btn sm" onClick={() => setOpen(true)}>
            <Settings2 size={16} strokeWidth={1.75} /> Rates
          </button>
        )}
      </div>
      {rentFromLast && (
        <div className="muted" style={{ fontSize: "var(--fs-13)", marginTop: 4, textAlign: "right" }}>The last tenant's rate — type the asking rent to replace it</div>
      )}

      <div className="pills" style={{ marginTop: 12 }}>
        <StatPill label="Est. Cost" value={money(e.total)} sub={`incl. ${settings.rates.contingencyPct}% contingency`} total />
        <StatPill label="Cost / SF" value={e.perRsf != null ? `$${e.perRsf.toFixed(2)}` : "—"} sub="over the suite's SF" />
        <StatPill label="Rent / Yr" value={e.annualRent != null ? money(e.annualRent) : "—"} sub={rentPsf ? `new suites at $${rate(rentPsf)}/SF` : "type the asking rent"} />
        <StatPill label="Payback" value={e.months != null ? `${e.months.toLocaleString("en-US")} mo` : "—"} sub="months of rent to earn back" />
      </div>

      <div style={{ overflowX: "auto", marginTop: 10 }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr><th style={thL}>Item</th><th style={th}>Quantity</th><th style={th}>Cost</th></tr></thead>
          <tbody>
            {e.lines.map((l) => (
              <tr key={l.label} className="task-row"><td style={tdL}>{l.label}</td><td style={{ ...td, color: "var(--muted)" }}>{l.qty}</td><td style={td}>{Math.round(l.amount).toLocaleString("en-US")}</td></tr>
            ))}
            <tr className="task-row"><td style={tdL}>Contingency</td><td style={{ ...td, color: "var(--muted)" }}>{settings.rates.contingencyPct}%</td><td style={td}>{e.contingency.toLocaleString("en-US")}</td></tr>
            <tr>
              <td style={{ ...tdL, fontWeight: 700, borderTop: "2px solid var(--border)" }}>Total</td>
              <td style={{ ...td, borderTop: "2px solid var(--border)" }} />
              <td style={{ ...td, fontWeight: 700, borderTop: "2px solid var(--border)" }}>{money(e.total)}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <div className="muted" style={{ fontSize: "var(--fs-13)", marginTop: 8 }}>
        Rough estimate for discussion — get bids before committing. Walls and doors are measured off the study; paint and carpet cover the new suites' usable SF.
      </div>

      {open && <RatesDialog rates={settings.rates} onClose={() => setOpen(false)} onSave={onRates} />}
    </div>
  );
}

function RatesDialog({ rates, onClose, onSave }: { rates: FitoutRates; onClose: () => void; onSave: (r: FitoutRates) => Promise<string | null> }) {
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(rates).map(([k, x]) => [k, String(x)])));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true); setErr(null);
    const next = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, Number(String(x).replace(/[$,\s]/g, ""))])) as FitoutRates;
    const e = await onSave(next);
    setBusy(false);
    if (e) setErr(e); else onClose();
  };
  return (
    <div className="modalOverlay" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Fit-out rates" onClick={(e) => e.stopPropagation()} style={{ width: "min(520px, 100%)", marginTop: "8vh", padding: 20 }}>
        <div className="modalHeader">
          <div style={{ fontSize: 17, fontWeight: 700 }}>Fit-Out Rates</div>
          <button type="button" className="btn sm" aria-label="Close" onClick={onClose}><X size={16} strokeWidth={1.75} /></button>
        </div>
        <div className="muted" style={{ fontSize: "var(--fs-13)", margin: "4px 0 12px" }}>One set of rates for every suite's studies.</div>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <tbody>
            {FITOUT_RATE_FIELDS.map((f) => (
              <tr key={f.key} className="task-row">
                <td style={tdL}>{f.label}</td>
                <td style={{ ...td, color: "var(--muted)" }}>{f.unit}</td>
                <td style={{ ...td, width: 120 }}>
                  <input value={v[f.key]} inputMode="decimal" aria-label={`${f.label} ${f.unit}`}
                    onChange={(e) => setV((o) => ({ ...o, [f.key]: e.target.value }))}
                    style={{ width: 100, textAlign: "right", background: "var(--input-cell)" }} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {err && <div style={{ color: "var(--c-b42318)", marginTop: 10, fontSize: "var(--fs-14)" }}>{err}</div>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn primary" disabled={busy} onClick={save}>{busy ? "Saving…" : "Save Rates"}</button>
        </div>
      </div>
    </div>
  );
}
