"use client";

// WHAT A RENT ROLL IMPORT CHANGED (owner, 12/2026: "do the same for the rent
// roll import"). Opens after an import lands, and again from "What changed"
// on the page. The comparison is the import route's (lib/rentroll/
// importDiff.ts): each property in the file against the roll the portal was
// showing for it just before.

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { StatPill } from "@/app/components/Pill";
import { StatusBanner } from "@/app/components/StatusBanner";
import { propertyLabel } from "@/app/components/HeaderSelect";
import { th, thL, td, tdL } from "@/app/components/tableStyles";
import { PROPERTY_DEFS } from "@/lib/properties/data";
import type { RollChanges, RollChangeKind } from "@/lib/rentroll/importDiff";

const NAME = new Map(PROPERTY_DEFS.map((p) => [p.id, p.name]));
const num = (v: number) => (Math.abs(v) < 0.5 ? "—" : v < 0 ? `(${Math.abs(Math.round(v)).toLocaleString("en-US")})` : Math.round(v).toLocaleString("en-US"));
const usd = (v: number) => `${v < 0 ? "−" : ""}$${Math.abs(Math.round(v)).toLocaleString("en-US")}`;
const signed = (v: number) => (Math.abs(v) < 0.5 ? "—" : `${v > 0 ? "+" : "−"}${Math.abs(Math.round(v)).toLocaleString("en-US")}`);
const tone = (v: number) => (v > 0.5 ? "var(--c-067647)" : v < -0.5 ? "var(--c-b42318)" : "var(--muted)");
const pct = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toFixed(1)}%` : "—");
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

const KIND: Record<RollChangeKind, { label: string; color: string }> = {
  "new-tenant": { label: "New Tenant", color: "var(--c-067647)" },
  replaced: { label: "New Tenant", color: "var(--c-067647)" },
  vacated: { label: "Vacated", color: "var(--c-b54708)" },
  renewed: { label: "Renewed", color: "var(--brand)" },
  changed: { label: "Changed", color: "var(--muted)" },
  added: { label: "Added", color: "var(--muted)" },
  removed: { label: "Removed", color: "var(--c-b42318)" },
};

export function RentRollChangesModal({ changes, onClose }: { changes: RollChanges; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const count = (...k: RollChangeKind[]) => changes.suites.filter((s) => k.includes(s.kind)).length;
  const none = !changes.suites.length && !changes.properties.some((p) => p.isNew);
  const change = changes.grossAfter - changes.grossBefore;

  const body = (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 120, background: "var(--scrim)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "70px 16px", overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="What changed in the Rent Roll"
        style={{ background: "var(--card)", borderRadius: 12, width: "100%", maxWidth: 980, boxShadow: "0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>What Changed in the Rent Roll</div>
            <div className="muted" style={{ fontSize: "var(--fs-14)", marginTop: 2 }}>
              Imported {when(changes.at)}{changes.by ? ` by ${changes.by}` : ""} · each property in the file against the roll shown before it
            </div>
          </div>
          <button type="button" className="btn sm" onClick={onClose}>Close</button>
        </div>

        <div style={{ padding: "14px 18px 18px", display: "grid", gap: 14 }}>
          {none ? (
            <StatusBanner tone="success" compact title="No changes">
              Every suite in the file reads as it did before the import.
            </StatusBanner>
          ) : (
            <>
              <div className="pills" style={{ justifyContent: "flex-start" }}>
                <StatPill label="Gross rent · before" value={`${usd(changes.grossBefore)}/mo`} sub="properties in the file" />
                <StatPill label="Gross rent · now" value={`${usd(changes.grossAfter)}/mo`} />
                <StatPill label="Change" value={`${change >= 0 ? "+" : "−"}${usd(Math.abs(change))}/mo`} accent={tone(change)} />
                <StatPill label="Suites changed" value={String(changes.suites.length)}
                  sub={`${count("new-tenant", "replaced")} new · ${count("vacated")} vacated · ${count("renewed")} renewed`} />
              </div>

              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th style={thL}>Suite</th>
                      <th style={thL}>What Changed</th>
                      <th style={th}>Before / mo</th>
                      <th style={th}>Now / mo</th>
                      <th style={th}>Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {changes.properties.map((p) => {
                      const suites = changes.suites.filter((s) => s.propertyCode === p.propertyCode);
                      return (
                        <PropertyBlock key={p.propertyCode} p={p} suites={suites} />
                      );
                    })}
                    <tr style={{ fontWeight: 800 }}>
                      <td style={{ ...tdL, borderTop: "2px solid var(--border)" }} colSpan={2}>Total</td>
                      <td style={{ ...td, borderTop: "2px solid var(--border)" }}>${num(changes.grossBefore)}</td>
                      <td style={{ ...td, borderTop: "2px solid var(--border)" }}>${num(changes.grossAfter)}</td>
                      <td style={{ ...td, borderTop: "2px solid var(--border)", color: tone(change) }}>{signed(change)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="muted" style={{ fontSize: "var(--fs-13)" }}>
                Monthly gross: base rent + CAM + RE tax + other. A tenant whose name only reads slightly differently is the same tenant.
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(body, document.body) : null;
}

function PropertyBlock({ p, suites }: { p: RollChanges["properties"][number]; suites: RollChanges["suites"] }) {
  const occ = p.isNew
    ? `New to the rent roll · ${pct(p.occupiedAfter, p.totalAfter)} occupied`
    : pct(p.occupiedBefore, p.totalBefore) === pct(p.occupiedAfter, p.totalAfter)
      ? `${pct(p.occupiedAfter, p.totalAfter)} occupied`
      : `Occupied ${pct(p.occupiedBefore, p.totalBefore)} → ${pct(p.occupiedAfter, p.totalAfter)}`;
  return (
    <>
      <tr style={{ background: "var(--canvas)" }}>
        <td style={{ ...tdL, fontWeight: 800 }} colSpan={2}>
          {propertyLabel(p.propertyCode, NAME.get(p.propertyCode))}
          <span className="muted" style={{ fontWeight: 500, fontSize: "var(--fs-13)" }}> · {occ}</span>
        </td>
        <td style={{ ...td, fontWeight: 700 }}>{num(p.grossBefore)}</td>
        <td style={{ ...td, fontWeight: 700 }}>{num(p.grossAfter)}</td>
        <td style={{ ...td, fontWeight: 700, color: tone(p.grossAfter - p.grossBefore) }}>{signed(p.grossAfter - p.grossBefore)}</td>
      </tr>
      {suites.map((s) => (
        <tr key={s.unitRef} className="task-row">
          <td style={{ ...tdL, whiteSpace: "normal", minWidth: 190 }}>
            <div style={{ fontWeight: 600 }}>{s.tenant || <span className="muted" style={{ fontStyle: "italic" }}>Vacant</span>}</div>
            <div style={{ fontSize: "var(--fs-12)" }}>
              <code style={{ fontSize: "var(--fs-12)" }}>{s.unitRef}</code>
              <span style={{ color: KIND[s.kind].color, fontWeight: 700 }}> · {KIND[s.kind].label}</span>
            </div>
          </td>
          <td style={{ ...tdL, whiteSpace: "normal", minWidth: 240 }}>
            {s.changes.map((c, i) => <div key={i}>{c}</div>)}
          </td>
          <td style={{ ...td, color: "var(--muted)" }}>{num(s.grossBefore)}</td>
          <td style={td}>{num(s.grossAfter)}</td>
          <td style={{ ...td, fontWeight: 700, color: tone(s.grossAfter - s.grossBefore) }}>{signed(s.grossAfter - s.grossBefore)}</td>
        </tr>
      ))}
    </>
  );
}
