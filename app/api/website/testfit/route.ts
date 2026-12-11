import { NextResponse } from "next/server";
import { isLayoutOf, planPath, staticImagePath, testFitFor } from "@/lib/testfits";
import { getSavedImage, getSavedLayout, savedLayoutsFor } from "@/lib/testfits/store";
import { hasRibbonWindows, ribbonWindows } from "@/lib/testfits/windows";
import { withSuiteRooms } from "@/lib/testfits/rooms";

// PUBLIC (the planner and the prospect's space page read it): a test-fit
// layout as last SAVED on the unit page — the plan (?unit=&layout=) or one of
// its pictures (&image=2d|3d) — else a redirect to the original shipped file.
// Only a layout TEST_FITS lists; nothing else is reachable here.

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
      const saved = Object.fromEntries(Object.entries(all).map(([k, v]) => [k, { savedAt: v?.savedAt, desks: v?.desks, summary: v?.summary }]));
      return NextResponse.json({ saved }, { headers: { "Cache-Control": "no-cache" } });
    } catch {
      return NextResponse.json({ saved: {} });
    }
  }
  if (!isLayoutOf(unit, layout) || (image && image !== "2d" && image !== "3d")) {
    return NextResponse.json({ error: "No such layout." }, { status: 404 });
  }
  const fallback = new URL(image ? staticImagePath(unit, layout, image as "2d" | "3d") : planPath(unit, layout), req.url);
  try {
    if (image) {
      const bytes = await getSavedImage(unit, layout, image as "2d" | "3d");
      if (!bytes) return NextResponse.redirect(fallback, 302);
      return new NextResponse(new Uint8Array(bytes), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-cache" } });
    }
    const saved = await getSavedLayout(unit, layout);
    if (!saved) return NextResponse.redirect(fallback, 302);
    // A layout never moves a wall: the suite's own rooms (lib/testfits/rooms.ts)
    // over whatever was saved, then Buildings 5–8's ribbon windows.
    const walled = withSuiteRooms(unit, saved.plan as Record<string, unknown>);
    const plan = hasRibbonWindows(unit) ? ribbonWindows(walled) : walled;
    return NextResponse.json({ plan }, { headers: { "Cache-Control": "no-cache" } });
  } catch {
    // A store that can't be read shows the original rather than nothing.
    return NextResponse.redirect(fallback, 302);
  }
}
