// GET /api/cam-recon/pool?year= — the CAM pool tracker (lib/cam/poolTracker.ts):
// every reconciled building's recoverable pool against budget, its journal-entry
// lines against their own schedules, and the flags on its recoverable lines.
// Gated to the CAM Reconciliation page (the /api/cam-recon prefix).

import { NextRequest, NextResponse } from "next/server";
import { loadPoolTracker } from "@/lib/cam/poolTrackerLoad";

export const runtime = "nodejs";
export const maxDuration = 180;

export async function GET(req: NextRequest) {
  const year = Number(req.nextUrl.searchParams.get("year")) || new Date().getFullYear();
  const buildings = await loadPoolTracker(year);
  return NextResponse.json({ year, buildings, at: new Date().toISOString() });
}
