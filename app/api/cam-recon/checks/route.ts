// GET /api/cam-recon/checks?year= — one status per reconciled building
// (lib/cam/checks.ts): the Methodology Review's terms and the Pool Tracker's
// expenses, combined. Gated to the CAM Reconciliation page (the /api/cam-recon
// prefix).

import { NextRequest, NextResponse } from "next/server";
import { loadReviewYear } from "@/lib/cam/reviewYearLoad";
import { loadPoolTracker } from "@/lib/cam/poolTrackerLoad";
import { combineChecks } from "@/lib/cam/checks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getFullYear();
  const [reviews, pools] = await Promise.all([
    loadReviewYear(year).catch(() => []),
    loadPoolTracker(year).catch(() => []),
  ]);
  return NextResponse.json({ year, buildings: combineChecks(reviews, pools), at: new Date().toISOString() });
}
