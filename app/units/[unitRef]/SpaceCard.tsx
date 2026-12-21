"use client";

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, CircleCheck, Combine, CopyPlus, Map as MapIcon, SquareSplitHorizontal, LayoutGrid, Link2, Maximize2, Pencil, Plus, Redo2, RotateCcw, Save, Undo2, Shuffle, Trash2, Users, X } from "lucide-react";
import { SectionLabel } from "@/app/properties/PropertyDetail";
import { StatusBanner } from "@/app/components/StatusBanner";
import { DownloadMenu } from "@/app/components/DownloadMenu";
import { TabButton } from "@/app/components/TabButton";
import { moveKey, orderTabs } from "@/lib/testfits/tabOrder";
import { SegChoice } from "@/app/financials/reprojections/ReprojTable";
import { canonicalUrl } from "@/lib/site/seo";
import { spacePath } from "@/lib/site/spaces";
import {
  capacityText, cleanLayoutName, codeMaxPeople, isCustomKey, MAX_CUSTOM_LAYOUTS, picturesStale, spaceSlugFor, viewerUrl, withSaved,
  type SavedLayoutMeta, type TestFit,
} from "@/lib/testfits";
import { generateLayout, STYLE_LABEL, type Generated, type LayoutStyle, type PieceDef } from "@/lib/testfits/generate";
import { downloadStudyPdf, downloadTestFitPdf, type StudyPdfRow } from "@/lib/testfits/pdf";
import FloorplanCard from "./FloorplanCard";
import FitoutEstimateCard, { useFitoutEstimate, type FitoutSettings } from "./FitoutEstimate";
import type { FitoutRates } from "@/lib/testfits/fitoutCost";
import { useUser } from "@/app/components/UserProvider";
import { canEditWalls, canSubdivide } from "@/lib/testfits/walls";
import { combinePartners, combinedLabel, combinedRsf, combinedSuites, suiteNo } from "@/lib/testfits/combineNames";
import { fromSpaces, isFixedFixture, nearestStockLayout, sfPerEmployee, subdivision, type PlannerSpace, type Subdivision } from "@/lib/testfits/subdivide";
import { th, td, thL, tdL } from "@/app/components/tableStyles";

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
// CUSTOM LAYOUTS (owner, 12/2026: "copy and make new versions of floor plans …
// saved at the top with the 3 stock layouts … name custom and delete and
// share"; "one space can have 5 different options depending on what people
// inquire about"): Save as New Layout copies whatever is on the floor (edits
// included) into a named layout with its own tab after Max · Balanced ·
// Roomy; a custom one can be renamed and deleted (a stock one only resets).
// Its link opens the space page on it — the only place the public sees it.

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
  spaces?: () => PlannerSpace[] | null;
  dead?: () => number;
  nameAt?: (kind: "space" | "room", x: number, z: number, name: string) => void;
  changes?: () => StudyChanges | null;
  before?: (on: boolean) => void;
  todayItems?: (items: Record<string, unknown[]> | null) => void;
  context?: (on: boolean) => void;
  hasContext?: () => boolean;
  contextOn?: () => boolean;
  snap: () => HTMLCanvasElement | null;
  fit?: () => void;
  stamp?: (on: boolean) => void;
  undo?: () => void;
  redo?: () => void;
  canUndo?: () => boolean;
  canRedo?: () => boolean;
};

