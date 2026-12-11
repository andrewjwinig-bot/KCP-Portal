"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleCheck, Download, Link2, Maximize2, RotateCcw, Save, Users, X } from "lucide-react";
import { SectionLabel } from "@/app/properties/PropertyDetail";
import { StatusBanner } from "@/app/components/StatusBanner";
import { TabButton } from "@/app/components/TabButton";
import { canonicalUrl } from "@/lib/site/seo";
import { spacePath } from "@/lib/site/spaces";
import {
  capacityText, rsfPerDesk, spaceSlugFor, viewerUrl, withSaved,
  type SavedLayoutMeta, type TestFit,
} from "@/lib/testfits";
import { downloadTestFitPdf } from "@/lib/testfits/pdf";
import FloorplanCard from "./FloorplanCard";

// THE VACANT SUITE'S SPACE CARD (owner, 12/2026: "combine the floorplan and
// test fit features in to one large interface … allow me to rearrange some of
// the furniture on the plans and then save it"; "while vacant a large
// interactive floorplan is cool"). One full-width card: the suite's own floor
// plan, then a tab per test-fit layout, each the planner itself, editable in
// place. Moving furniture lights Save: the planner's 2D and 3D pictures are
// taken, its people count read, and the layout saved
// (/api/suites/<ref>/testfit) — the space page, the prospect's 3D view and the
// layouts PDF all show it from then on. Reset to Original drops the edit.

const ICON = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;

/** The hook the planner bundle exposes (public/site/designer/app.js). */
type Kcp = {
  view: (v: "2d" | "3d") => void;
  clear: () => void;
  desks: () => number;
  rev: () => number;
  json: () => string;
  snap: () => HTMLCanvasElement | null;
};

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A canvas as a JPEG data URL no wider than 1600px. */
function jpeg(c: HTMLCanvasElement): string {
  const scale = Math.min(1, 1600 / c.width);
  const out = document.createElement("canvas");
  out.width = Math.round(c.width * scale);
  out.height = Math.round(c.height * scale);
  const g = out.getContext("2d");
  if (!g) throw new Error("This browser cannot draw the picture.");
  g.fillStyle = "white";
  g.fillRect(0, 0, out.width, out.height);
  g.drawImage(c, 0, 0, out.width, out.height);
  return out.toDataURL("image/jpeg", 0.85);
}

function when(iso?: string) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
}

