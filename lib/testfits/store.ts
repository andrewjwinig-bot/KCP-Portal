import "server-only";
import { deleteJSON, getJSON, listJSON, storeJSON } from "@/lib/storage";
import type { SavedLayoutMeta, StudySpace } from "./index";

// A test-fit layout as last SAVED on the unit page (owner, 12/2026: "allow me
// to rearrange some of the furniture on the plans and then save it … i like
// how you automate them but i might want to make some tweaks"). The plan file
// shipped in public/site/testfits is the ORIGINAL; a save lays the edited plan
// and its two pictures over it, and every view — the unit page, the planner,
// the prospect's space page and the PDF — reads the saved one. Reset deletes
// the save, so the original shows again.
//
//   testfit-layouts/<unit>__<layout>  { plan, desks, savedAt, savedBy }
//   testfit-images/<unit>__<layout>__2d { data: base64 JPEG }   (and __3d)
//
// The pictures sit apart from the plan so the planner's read stays small.
//
// CUSTOM LAYOUTS (owner, 12/2026: "copy and make new versions of floor plans
// that they can save … at the top with the 3 stock layouts … name custom and
// delete and share") live in the same two stores under a key `c-xxxxxxxx`
// (CUSTOM_KEY), marked `custom` with their name, who made them and what they
// were copied from. A stock layout's DELETE resets it; a custom one's removes it.

const PLANS = "testfit-layouts";
const IMAGES = "testfit-images";
const id = (unit: string, layout: string) => `${unit.toUpperCase()}__${layout}`;

export type SavedLayout = SavedLayoutMeta & { unit: string; layout: string; plan: unknown };

/** No seating on a vacancy (the shipped plans' rule): the planner tags every
 *  workstation as it is edited, so the tags and any people are cleared. */
export function cleanPlan(plan: Record<string, unknown>): Record<string, unknown> {
  const p = JSON.parse(JSON.stringify(plan)) as Record<string, unknown> & {
    scenarios?: { items?: Record<string, { tag?: string }[]>; assign?: Record<string, string> }[];
  };
  p.people = [];
  p.teams = [];
  for (const sc of p.scenarios ?? []) {
    sc.assign = {};
    for (const list of Object.values(sc.items ?? {})) for (const it of list) delete it.tag;
  }
  return p;
}

export async function getSavedLayout(unit: string, layout: string): Promise<SavedLayout | null> {
  return (await getJSON(PLANS, id(unit, layout))) as SavedLayout | null;
}

/** Every saved layout of a unit, keyed by layout — what the unit page shows. */
export async function savedLayoutsFor(unit: string): Promise<Record<string, SavedLayoutMeta>> {
  const all = (await listJSON(PLANS, { fresh: true })) as SavedLayout[];
  const out: Record<string, SavedLayoutMeta> = {};
  for (const s of all) {
    if (s?.unit?.toUpperCase() !== unit.toUpperCase()) continue;
    out[s.layout] = metaOf(s);
  }
  return out;
}

function metaOf(s: SavedLayout): SavedLayoutMeta {
  return {
    savedAt: s.savedAt, savedBy: s.savedBy, desks: s.desks,
    ...(s.picturesAt ? { picturesAt: s.picturesAt } : {}),
    ...(s.spaces ? { spaces: s.spaces } : {}),
    ...(s.summary ? { summary: s.summary } : {}),
    ...(s.custom ? { custom: true, name: s.name, createdAt: s.createdAt, createdBy: s.createdBy, ...(s.copiedFrom ? { copiedFrom: s.copiedFrom } : {}), ...(s.study ? { study: true } : {}), ...(s.combines?.length ? { combines: s.combines } : {}) } : {}),
  };
}

/** The COMBINATION studies made on another suite that take this one in
 *  (combine.ts) — the neighbour's unit page points to them. */
