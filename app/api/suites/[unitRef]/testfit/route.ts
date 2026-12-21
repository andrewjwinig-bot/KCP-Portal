import { NextResponse } from "next/server";
import { budgetUser, actingAsUser } from "@/lib/financials/budgets/currentUser";
import { USERS, accessGroup, isPathAllowed, type UserId } from "@/lib/users";
import { MAX_CUSTOM_LAYOUTS, cleanLayoutName, cleanStudySpaces, isCustomKey, isLayoutOf, testFitFor } from "@/lib/testfits";
import { combinationsWith, getSavedLayout, getTabOrder, newCustomKey, resetLayout, retakePictures, saveLayout, saveTabOrder, savedLayoutsFor, setStudySpaces } from "@/lib/testfits/store";
import { cleanOrder } from "@/lib/testfits/tabOrder";
import { logAudit } from "@/lib/audit";
import { canEditWalls, canSubdivide } from "@/lib/testfits/walls";
import { SUITE_ROOMS } from "@/lib/testfits/rooms";
import { getSuiteWalls, saveSuiteWalls } from "@/lib/testfits/wallStore";
import { getAskingRent, getFitoutRates, saveAskingRent, saveFitoutRates } from "@/lib/testfits/fitoutStore";
import { combinePartners, combinedSuites } from "@/lib/testfits/combineNames";
import { newCombinationStudy, studyWithNeighbour } from "@/lib/testfits/servedPlan";
import { splitStudy } from "@/lib/testfits/combine";

// The unit page's test-fit editor (owner, 12/2026: "allow me to rearrange some
// of the furniture on the plans and then save it"). GET → what is saved per
// layout; POST { layout, plan, desks, images: { "2d", "3d" } } saves an edited
// layout (the planner's own pictures of it, JPEG base64); DELETE ?layout=
// goes back to the original. `/api/suites` is open to every signed-in login,
// so the caller is checked here: the Unit Info page, never a service login.
//
// CUSTOM LAYOUTS (owner, 12/2026: "copy and make new versions … that user can
// name custom and delete and share"): POST { layout: "new", name, from, … }
// makes one (a fresh `c-` key, at most MAX_CUSTOM_LAYOUTS a suite); POST on a
// custom key saves it again (with `name`, renamed); DELETE on a
// custom key REMOVES it (on a stock key it resets). A custom key counts only
// when its record exists for THIS unit.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const MAX_PLAN = 1_500_000;
const MAX_IMAGE = 1_600_000; // base64 characters, ~1.2 MB a picture

async function editor(): Promise<UserId | null> {
  const me = await budgetUser();
  if (!me) return null;
  return isPathAllowed(me, "/units") && accessGroup(me) !== "service" ? me : null;
}

type Ctx = { params: { unitRef: string } };

/** A stock layout of the unit, one of its saved custom layouts, or neither. */
async function kindOf(unit: string, layout: string): Promise<"stock" | "custom" | null> {
  if (isLayoutOf(unit, layout)) return "stock";
  if (!isCustomKey(layout) || !testFitFor(unit)) return null;
  const doc = await getSavedLayout(unit, layout);
  return doc?.custom && doc.unit === unit ? "custom" : null;
}

export async function GET(_req: Request, { params }: Ctx) {
  const unit = decodeURIComponent(params.unitRef).toUpperCase();
  if (!testFitFor(unit)) return NextResponse.json({ saved: {} });
  try {
    const [saved, order, combinedIn] = await Promise.all([savedLayoutsFor(unit), getTabOrder(unit).catch(() => null), combinationsWith(unit).catch(() => [])]);
    // The subdivide studies' fit-out estimate — for those who make studies only.
    const me = await budgetUser();
    const fitout = me && canSubdivide(me)
      ? await Promise.all([getFitoutRates(), getAskingRent(unit)]).then(([r, rent]) => ({ rates: r.rates, ratesSavedBy: r.savedBy ?? null, ratesSavedAt: r.savedAt ?? null, rentPsf: rent?.rentPsf ?? null }))
      : null;
    return NextResponse.json({ saved, order, fitout, combinedIn });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not read the layouts." }, { status: 503 });
  }
}

