import { NextResponse } from "next/server";
import { budgetUser, actingAsUser } from "@/lib/financials/budgets/currentUser";
import { USERS, accessGroup, isPathAllowed, type UserId } from "@/lib/users";
import { isLayoutOf, testFitFor } from "@/lib/testfits";
import { resetLayout, saveLayout, savedLayoutsFor } from "@/lib/testfits/store";
import { logAudit } from "@/lib/audit";

// The unit page's test-fit editor (owner, 12/2026: "allow me to rearrange some
// of the furniture on the plans and then save it"). GET → what is saved per
// layout; POST { layout, plan, desks, images: { "2d", "3d" } } saves an edited
// layout (the planner's own pictures of it, JPEG base64); DELETE ?layout=
// goes back to the original. `/api/suites` is open to every signed-in login,
// so the caller is checked here: the Unit Info page, never a service login.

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
  } | null;
  const layout = String(b?.layout ?? "");
  if (!isLayoutOf(unit, layout)) return NextResponse.json({ error: "No such layout." }, { status: 404 });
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
    const meta = await saveLayout(unit, layout, { plan, desks, savedBy: name, images, summary });
    await logAudit({ event: "testfit.save", user: me, ip: null, detail: `${unit} · ${layout} · ${desks ?? "?"} people` }).catch(() => undefined);
    return NextResponse.json({ ok: true, saved: meta });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "The layout could not be saved." }, { status: 500 });
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  const me = await editor();
  if (!me) return NextResponse.json({ error: "Only the Unit Info page can change a layout." }, { status: 403 });
  const unit = decodeURIComponent(params.unitRef).toUpperCase();
  const layout = new URL(req.url).searchParams.get("layout") ?? "";
  if (!isLayoutOf(unit, layout)) return NextResponse.json({ error: "No such layout." }, { status: 404 });
  try {
    await resetLayout(unit, layout);
    await logAudit({ event: "testfit.reset", user: me, ip: null, detail: `${unit} · ${layout}` }).catch(() => undefined);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "The layout could not be reset." }, { status: 500 });
  }
}
