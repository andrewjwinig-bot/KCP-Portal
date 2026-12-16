import { NextResponse } from "next/server";
import { isCustomKey, isLayoutOf, planPath, staticImagePath, testFitFor } from "@/lib/testfits";
import { getSavedImage, getSavedLayout, savedLayoutsFor } from "@/lib/testfits/store";
import { hasRibbonWindows, ribbonWindows } from "@/lib/testfits/windows";
import { SUITE_ROOMS, withSuiteRooms, withWallRevisions } from "@/lib/testfits/rooms";
import { getSuiteWalls } from "@/lib/testfits/wallStore";
import { withSuiteColumns } from "@/lib/testfits/columns";
import { withStudyFixtures } from "@/lib/testfits/subdivide";
import { withSidelights } from "@/lib/testfits/sidelights";

// PUBLIC (the planner and the prospect's space page read it): a test-fit
// layout as last SAVED on the unit page — the plan (?unit=&layout=) or one of
// its pictures (&image=2d|3d) — else a redirect to the original shipped file.
// Only a layout TEST_FITS lists, or a CUSTOM layout saved for that unit on the
// unit page (key `c-xxxxxxxx`, served only while its record exists — it has
// no shipped file to fall back to); nothing else is reachable here.

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const unit = (q.get("unit") ?? "").toUpperCase();
  const layout = q.get("layout") ?? "";
  const image = q.get("image");
  // ?unit=&meta=1 — each layout's saved people count and when (never who),
  // so the space page shows the layouts as edited.
  if (q.get("meta") === "1") {
    if (!testFitFor(unit)) return NextResponse.json({ saved: {} });
    try {
      const all = await savedLayoutsFor(unit);
      // A custom layout is listed only when the link names it (`&layout=c-…`):
      // its name may be a prospect's ("Acme — 40 people"), so the space page
      // shows the stock three to everyone and a custom one only to whoever was
      // sent its link (an unguessable key).
      const saved = Object.fromEntries(Object.entries(all).filter(([k]) => !isCustomKey(k) || k === layout).map(([k, v]) => [k, {
        savedAt: v?.savedAt, desks: v?.desks, summary: v?.summary,
        ...(v?.custom ? { custom: true, name: v.name, createdAt: v.createdAt, ...(v.copiedFrom ? { copiedFrom: v.copiedFrom } : {}) } : {}),
      }]));
      return NextResponse.json({ saved }, { headers: { "Cache-Control": "no-cache" } });
    } catch {
      return NextResponse.json({ saved: {} });
    }
  }
  if (image && image !== "2d" && image !== "3d") return NextResponse.json({ error: "No such layout." }, { status: 404 });
  if (!isLayoutOf(unit, layout)) {
    if (!isCustomKey(layout) || !testFitFor(unit)) return NextResponse.json({ error: "No such layout." }, { status: 404 });
    return customLayout(unit, layout, image as "2d" | "3d" | null, req.url);
  }
  const fallback = new URL(image ? staticImagePath(unit, layout, image as "2d" | "3d") : planPath(unit, layout), req.url);
  try {
    if (image) {
      const bytes = await getSavedImage(unit, layout, image as "2d" | "3d");
      if (!bytes) return NextResponse.redirect(fallback, 302);
      return new NextResponse(new Uint8Array(bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-cache" } });
    }
    const saved = await getSavedLayout(unit, layout);
    if (!saved) {
      // Never saved: the original — with the suite's walls as corrected on the
      // unit page, when they have been.
      if (!(await getSuiteWalls(unit).catch(() => null))) return NextResponse.redirect(fallback, 302);
      const r = await fetch(fallback, { cache: "no-store" });
      if (!r.ok) return NextResponse.redirect(fallback, 302);
      const plan = await walledPlan(unit, (await r.json()) as Record<string, unknown>, req.url);
      return NextResponse.json({ plan }, { headers: { "Cache-Control": "no-cache" } });
    }
    // A layout never moves a wall: the suite's own rooms (lib/testfits/rooms.ts)
    // over whatever was saved, then Buildings 5–8's ribbon windows.
    const plan = await walledPlan(unit, saved.plan as Record<string, unknown>, req.url);
    return NextResponse.json({ plan }, { headers: { "Cache-Control": "no-cache" } });
  } catch {
    // A store that can't be read shows the original rather than nothing.
    return NextResponse.redirect(fallback, 302);
  }
}

/** A custom layout: its saved plan or picture, else not found (no shipped copy). */
async function customLayout(unit: string, layout: string, image: "2d" | "3d" | null, base: string): Promise<NextResponse> {
  const none = NextResponse.json({ error: "No such layout." }, { status: 404 });
  try {
    const saved = await getSavedLayout(unit, layout);
    if (!saved?.custom || saved.unit !== unit) return none;
    if (image) {
      const bytes = await getSavedImage(unit, layout, image);
      if (!bytes) return none;
      return new NextResponse(new Uint8Array(bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-cache" } });
    }
    // A subdivide study keeps its own walls — that is the point of it. It also
    // carries the suite's walls AS THEY ARE (baseRooms), so the planner can
    // colour what the study adds and takes away (app.js /*KQdiff*/).
    // A study made before the suite's walls were corrected takes the
    // correction where it never redrew that wall (rooms.ts WALL_REVISIONS),
    // and a tall window placed beside a door reads as its sidelight (sidelights.ts).
    const shipped = saved.study ? await shippedPlan(unit, base) : null;
    const plan = saved.study
      ? withBaseRooms(withSidelights(withSuiteColumns(unit, withStudyFixtures(withWallRevisions(unit, saved.plan as Record<string, unknown>, saved.createdAt ?? saved.savedAt, shipped), shipped))), await walledPlan(unit, saved.plan as Record<string, unknown>, base))
      : await walledPlan(unit, saved.plan as Record<string, unknown>, base);
    return NextResponse.json({ plan }, { headers: { "Cache-Control": "no-cache" } });
  } catch {
    return NextResponse.json({ error: "This layout could not be read." }, { status: 503 });
  }
}

/** The suite's first shipped layout (its kitchen and restroom fixtures). */
async function shippedPlan(unit: string, base: string): Promise<Record<string, unknown> | null> {
  const first = testFitFor(unit)?.layouts[0]?.key;
  if (!first) return null;
  try {
    const r = await fetch(new URL(planPath(unit, first), base), { cache: "no-store" });
    return r.ok ? ((await r.json()) as Record<string, unknown>) : null;
  } catch { return null; }
}

/** The study's plan with the suite's real walls laid beside its own. */
function withBaseRooms(plan: Record<string, unknown>, walled: Record<string, unknown>): Record<string, unknown> {
  const floors = plan.floors as Array<Record<string, unknown>> | undefined;
  const rooms = (walled.floors as Array<Record<string, unknown>> | undefined)?.[0]?.rooms;
  if (!floors?.length || !Array.isArray(rooms)) return plan;
  return { ...plan, floors: [{ ...floors[0], baseRooms: rooms }, ...floors.slice(1)] };
}

/** A layout never moves a wall (owner: "dont build new offices or add walls"):
 *  a saved plan is served with the suite's CURRENT walls and doors — the
 *  corrected set in lib/testfits/rooms.ts where there is one, else the shipped
 *  layout's — so a door added after a layout was saved (4060-101's corridor
 *  door, 12/2026) reaches it too. Then Buildings 5–8's ribbon windows. */
async function walledPlan(unit: string, plan: Record<string, unknown>, base: string): Promise<Record<string, unknown>> {
  let walled = plan;
  const corrected = await getSuiteWalls(unit).catch(() => null);
  const floors0 = plan.floors as Array<Record<string, unknown>> | undefined;
  if (corrected && floors0?.length) {
    // Walls Drew saved BEFORE a correction in WALL_REVISIONS take it too
    // (owner, 12/16/26: 4050-101's doubled wall was "still there" — his saved
    // set overrode the fix, and a study read the corrected walls as new).
    const revised = withWallRevisions(unit, { floors: [{ rooms: corrected.rooms }] }, corrected.savedAt);
    const rooms = (revised.floors as Array<{ rooms?: unknown[] }>)[0]?.rooms ?? corrected.rooms;
    walled = { ...plan, floors: [{ ...floors0[0], rooms }, ...floors0.slice(1)] };
  }
  else if (SUITE_ROOMS[unit]) walled = withSuiteRooms(unit, plan);
  else {
    const first = testFitFor(unit)?.layouts[0]?.key;
    try {
      const r = first ? await fetch(new URL(planPath(unit, first), base), { cache: "no-store" }) : null;
      const shipped = r?.ok ? ((await r.json()) as { floors?: Array<{ rooms?: unknown[] }> }) : null;
      const rooms = shipped?.floors?.[0]?.rooms;
      const floors = plan.floors as Array<Record<string, unknown>> | undefined;
      if (rooms?.length && floors?.length) walled = { ...plan, floors: [{ ...floors[0], rooms }, ...floors.slice(1)] };
    } catch { /* the saved walls, as they were */ }
  }
  // The building's columns are structural too: every plan carries the suite's own.
  walled = withSuiteColumns(unit, walled);
  return hasRibbonWindows(unit) ? ribbonWindows(walled) : walled;
}
