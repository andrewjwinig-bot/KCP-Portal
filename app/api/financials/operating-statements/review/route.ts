import { NextResponse } from "next/server";
import { reviewFlaggedLines } from "@/lib/financials/operating-statements/review";
import { flagItems } from "@/lib/financials/operating-statements/flagTier";
import { getFixMarks, getReviewSweep } from "@/lib/financials/operating-statements/flagStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 300;

// GET ?year=YYYY[&snapshot=1] — every open item across all properties, tiered
// To Fix / To Look At (`flagTier.ts`), with the "marked fixed" ticks.
// `snapshot=1` reads the LAST sweep kept (a dashboard card), running one only
// when none is kept.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const year = Number(url.searchParams.get("year")) || new Date().getFullYear();
  try {
    // The page passes `behind=1`: it shows a kept sweep at once (even one older
    // than the last GL import) and refreshes behind it. Randy's card does not
    // refresh, so it never gets a sweep taken before the newest import.
    const kept = url.searchParams.get("snapshot") === "1"
      ? await getReviewSweep(year, { anyRules: true, allowStale: url.searchParams.get("behind") === "1" })
      : null;
    const r = kept ?? await reviewFlaggedLines(year);
    const [marks] = await Promise.all([getFixMarks(year)]);
    return NextResponse.json({ ...r, items: flagItems(r), marks, fromSnapshot: !!kept });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to build review" }, { status: 500 });
  }
}
