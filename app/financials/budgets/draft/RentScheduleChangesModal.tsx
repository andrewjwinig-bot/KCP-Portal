"use client";

// WHAT A RENT SCHEDULE RE-IMPORT CHANGED (owner, 12/2026: "i just reran and
// reimported the Rent Schedule and i wish it had popped up and told me what
// changed"). Opens the moment a re-import lands, and again from "What changed"
// beside the import line. The comparison is the route's (inPlaceDiff.ts), kept
// on the record, so it reads the same after a refresh.

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { StatPill } from "@/app/components/Pill";
import { StatusBanner } from "@/app/components/StatusBanner";
import { propertyLabel } from "@/app/components/HeaderSelect";
import { th, thL, td, tdL } from "@/app/components/tableStyles";
import { PROPERTY_DEFS } from "@/lib/properties/data";
import type { InPlaceChanges } from "@/lib/financials/budgets/inPlaceDiff";

const NAME = new Map(PROPERTY_DEFS.map((p) => [p.id, p.name]));
const num = (v: number) => (Math.abs(v) < 0.5 ? "—" : v < 0 ? `(${Math.abs(Math.round(v)).toLocaleString("en-US")})` : Math.round(v).toLocaleString("en-US"));
const usd = (v: number) => `${v < 0 ? "−" : ""}$${Math.abs(Math.round(v)).toLocaleString("en-US")}`;
const signed = (v: number) => (Math.abs(v) < 0.5 ? "—" : `${v > 0 ? "+" : "−"}${Math.abs(Math.round(v)).toLocaleString("en-US")}`);
const tone = (v: number) => (v > 0.5 ? "var(--c-067647)" : v < -0.5 ? "var(--c-b42318)" : "var(--muted)");
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" });

export function RentScheduleChangesModal({ changes, year, propertyCode, importedAt, onClose }: {
  changes: InPlaceChanges; year: number; propertyCode: string | null; importedAt: string; onClose: () => void;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const here = propertyCode?.toUpperCase() ?? null;
  // The property being worked on first, then the rest in code order.
  const props = [...changes.properties].sort((a, b) => (a.propertyCode === here ? -1 : b.propertyCode === here ? 1 : a.propertyCode.localeCompare(b.propertyCode)));
  const prev = changes.previous;
  const none = !changes.suites.length && !changes.propertiesAdded.length && !changes.propertiesRemoved.length;

  const body = (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 120, background: "var(--scrim)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "70px 16px", overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label="What changed in the Rent Schedule"
        style={{ background: "var(--card)", borderRadius: 12, width: "100%", maxWidth: 940, boxShadow: "0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 800 }}>What Changed in the {year} Rent Schedule</div>
            <div className="muted" style={{ fontSize: "var(--fs-14)", marginTop: 2 }}>
              Imported {when(importedAt)} · compared with the import of {when(prev.importedAt)}{prev.importedBy && prev.importedBy !== "Unknown" ? ` by ${prev.importedBy}` : ""}
            </div>
          </div>
          <button type="button" className="btn sm" onClick={onClose}>Close</button>
        </div>

        <div style={{ padding: "14px 18px 18px", display: "grid", gap: 14 }}>
          {none ? (
            <StatusBanner tone="success" compact title="No changes">
              Every suite&rsquo;s rent is the same as in the import it replaced.
            </StatusBanner>
          ) : (
            <>
              <div className="pills" style={{ justifyContent: "flex-start" }}>
                <StatPill label={`${year} rent · before`} value={usd(changes.before)} />
                <StatPill label={`${year} rent · now`} value={usd(changes.after)} />
                <StatPill label="Change" value={`${changes.change >= 0 ? "+" : "−"}${usd(Math.abs(changes.change))}`} accent={tone(changes.change)} />
                <StatPill label="Suites changed" value={String(changes.suites.length)}
                  sub={[["added", "new"], ["removed", "gone"], ["changed", "changed"]].map(([k, w]) => `${changes.suites.filter((s) => s.kind === k).length} ${w}`).join(" · ")} />
              </div>

              {changes.propertiesRemoved.length > 0 && (
                <StatusBanner tone="danger" compact title={`Not in this export: ${changes.propertiesRemoved.map((c) => propertyLabel(c, NAME.get(c))).join(", ")}`}>
                  The last run carried {changes.propertiesRemoved.length === 1 ? "it" : "them"} — re-run across every centre, or it reads as no rent.
                </StatusBanner>
              )}
              {changes.propertiesAdded.length > 0 && (
                <StatusBanner tone="info" compact title={`New in this export: ${changes.propertiesAdded.map((c) => propertyLabel(c, NAME.get(c))).join(", ")}`} />
              )}

              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse" }}>
                  <thead>
                    <tr>
                      <th style={thL}>Suite</th>
                      <th style={thL}>What Changed</th>
                      <th style={th}>Before</th>
                      <th style={th}>Now</th>
                      <th style={th}>Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {props.map((p) => (
                      <PropertyRows key={p.propertyCode} p={p} suites={changes.suites.filter((s) => s.propertyCode === p.propertyCode)} />
                    ))}
                    <tr style={{ fontWeight: 800 }}>
                      <td style={{ ...tdL, borderTop: "2px solid var(--border)" }} colSpan={2}>Total</td>
                      <td style={{ ...td, borderTop: "2px solid var(--border)" }}>${num(changes.before)}</td>
                      <td style={{ ...td, borderTop: "2px solid var(--border)" }}>${num(changes.after)}</td>
                      <td style={{ ...td, borderTop: "2px solid var(--border)", color: tone(changes.change) }}>{signed(changes.change)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <div className="muted" style={{ fontSize: "var(--fs-13)" }}>
                Annual rent in the schedule, every charge code summed. The budget&rsquo;s rent and the leasing calls already read the new import.
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(body, document.body) : null;
}

function PropertyRows({ p, suites }: { p: InPlaceChanges["properties"][number]; suites: InPlaceChanges["suites"] }) {
  return (
    <>
      <tr style={{ background: "var(--canvas)" }}>
        <td style={{ ...tdL, fontWeight: 800 }} colSpan={2}>{propertyLabel(p.propertyCode, NAME.get(p.propertyCode))}</td>
        <td style={{ ...td, fontWeight: 700 }}>{num(p.before)}</td>
        <td style={{ ...td, fontWeight: 700 }}>{num(p.after)}</td>
        <td style={{ ...td, fontWeight: 700, color: tone(p.change) }}>{signed(p.change)}</td>
      </tr>
      {suites.map((s) => (
        <tr key={s.unitRef} className="task-row">
          <td style={{ ...tdL, whiteSpace: "normal", minWidth: 180 }}>
            <div style={{ fontWeight: 600 }}>{s.tenant || "Vacant"}{s.priorTenant ? <span className="muted" style={{ fontWeight: 500 }}> (was {s.priorTenant})</span> : null}</div>
            <code style={{ fontSize: "var(--fs-12)" }}>{s.unitRef}</code>
          </td>
          <td style={{ ...tdL, whiteSpace: "normal", minWidth: 220 }}>{s.what}</td>
          <td style={{ ...td, color: "var(--muted)" }}>{num(s.beforeTotal)}</td>
          <td style={td}>{num(s.afterTotal)}</td>
          <td style={{ ...td, fontWeight: 700, color: tone(s.change) }}>{signed(s.change)}</td>
        </tr>
      ))}
    </>
  );
}
