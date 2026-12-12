import { NextResponse } from "next/server";
import { loadDataHealth } from "@/lib/dataHealth/load";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// GET — every Data Health check (lib/dataHealth), worst first.
export async function GET() {
  return NextResponse.json(await loadDataHealth());
}
