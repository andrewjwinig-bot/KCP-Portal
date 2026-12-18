import { NextResponse } from "next/server";
import { loadSpaceFinder } from "@/lib/leasing/spaceFinderLoad";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// GET — every vacant office suite and every subdivision study's space
// (lib/leasing/spaceFinder.ts). The page filters them. Gated to the Space
// Finder page (SENSITIVE_API_PREFIXES).
export async function GET() {
  try {
    return NextResponse.json({ ok: true, ...(await loadSpaceFinder()) });
  } catch (e) {
    console.error("[GET /api/leasing/space-finder]", e);
    return NextResponse.json({ error: "Could not load the vacancies." }, { status: 503 });
  }
}
