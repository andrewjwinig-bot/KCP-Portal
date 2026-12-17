// GET /api/cam-recon/escrow-gl?property=&year= — each tenant's escrow on the
// reconciliation beside what the GL billed their suite (lib/cam/escrowCheck.ts).

import { NextRequest, NextResponse } from "next/server";
import { loadEscrowCheck } from "@/lib/cam/escrowCheck";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: NextRequest) {
  const property = req.nextUrl.searchParams.get("property") ?? "";
  const year = Number(req.nextUrl.searchParams.get("year"));
  if (!property || !Number.isFinite(year)) return NextResponse.json({ error: "property and year are required" }, { status: 400 });
  const check = await loadEscrowCheck(property, year);
  if (!check) return NextResponse.json({ error: "No reconciliation for that property and year" }, { status: 404 });
  return NextResponse.json(check);
}