type TitleBlock = (plan: HTMLCanvasElement, info: { unit: string; building?: string; suite?: string; rsf: number; layout: string; people: number; north: number | null }) => Promise<HTMLCanvasElement>;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A data URL's bytes. */
function dataBytes(url: string): Uint8Array {
  const b = atob(url.slice(url.indexOf(",") + 1));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

/** What a study changes, in one line (the card's ChangesLine, for the PDF). */
function changesText(c: StudyChanges | null): string | null {
  if (!c) return null;
  const n = (v: number, one: string, many: string) => `${v.toLocaleString("en-US")} ${v === 1 ? one : many}`;
  const added = [c.newWallFt ? `${n(c.newWallFt, "ft", "ft")} of new wall` : "", c.doorsAdded ? n(c.doorsAdded, "new door", "new doors") : ""].filter(Boolean);
  const gone = [c.removedWallFt ? `${n(c.removedWallFt, "ft", "ft")} of wall` : "", c.doorsRemoved ? n(c.doorsRemoved, "door", "doors") : ""].filter(Boolean);
  if (!added.length && !gone.length) return "None — the walls and doors are as built.";
  return `New: ${added.length ? added.join(" · ") : "none"}   ·   Removed: ${gone.length ? gone.join(" · ") : "none"}`;
}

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
  // Walls and doors: Drew / admin only (lib/testfits/walls.ts); the save route checks again.
  // Judged by WHO IS SIGNED IN, as the save route judges it — never the
  // profile being viewed (Drew viewing as Nancy lost the Subdivide button).
  const { user, loggedInUser } = useUser();
  const archEditor = canEdit && (canEditWalls(loggedInUser) || canEditWalls(user?.id));
  // Subdivide studies: Drew, Alison and admin make and edit them; the rest read them.
  const subdivider = canEdit && (canSubdivide(loggedInUser) || canSubdivide(user?.id));
  const [parts, setParts] = useState<Subdivision | null>(null);
  // The study's fit-out estimate (FitoutEstimate.tsx): rates + this suite's
  // asking rent from the GET (studies' makers only), the last tenant's rent.
  const [fitout, setFitout] = useState<FitoutSettings | null>(null);
  const [lastRent, setLastRent] = useState<number | null>(null);
  const [changes, setChanges] = useState<StudyChanges | null>(null);
  // A study flips back to the suite as it is today (owner: "quickly toggle between existing layout and new layout").
  const [before, setBefore] = useState(false);
  // The floor plate around the suite, faint under the plan (owner: "see how it fits into the hallways … a toggle").
  const [plate, setPlate] = useState(false);
  const plateRef = useRef(false);
  plateRef.current = plate;
  const studyRef = useRef(false);
  const arch = archEditor ? "&arch=1" : "";
  // ?layout=<key> opens on that layout (the Space Finder links a study this way).
  const [tab, setTab] = useState<string>("plan");
  // Read after mount so the first frame matches the server's.
  useEffect(() => { const k = new URLSearchParams(window.location.search).get("layout"); if (k) setTab(k); }, []);
  useEffect(() => { setBefore(false); }, [tab]);
  const [saved, setSaved] = useState<Record<string, SavedLayoutMeta>>({});
  // Combination studies made on a NEIGHBOURING suite that take this one in.
  const [combinedIn, setCombinedIn] = useState<{ unit: string; layout: string; name: string }[]>([]);
  // The tabs' order, dragged like browser tabs (lib/testfits/tabOrder.ts).
  const [order, setOrder] = useState<string[] | null>(null);
  const [dragKey, setDragKey] = useState<string | null>(null);
  const dragFrom = useRef<string>("");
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
  // Save as New / Rename / Delete: the dialog and its name box.
  const [dialog, setDialog] = useState<null | { mode: "copy" | "rename" | "delete"; name: string }>(null);

  const loadSaved = useCallback(async () => {
    if (!tf) return;
    try {
      const r = await fetch(`/api/suites/${encodeURIComponent(unitRef)}/testfit`, { cache: "no-store" });
      if (r.ok) { const j = await r.json(); setSaved(j.saved ?? {}); if (Array.isArray(j.order)) setOrder(j.order); if (j.fitout) setFitout(j.fitout); setCombinedIn(Array.isArray(j.combinedIn) ? j.combinedIn : []); }
    } catch { /* the originals still show */ }
  }, [tf, unitRef]);
  useEffect(() => { void loadSaved(); }, [loadSaved]);

  // RE-SHOOT STALE PICTURES (picturesStale; owner, 12/16/26: "doesnt show the
  // full suite … these all need to be checked"): a layout saved before the
  // picture pipeline last changed is re-shot here, in a hidden planner, by
  // anyone who can edit — its furniture exactly as saved, only the pictures
  // new. One layout at a time; a layout that fails is not tried again until
  // the page is opened again.
  const healTried = useRef<Set<string>>(new Set());
  const healFrame = useRef<HTMLIFrameElement | null>(null);
  const [heal, setHeal] = useState<{ key: string; name: string; left: number } | null>(null);
  useEffect(() => {
    if (!canEdit || !tf || heal) return;
    const stale = withSaved(tf, saved).layouts.filter((l) => picturesStale(saved[l.key]) && !healTried.current.has(l.key));
    if (!stale.length) return;
    healTried.current.add(stale[0].key);
    setHeal({ key: stale[0].key, name: stale[0].name, left: stale.length });
  }, [canEdit, tf, saved, heal]);

  const fit = tf ? withSaved(tf, saved) : null;
  // The page's Test-Fit tile reads the SAME figure as this card — the saved
  // layouts' counts, not the shipped ones — over the stock layouts only, as
  // the space page shows them (a custom layout is one prospect's option).
  const stockFit = fit ? { ...fit, layouts: fit.layouts.filter((l) => !isCustomKey(l.key)) } : null;
  const capacity = stockFit ? capacityText(stockFit) : "";
  const customCount = fit ? fit.layouts.filter((l) => isCustomKey(l.key)).length : 0;
  useEffect(() => { if (capacity) onCapacity?.(capacity); }, [capacity, onCapacity]);
  // Subdivide studies sit apart from the layouts (lib/testfits/walls.ts): their
  // own tabs, their own walls, never a prospect's option.
  const studies = Object.entries(saved)
    .filter(([k, m]) => isCustomKey(k) && m?.study)
    .sort(([, a], [, b]) => String(a.createdAt ?? "").localeCompare(String(b.createdAt ?? "")))
    .map(([k, m]) => ({ key: k, name: m.name || "Subdivide Study", desks: 0, summary: "Subdivide study" }));
  const layout = fit?.layouts.find((l) => l.key === tab) ?? studies.find((s) => s.key === tab) ?? null;
  const studyKeys = new Set(studies.map((s) => s.key));
  const tabs = fit ? orderTabs([...fit.layouts, ...studies], order) : [];
  const dragTo = (key: string, e: React.DragEvent) => {
    if (!dragKey || dragKey === key) return;
    e.preventDefault();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const next = moveKey(tabs.map((t) => t.key), dragKey, key, e.clientX > r.left + r.width / 2);
    if (next.join() !== tabs.map((t) => t.key).join()) setOrder(next);
  };
  const dropOrder = async () => {
    setDragKey(null);
    const keys = tabs.map((t) => t.key);
    if (keys.join() === dragFrom.current) return;
    try {
      const r = await fetch(`/api/suites/${encodeURIComponent(unitRef)}/testfit`, {
        method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ order: keys }),
      });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || "The new order did not save.");
    } catch (e) { setError(e instanceof Error ? e.message : "The new order did not save."); void loadSaved(); }
  };
  const isStudy = !!layout && studies.some((s) => s.key === layout.key);
  studyRef.current = isStudy;
  // A COMBINATION study (lib/testfits/combine.ts) is this suite and its
  // neighbour: the card reads both suites' SF and names, never this one's.
  const combo = isStudy && layout ? saved[layout.key]?.combines : undefined;
  const comboUnits = combo?.length ? [unitRef.toUpperCase(), ...combo] : null;
  const shownFit = fit && comboUnits ? { ...fit, rsf: combinedRsf(comboUnits), label: combinedLabel(comboUnits) } : fit;
  const rsfRef = useRef(0);
  rsfRef.current = shownFit?.rsf ?? 0;
  // The suites this one could be combined with (same building, floor and grid).
  const partners = useMemo(() => combinePartners(unitRef), [unitRef]);
  const [comboMenu, setComboMenu] = useState(false);
  // The last tenant's rent ($/SF/yr) starts the estimate's asking rent.
  useEffect(() => {
    if (!isStudy || !fitout || lastRent != null) return;
    fetch(`/api/suites/${encodeURIComponent(unitRef)}/leasing`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => { const v = Number(j?.lastTenant?.rentPsf); setLastRent(Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : 0); })
      .catch(() => setLastRent(0));
  }, [isStudy, fitout, lastRent, unitRef]);
  const fitoutSuites = useMemo(() => (parts?.pieces ?? []).map((p) => ({ usable: p.sf, rsf: p.rsf })), [parts]);
  const rentInUse = fitout?.rentPsf ?? (lastRent || null);
  const estimate = useFitoutEstimate(changes, fitoutSuites, fitout, rentInUse, parts?.suite.rsf ?? shownFit?.rsf ?? null);
  const saveRent = async (v: number) => {
    setFitout((f) => (f ? { ...f, rentPsf: v } : f));
    try { await post({ askingRent: v }); } catch (e) { setError(e instanceof Error ? e.message : "The asking rent did not save."); }
  };
  const saveRates = async (rates: FitoutRates): Promise<string | null> => {
    try {
      const j = (await post({ fitoutRates: rates })) as unknown as { rates?: FitoutRates };
      setFitout((f) => (f ? { ...f, rates: j.rates ?? rates } : f));
      return null;
    } catch (e) { return e instanceof Error ? e.message : "The rates did not save."; }
  };
  // A study saved before the Space Finder carries no spaces: send them once,
  // as read off the planner, so it lists (plan and pictures untouched).
  const spacesSent = useRef<string | null>(null);
  useEffect(() => {
    if (!isStudy || !layout || !canEdit || dirty || !parts?.pieces.length) return;
    const meta = saved[layout.key];
    if (!meta || meta.spaces || spacesSent.current === layout.key) return;
    spacesSent.current = layout.key;
    void post({ layout: layout.key, spacesOnly: true, spaces: studySpaces(parts) }).then(() => loadSaved()).catch(() => undefined);
  }, [isStudy, layout, canEdit, dirty, parts, saved]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = live ?? layout?.desks ?? 0;
  const maxPeople = fit ? codeMaxPeople(fit) : 0;
  const overLimit = !!fit && canEdit && !isStudy && shown > maxPeople;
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
      if (studyRef.current && tf) {
        try {
          const sp = k.spaces?.();
          const rsfNow = rsfRef.current || tf.rsf;
          setParts(sp ? fromSpaces(sp, rsfNow, k.dead?.() ?? 0) : subdivision(JSON.parse(k.json()).floors[0].rooms, rsfNow));
          setChanges(k.changes?.() ?? null);
        } catch { /* keep the last */ }
      }
      setHistory({ undo: !!k.canUndo?.(), redo: !!k.canRedo?.() });
      if (k.hasContext?.() && k.contextOn?.() !== plateRef.current) k.context?.(plateRef.current);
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
    if (!Number.isFinite(n) || n < 1) { setError("Type how many employees the layout is for."); return; }
    if (n > max) { setError(`Code allows up to ${max} employees in ${tf.rsf.toLocaleString("en-US")} SF (150 SF each).`); return; }
    generate(0, n, style);
  };

  /** What is on the floor now: the plan, its people and its two pictures. */
  const capture = async (k: Kcp, name: string, win?: Window | null) => {
    if (!tf) throw new Error("No test-fit for this suite.");
    // People: the planner's own count of what is on the floor (workstations,
    // private-office chairs, reception) — the figure every tab shows.
    const desks = Math.max(1, k.desks());
    const plan = JSON.parse(k.json());
    k.clear();
    // The whole plan, fitted to the sheet — not wherever the 3D camera last
    // looked (a saved 2D came out cropped) — and without the floor stamp: the
    // saved sheet carries the title block instead.
    k.stamp?.(false);
    k.view("2d"); await wait(500);
    k.fit?.(); await wait(400);
    const c2 = k.snap();
    k.stamp?.(true);
    if (!c2) throw new Error("The planner did not draw the plan.");
    // The saved plan carries its title block (public/site/designer/titleblock.js):
    // logos, building · suite, SF, employees — so a picture saved off the
    // space page or the PDF says what it is.
    const block = ((win ?? frame.current?.contentWindow) as unknown as { __kcpTitleBlock?: TitleBlock } | null)?.__kcpTitleBlock;
    const [building, suite] = tf.label.split(" · ");
    const sheet = block ? await block(c2, { unit: tf.unit, building, suite, rsf: tf.rsf, layout: name, people: desks, north: tf.north ?? null }) : c2;
    const img2 = jpeg(sheet);
    k.view("3d"); await wait(900);
    const c3 = k.snap(); if (!c3) throw new Error("The planner did not draw the 3D view.");
    k.view("2d"); // back to the plan, where it opens
    return { plan, desks, images: { "2d": img2, "3d": jpeg(c3) } };
  };

  const post = async (body: Record<string, unknown>) => {
    const r = await fetch(`/api/suites/${encodeURIComponent(unitRef)}/testfit`, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || `Saving failed (${r.status}).`);
    return j as { layout?: string };
  };

  /** Re-take the stale layout loaded in the hidden planner (see heal above). */
  const runHeal = async () => {
    const h = heal;
    if (!h) return;
    try {
      const win = healFrame.current?.contentWindow ?? null;
      let k: Kcp | null = null;
      for (let i = 0; i < 60 && !(k && k.rev()); i++) {
        await wait(500);
        k = (win as unknown as { __kcp?: Kcp } | null)?.__kcp ?? null;
      }
      if (!k) throw new Error("the planner did not load");
      await wait(800);
      const shot = await capture(k, h.name, win);
      await post({ layout: h.key, retake: true, images: shot.images });
      await loadSaved();
    } catch (e) {
      console.warn(`[testfit] could not re-take the ${h.key} pictures`, e);
    } finally {
      setHeal(null);
    }
  };

  const save = async () => {
    const k = kcp();
    if (!k || !layout || !tf) return;
    if (before) { k.before?.(false); setBefore(false); await new Promise((r) => setTimeout(r, 300)); }
    setBusy("save"); setError(null);
    try {
      const shot = await capture(k, layout.name);
      await post({ layout: layout.key, ...shot, summary: draft?.summary ?? null, walls: archEditor, ...(isStudy ? { spaces: studySpaces(parts) } : {}) });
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

  /** Save as New Layout: what is on the floor, edits included, as a named
   *  custom layout with its own tab. The layout it came from is left as it was. */
  const saveAsNew = async (name: string) => {
    const k = kcp();
    if (!k || !layout || !tf) return;
    const clean = cleanLayoutName(name);
    if (!clean) { setError("Give the new layout a name."); return; }
    setDialog(null);
    // A study copies as a STUDY — its own walls, doors, drawn suites, names
    // and furniture — so the next option starts from this one (owner: "copy it
    // into another subdivide study but keeping the existing furniture … just
    // tweak part of it").
    if (isStudy && before) { k.before?.(false); setBefore(false); await new Promise((r) => setTimeout(r, 300)); }
    setBusy("copy"); setError(null);
    try {
      const shot = await capture(k, clean);
      const j = await post({ layout: "new", name: clean, from: layout.name, ...shot, summary: draft?.summary ?? null, walls: archEditor, ...(isStudy ? { study: true, spaces: studySpaces(parts), ...(combo?.length ? { combines: combo } : {}) } : {}) });
      clearDraft();
      setDirty(false);
      await loadSaved();
      if (j.layout) setTab(j.layout);
      setFrameKey((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The layout could not be saved.");
    } finally {
      setBusy(null);
    }
  };

  // A rename re-takes the pictures, so the plan's title block carries the new name.
  const rename = async (name: string) => {
    const k = kcp();
    if (!k || !layout) return;
    const clean = cleanLayoutName(name);
    if (!clean) { setError("Give the layout a name."); return; }
    setDialog(null);
    setBusy("rename"); setError(null);
    try {
      const shot = await capture(k, clean);
      await post({ layout: layout.key, name: clean, ...shot });
      base.current = { rev: k.rev(), desks: k.desks() };
      await loadSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Rename failed.");
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!layout) return;
    setDialog(null);
    setBusy("delete"); setError(null);
    try {
      const r = await fetch(`/api/suites/${encodeURIComponent(unitRef)}/testfit?layout=${encodeURIComponent(layout.key)}`, { method: "DELETE" });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Delete failed (${r.status}).`);
      clearDraft();
      setTab(tf?.layouts[0]?.key ?? "plan");
      await loadSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Delete failed.");
    } finally {
      setBusy(null);
    }
  };

  /** Subdivide: a study of this suite — its walls and doors, its kitchen and
   *  restroom fixtures and columns, no other furniture —
   *  where the new suites are drawn (Measure → Draw Suite). */
  const createStudy = async () => {
    const k = kcp();
    if (!k || !layout || !tf) return;
    setBusy("study"); setError(null);
    try {
      const plan = JSON.parse(k.json()) as { scenarios?: { items?: Record<string, { type?: string }[]> }[] };
      // The kitchen and restroom fixtures and the building columns stay —
      // plumbing and structure are fixed whatever the subdivision (owner:
      // "keep the restrooms and kitchens since those are fixed").
      for (const sc of plan.scenarios ?? []) for (const f of Object.keys(sc.items ?? {})) sc.items![f] = sc.items![f].filter((i) => isFixedFixture(i?.type));
      const n = studies.length + 1;
      const j = await post({ layout: "new", study: true, name: n > 1 ? `Subdivide Study ${n}` : "Subdivide Study", from: layout.name, plan, desks: 0, images: {} });
      await loadSaved();
      if (j.layout) setTab(j.layout);
      setFrameKey((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The study could not be made.");
    } finally {
      setBusy(null);
    }
  };

  /** COMBINE: a study of this suite AND a neighbour (owner, 12/21/26: "a
   *  subdivide study for 2 contiguous spaces … as a possible combination of
   *  spaces") — the server lays the two plans side by side off their outlines
   *  (lib/testfits/combine.ts), keeps their kitchens, restrooms and columns,
   *  and the demising wall is an ordinary wall to remove or put a door in. */
  const createCombination = async (partner: string) => {
    if (!layout || !tf) return;
    setComboMenu(false);
    setBusy("study"); setError(null);
    try {
      const n = studies.filter((s) => saved[s.key]?.combines?.includes(partner)).length + 1;
      const name = `Combined with Suite ${suiteNo(partner)}${n > 1 ? ` ${n}` : ""}`;
      const j = await post({ layout: "new", study: true, combineWith: partner, name, from: layout.name, desks: 0, images: {} });
      await loadSaved();
      if (j.layout) setTab(j.layout);
      setFrameKey((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "The combination study could not be made.");
    } finally {
      setBusy(null);
    }
  };

  /** MERGE THE SUITE NEXT DOOR INTO THIS STUDY (owner, 12/21/26: "i did a
   *  subdivide study but i want to merge nextdoor in that subdivide study"):
   *  the study as it stands — walls, doors, drawn suites, furniture — is sent,
   *  and the server lays the neighbour beside it (mergeIntoStudy). */
  const mergeNeighbour = async (partner: string) => {
    const k = kcp();
    if (!k || !layout) return;
    setComboMenu(false);
    if (!window.confirm(`Add Suite ${suiteNo(partner)} to "${layout.name}"? Its walls, kitchen and restrooms come in beside this suite; everything in the study stays.`)) return;
    setBusy("study"); setError(null);
    try {
      await post({ layout: layout.key, mergeWith: partner, plan: JSON.parse(k.json()), images: {} });
      await loadSaved();
      setFrameKey((x) => x + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : `Suite ${suiteNo(partner)} could not be added.`);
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
  // On a layout tab the link opens the space page ON that layout — for a
  // custom one, the only way a prospect sees it.
  const shareUrl = tab !== "plan" && layout ? `${prospectUrl}?layout=${encodeURIComponent(layout.key)}#layouts` : prospectUrl;
  const copy = async () => {
    setError(null);
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      setError(`Copy didn't work in this browser — the link is ${shareUrl}`);
    }
  };
  const pdf = async (only?: string) => {
    if (!fit) return;
    setBusy("pdf"); setError(null);
    const which = only ? { ...fit, layouts: fit.layouts.filter((l) => l.key === only) } : fit;
    try { await downloadTestFitPdf(which, saved); } catch (e) { setError(e instanceof Error ? e.message : "The PDF could not be built."); }
    finally { setBusy(null); }
  };

  /** A study's PDF: its plan as proposed, its suites, then the suite today
   *  (owner: "include the proposed subdivisions but also include the TODAY
   *  layout after"). Both plans are taken from the planner now. */
  /** The stock layout a study's Today shows (owner: "as built should be the
   *  layout that has similar enough # employees"), and its furniture laid on
   *  the study's floor — today's walls with today's furniture, never the
   *  study's furniture where its walls are not. */
  // A combination study's Today is the two suites' walls alone — no one suite's stock furniture.
  const todayOf = (k: Kcp) => (comboUnits ? null : nearestStockLayout(stockFit?.layouts ?? [], k.desks()));
  const loadToday = async (k: Kcp, key: string) => {
    if (!fit) return;
    const r = await fetch(`/api/website/testfit?${new URLSearchParams({ unit: fit.unit, layout: key })}`, { cache: "no-store" });
    if (!r.ok) throw new Error("Today's layout could not be loaded.");
    const p = await r.json();
    const from = p?.floors?.[0]?.id, items = from ? p?.scenarios?.[0]?.items?.[from] : null;
    const to = JSON.parse(k.json())?.floors?.[0]?.id;
    k.todayItems?.(to && Array.isArray(items) ? { [to]: items } : null);
  };
  const [todayName, setTodayName] = useState<string | null>(null);
  const showToday = async (on: boolean) => {
    const k = kcp();
    if (!k) return;
    setBefore(on);
    if (on) {
      const t = todayOf(k);
      setTodayName(t ? `${t.name} · ${t.desks}` : null);
      try { if (t) await loadToday(k, t.key); else k.todayItems?.(null); } catch { k.todayItems?.(null); }
    }
    k.before?.(on);
  };

  const studyPdf = async () => {
    const k = kcp();
    if (!k || !fit || !shownFit || !layout) return;
    setBusy("pdf"); setError(null);
    const wasToday = before;
    const block = (frame.current?.contentWindow as unknown as { __kcpTitleBlock?: TitleBlock } | null)?.__kcpTitleBlock;
    const [building, suite] = shownFit.label.split(" · ");
    const sheetNow = async (name: string) => {
      k.clear();
      k.stamp?.(false);
      k.view("2d"); await wait(500);
      k.fit?.(); await wait(400);
      const c = k.snap();
      k.stamp?.(true);
      if (!c) throw new Error("The planner did not draw the plan.");
      const out = block ? await block(c, { unit: fit.unit, building, suite, rsf: shownFit.rsf, layout: name, people: 0, north: fit.north ?? null }) : c;
      return dataBytes(jpeg(out));
    };
    try {
      if (wasToday) { k.before?.(false); await wait(400); }
      const proposed = await sheetNow(layout.name);
      // Today: the suite's walls as they are, EMPTY — its kitchens, restrooms
      // and columns only, never anyone's furniture (owner, 12/21/26: "for the
      // last page thats TODAY show it empty not with my furniture layout").
      const plan = JSON.parse(k.json()) as { floors?: { id?: string }[]; scenarios?: { items?: Record<string, { type?: string }[]> }[] };
      const floorId = plan.floors?.[0]?.id ?? "f1";
      const fixed = (plan.scenarios?.[0]?.items?.[floorId] ?? []).filter((i) => isFixedFixture(i?.type) || /^fix-column/.test(String(i?.type ?? "")));
      k.todayItems?.({ [floorId]: fixed });
      k.before?.(true); await wait(500);
      const today = await sheetNow("Today");
      k.todayItems?.(null);
      k.before?.(wasToday); await wait(300);
      if (wasToday) { const t = todayOf(k); if (t) await loadToday(k, t.key).catch(() => undefined); }
      const rows: StudyPdfRow[] = [];
      for (const p of parts?.pieces ?? []) {
        rows.push({ name: p.name, usable: p.sf, sf: p.rsf, fits: p.codeMax, desks: p.desks, entries: p.entries, windows: p.windows });
        for (const r of p.rooms ?? []) rows.push({ name: r.name, usable: r.sf, sf: r.rsf, fits: r.codeMax, desks: r.desks, room: true });
      }
      if (parts?.dead) rows.push({ name: "Dead space", usable: parts.dead.sf, sf: 0, fits: 0, desks: 0, room: true });
      await downloadStudyPdf({ label: shownFit.label, studyName: layout.name, proposed, today, todayPeople: null, rows, suiteSf: parts?.suite.rsf ?? shownFit.rsf, suiteUsable: parts?.suite.sf, changes: changesText(changes),
        fitout: estimate && fitout ? { ...estimate, contingencyPct: fitout.rates.contingencyPct, rentPsf: rentInUse } : null });
    } catch (e) {
      setError(e instanceof Error ? e.message : "The PDF could not be built.");
      k.before?.(wasToday);
    } finally {
      setBusy(null);
    }
  };

  const meta = layout ? saved[layout.key] : undefined;
  // The planner: a study opens with Draw Suite and its own walls for its
  // editors, read-only for everyone else; a layout carries Drew's wall tools.
  const frameUrl = fit && layout
    ? isStudy
      ? withSuiteStamp(viewerUrl(fit.unit, layout.key, { view: !subdivider }) + (subdivider ? "&study=1" : ""), shownFit)
      : viewerUrl(fit.unit, layout.key, { view: !canEdit }) + arch
    : "";
  const custom = !!layout && isCustomKey(layout.key);

  return (
    <div className="card">
      {!fit && <SectionLabel>Floor Plan</SectionLabel>}
      {fit && (
        <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap", borderBottom: "1px solid var(--border)", marginBottom: 12 }}>
          <div style={{ display: "flex", gap: 2, flexWrap: "wrap" }}>
            <TabButton active={tab === "plan"} onClick={() => pick("plan")}>Floor Plan</TabButton>
            {tabs.map((l) => (
              <TabButton key={l.key} active={tab === l.key} onClick={() => pick(l.key)}
                drag={canEdit ? {
                  draggable: true, dragging: dragKey === l.key, title: "Drag to reorder",
                  onDragStart: (e) => { setDragKey(l.key); dragFrom.current = tabs.map((t) => t.key).join(); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", l.key); },
                  onDragOver: (e) => dragTo(l.key, e),
                  onDrop: (e) => e.preventDefault(),
                  onDragEnd: () => void dropOrder(),
                } : undefined}>
                {studyKeys.has(l.key)
                  ? <><SquareSplitHorizontal {...ICON} /> {l.name}</>
                  : <>{l.name} · {l.key === layout?.key && live ? live : l.desks}</>}
              </TabButton>
            ))}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", paddingBottom: 8 }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: "var(--fs-14)", fontWeight: 700, color: "var(--text)", marginRight: 4 }}>
              <Users {...ICON} />
              {isStudy && fit
                ? comboUnits
                  ? `Combination study · ${combinedSuites(comboUnits)} · ${(shownFit?.rsf ?? fit.rsf).toLocaleString("en-US")} SF`
                  : `Subdivide study · ${fit.rsf.toLocaleString("en-US")} SF`
                : tab !== "plan" && layout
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
                {fit?.context && (
                  <button type="button" className={`btn sm icon-tip${plate ? " primary" : ""}`} aria-pressed={plate}
                    aria-label="Floor plate" data-tip={plate ? "Hide the floor plate" : "Show the floor plate — hallways, restrooms, elevators and the suites next door"}
                    onClick={() => { const on = !plate; setPlate(on); kcp()?.context?.(on); }}>
                    <MapIcon {...ICON} />
                  </button>
                )}
                {isStudy && (
                  <SegChoice options={[{ value: "today", label: "Today" }, { value: "study", label: "Study" }] as const}
                    value={before ? "today" : "study"}
                    onChange={(v) => void showToday(v === "today")} />
                )}
                {isStudy && before && todayName && (
                  <span style={{ fontSize: "var(--fs-13)", color: "var(--muted)" }}>Today shown as {todayName}</span>
                )}
                {/* ONE menu for the studies (owner, 12/21/26: "put the combine in a
                    dropdown with subdivide together since its like the same
                    thing"): subdivide this suite, combine it with the one next
                    door, or — on a study — take the suite next door into it. */}
                {subdivider && !draft && !genOpen && ((!isStudy && !dirty) || (isStudy && !combo?.length && !before && partners.length > 0)) && (
                  <span style={{ position: "relative" }}>
                    <button type="button" className="btn sm icon-tip" aria-label="Subdivide or combine"
                      data-tip={busy === "study" ? "Making the study…" : isStudy ? "Add the suite next door to this study" : "Subdivide or combine"}
                      aria-expanded={comboMenu}
                      onClick={() => setComboMenu((o) => !o)}
                      disabled={!!busy || (!isStudy && customCount + studies.length >= MAX_CUSTOM_LAYOUTS)}>
                      {isStudy ? <Combine {...ICON} /> : <SquareSplitHorizontal {...ICON} />}
                    </button>
                    {comboMenu && (
                      <div role="menu" style={{ position: "absolute", right: 0, top: "calc(100% + 6px)", zIndex: 30, background: "var(--card)", border: "1px solid var(--border)", borderRadius: 12, boxShadow: "0 8px 24px rgba(16,24,40,.12)", padding: 6, minWidth: 240 }}>
                        {!isStudy && (
                          <button type="button" role="menuitem" className="btn sm" style={{ width: "100%", justifyContent: "flex-start", border: "none" }}
                            onClick={() => { setComboMenu(false); void createStudy(); }}>
                            <SquareSplitHorizontal {...ICON} /> Subdivide Suite {suiteNo(unitRef)}
                          </button>
                        )}
                        {partners.map((u) => (
                          <button key={u} type="button" role="menuitem" className="btn sm" style={{ width: "100%", justifyContent: "flex-start", border: "none" }}
                            onClick={() => void (isStudy ? mergeNeighbour(u) : createCombination(u))}>
                            <Combine {...ICON} /> {isStudy ? `Add Suite ${suiteNo(u)} to this study` : `Combine with Suite ${suiteNo(u)}`}
                          </button>
                        ))}
                      </div>
                    )}
                  </span>
                )}
                {canEdit && !isStudy && !dirty && !draft && !genOpen && (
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
                {canEdit && (!isStudy || subdivider) && (
                  <button type="button" className="btn sm icon-tip" aria-label={isStudy ? "Copy study" : "Save as new layout"}
                    data-tip={customCount >= MAX_CUSTOM_LAYOUTS ? `Up to ${MAX_CUSTOM_LAYOUTS} custom layouts — delete one first` : busy === "copy" ? "Saving…" : isStudy ? "Copy study" : "Save as new layout"}
                    onClick={() => { setError(null); setDialog({ mode: "copy", name: `${layout.name} copy` }); }}
                    disabled={!!busy || (overLimit && !isStudy) || customCount >= MAX_CUSTOM_LAYOUTS}>
                    <CopyPlus {...ICON} />
                  </button>
                )}
                {canEdit && custom && (!isStudy || subdivider) && !dirty && !draft && (
                  <>
                    <button type="button" className="btn sm icon-tip" aria-label="Rename layout" data-tip="Rename layout"
                      onClick={() => { setError(null); setDialog({ mode: "rename", name: layout.name }); }} disabled={!!busy}>
                      <Pencil {...ICON} />
                    </button>
                    <button type="button" className="btn sm icon-tip" aria-label="Delete layout" data-tip="Delete layout"
                      onClick={() => { setError(null); setDialog({ mode: "delete", name: layout.name }); }} disabled={!!busy}>
                      <Trash2 {...ICON} />
                    </button>
                  </>
                )}
                {canEdit && !custom && !dirty && !draft && meta?.savedAt && (
                  <button type="button" className="btn sm icon-tip" onClick={reset} disabled={!!busy}
                    aria-label="Reset to original"
                    data-tip={busy === "reset" ? "Resetting…" : "Reset to original"}>
                    <RotateCcw {...ICON} />
                  </button>
                )}
                <a className="btn sm icon-tip" href={frameUrl} target="_blank" rel="noreferrer"
                  aria-label="Full screen" data-tip="Full screen">
                  <Maximize2 {...ICON} />
                </a>
              </>
            )}
            <button type="button" className="btn sm icon-tip" onClick={copy}
              aria-label={copied ? "Link copied" : tab !== "plan" && layout ? "Copy link to this layout" : "Copy prospect link"}
              data-tip={copied ? "Link copied" : tab !== "plan" && layout ? `Copy link to ${layout.name}` : "Copy prospect link"}>
              {copied ? <CircleCheck {...ICON} /> : <Link2 {...ICON} />}
            </button>
            <DownloadMenu
              label={busy === "pdf" ? "Building PDF…" : "Download"}
              disabled={busy === "pdf"}
              items={isStudy && layout ? [
                { label: `${layout.name} (PDF)`, description: "Proposed suites, then the suite today", onClick: () => void studyPdf() },
              ] : [
                ...(tab !== "plan" && layout ? [{ label: `${layout.name} (PDF)`, description: "This layout only — plan and 3D view", onClick: () => void pdf(layout.key) }] : []),
                { label: "All layouts (PDF)", description: customCount ? `Max · Balanced · Roomy and ${customCount} custom` : "Max · Balanced · Roomy", onClick: () => void pdf() },
              ]}
            />
          </div>
        </div>
      )}

      {fit && combinedIn.length > 0 && (
        <div style={{ fontSize: "var(--fs-14)", color: "var(--muted)", margin: "0 0 10px", display: "flex", flexWrap: "wrap", gap: 12 }}>
          {combinedIn.map((c) => (
            <a key={`${c.unit}:${c.layout}`} className="text-link" href={`/units/${encodeURIComponent(c.unit)}?layout=${encodeURIComponent(c.layout)}#layouts`}>
              Combined with Suite {suiteNo(c.unit)} · {c.name} <ChevronRight {...ICON} />
            </a>
          ))}
        </div>
      )}
      {error && <StatusBanner compact tone="danger" style={{ margin: "0 0 10px" }} title={error} />}
      {tab !== "plan" && overLimit && fit && (
        <StatusBanner compact tone="warning" style={{ margin: "0 0 10px" }}
          title={`At the limit: ${shown} employees on the floor`}>
          Code allows up to {maxPeople} employees in {fit.rsf.toLocaleString("en-US")} SF (150 SF each). Remove {shown - maxPeople} {shown - maxPeople === 1 ? "desk" : "desks"} to save.
        </StatusBanner>
      )}

      {tab === "plan" || !layout || !fit ? (
        <FloorplanCard unitRef={unitRef} bare />
      ) : (
        <>
          {genOpen && (
            <div style={{ display: "flex", alignItems: "flex-end", gap: 12, flexWrap: "wrap", padding: "12px 0", borderTop: "1px solid var(--hairline)", marginBottom: 10 }}>
              <label style={{ display: "grid", gap: 4, fontSize: "var(--fs-13)", color: "var(--muted)", fontWeight: 600 }}>
                Employees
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
              title={draft.short ? `Only ${draft.short} fit with ${STYLE_LABEL[draft.style].toLowerCase()}` : `New layout for ${draft.desks} employees`}
            >
              {`${draft.summary} · not saved — Save Changes to keep it${draft.options > 1 ? `, or Try Another (${(draft.variant % draft.options) + 1} of ${draft.options})` : ""}`}
            </StatusBanner>
          )}
          <iframe
            key={`${layout.key}-${frameKey}`}
            ref={frame}
            src={frameUrl + "&embed=1" + (draft ? "&draft=1" : "")}
            aria-label={`${fit.label}, ${layout.name} layout`}
            style={{ width: "100%", height: "min(80vh, 920px)", minHeight: 480, border: "1px solid var(--border)", borderRadius: 12, display: "block", background: "var(--canvas)" }}
          />
          {heal && (
            <iframe
              key={`heal-${heal.key}`}
              ref={healFrame}
              src={viewerUrl(fit.unit, heal.key, { view: false }) + "&embed=1"}
              onLoad={() => { void runHeal(); }}
              aria-hidden="true"
              tabIndex={-1}
              style={{ position: "fixed", left: -20000, top: 0, width: 1400, height: 900, border: 0, pointerEvents: "none" }}
            />
          )}
          {heal && <div className="muted" style={{ fontSize: "var(--fs-13)", marginTop: 6 }}>Updating saved layout pictures · {heal.left} to go</div>}
          {isStudy && <StudyTable parts={parts} editable={subdivider} changes={changes} onRename={(kind, x, z, name) => kcp()?.nameAt?.(kind, x, z, name)} />}
          {isStudy && fitout && estimate && !!parts?.pieces.length && (
            <FitoutEstimateCard unitRef={unitRef} estimate={estimate} settings={fitout} rentPsf={rentInUse}
              rentFromLast={!fitout.rentPsf && !!lastRent} editable={subdivider} onRent={saveRent} onRates={saveRates} />
          )}
        </>
      )}

      {dialog && layout && (
        <div className="modalOverlay" onClick={() => setDialog(null)}>
          <div className="modal" role="dialog" aria-label={dialog.mode === "delete" ? "Delete layout" : dialog.mode === "rename" ? "Rename layout" : "Save as new layout"}
            onClick={(e) => e.stopPropagation()} style={{ width: "min(460px, 100%)", marginTop: "12vh", padding: 20 }}>
            <div className="modalHeader">
              <div style={{ fontSize: "var(--fs-14)", fontWeight: 800, color: "var(--text)" }}>
                {dialog.mode === "delete" ? `Delete "${layout.name}"?` : dialog.mode === "rename" ? (isStudy ? "Rename Study" : "Rename Layout") : isStudy ? "Copy Study" : "Save as New Layout"}
              </div>
              <button type="button" className="btn sm icon-tip" aria-label="Close" data-tip="Close" onClick={() => setDialog(null)}><X {...ICON} /></button>
            </div>
            {dialog.mode === "delete" ? (
              <div style={{ fontSize: "var(--fs-14)", color: "var(--muted)", lineHeight: 1.5 }}>
                The layout, its pictures and its link go. Max, Balanced and Roomy stay.
              </div>
            ) : (
              <label style={{ display: "grid", gap: 6, fontSize: "var(--fs-13)", color: "var(--muted)", fontWeight: 600 }}>
                Name
                <input value={dialog.name} maxLength={40} autoFocus
                  onChange={(e) => setDialog({ ...dialog, name: e.target.value })}
                  onKeyDown={(e) => { if (e.key === "Enter") void (dialog.mode === "rename" ? rename(dialog.name) : saveAsNew(dialog.name)); }} />
                {dialog.mode === "copy" && (
                  <span style={{ fontWeight: 400 }}>
                    {isStudy
                      ? <>Copies this study — walls, doors, new suites, names and furniture{dirty ? ", your unsaved changes included" : ""} — as a new study to tweak. {layout.name} stays as it was.</>
                      : <>Copies what is on the floor now{dirty || draft ? ", your unsaved changes included" : ""} — {layout.name} stays as it was.</>}
                  </span>
                )}
              </label>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 18 }}>
              <button type="button" className="btn" onClick={() => setDialog(null)}>Cancel</button>
              {dialog.mode === "delete" ? (
                <button type="button" className="btn primary" onClick={() => void remove()}><Trash2 {...ICON} /> Delete Layout</button>
              ) : dialog.mode === "rename" ? (
                <button type="button" className="btn primary" onClick={() => void rename(dialog.name)} disabled={!cleanLayoutName(dialog.name)}><Save {...ICON} /> Rename</button>
              ) : (
                <button type="button" className="btn primary" onClick={() => void saveAsNew(dialog.name)} disabled={!cleanLayoutName(dialog.name)}><CopyPlus {...ICON} /> {isStudy ? "Copy Study" : "Save New Layout"}</button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** The study's new suites: usable SF off the plan, their share of the suite's
 *  rentable SF, the doors in from outside the suite, and what is left. */
/** What the study changes from the suite as it is (app.js, KQdiff). */
type StudyChanges = { newWallFt: number; removedWallFt: number; doorsAdded: number; doorsRemoved: number; newWallRuns?: number[]; removedWallRuns?: number[] };

/** The level of work a study implies: new walls and doors in orange, what comes
 *  out in red, as the plan draws them (owner: "so we know what the level of
 *  modifications would be"). */
function ChangesLine({ c }: { c: StudyChanges | null }) {
  if (!c) return null;
  const n = (v: number, one: string, many: string) => `${v.toLocaleString("en-US")} ${v === 1 ? one : many}`;
  const added = [c.newWallFt ? `${n(c.newWallFt, "ft", "ft")} of new wall` : "", c.doorsAdded ? n(c.doorsAdded, "new door", "new doors") : ""].filter(Boolean);
  const gone = [c.removedWallFt ? `${n(c.removedWallFt, "ft", "ft")} of wall` : "", c.doorsRemoved ? n(c.doorsRemoved, "door", "doors") : ""].filter(Boolean);
  const swatch = (color: string, dashed = false) => (
    <span style={{ display: "inline-block", width: 18, height: 4, verticalAlign: "middle", marginRight: 6, background: dashed ? `repeating-linear-gradient(90deg, ${color} 0 5px, transparent 5px 8px)` : color }} />
  );
  return (
    <div style={{ marginTop: 12, display: "flex", flexWrap: "wrap", gap: "6px 22px", fontSize: "var(--fs-14)", alignItems: "center" }}>
      <span style={{ fontWeight: 700 }}>Changes from the suite</span>
      {!added.length && !gone.length ? <span style={{ color: "var(--muted)" }}>None yet — the walls and doors are as built</span> : <>
        <span>{swatch("var(--c-ea580c)")}New: {added.length ? added.join(" · ") : "none"}</span>
        <span>{swatch("var(--c-b42318)", true)}Removed: {gone.length ? gone.join(" · ") : "none"}</span>
      </>}
    </div>
  );
}

/** A space's or new room's name, renamed in place (owner: "allow user to
 *  name/modify name of new rooms"). The name is kept on the study's plan by
 *  the planner (`__kcp.nameAt`), so Save Changes keeps it. */
function NameCell({ name, editable, onSave, bold }: { name: string; editable: boolean; onSave: (n: string) => void; bold?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [v, setV] = useState(name);
  useEffect(() => { if (!editing) setV(name); }, [name, editing]);
  const commit = () => { setEditing(false); if (v.trim() && v.trim() !== name) onSave(v.trim()); };
  if (editing) {
    return (
      <input autoFocus value={v} maxLength={40} aria-label="Name" style={{ width: "100%", maxWidth: 260 }}
        onChange={(e) => setV(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") commit(); if (e.key === "Escape") { setV(name); setEditing(false); } }} />
    );
  }
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: bold ? 600 : 500 }}>
      {name}
      {editable && (
        <button type="button" className="icon-tip" data-tip="Rename" aria-label={`Rename ${name}`} onClick={() => setEditing(true)}
          style={{ border: 0, background: "none", padding: 2, cursor: "pointer", color: "var(--muted)", display: "inline-flex" }}>
          <Pencil size={14} strokeWidth={1.75} />
        </button>
      )}
    </span>
  );
}

/** A study's spaces as the Space Finder keeps them (lib/leasing/spaceFinder.ts). */
function studySpaces(parts: Subdivision | null) {
  return (parts?.pieces ?? []).map((p) => ({ name: p.name, usable: p.sf, rsf: p.rsf, offices: p.offices ?? 0, meeting: p.meeting ?? 0, codeMax: p.codeMax ?? 0, entries: p.entries }));
}

function StudyTable({ parts, editable, changes, onRename }: { parts: Subdivision | null; editable: boolean; changes: StudyChanges | null; onRename?: (kind: "space" | "room", x: number, z: number, name: string) => void }) {
  const money = (n: number) => n.toLocaleString("en-US");
  if (!parts || !parts.pieces.length) {
    return (
      <div style={{ marginTop: 12, fontSize: "var(--fs-14)", color: "var(--muted)" }}>
        {editable
          ? "Wall: click on an existing wall or corner, then where the new wall ends — each space it closes off shows here with its area. Remove takes out a wall or a door; Door adds an entry. Save Changes keeps the study."
          : "No new suites drawn in this study yet."}
        <ChangesLine c={changes} />
      </div>
    );
  }
  const noEntry = parts.pieces.filter((p) => p.entries === 0).length;
  return (
    <div style={{ marginTop: 14, overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr><th style={thL}>Space</th><th style={th}>Usable SF</th><th style={th}>RSF</th><th style={th}>Fits (Code)</th><th style={th}>Desks</th><th style={th}>SF / Employee</th><th style={th}>Entries</th><th style={th}>Windows</th></tr>
        </thead>
        <tbody>
          {parts.pieces.map((p) => (<Fragment key={p.name}>
            <tr className="task-row">
              <td style={tdL}><NameCell name={p.name} bold editable={editable && !!onRename && p.x != null} onSave={(n) => onRename?.("space", p.x!, p.z!, n)} /></td>
              <td style={td}>{money(p.sf)}</td>
              <td style={{ ...td, fontWeight: 600 }}>{money(p.rsf)}</td>
              <td style={{ ...td, fontWeight: 600 }}>{p.codeMax ? money(p.codeMax) : "—"}</td>
              <td style={{ ...td, color: (p.desks ?? 0) > (p.codeMax ?? Infinity) ? "var(--c-b42318)" : undefined }}>{p.desks ? money(p.desks) : "—"}</td>
              <td style={td}>{sfPerEmployee(p.rsf, p.desks) != null ? money(sfPerEmployee(p.rsf, p.desks)!) : "—"}</td>
              <td style={{ ...td, color: p.entries ? undefined : "var(--c-b42318)", fontWeight: p.entries ? undefined : 700 }}>{p.entries ? p.entries : "No entry"}</td>
              <td style={td}>{p.windows || "—"}</td>
            </tr>
            {(p.rooms ?? []).map((r) => (
              <tr key={`${p.name}-${r.name}`} className="task-row">
                <td style={{ ...tdL, paddingLeft: 28, color: "var(--muted)" }}><NameCell name={r.name} editable={editable && !!onRename && r.x != null} onSave={(n) => onRename?.("room", r.x!, r.z!, n)} /></td>
                <td style={{ ...td, color: "var(--muted)" }}>{money(r.sf)}</td>
                <td style={{ ...td, color: "var(--muted)" }}>{money(r.rsf)}</td>
                <td style={{ ...td, color: "var(--muted)" }}>{r.codeMax ? money(r.codeMax) : "—"}</td>
                <td style={{ ...td, color: "var(--muted)" }}>{r.desks ? money(r.desks) : "—"}</td>
                <td style={{ ...td, color: "var(--muted)" }}>{sfPerEmployee(r.rsf, r.desks) != null ? money(sfPerEmployee(r.rsf, r.desks)!) : "—"}</td>
                <td style={td} /><td style={td} />
              </tr>
            ))}
          </Fragment>))}
          {parts.dead && <tr>
            <td style={{ ...tdL, color: "var(--muted)" }}>Dead space</td>
            <td style={{ ...td, color: "var(--muted)" }}>{money(parts.dead.sf)}</td>
            <td style={td} /><td style={td} /><td style={td} /><td style={td} /><td style={td} /><td style={td} />
          </tr>}
          {parts.unassigned.sf > 0 && <tr>
            <td style={{ ...tdL, color: "var(--muted)" }}>Unassigned</td>
            <td style={{ ...td, color: "var(--muted)" }}>{money(parts.unassigned.sf)}</td>
            <td style={{ ...td, color: "var(--muted)" }}>{parts.unassigned.rsf ? money(parts.unassigned.rsf) : "—"}</td>
            <td style={td} /><td style={td} /><td style={td} /><td style={td} /><td style={td} />
          </tr>}
          <tr>
            <td style={{ ...tdL, fontWeight: 700, borderTop: "2px solid var(--border)" }}>Suite</td>
            <td style={{ ...td, fontWeight: 700, borderTop: "2px solid var(--border)" }}>{money(parts.suite.sf)}</td>
            <td style={{ ...td, fontWeight: 700, borderTop: "2px solid var(--border)" }}>{money(parts.suite.rsf)}</td>
            <td style={{ ...td, fontWeight: 700, borderTop: "2px solid var(--border)" }}>{money(parts.pieces.reduce((s, p) => s + (p.codeMax ?? 0), 0))}</td>
            <td style={{ ...td, fontWeight: 700, borderTop: "2px solid var(--border)" }}>{parts.pieces.some((p) => p.desks) ? money(parts.pieces.reduce((s, p) => s + (p.desks ?? 0), 0)) : "—"}</td>
            <td style={{ ...td, borderTop: "2px solid var(--border)" }} /><td style={{ ...td, borderTop: "2px solid var(--border)" }} /><td style={{ ...td, borderTop: "2px solid var(--border)" }} />
          </tr>
        </tbody>
      </table>
      <div style={{ marginTop: 8, fontSize: "var(--fs-13)", color: "var(--muted)" }}>
        RSF is each space's usable SF plus a 10% load factor; the suite's {money(parts.suite.rsf)} RSF is the rent roll's. Fits is the most people the code allows (RSF ÷ 150); SF / Employee is RSF at the desks placed in it.
        {noEntry ? ` ${noEntry} ${noEntry === 1 ? "suite has" : "suites have"} no way in from the corridor — add a door.` : ""}
      </div>
      <ChangesLine c={changes} />
    </div>
  );
}

/** A combination study's planner link names both suites and their SF (the
 *  floor stamp and the planner's suite SF), not this suite's alone. */
function withSuiteStamp(url: string, fit: { rsf: number; label: string } | null): string {
  if (!fit) return url;
  const [path, query = ""] = url.split("?");
  const q = new URLSearchParams(query);
  q.set("sf", String(fit.rsf));
  q.set("t", fit.label);
  return `${path}?${q.toString()}`;
}
