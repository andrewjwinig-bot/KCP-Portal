// The monthly rent-roll fix list, on demand (owner, 12/17/26: "send it to me
// first so i can review"). Drew / admin only: GET — each person's count and
// whether it was sent this month; POST { action: "preview" } — both lists to
// Drew; POST { action: "send", group } — that list to Harry / Nancy.

import { NextRequest, NextResponse } from "next/server";
import { SITE_COOKIE, verifySiteToken } from "@/lib/site-auth";
import { listJSON } from "@/lib/storage";
import { resolveCurrentRentroll } from "@/lib/rentroll/current";
import { currentSnapshotMonth, summarizeSnapshot } from "@/lib/rentroll/snapshot";
import { previewRollReview, rollReviewLists, sendRollReviewNow } from "@/lib/rentroll/rollReviewSend";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function who(req: NextRequest) {
  const secret = process.env.SITE_AUTH_SECRET;
  const user = secret ? await verifySiteToken(req.cookies.get(SITE_COOKIE)?.value, secret) : null;
  return user === "drew" || user === "admin" ? user : null;
}

async function context() {
  const snaps = (await listJSON("rentroll-history", { fresh: true })) as any[];
  const month = currentSnapshotMonth(snaps.map(summarizeSnapshot));
  const current = await resolveCurrentRentroll();
  return { month, current: current as any };
}

export async function GET(req: NextRequest) {
  if (!(await who(req))) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const { month, current } = await context();
  const lists = await rollReviewLists(month, current);
  return NextResponse.json({
    month,
    lists: lists.map((l) => ({ group: l.group, person: l.person, items: l.items, suites: l.suites, sentAt: l.sent && !l.sent.error ? l.sent.at : null, props: l.props })),
  });
}

export async function POST(req: NextRequest) {
  if (!(await who(req))) return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const { month, current } = await context();
  if (body?.action === "preview") {
    const results = await previewRollReview(month, current);
    console.info(`[rentroll fix-list] preview ${month} ` + results.map((r) => `${r.group}:${r.items}:${r.ok ? "sent" : r.error}`).join(" "));
    return NextResponse.json({ month, results });
  }
  if (body?.action === "send" && (body.group === "sc" || body.group === "office")) {
    const r = await sendRollReviewNow(month, body.group, current);
    console.info(`[rentroll fix-list] send ${month} ${body.group}:${r.items}:${r.ok ? "sent" : r.error}`);
    return NextResponse.json({ month, ...r }, { status: r.ok ? 200 : 400 });
  }
  return NextResponse.json({ error: "Unknown action" }, { status: 400 });
}
