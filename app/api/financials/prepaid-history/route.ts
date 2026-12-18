import { NextResponse } from "next/server";
import { monthlyStatements } from "@/lib/financials/operating-statements/mappingStore";
import { assembledGl } from "@/lib/financials/operating-statements/statementStore";
import { postedThrough } from "@/lib/financials/operating-statements/glAssemble";
import { prepaidRow, type PrepaidRow } from "@/lib/financials/operating-statements/prepaidHistory";
import { PROPERTY_DEFS } from "@/lib/properties/data";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// GET ?year= — every monthly statement's Prepaid Insurance (1910) and Prepaid
// R.E. Taxes (1920), month by month, off its own GL (read-only).
export async function GET(req: Request) {
  const url = new URL(req.url);
  const year = Number(url.searchParams.get("year")) || new Date().getFullYear();
  const mappings = await monthlyStatements();
  const out: { key: string; name: string; through: number; rows: PrepaidRow[] }[] = [];
  const queue = [...mappings];
  const work = async () => {
    for (let m = queue.shift(); m; m = queue.shift()) {
      const gl = await assembledGl(m.key, year).catch(() => null);
      if (!gl) continue;
      const through = Math.min(12, postedThrough(gl as never) || 12);
      const rows = (["ins", "ret"] as const).map((k) => prepaidRow(gl, k, through)).filter((r): r is PrepaidRow => !!r);
      if (!rows.length) continue;
      out.push({ key: m.key, name: PROPERTY_DEFS.find((p) => p.id === m.key)?.name ?? m.entityName, through, rows });
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  out.sort((a, b) => a.key.localeCompare(b.key));
  return NextResponse.json({ year, properties: out });
}