export default function SpaceCard({ unitRef, tf, canEdit }: { unitRef: string; tf: TestFit | null; canEdit: boolean }) {
  const [tab, setTab] = useState<string>(tf ? tf.layouts[0].key : "plan");
  const [saved, setSaved] = useState<Record<string, SavedLayoutMeta>>({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [frameKey, setFrameKey] = useState(0);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const base = useRef<{ rev: number; desks: number } | null>(null);

  const loadSaved = useCallback(async () => {
    if (!tf) return;
    try {
      const r = await fetch(`/api/suites/${encodeURIComponent(unitRef)}/testfit`, { cache: "no-store" });
      if (r.ok) setSaved((await r.json()).saved ?? {});
    } catch { /* the originals still show */ }
  }, [tf, unitRef]);
  useEffect(() => { void loadSaved(); }, [loadSaved]);

  const fit = tf ? withSaved(tf, saved) : null;
  const layout = fit?.layouts.find((l) => l.key === tab) ?? null;
  const kcp = (): Kcp | null => (frame.current?.contentWindow as unknown as { __kcp?: Kcp } | null)?.__kcp ?? null;

  // Watch the planner for an edit: its plan revision moves on every change.
  useEffect(() => {
    base.current = null;
    setDirty(false);
    if (!layout || !canEdit) return;
    const t = setInterval(() => {
      const k = kcp();
      if (!k) return;
      if (!base.current) { base.current = { rev: k.rev(), desks: k.desks() }; return; }
      setDirty(k.rev() !== base.current.rev);
    }, 600);
    return () => clearInterval(t);
  }, [layout?.key, frameKey, canEdit]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (key: string) => {
    if (dirty && !window.confirm("Leave this layout without saving your changes?")) return;
    setError(null);
    setTab(key);
  };

  const save = async () => {
    const k = kcp();
    if (!k || !layout || !tf) return;
    setBusy("save"); setError(null);
    try {
      k.clear();
      k.view("2d"); await wait(700);
      const c2 = k.snap(); if (!c2) throw new Error("The planner did not draw the plan.");
      const img2 = jpeg(c2);
      k.view("3d"); await wait(900);
      const c3 = k.snap(); if (!c3) throw new Error("The planner did not draw the 3D view.");
      const img3 = jpeg(c3);
      // People: the layout's own count, moved by what the edit added or took away.
      const original = tf.layouts.find((l) => l.key === layout.key)?.desks ?? layout.desks;
      const startDesks = saved[layout.key]?.desks ?? original;
      const desks = Math.max(1, startDesks + (k.desks() - (base.current?.desks ?? k.desks())));
      const r = await fetch(`/api/suites/${encodeURIComponent(unitRef)}/testfit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layout: layout.key, plan: JSON.parse(k.json()), desks, images: { "2d": img2, "3d": img3 } }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Saving failed (${r.status}).`);
      base.current = { rev: k.rev(), desks: k.desks() };
      setDirty(false);
      await loadSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Saving failed.");
    } finally {
      setBusy(null);
    }
  };

  const discard = () => {
    if (!window.confirm("Discard your changes to this layout?")) return;
    setFrameKey((n) => n + 1);
  };

  const reset = async () => {
    if (!layout || !window.confirm(`Put "${layout.name}" back to the original layout? Your saved changes go.`)) return;
    setBusy("reset"); setError(null);
    try {
      const r = await fetch(`/api/suites/${encodeURIComponent(unitRef)}/testfit?layout=${encodeURIComponent(layout.key)}`, { method: "DELETE" });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Reset failed (${r.status}).`);
      await loadSaved();
      setFrameKey((n) => n + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Reset failed.");
    } finally {
      setBusy(null);
    }
  };

  const prospectUrl = tf ? canonicalUrl(spacePath({ id: spaceSlugFor(tf.unit) })) : "";
  const copy = async () => {
    setError(null);
    try {
      await navigator.clipboard.writeText(prospectUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError(`Copy didn't work in this browser — the link is ${prospectUrl}`);
    }
  };
  const pdf = async () => {
    if (!fit) return;
    setBusy("pdf"); setError(null);
    try { await downloadTestFitPdf(fit, saved); } catch (e) { setError(e instanceof Error ? e.message : "The PDF could not be built."); }
    finally { setBusy(null); }
  };

  const meta = layout ? saved[layout.key] : undefined;

  return (
    <div className="card">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <SectionLabel>The Space</SectionLabel>
        {fit && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "var(--fs-14)", fontWeight: 700, color: "var(--text)", marginRight: 4 }}>
              <Users {...ICON} /> {capacityText(fit)}
            </span>
            <button type="button" className="btn sm" onClick={copy}>
              {copied ? <><CircleCheck {...ICON} /> Link Copied</> : <><Link2 {...ICON} /> Copy Prospect Link</>}
            </button>
            <button type="button" className="btn sm" onClick={pdf} disabled={busy === "pdf"}>
              <Download {...ICON} /> {busy === "pdf" ? "Building PDF…" : "Layouts PDF"}
            </button>
          </div>
        )}
      </div>

      {fit && <div style={{ display: "flex", gap: 2, borderBottom: "1px solid var(--border)", margin: "4px 0 12px", overflowX: "auto" }}>
        {fit.layouts.map((l) => (
          <TabButton key={l.key} active={tab === l.key} onClick={() => pick(l.key)}>
            {l.name} · {l.desks}
          </TabButton>
        ))}
        <TabButton active={tab === "plan"} onClick={() => pick("plan")}>Architect&apos;s Plan</TabButton>
      </div>}

      {error && <StatusBanner compact tone="danger" style={{ margin: "0 0 10px" }} title={error} />}

      {tab === "plan" || !layout || !fit ? (
        <FloorplanCard unitRef={unitRef} bare />
      ) : (
        <>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: "var(--fs-14)", fontWeight: 600, color: "var(--text)" }}>{layout.summary}</div>
              <div style={{ fontSize: "var(--fs-13)", color: "var(--muted)" }}>
                {layout.desks} people · {rsfPerDesk(fit, layout)} RSF each · {fit.rsf.toLocaleString("en-US")} RSF
                {meta?.savedAt ? ` · Edited ${when(meta.savedAt)}${meta.savedBy ? ` by ${meta.savedBy}` : ""}` : " · Original layout"}
              </div>
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {canEdit && dirty && (
                <>
                  <button type="button" className="btn sm" onClick={discard} disabled={!!busy}><X {...ICON} /> Discard</button>
                  <button type="button" className="btn sm primary" onClick={save} disabled={!!busy}>
                    <Save {...ICON} /> {busy === "save" ? "Saving…" : "Save Changes"}
                  </button>
                </>
              )}
              {canEdit && !dirty && meta?.savedAt && (
                <button type="button" className="btn sm" onClick={reset} disabled={!!busy}>
                  <RotateCcw {...ICON} /> {busy === "reset" ? "Resetting…" : "Reset to Original"}
                </button>
              )}
              <a className="btn sm" href={viewerUrl(fit.unit, layout.key, { view: !canEdit })} target="_blank" rel="noreferrer">
                <Maximize2 {...ICON} /> Full Screen
              </a>
            </div>
          </div>

          <iframe
            key={`${layout.key}-${frameKey}`}
            ref={frame}
            src={viewerUrl(fit.unit, layout.key, { view: !canEdit })}
            title={`${fit.label}, ${layout.name} layout`}
            style={{ width: "100%", height: "min(72vh, 680px)", minHeight: 420, border: "1px solid var(--border)", borderRadius: 10, display: "block", background: "var(--canvas)" }}
          />
          <div style={{ fontSize: "var(--fs-13)", color: "var(--muted)", marginTop: 8 }}>
            {canEdit ? "Drag furniture to move it; add pieces from the catalog on the left. " : ""}
            Conceptual layout, field verify · {fit.usableSf.toLocaleString("en-US")} SF inside the walls
          </div>
        </>
      )}
    </div>
  );
}
