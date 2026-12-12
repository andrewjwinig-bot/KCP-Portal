"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CircleCheck, Download, LayoutGrid, Link2, Maximize2, Plus, Redo2, RotateCcw, Save, Undo2, Shuffle, Users, X } from "lucide-react";
import { SectionLabel } from "@/app/properties/PropertyDetail";
import { StatusBanner } from "@/app/components/StatusBanner";
import { TabButton } from "@/app/components/TabButton";
import { canonicalUrl } from "@/lib/site/seo";
import { spacePath } from "@/lib/site/spaces";
import {
  capacityText, codeMaxPeople, spaceSlugFor, viewerUrl, withSaved,
  type SavedLayoutMeta, type TestFit,
} from "@/lib/testfits";
import { generateLayout, STYLE_LABEL, type Generated, type LayoutStyle, type PieceDef } from "@/lib/testfits/generate";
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
// NEW LAYOUT (owner: "a button to insert # employees and you create the
// optimal layout"): type the people and a workstation style; the planner's
// open floor is refilled (lib/testfits/generate.ts, walls and rooms kept) and
// shown unsaved — Try Another for a different arrangement, Save to keep it.

const DRAFT_KEY = "kcp-testfit-draft";

const ICON = { size: 16, strokeWidth: 1.75, "aria-hidden": true } as const;

/** The hook the planner bundle exposes (public/site/designer/app.js). */
type Kcp = {
  def: (type: string) => PieceDef | null;
  view: (v: "2d" | "3d") => void;
  clear: () => void;
  desks: () => number;
  rev: () => number;
  json: () => string;
  snap: () => HTMLCanvasElement | null;
  undo?: () => void;
  redo?: () => void;
  canUndo?: () => boolean;
  canRedo?: () => boolean;
};

type TitleBlock = (plan: HTMLCanvasElement, info: { unit: string; building?: string; suite?: string; rsf: number; layout: string; people: number; north: number | null }) => Promise<HTMLCanvasElement>;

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

