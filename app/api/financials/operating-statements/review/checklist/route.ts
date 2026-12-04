import { NextResponse } from "next/server";
import { reviewFlaggedLines } from "@/lib/financials/operating-statements/review";
import { buildReviewChecklistXlsx } from "@/lib/financials/operating-statements/reviewWorkbook";
import { canReadChecklist } from "@/lib/financials/operating-statements/reviewAuth";
import { flagItems } from "@/lib/financials/operating-statements/flagTier";
import { buildFixListPdf } from "@/lib/financials/operating-statements/fixListPdf";
import { getFixMarks, getReviewSweep } from "@/lib/financials/operating-statements/flagStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 300;

// GET ?year=&format=xlsx|pdf&tiers=fix|all[&snapshot=1]
//   xlsx — the SAME workbook the import emails (To Fix, then To Look At).
//   pdf  — the printed list: every error to fix (and, with tiers=all, what to
//          look at), grouped by property, a box to tick and room for notes.
export async function GET(req: Request) {
  if (!(await canReadChecklist())) return NextResponse.json({ error: "Not authorized." }, { status: 403 });
  const url = new URL(req.url);
  const year = Number(url.searchParams.get("year")) || new Date().getFullYear();
  const pdf = url.searchParams.get("format") === "pdf";
  const tiers = url.searchParams.get("tiers") === "all" ? ["fix", "look"] as const : ["fix"] as const;
  try {
    const kept = url.searchParams.get("snapshot") === "1" ? await getReviewSweep(year) : null;
    const r = kept ?? await reviewFlaggedLines(year);
    if (pdf) {
      const buf = buildFixListPdf({ year, generatedAt: r.generatedAt, items: flagItems(r), tiers: [...tiers], marks: await getFixMarks(year) });
      return new NextResponse(new Uint8Array(buf), {
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="Errors to Fix - ${year}.pdf"`,
        },
      });
    }
    const buf = await buildReviewChecklistXlsx(r);
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="Operating Statements - Items to Resolve - ${year}.xlsx"`,
      },
    });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to build the checklist" }, { status: 500 });
  }
}
