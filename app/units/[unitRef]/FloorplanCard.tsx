"use client";

import { StatusBanner } from "@/app/components/StatusBanner";
import { useEffect, useRef, useState } from "react";
import { SectionLabel } from "@/app/properties/PropertyDetail";
import type { SuiteAttachment } from "@/lib/suites/information";
import { blobSrc } from "@/lib/blobProxy";
import FloorplanPdf from "@/app/components/FloorplanPdf";
import { chosenTurn, type PlanCrop, type Turn } from "@/lib/suites/floorplanTurn";
import { Crop, FileText, RotateCcw, RotateCw, Trash2 } from "lucide-react";

const ICON = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;

// Standalone Floorplan card — sits in the top row of the unit page next
// to Lease Term and the shared-drive folder. Reads the floorplan field
// from /api/suites/{unitRef}/information and uses the same POST/DELETE
// (kind=floorplan) plumbing that SuiteInformationCard does for the rest
// of the suite-spec data.

/** `bare` = no card or heading of its own — drawn inside the vacant suite's
 *  Space card (SpaceCard.tsx), which carries the title and the tabs. */
export default function FloorplanCard({ unitRef, bare = false }: { unitRef: string; bare?: boolean }) {
  // Inside the Space card the plan is drawn as large as the window allows
  // (owner: "make the plan as big as possible in the space").
  const [bigHeight, setBigHeight] = useState(820);
  useEffect(() => {
    if (!bare) return;
    const fit = () => setBigHeight(Math.max(480, Math.min(1100, Math.round(window.innerHeight * 0.8))));
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [bare]);
  const [floorplan, setFloorplan] = useState<SuiteAttachment | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [shownAuto, setShownAuto] = useState<Turn>(0);
  const [cropping, setCropping] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);

  const api = `/api/suites/${encodeURIComponent(unitRef)}/information`;

  useEffect(() => {
    let alive = true;
    fetch(api)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { if (alive && j?.info) setFloorplan(j.info.floorplan ?? null); })
      .catch(() => { /* ignore */ })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [api]);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    // Catch oversized files before they hit (and get silently dropped by) the
    // platform's ~4.5 MB request cap, which returns an empty body.
    const MAX_MB = 4;
    if (file.size > MAX_MB * 1024 * 1024) {
      setError(`That file is ${(file.size / 1024 / 1024).toFixed(1)} MB — please upload a floorplan under ${MAX_MB} MB (compress the image, or export the PDF at a lower resolution).`);
      setBusy(false);
      return;
    }
    try {
      const fd = new FormData();
      fd.append("kind", "floorplan");
      fd.append("file", file);
      const res = await fetch(api, { method: "POST", body: fd });
      const text = await res.text();
      let j: { info?: { floorplan?: SuiteAttachment | null }; error?: string } | null = null;
      try { j = text ? JSON.parse(text) : null; } catch { /* non-JSON / empty body */ }
      if (!res.ok || !j) {
        throw new Error(j?.error ?? (res.status === 413 ? `File too large — keep it under ${MAX_MB} MB.` : `Upload failed (${res.status || "no response"}).`));
      }
      setFloorplan(j.info?.floorplan ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  // How the plan is drawn here and on the website: the automatic rule, or a
  // turn chosen with the arrows (saved on the plan; the file is untouched).
  const setTurn = (turn: Turn | null) => patch({ floorplanTurn: turn });
  // The part of the sheet the website shows large — dragged on the plan.
  const setCrop = (crop: PlanCrop | null) => patch({ floorplanCrop: crop }).then(() => setCropping(false));

  async function patch(body: { floorplanTurn?: Turn | null; floorplanCrop?: PlanCrop | null }) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(api, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = (await res.json().catch(() => null)) as { info?: { floorplan?: SuiteAttachment | null }; error?: string } | null;
      if (!res.ok || !j) throw new Error(j?.error ?? `Save failed (${res.status}).`);
      setFloorplan(j.info?.floorplan ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`${api}?kind=floorplan`, { method: "DELETE" });
      const text = await res.text();
      let j: { info?: { floorplan?: SuiteAttachment | null }; error?: string } | null = null;
      try { j = text ? JSON.parse(text) : null; } catch { /* non-JSON / empty body */ }
      if (!res.ok || !j) throw new Error(j?.error ?? `Delete failed (${res.status || "no response"}).`);
      setFloorplan(j.info?.floorplan ?? null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  }

  // The arrows turn from what is SHOWN: the hand-chosen turn, else the
  // quarter-turn the rule gives a sideways sheet. Turns are relative to the
  // page's own /Rotate, which `planRotation` adds back.
  const nextTurn = (by: number): Turn => {
    const cur = chosenTurn(unitRef, floorplan) ?? shownAuto;
    return ((((cur + by) % 360) + 360) % 360) as Turn;
  };

  const isPdf = !!floorplan && (floorplan.contentType === "application/pdf" || floorplan.name.toLowerCase().endsWith(".pdf"));
  // One click arms it, the second removes — an icon is easy to hit by mistake.
  const removeButton = confirmRemove ? (
    <>
      <button type="button" className="btn sm" disabled={busy} style={{ color: "var(--c-b42318)" }}
        onClick={() => { setConfirmRemove(false); void remove(); }}>{busy ? "Removing…" : "Remove floorplan"}</button>
      <button type="button" className="btn sm" disabled={busy} onClick={() => setConfirmRemove(false)}>Keep</button>
    </>
  ) : (
    <button type="button" className="btn sm icon-tip tip-left" disabled={busy} onClick={() => setConfirmRemove(true)}
      aria-label="Remove floorplan" data-tip="Remove floorplan">
      <Trash2 {...ICON} />
    </button>
  );

  return (
    <div className={bare ? undefined : "card"}>
      {!bare && <SectionLabel>Floorplan</SectionLabel>}

      {error && (
        <StatusBanner compact tone="danger" style={{ margin: "0 0 8px" }} title={error} />
      )}

      {loading ? (
        <div style={{ fontSize: "var(--fs-13)", color: "var(--muted)" }}>Loading…</div>
      ) : floorplan ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {floorplan.contentType.startsWith("image/") ? (
            <a href={blobSrc(floorplan.url)} target="_blank" rel="noreferrer">
              <img
                src={blobSrc(floorplan.url)}
                alt="Suite floorplan"
                style={{
                  width: "100%", maxHeight: bare ? "min(80vh, 920px)" : 300, borderRadius: 10,
                  border: "1px solid var(--border)", display: "block",
                  objectFit: "contain", background: "var(--tint-neutral-faint, rgba(15,23,42,0.02))",
                }}
              />
            </a>
          ) : floorplan.contentType === "application/pdf" || floorplan.name.toLowerCase().endsWith(".pdf") ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {cropping && (
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", fontSize: "var(--fs-13)" }}>
                  <span style={{ fontWeight: 600, color: "var(--text)" }}>Drag a box around the suite</span>
                  {floorplan.crop && (
                    <button type="button" className="btn sm" disabled={busy} onClick={() => void setCrop(null)}>Show the whole sheet</button>
                  )}
                  <button type="button" className="btn sm" disabled={busy} onClick={() => setCropping(false)}>Cancel</button>
                </div>
              )}
              <div style={{ position: "relative" }}>
                <FloorplanPdf src={blobSrc(floorplan.url)} turn={chosenTurn(unitRef, floorplan) ?? null}
                  maxHeight={bare ? bigHeight : undefined}
                  crop={floorplan.crop ?? null} editing={cropping}
                  onTurn={(t) => setShownAuto(t as Turn)} onCrop={(c) => void setCrop(c)} />
                {!cropping && (
                  // The controls stand down the plan's top-right corner, in
                  // the sheet's margin, rather than taking a row of their own.
                  <div style={{ position: "absolute", top: 10, right: 10, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6, zIndex: 2 }}>
                    <button type="button" className="btn sm icon-tip tip-left" disabled={busy} onClick={() => setCropping(true)}
                      aria-label={floorplan.crop ? "Re-crop to the suite" : "Crop to the suite"} data-tip={floorplan.crop ? "Re-crop to the suite" : "Crop to the suite"}>
                      <Crop {...ICON} />
                    </button>
                    <button type="button" className="btn sm icon-tip tip-left" disabled={busy} onClick={() => void setTurn(nextTurn(-90))}
                      aria-label="Rotate left" data-tip="Rotate left">
                      <RotateCcw {...ICON} />
                    </button>
                    <button type="button" className="btn sm icon-tip tip-left" disabled={busy} onClick={() => void setTurn(nextTurn(90))}
                      aria-label="Rotate right" data-tip="Rotate right">
                      <RotateCw {...ICON} />
                    </button>
                    {floorplan.turn != null && (
                      <button type="button" className="btn sm" disabled={busy} onClick={() => void setTurn(null)}>Auto turn</button>
                    )}
                    <a className="btn sm icon-tip tip-left" href={blobSrc(floorplan.url)} target="_blank" rel="noreferrer"
                      aria-label={`Open PDF — ${floorplan.name}`} data-tip="Open PDF">
                      <FileText {...ICON} />
                    </a>
                    {removeButton}
                  </div>
                )}
              </div>
            </div>
          ) : (
            <a
              href={blobSrc(floorplan.url)}
              target="_blank"
              rel="noreferrer"
              style={{ fontSize: "var(--fs-13)", fontWeight: 600, color: "var(--c-0b4a7d)" }}
            >
              {floorplan.name}
            </a>
          )}
          {!isPdf && <div style={{ display: "flex" }}>{removeButton}</div>}
        </div>
      ) : (
        <div
          onClick={() => inputRef.current?.click()}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const f = e.dataTransfer.files?.[0];
            if (f) void upload(f);
          }}
          style={{
            display: "flex", alignItems: "center", justifyContent: "center",
            padding: "20px 16px", cursor: busy ? "default" : "pointer",
            border: `1.5px dashed ${drag ? "var(--c-2563eb)" : "var(--border)"}`,
            borderRadius: 10,
            background: drag ? "rgba(37,99,235,0.05)" : "var(--tint-neutral-faint, rgba(15,23,42,0.015))",
            fontSize: "var(--fs-13)", color: "var(--muted)", textAlign: "center",
            minHeight: 120,
          }}
        >
          <input
            ref={inputRef}
            type="file"
            accept="image/*,application/pdf"
            style={{ display: "none" }}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
              e.target.value = "";
            }}
          />
          {busy ? "Uploading…" : (
            <span>⭳ Floorplan — drop a file here or{" "}
              <span style={{ color: "var(--c-2563eb)", fontWeight: 600, textDecoration: "underline" }}>browse</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}