export default function SpaceCard({ unitRef, tf, canEdit, onCapacity }: { unitRef: string; tf: TestFit | null; canEdit: boolean; onCapacity?: (text: string) => void }) {
  const [tab, setTab] = useState<string>("plan");
  const [saved, setSaved] = useState<Record<string, SavedLayoutMeta>>({});
  const [dirty, setDirty] = useState(false);
  // People on the floor right now: the planner's own count of workstations
  // (desks, cubicles, office and reception chairs — not meeting or kitchen
  // seats), read live so adding or deleting a desk moves the figure.
  const [live, setLive] = useState<number | null>(null);
  const [history, setHistory] = useState({ undo: false, redo: false });
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [frameKey, setFrameKey] = useState(0);
  const frame = useRef<HTMLIFrameElement | null>(null);
  const base = useRef<{ rev: number; desks: number } | null>(null);
  // New Layout: the panel, its inputs, and the unsaved result on screen.
  const [genOpen, setGenOpen] = useState(false);
  const [people, setPeople] = useState("");
  const [style, setStyle] = useState<LayoutStyle>("auto");
  const [draft, setDraft] = useState<(Generated & { variant: number; people: number; ask: LayoutStyle }) | null>(null);
  const basePlan = useRef<string | null>(null);

  const loadSaved = useCallback(async () => {
    if (!tf) return;
    try {
      const r = await fetch(`/api/suites/${encodeURIComponent(unitRef)}/testfit`, { cache: "no-store" });
      if (r.ok) setSaved((await r.json()).saved ?? {});
    } catch { /* the originals still show */ }
  }, [tf, unitRef]);
  useEffect(() => { void loadSaved(); }, [loadSaved]);

  const fit = tf ? withSaved(tf, saved) : null;
  // The page's Test-Fit tile reads the SAME figure as this card — the saved
  // layouts' counts, not the shipped ones.
  const capacity = fit ? capacityText(fit) : "";
  useEffect(() => { if (capacity) onCapacity?.(capacity); }, [capacity, onCapacity]);
  const layout = fit?.layouts.find((l) => l.key === tab) ?? null;
  const shown = live ?? layout?.desks ?? 0;
  const maxPeople = fit ? codeMaxPeople(fit) : 0;
  const overLimit = !!fit && canEdit && shown > maxPeople;
  const kcp = (): Kcp | null => (frame.current?.contentWindow as unknown as { __kcp?: Kcp } | null)?.__kcp ?? null;

  // Watch the planner for an edit: its plan revision moves on every change.
  useEffect(() => {
    base.current = null;
    setDirty(false);
    setLive(null);
    setHistory({ undo: false, redo: false });
    if (!layout) return;
    const t = setInterval(() => {
      const k = kcp();
      if (!k || !k.rev()) return;
      setLive(k.desks());
      setHistory({ undo: !!k.canUndo?.(), redo: !!k.canRedo?.() });
      if (!canEdit) return;
      if (!base.current) { base.current = { rev: k.rev(), desks: k.desks() }; return; }
      setDirty(k.rev() !== base.current.rev);
    }, 600);
    return () => clearInterval(t);
  }, [layout?.key, frameKey, canEdit]); // eslint-disable-line react-hooks/exhaustive-deps

  const clearDraft = () => {
    setDraft(null);
    basePlan.current = null;
    try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* nothing kept */ }
  };

  const pick = (key: string) => {
    if ((dirty || draft) && !window.confirm("Leave this layout without saving your changes?")) return;
    setError(null);
    clearDraft();
    setGenOpen(false);
    setTab(key);
  };

  /** Refill the open floor for the people typed (or the next arrangement). */
  const generate = (variant: number, n: number, st: LayoutStyle) => {
    const k = kcp();
    if (!k || !tf) return;
    setError(null);
    try {
      // Always from the layout as it was before any New Layout, so Try Another
      // re-lays the same floor rather than the last attempt.
      if (!basePlan.current) basePlan.current = k.json();
      const g = generateLayout(JSON.parse(basePlan.current), k.def, n, st, variant);
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(g.plan));
      setDraft({ ...g, variant, people: n, ask: st });
      setGenOpen(false);
      setFrameKey((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The layout could not be made.");
    }
  };

  const create = () => {
    if (!tf) return;
    const n = Math.round(Number(people));
    const max = codeMaxPeople(tf);
    if (!Number.isFinite(n) || n < 1) { setError("Type how many people the layout is for."); return; }
    if (n > max) { setError(`Code allows up to ${max} people in ${tf.rsf.toLocaleString("en-US")} RSF (150 SF each).`); return; }
    generate(0, n, style);
  };

  const save = async () => {
    const k = kcp();
    if (!k || !layout || !tf) return;
    setBusy("save"); setError(null);
    try {
      // People: the planner's own count of what is on the floor (workstations,
      // private-office chairs, reception) — the figure every tab shows.
      const desks = Math.max(1, k.desks());
      k.clear();
      k.view("2d"); await wait(700);
      const c2 = k.snap(); if (!c2) throw new Error("The planner did not draw the plan.");
      // The saved plan carries its title block (public/site/designer/titleblock.js):
      // logos, building · suite, RSF, layout, people — so a picture saved off the
      // space page or the PDF says what it is.
      const block = (frame.current?.contentWindow as unknown as { __kcpTitleBlock?: TitleBlock } | null)?.__kcpTitleBlock;
      const [building, suite] = tf.label.split(" · ");
      const sheet = block ? await block(c2, { unit: tf.unit, building, suite, rsf: tf.rsf, layout: layout.name, people: desks, north: tf.north ?? null }) : c2;
      const img2 = jpeg(sheet);
      k.view("3d"); await wait(900);
      const c3 = k.snap(); if (!c3) throw new Error("The planner did not draw the 3D view.");
      const img3 = jpeg(c3);
      const r = await fetch(`/api/suites/${encodeURIComponent(unitRef)}/testfit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ layout: layout.key, plan: JSON.parse(k.json()), desks, summary: draft?.summary ?? null, images: { "2d": img2, "3d": img3 } }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || `Saving failed (${r.status}).`);
      base.current = { rev: k.rev(), desks: k.desks() };
      setDirty(false);
      const wasDraft = !!draft;
      clearDraft();
      await loadSaved();
      if (wasDraft) setFrameKey((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Saving failed.");
    } finally {
      setBusy(null);
    }
  };

  const discard = () => {
    if (!window.confirm(draft ? "Discard the new layout?" : "Discard your changes to this layout?")) return;
    clearDraft();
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
      {!fit && <SectionLabel>Floor Plan</SectionLabel>}
      {fit && (
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap", borderBottom: "1px solid var(--border)", marginBottom: 12 }}>
          <div style={{ display: "flex", gap: 2, flexWrap: "wrap" }}>
            <TabButton active={tab === "plan"} onClick={() => pick("plan")}>Floor Plan</TabButton>
            {fit.layouts.map((l) => (
              <TabButton key={l.key} active={tab === l.key} onClick={() => pick(l.key)}>
                {l.name} · {l.key === layout?.key && live ? live : l.desks}
              </TabButton>
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", paddingBottom: 8 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "var(--fs-14)", fontWeight: 700, color: "var(--text)", marginRight: 4 }}>
              <Users {...ICON} />
              {tab !== "plan" && layout
                ? `${shown} ${shown === 1 ? "Employee" : "Employees"} · ${Math.round(fit.rsf / Math.max(1, shown)).toLocaleString("en-US")} SF/Employee`
                : capacityText(fit)}
            </span>
            {tab !== "plan" && layout && (
              <>
                {canEdit && (
                  <>
                    <button type="button" className="btn sm icon-tip" aria-label="Undo" data-tip="Undo"
                      onClick={() => kcp()?.undo?.()} disabled={!history.undo || !!busy}>
                      <Undo2 {...ICON} />
                    </button>
                    <button type="button" className="btn sm icon-tip" aria-label="Redo" data-tip="Redo"
                      onClick={() => kcp()?.redo?.()} disabled={!history.redo || !!busy}>
                      <Redo2 {...ICON} />
                    </button>
                  </>
                )}
                {canEdit && !dirty && !draft && !genOpen && (
                  <button type="button" className="btn sm icon-tip" aria-label="New layout" data-tip="New layout"
                    onClick={() => { setPeople(String(layout.desks)); setGenOpen(true); setError(null); }} disabled={!!busy}>
                    <Plus {...ICON} />
                  </button>
                )}
                {canEdit && draft && (
                  <button type="button" className="btn sm" onClick={() => generate(draft.variant + 1, draft.people, draft.ask)} disabled={!!busy || draft.options < 2}>
                    <Shuffle {...ICON} /> Try Another
                  </button>
                )}
                {canEdit && (dirty || draft) && (
                  <>
                    <button type="button" className="btn sm" onClick={discard} disabled={!!busy}><X {...ICON} /> Discard</button>
                    <button type="button" className="btn sm primary" onClick={save} disabled={!!busy || overLimit}>
                      <Save {...ICON} /> {busy === "save" ? "Saving…" : "Save Changes"}
                    </button>
                  </>
                )}
                {canEdit && !dirty && !draft && meta?.savedAt && (
                  <button type="button" className="btn sm icon-tip" onClick={reset} disabled={!!busy}
                    aria-label="Reset to original"
                    data-tip={busy === "reset" ? "Resetting…" : "Reset to original"}>
                    <RotateCcw {...ICON} />
                  </button>
                )}
                <a className="btn sm icon-tip" href={viewerUrl(fit.unit, layout.key, { view: !canEdit })} target="_blank" rel="noreferrer"
                  aria-label="Full screen" data-tip="Full screen">
                  <Maximize2 {...ICON} />
                </a>
              </>
            )}
            <button type="button" className="btn sm icon-tip" onClick={copy}
              aria-label={copied ? "Link copied" : "Copy prospect link"} data-tip={copied ? "Link copied" : "Copy prospect link"}>
              {copied ? <CircleCheck {...ICON} /> : <Link2 {...ICON} />}
            </button>
            <button type="button" className="btn sm icon-tip" onClick={pdf} disabled={busy === "pdf"}
              aria-label={busy === "pdf" ? "Building PDF" : "Download layouts PDF"} data-tip={busy === "pdf" ? "Building PDF…" : "Download layouts PDF"}>
              <Download {...ICON} />
            </button>
          </div>
        </div>
      )}

      {error && <StatusBanner compact tone="danger" style={{ margin: "0 0 10px" }} title={error} />}
      {tab !== "plan" && overLimit && fit && (
        <StatusBanner compact tone="warning" style={{ margin: "0 0 10px" }}
          title={`At the limit: ${shown} people on the floor`}>
          Code allows up to {maxPeople} in {fit.rsf.toLocaleString("en-US")} RSF (150 SF a person). Remove {shown - maxPeople} {shown - maxPeople === 1 ? "desk" : "desks"} to save.
        </StatusBanner>
      )}

      {tab === "plan" || !layout || !fit ? (
        <FloorplanCard unitRef={unitRef} bare />
      ) : (
        <>
          {genOpen && (
            <div style={{ display: "flex", alignItems: "flex-end", gap: 12, flexWrap: "wrap", padding: "12px 0", borderTop: "1px solid var(--hairline)", marginBottom: 10 }}>
              <label style={{ display: "grid", gap: 4, fontSize: "var(--fs-13)", color: "var(--muted)", fontWeight: 600 }}>
                People
                <input type="number" min={1} max={codeMaxPeople(fit)} value={people} onChange={(e) => setPeople(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter") create(); }} style={{ width: 110 }} autoFocus />
              </label>
              <label style={{ display: "grid", gap: 4, fontSize: "var(--fs-13)", color: "var(--muted)", fontWeight: 600 }}>
                Workstations
                <select value={style} onChange={(e) => setStyle(e.target.value as LayoutStyle)}>
                  {(Object.keys(STYLE_LABEL) as LayoutStyle[]).map((s) => <option key={s} value={s}>{STYLE_LABEL[s]}</option>)}
                </select>
              </label>
              <button type="button" className="btn primary" onClick={create}><LayoutGrid {...ICON} /> Create Layout</button>
              <button type="button" className="btn" onClick={() => setGenOpen(false)}>Cancel</button>
              <div style={{ flexBasis: "100%", fontSize: "var(--fs-13)", color: "var(--muted)" }}>
                Keeps the walls, rooms and lounge; refills the open floor. Best fit uses the roomiest workstation that seats them · up to {codeMaxPeople(fit)} by code.
              </div>
            </div>
          )}
          {draft && (
            <StatusBanner compact tone={draft.short ? "warning" : "info"} style={{ margin: "0 0 10px" }}
              title={draft.short ? `Only ${draft.short} fit with ${STYLE_LABEL[draft.style].toLowerCase()}` : `New layout for ${draft.desks} people`}
            >
              {`${draft.summary} · not saved — Save Changes to keep it${draft.options > 1 ? `, or Try Another (${(draft.variant % draft.options) + 1} of ${draft.options})` : ""}`}
            </StatusBanner>
          )}
          <iframe
            key={`${layout.key}-${frameKey}`}
            ref={frame}
            src={viewerUrl(fit.unit, layout.key, { view: !canEdit }) + "&embed=1" + (draft ? "&draft=1" : "")}
            title={`${fit.label}, ${layout.name} layout`}
            style={{ width: "100%", height: "min(80vh, 920px)", minHeight: 480, border: "1px solid var(--border)", borderRadius: 12, display: "block", background: "var(--canvas)" }}
          />
        </>
      )}
    </div>
  );
}
