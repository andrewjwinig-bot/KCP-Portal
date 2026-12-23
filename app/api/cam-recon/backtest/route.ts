// GET /api/cam-recon/backtest?year=2025 — the closed year re-run the automated
// way beside the reconciliation as sent (lib/cam/office/backtest.ts). Read-only;
// gated to the CAM Reconciliation page (the /api/cam-recon prefix).

import { NextRequest, NextResponse } from "next/server";
import { backtestAllOffice } from "@/lib/cam/office/backtestLoad";
import { CLOSED_RECON_THROUGH } from "@/lib/cam/reconYears";

export const runtime = "nodejs";
export const maxDuration = 180;

export async function GET(req: NextRequest) {
  const year = Number(req.nextUrl.searchParams.get("year")) || CLOSED_RECON_THROUGH;
  if (year > CLOSED_RECON_THROUGH) return NextResponse.json({ error: "Only a closed year can be back-tested." }, { status: 400 });
  const buildings = await backtestAllOffice(year);
  return NextResponse.json({ year, buildings, at: new Date().toISOString() });
}
