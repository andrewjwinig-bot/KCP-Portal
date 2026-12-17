"use client";
import { pickInto } from "@/app/components/pickFiles";
import { Upload } from "lucide-react";
import { InfoPopover } from "@/app/components/InfoPopover";
import { titleName } from "@/app/components/LastImported";
import { SectionHead } from "./SectionHead";

// Step one of budget season: import next year's contracted rent.
//
// The card is deliberately loud about COVERAGE. The 2026 workbook's own margin
// carried "Missing 1100 and 1500" — two centres the export dropped, caught by
// eye, written in a spare cell. A budget built on a schedule that quietly
// omits a property understates revenue by a whole building, so what came
// through and what did not is the first thing the card says.

import { useCallback, useEffect, useRef, useState } from "react";
import { Pill, TONE_RED, TONE_AMBER } from "@/app/components/Pill";
import { STEP_LABEL } from "./stepStyles";
import { HoverCard } from "@/app/components/HoverCard";
import { ImportInstructions } from "@/app/components/ImportInstructions";
import type { InPlaceRevenueRecord } from "@/lib/financials/budgets/inPlaceStore";
import { RentScheduleChangesModal } from "./RentScheduleChangesModal";

const secLabel: React.CSSProperties = { fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" };

export function InPlaceRevenueCard({ year, category, propertyCode, editorLabel, children }: {
  year: number; category: string; propertyCode: string | null; editorLabel: string;
  /** The property's suites by what the year holds for them — from the same
   *  rows as "Rent by tenant", so the tiles and the table agree. */
  /** The rest of the RENT step — the leasing decisions and Rent by tenant —
   *  rendered inside this card, full-bleed below the import. One step, one card. */
  children?: React.ReactNode;
}) {
  const [rec, setRec] = useState<InPlaceRevenueRecord | null>(null);
  const [expected, setExpected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  // COLLAPSED BY DEFAULT (owner, 12/17/26: "make the whole section collapsed
  // by default … its very long and busy"). An import result opens it.
  const [open, setOpen] = useState(false);
  // What the import changed against the run it replaced — opens on a
  // re-import, and again from "What changed" (inPlaceDiff.ts).
  const [showChanges, setShowChanges] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(() => {
    fetch(`/api/financials/budgets/in-place?year=${year}&category=${encodeURIComponent(category)}`, { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => { setRec(j.record ?? null); setExpected(j.expected ?? []); })
      .catch(() => {});
  }, [year, category]);

  useEffect(() => { load(); }, [load]);

  async function upload(file: File) {
    setBusy(true); setMsg(null); setFailed(false);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("year", String(year));
      fd.append("category", category);
      fd.append("importedBy", editorLabel);
      const j = await fetch("/api/financials/budgets/in-place", { method: "POST", body: fd }).then((r) => r.json());
      if (j.error) { setMsg(j.error); setFailed(true); setOpen(true); return; }
      setRec(j.record); setExpected(j.expected ?? []);
      setMsg(null);
      if (j.record?.lastChange) setShowChanges(true);
      setOpen(true);
    } catch {
      setMsg("The import failed."); setFailed(true); setOpen(true);
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  // The heading sits OUTSIDE the card, as Step 2's does — a chapter break in
  // the page rather than a title inside a box — with the import actions on
  // its right. The card holds only what the import says and the table.
  const status = !!(msg || (!rec && !busy) || rec);
  const imported = rec ? `Imported ${new Date(rec.importedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}${rec.importedBy && rec.importedBy !== "Unknown" ? ` by ${titleName(rec.importedBy)}` : ""}` : "Not imported yet";
  return (
    <>
      <SectionHead id="step-rent" title={`Revenues — ${year}`} open={open} onToggle={() => setOpen((o) => !o)}
        info={<InfoPopover label="Skyline steps"><ImportInstructions variant="budget-rent" /></InfoPopover>}
        summary={<>{imported}{rec?.missing.length ? <span style={{ color: "var(--c-b42318)", fontWeight: 700 }}> · missing {rec.missing.join(", ")}</span> : null}</>}
        actions={<>
          <button type="button" className="btn sm import" disabled={busy} onClick={() => pickInto(fileRef.current, "rent-schedule")}>
            <Upload size={16} strokeWidth={1.75} aria-hidden style={{ flexShrink: 0 }} />{busy ? "Importing" : rec ? "Re-import Rent Schedule" : "Import Rent Schedule"}
          </button>
          <input ref={fileRef} type="file" accept=".xls,.xlsx" style={{ display: "none" }}
            onChange={(e) => { const f = e.target.files?.[0]; if (f) upload(f); }} />
        </>} />

      {open && <div className="card" style={{ padding: 0, overflow: "hidden" }}>
        {status && (
          <div style={{ display: "grid", gap: 8, padding: "10px 14px", borderBottom: "1px solid var(--border)" }}>

            {msg && (
              <div className="small" style={{ fontWeight: 700, color: failed ? "var(--c-b91c1c)" : "var(--muted)" }}>{msg}</div>
            )}

            {!rec && !busy && (
              <div className="muted small">
                Nothing imported for {year} yet — the draft is holding current rents flat until it is.
              </div>
            )}

            {rec && (
              <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                {rec.missing.length > 0 && (
                  <HoverCard
                    title="Centres missing from the export"
                    rows={rec.missing.map((m) => ({ label: m, value: "no rows" }))}
                    footer={{ label: "Fix", value: "Re-run across all centres" }}
                  >
                    <div><Pill tone={TONE_RED}>MISSING {rec.missing.join(", ")}</Pill></div>
                  </HoverCard>
                )}
                {rec.skipped.length > 0 && (
                  <HoverCard
                    title="Rows with no readable amount"
                    rows={rec.skipped.slice(0, 5).map((s) => ({ label: `Row ${s.row}`, value: s.reason }))}
                    footer={{ label: "Belongs on", value: "the vacancy list" }}
                  >
                    <div><Pill tone={TONE_AMBER}>{rec.skipped.length} ROWS WITHOUT AN AMOUNT</Pill></div>
                  </HoverCard>
                )}
                <span className="muted small">
                  Rent schedule imported {new Date(rec.importedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}{rec.importedBy && rec.importedBy !== "Unknown" ? ` by ${titleName(rec.importedBy)}` : ""}
                </span>
                {rec.lastChange && (
                  <button type="button" className="text-link small" onClick={() => setShowChanges(true)}
                    style={{ background: "none", border: 0, padding: 0, cursor: "pointer" }}>
                    What changed ({rec.lastChange.suites.length})
                  </button>
                )}
              </div>
            )}
          </div>
        )}
        {children}
      </div>}
      {showChanges && rec?.lastChange && (
        <RentScheduleChangesModal changes={rec.lastChange} year={year} propertyCode={propertyCode} importedAt={rec.importedAt} onClose={() => setShowChanges(false)} />
      )}
    </>
  );
}
