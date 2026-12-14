import { NextResponse } from "next/server";
import { budgetUser, actingAsUser } from "@/lib/financials/budgets/currentUser";
import { USERS, accessGroup, isPathAllowed, type UserId } from "@/lib/users";
import { MAX_CUSTOM_LAYOUTS, cleanLayoutName, isCustomKey, isLayoutOf, testFitFor } from "@/lib/testfits";
import { getSavedLayout, newCustomKey, resetLayout, saveLayout, savedLayoutsFor } from "@/lib/testfits/store";
import { logAudit } from "@/lib/audit";
import { canEditWalls, canSubdivide } from "@/lib/testfits/walls";
import { SUITE_ROOMS } from "@/lib/testfits/rooms";
import { getSuiteWalls, saveSuiteWalls } from "@/lib/testfits/wallStore";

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
    return NextResponse.json({ saved: await savedLayoutsFor(unit) });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not read the layouts." }, { status: 503 });
  }
}

export async function POST(req: Request, { params }: Ctx) {
  const me = await editor();
  if (!me) return NextResponse.json({ error: "Only the Unit Info page can change a layout." }, { status: 403 });
  const unit = decodeURIComponent(params.unitRef).toUpperCase();
  const b = (await req.json().catch(() => null)) as {
    layout?: string; plan?: Record<string, unknown>; desks?: number; summary?: string; images?: { "2d"?: string; "3d"?: string };
    name?: string; from?: string; walls?: boolean; study?: boolean;
  } | null;
  let layout = String(b?.layout ?? "");
  let custom: { name?: string; copiedFrom?: string | null; study?: boolean } | undefined;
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
    custom = { name, copiedFrom: cleanLayoutName(b?.from) || null, ...(study ? { study: true } : {}) };
  } else {
    const kind = await kindOf(unit, layout);
    if (!kind) return NextResponse.json({ error: "No such layout." }, { status: 404 });
    if (kind === "custom") {
      custom = { name: cleanLayoutName(b?.name) || undefined };
      study = !!(await getSavedLayout(unit, layout))?.study;
      if (study && !canSubdivide(me)) return NextResponse.json({ error: "Only Drew or Alison can change a subdivide study." }, { status: 403 });
    }
  }
  const plan = b?.plan;
  if (!plan || typeof plan !== "object" || !Array.isArray((plan as { floors?: unknown }).floors)) {
    return NextResponse.json({ error: "That isn't a plan." }, { status: 400 });
  }
  if (JSON.stringify(plan).length > MAX_PLAN) return NextResponse.json({ error: "That plan is too large to save." }, { status: 413 });
  const images: { "2d"?: string; "3d"?: string } = {};
  for (const v of ["2d", "3d"] as const) {
    const raw = String(b?.images?.[v] ?? "").replace(/^data:image\/jpeg;base64,/, "");
    if (!raw) continue;
    if (raw.length > MAX_IMAGE || !/^[A-Za-z0-9+/=]+$/.test(raw)) return NextResponse.json({ error: "A picture of the layout is too large." }, { status: 413 });
    images[v] = raw;
  }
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
    const meta = await saveLayout(unit, layout, { plan, desks, savedBy: name, images, summary, custom });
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