/** The two pictures as base64 JPEG, or what is wrong with them. */
function cleanImages(raw: { "2d"?: string; "3d"?: string } | undefined): { "2d"?: string; "3d"?: string } | string {
  const images: { "2d"?: string; "3d"?: string } = {};
  for (const v of ["2d", "3d"] as const) {
    const b64 = String(raw?.[v] ?? "").replace(/^data:image\/jpeg;base64,/, "");
    if (!b64) continue;
    if (b64.length > MAX_IMAGE || !/^[A-Za-z0-9+/=]+$/.test(b64)) return "A picture of the layout is too large.";
    images[v] = b64;
  }
  return images;
}

export async function POST(req: Request, { params }: Ctx) {
  const me = await editor();
  if (!me) return NextResponse.json({ error: "Only the Unit Info page can change a layout." }, { status: 403 });
  const unit = decodeURIComponent(params.unitRef).toUpperCase();
  const b = (await req.json().catch(() => null)) as {
    layout?: string; plan?: Record<string, unknown>; desks?: number; summary?: string; images?: { "2d"?: string; "3d"?: string };
    name?: string; from?: string; walls?: boolean; study?: boolean; retake?: boolean;
    /** A COMBINATION study: the neighbouring suite to lay beside this one. */
    combineWith?: string; combines?: unknown;
    /** Merge this neighbour into the EXISTING study `layout` (its plan as it stands is sent). */
    mergeWith?: string;
    /** Take a combination study back to this suite alone (its plan as it stands is sent). */
    uncombine?: boolean;
    spaces?: unknown; spacesOnly?: boolean; order?: unknown;
    fitoutRates?: unknown; askingRent?: unknown;
  } | null;
  // The fit-out estimate's rates (every suite) and this suite's asking rent.
  if (b && ("fitoutRates" in b || "askingRent" in b)) {
    if (!canSubdivide(me)) return NextResponse.json({ error: "Only Drew or Alison can change the fit-out estimate." }, { status: 403 });
    const by = USERS[me]?.label ?? me;
    if ("fitoutRates" in b) {
      const doc = await saveFitoutRates(b.fitoutRates, by);
      await logAudit({ event: "testfit.fitoutRates", user: me, ip: null, detail: JSON.stringify(doc.rates) }).catch(() => undefined);
      return NextResponse.json({ ok: true, rates: doc.rates });
    }
    const rent = Number(b.askingRent);
    if (!Number.isFinite(rent) || rent <= 0 || rent > 500) return NextResponse.json({ error: "Type the asking rent a square foot a year." }, { status: 400 });
    const doc = await saveAskingRent(unit, rent, by);
    return NextResponse.json({ ok: true, rentPsf: doc.rentPsf });
  }
  // The tabs' order, dragged on the unit page (lib/testfits/tabOrder.ts).
  if (b && "order" in b) {
    if (!testFitFor(unit)) return NextResponse.json({ error: "No such suite." }, { status: 404 });
    const order = cleanOrder(b.order);
    if (!order) return NextResponse.json({ error: "No order." }, { status: 400 });
    await saveTabOrder(unit, order, USERS[me]?.label ?? me);
    return NextResponse.json({ ok: true, order });
  }
  let layout = String(b?.layout ?? "");
  let custom: { name?: string; copiedFrom?: string | null; study?: boolean; combines?: string[]; clearCombines?: boolean } | undefined;
  // A COMBINATION study is built HERE, off the two suites' served walls
  // (combine.ts) — the page sends only which neighbour.
  let combinedPlan: Record<string, unknown> | null = null;
  let study = false;
  if (layout === "new") {
    if (!testFitFor(unit)) return NextResponse.json({ error: "No such layout." }, { status: 404 });
    const name = cleanLayoutName(b?.name);
    if (!name) return NextResponse.json({ error: "Give the new layout a name." }, { status: 400 });
    const saved = await savedLayoutsFor(unit);
    const customs = Object.keys(saved).filter(isCustomKey);
    if (customs.length >= MAX_CUSTOM_LAYOUTS) {
      return NextResponse.json({ error: `A suite keeps up to ${MAX_CUSTOM_LAYOUTS} custom layouts — delete one first.` }, { status: 409 });
    }
    layout = newCustomKey([...customs, ...testFitFor(unit)!.layouts.map((l) => l.key)]);
    study = !!b?.study;
    if (study && !canSubdivide(me)) return NextResponse.json({ error: "Only Drew or Alison can make a subdivide study." }, { status: 403 });
    // The neighbour: one of this suite's combine partners (same building,
    // floor and grid), sent to build a new one or carried by a copied study.
    const partnerOf = (v: unknown) => {
      const u = String(v ?? "").toUpperCase();
      return combinePartners(unit).includes(u) ? u : null;
    };
    const partner = study ? partnerOf(b?.combineWith) ?? (Array.isArray(b?.combines) ? partnerOf(b?.combines[0]) : null) : null;
    if (study && b?.combineWith && !partner) return NextResponse.json({ error: "That suite is not on this floor." }, { status: 400 });
    if (partner && b?.combineWith) {
      const built = await newCombinationStudy(unit, partner, req.url).catch(() => null);
      if (!built) return NextResponse.json({ error: `${combinedSuites([unit, partner])} do not share a wall in their plans.` }, { status: 400 });
      combinedPlan = built as Record<string, unknown>;
    }
    custom = { name, copiedFrom: cleanLayoutName(b?.from) || null, ...(study ? { study: true } : {}), ...(partner ? { combines: [partner] } : {}) };
  } else {
    const kind = await kindOf(unit, layout);
    if (!kind) return NextResponse.json({ error: "No such layout." }, { status: 404 });
    if (kind === "custom") {
      custom = { name: cleanLayoutName(b?.name) || undefined };
      const rec = await getSavedLayout(unit, layout);
      study = !!rec?.study;
      if (study && !canSubdivide(me)) return NextResponse.json({ error: "Only Drew or Alison can change a subdivide study." }, { status: 403 });
      // MERGE THE NEIGHBOUR INTO THIS STUDY: its walls, kitchens and
      // restrooms laid beside it; the study keeps everything it has.
      if (b?.mergeWith) {
        const partner = String(b.mergeWith).toUpperCase();
        if (!study) return NextResponse.json({ error: "Only a subdivide study can take in the suite next door." }, { status: 400 });
        if (rec?.combines?.length) return NextResponse.json({ error: "This study already combines two suites." }, { status: 400 });
        if (!combinePartners(unit).includes(partner)) return NextResponse.json({ error: "That suite is not on this floor." }, { status: 400 });
        const from = b?.plan && typeof b.plan === "object" ? b.plan : rec?.plan;
        const built = from ? await studyWithNeighbour(from as Record<string, unknown>, unit, partner, req.url).catch(() => null) : null;
        if (!built) return NextResponse.json({ error: `${combinedSuites([unit, partner])} do not share a wall in their plans.` }, { status: 400 });
        combinedPlan = built as Record<string, unknown>;
        custom = { ...custom, combines: [partner] };
      }
      // UNCOMBINE: the neighbour's walls and fixtures, and whatever was drawn
      // or placed on its side, come back out; this suite's side stays.
      if (b?.uncombine) {
        const partner = rec?.combines?.[0];
        if (!study || !partner) return NextResponse.json({ error: "This study does not combine two suites." }, { status: 400 });
        const from = (b?.plan && typeof b.plan === "object" ? b.plan : rec?.plan) as Record<string, unknown> | undefined;
        const built = from ? splitStudy(unit, from as Parameters<typeof splitStudy>[1], partner) : null;
        if (!built) return NextResponse.json({ error: `Suite ${partner} could not be taken out of this study.` }, { status: 400 });
        combinedPlan = built as Record<string, unknown>;
        custom = { ...custom, clearCombines: true };
      }
    }
  }
  // A study's spaces only (saved before the Space Finder): the plan stays.
  if (b?.spacesOnly) {
    const spaces = cleanStudySpaces(b?.spaces);
    if (!spaces) return NextResponse.json({ error: "No spaces." }, { status: 400 });
    const meta = await setStudySpaces(unit, layout, spaces);
    if (!meta) return NextResponse.json({ error: "That study has not been saved." }, { status: 404 });
    return NextResponse.json({ ok: true, layout, saved: meta });
  }
  // RE-TAKE (picturesStale): only the pictures of a layout already saved —
  // its plan, who saved it and when are left as they were.
  if (b?.retake) {
    const imgs = cleanImages(b?.images);
    if (typeof imgs === "string") return NextResponse.json({ error: imgs }, { status: 413 });
    if (!imgs["2d"]) return NextResponse.json({ error: "No picture to save." }, { status: 400 });
    const meta = await retakePictures(unit, layout, imgs);
    if (!meta) return NextResponse.json({ error: "That layout has not been saved." }, { status: 404 });
    return NextResponse.json({ ok: true, layout, saved: meta });
  }
  const plan = combinedPlan ?? b?.plan;
  if (!plan || typeof plan !== "object" || !Array.isArray((plan as { floors?: unknown }).floors)) {
    return NextResponse.json({ error: "That isn't a plan." }, { status: 400 });
  }
  if (JSON.stringify(plan).length > MAX_PLAN) return NextResponse.json({ error: "That plan is too large to save." }, { status: 413 });
  const images = cleanImages(b?.images);
  if (typeof images === "string") return NextResponse.json({ error: images }, { status: 413 });
  const desks = Number.isFinite(Number(b?.desks)) ? Math.round(Number(b?.desks)) : null;
  try {
    const who = (await actingAsUser()) ?? me;
    const name = USERS[who]?.label ?? who;
    const summary = typeof b?.summary === "string" ? b.summary.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, 140) : null;
    // WALLS AND DOORS (Drew / admin only): a wall or door changed on this
    // layout becomes the suite's walls, on every layout. Anyone else's save
    // keeps the furniture and is served with the suite's walls as they are.
    let walls = false;
    const rooms = (plan as { floors?: { rooms?: unknown[] }[] }).floors?.[0]?.rooms;
    if (b?.walls && !study && Array.isArray(rooms) && rooms.length) {
      if (!canEditWalls(me)) return NextResponse.json({ error: "Only Drew can change a suite's walls and doors." }, { status: 403 });
      const current = (await getSuiteWalls(unit))?.rooms ?? SUITE_ROOMS[unit] ?? null;
      if (JSON.stringify(current) !== JSON.stringify(rooms)) {
        await saveSuiteWalls(unit, rooms, name);
        walls = true;
        await logAudit({ event: "testfit.walls", user: me, ip: null, detail: `${unit} · walls / doors changed on ${layout}` }).catch(() => undefined);
      }
    }
    const meta = await saveLayout(unit, layout, { plan, desks, savedBy: name, images, summary, custom, spaces: study ? cleanStudySpaces(b?.spaces) : null });
    const made = b?.layout === "new";
    await logAudit({ event: made ? "testfit.create" : "testfit.save", user: me, ip: null, detail: `${unit} · ${made ? `${meta.name} (${layout})` : layout} · ${desks ?? "?"} people` }).catch(() => undefined);
    return NextResponse.json({ ok: true, layout, saved: meta, walls });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "The layout could not be saved." }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  const me = await editor();
  if (!me) return NextResponse.json({ error: "Only the Unit Info page can change a layout." }, { status: 403 });
  const unit = decodeURIComponent(params.unitRef).toUpperCase();
  const layout = new URL(req.url).searchParams.get("layout") ?? "";
  try {
    const kind = await kindOf(unit, layout);
    if (!kind) return NextResponse.json({ error: "No such layout." }, { status: 404 });
    if (kind === "custom" && (await getSavedLayout(unit, layout))?.study && !canSubdivide(me)) {
      return NextResponse.json({ error: "Only Drew or Alison can delete a subdivide study." }, { status: 403 });
    }
    await resetLayout(unit, layout);
    await logAudit({ event: kind === "custom" ? "testfit.delete" : "testfit.reset", user: me, ip: null, detail: `${unit} · ${layout}` }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "The layout could not be reset." }, { status: 500 });
  }
}
