import { NextResponse } from "next/server";
import { loadNewEntries, newEntriesWorkbook } from "@/lib/allocated-invoicer/newEntriesLoad";

// GET ?year=2026[&from=5&to=10][&format=json] — what the newest 2000 G&A import
// added to (or took out of) the allocated accounts, entry by entry, against
// every earlier 2000 import. Gated with /api/allocation/history (Allocated Invoicer).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: Request) {
  const u = new URL(req.url);
  const year = Number(u.searchParams.get("year")) || new Date().getFullYear();
  const from = Math.min(12, Math.max(1, Number(u.searchParams.get("from")) || 1));
  const to = Math.min(12, Math.max(from, Number(u.searchParams.get("to")) || 12));
  const r = await loadNewEntries(year, from, to).catch((e) => ({ error: e instanceof Error ? e.message : "Failed" }));
  if ("error" in r) return NextResponse.json({ error: r.error }, { status: 404 });
  if (u.searchParams.get("format") === "json") return NextResponse.json(r);
  const buf = await newEntriesWorkbook(r);
  return new NextResponse(new Uint8Array(buf), { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="2000 New Allocated Entries ${year}.xlsx"`,
    "Cache-Control": "no-store",
  } });
}
