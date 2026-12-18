// The coming year's CAM / RET methodology review (lib/cam/reviewYear.ts):
//   GET  ?year=2026                → { buildings }
//   GET  ?year=2026&format=pdf[&property=4070] → the review sheet (PDF)
//   POST { year, property, unitRef, ticked }   → tick a tenant checked
//   POST { year, property, signoff: true|false } → sign the building off
// Gated to the CAM Reconciliation page (the /api/cam-recon prefix).

import { NextRequest, NextResponse } from "next/server";
import { SITE_COOKIE, verifySiteToken } from "@/lib/site-auth";
import { USERS, type UserId } from "@/lib/users";
import { loadReviewYear } from "@/lib/cam/reviewYearLoad";
import { setReviewSignoff, setReviewTick } from "@/lib/cam/reviewStore";
import { buildReviewPdf } from "@/lib/cam/reviewPdf";

export const runtime = "nodejs";
export const maxDuration = 120;

async function who(req: NextRequest): Promise<string | null> {
  const secret = process.env.SITE_AUTH_SECRET;
  const user = secret ? await verifySiteToken(req.cookies.get(SITE_COOKIE)?.value, secret) : null;
  return user ? (USERS[user as UserId]?.label ?? String(user)) : null;
}

const draftYear = () => new Date().getFullYear() - (new Date().getMonth() < 5 ? 1 : 0);

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const year = Number(sp.get("year")) || draftYear();
  const buildings = await loadReviewYear(year);
  if (sp.get("format") === "pdf") {
    const only = sp.get("property");
    const list = only ? buildings.filter((b) => b.code === only) : buildings;
    const pdf = buildReviewPdf({ year, buildings: list, generatedAt: new Date().toISOString() });
    const name = `${year} CAM Methodology Review${only ? ` - ${only}` : ""}.pdf`;
    return new NextResponse(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${name}"` } });
  }
  return NextResponse.json({ year, buildings });
}

export async function POST(req: NextRequest) {
  const by = await who(req);
  if (!by) return NextResponse.json({ error: "Sign in" }, { status: 401 });
  const b = await req.json().catch(() => ({}));
  const year = Number(b?.year), code = String(b?.property ?? "");
  if (!Number.isFinite(year) || !code) return NextResponse.json({ error: "year and property" }, { status: 400 });
  if (typeof b?.signoff === "boolean") {
    let fp: string | null = null;
    if (b.signoff) {
      // Signed against the terms as they stand NOW, read on the server.
      const building = (await loadReviewYear(year)).find((x) => x.code === code);
      if (!building) return NextResponse.json({ error: "Unknown building" }, { status: 404 });
      fp = building.fingerprint;
    }
    return NextResponse.json({ marks: await setReviewSignoff(year, code, fp, by) });
  }
  const unitRef = String(b?.unitRef ?? "");
  if (!unitRef) return NextResponse.json({ error: "unitRef" }, { status: 400 });
  return NextResponse.json({ marks: await setReviewTick(year, code, unitRef, !!b.ticked, by) });
}