export async function combinationsWith(unit: string): Promise<{ unit: string; layout: string; name: string }[]> {
  const me = unit.toUpperCase();
  const all = (await listJSON(PLANS, { fresh: true })) as SavedLayout[];
  return all
    .filter((s) => s?.study && s.unit?.toUpperCase() !== me && (s.combines ?? []).some((u) => u.toUpperCase() === me))
    .map((s) => ({ unit: s.unit.toUpperCase(), layout: s.layout, name: s.name || "Combination study" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** A fresh custom key no layout of the unit already uses. */
export function newCustomKey(taken: Iterable<string>): string {
  const used = new Set(taken);
  for (;;) {
    const k = "c-" + Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => "abcdefghijklmnopqrstuvwxyz0123456789"[b % 36]).join("");
    if (!used.has(k)) return k;
  }
}

export async function saveLayout(unit: string, layout: string, data: {
  plan: Record<string, unknown>; desks: number | null; savedBy: string; summary?: string | null; images: { "2d"?: string; "3d"?: string };
  /** A custom layout: its name (kept from the record when omitted) and, when
   *  it is made, what it was copied from. */
  custom?: { name?: string; copiedFrom?: string | null; study?: boolean; combines?: string[]; clearCombines?: boolean };
  /** A study's spaces, for the Space Finder. */
  spaces?: StudySpace[] | null;
}): Promise<SavedLayoutMeta> {
  const savedAt = new Date().toISOString();
  // Pictures first: a plan saved without its pictures would show the old ones.
  for (const view of ["2d", "3d"] as const) {
    const b64 = data.images[view];
    if (b64) await storeJSON(IMAGES, `${id(unit, layout)}__${view}`, { data: b64, savedAt });
  }
  const prior = data.custom ? await getSavedLayout(unit, layout) : null;
  const doc: SavedLayout = {
    unit: unit.toUpperCase(), layout, plan: cleanPlan(data.plan),
    ...(data.desks != null && data.desks > 0 ? { desks: data.desks } : {}),
    ...(data.summary ? { summary: data.summary } : prior?.summary ? { summary: prior.summary } : {}),
    savedAt, savedBy: data.savedBy,
    ...(!data.images["2d"] && prior?.picturesAt ? { picturesAt: prior.picturesAt } : {}),
    ...(data.custom ? {
      custom: true,
      name: data.custom.name || prior?.name || "Custom layout",
      createdAt: prior?.createdAt ?? savedAt,
      createdBy: prior?.createdBy ?? data.savedBy,
      ...((prior?.copiedFrom ?? data.custom.copiedFrom) ? { copiedFrom: prior?.copiedFrom ?? data.custom.copiedFrom ?? undefined } : {}),
      ...((prior?.study ?? data.custom.study) ? { study: true } : {}),
      ...(!data.custom.clearCombines && (prior?.combines ?? data.custom.combines)?.length ? { combines: prior?.combines ?? data.custom.combines } : {}),
    } : {}),
    ...(data.spaces ? { spaces: data.spaces } : prior?.spaces ? { spaces: prior.spaces } : {}),
  };
  await storeJSON(PLANS, id(unit, layout), doc);
  return metaOf(doc);
}


/** A study's spaces only (the unit page sends them when a study saved before
 *  the Space Finder is opened): the plan and who saved it stay. */
export async function setStudySpaces(unit: string, layout: string, spaces: StudySpace[]): Promise<SavedLayoutMeta | null> {
  const doc = await getSavedLayout(unit, layout);
  if (!doc?.study) return null;
  const next: SavedLayout = { ...doc, spaces };
  await storeJSON(PLANS, id(unit, layout), next);
  return metaOf(next);
}

/** Every subdivide study, every suite — the Space Finder's subdivisions. */
export async function allStudies(): Promise<SavedLayout[]> {
  return ((await listJSON(PLANS, { fresh: true })) as SavedLayout[]).filter((s) => s?.study && s.custom);
}

/** Re-take a saved layout's PICTURES only (picturesStale): the plan, who saved
 *  it and when stay as they were; `picturesAt` says when they were re-shot. */
export async function retakePictures(unit: string, layout: string, images: { "2d"?: string; "3d"?: string }): Promise<SavedLayoutMeta | null> {
  const doc = await getSavedLayout(unit, layout);
  if (!doc) return null;
  const at = new Date().toISOString();
  for (const view of ["2d", "3d"] as const) {
    const b64 = images[view];
    if (b64) await storeJSON(IMAGES, `${id(unit, layout)}__${view}`, { data: b64, savedAt: at });
  }
  const next: SavedLayout = { ...doc, picturesAt: at };
  await storeJSON(PLANS, id(unit, layout), next);
  return metaOf(next);
}

export async function getSavedImage(unit: string, layout: string, view: "2d" | "3d"): Promise<Buffer | null> {
  const d = (await getJSON(IMAGES, `${id(unit, layout)}__${view}`)) as { data?: string } | null;
  return d?.data ? Buffer.from(d.data, "base64") : null;
}

/** Back to the original (a stock layout), or gone (a custom one): the save
 *  and its pictures go. */
export async function resetLayout(unit: string, layout: string): Promise<void> {
  await deleteJSON(PLANS, id(unit, layout));
  await deleteJSON(IMAGES, `${id(unit, layout)}__2d`).catch(() => false);
  await deleteJSON(IMAGES, `${id(unit, layout)}__3d`).catch(() => false);
}

// ─── Tab order (lib/testfits/tabOrder.ts) ────────────────────────────────
const ORDER = "testfit-tab-order";

/** The suite's saved tab order, or none. */
export async function getTabOrder(unit: string): Promise<string[] | null> {
  const doc = (await getJSON(ORDER, unit.toUpperCase())) as { order?: string[] } | null;
  return Array.isArray(doc?.order) ? doc!.order : null;
}

export async function saveTabOrder(unit: string, order: string[], by: string): Promise<void> {
  await storeJSON(ORDER, unit.toUpperCase(), { unit: unit.toUpperCase(), order, savedAt: new Date().toISOString(), savedBy: by });
}
