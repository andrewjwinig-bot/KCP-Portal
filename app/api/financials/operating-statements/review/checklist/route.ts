import { NextResponse } from "next/server";
import { sweepStep } from "@/lib/financials/operating-statements/reviewRun";
import { buildReviewChecklistXlsx } from "@/lib/financials/operating-statements/reviewWorkbook";
import { canReadChecklist } from "@/lib/financials/operating-statements/reviewAuth";
import { flagItems } from "@/lib/financials/operating-statements/flagTier";
import { buildFixListPdf } from "@/lib/financials/operating-statements/fixListPdf";
import { getFixMarks } from "@/lib/financials/operating-statements/flagStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 300;

// GET ?year=&format=xlsx|pdf&tiers=fix|all[&snapshot=1]
//   xlsx — the SAME workbook the import emails (To Fix, then To Look At).
//   pdf  — the printed list: every error to fix (and, with tiers=all, what to
//          look at), grouped by property, a box to tick and room for notes.
function stillBuilding(done: number, total: number) {
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="refresh" content="3"><title>Building the list…</title></head>
<body style="font-family:system-ui,sans-serif;color:#101828;padding:48px"><h2 style="font-weight:700">Building the list…</h2>
<p style="color:#475467">Re-checking every property — ${done} of ${total} done. This page downloads the file on its own once it is ready.</p></body></html>`;
  return new NextResponse(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });
}

export async function GET(req: Request) {
  if (!(await canReadChecklist())) return NextResponse.json({ error: "Not authorized." }, { status: 403 });
  const url = new URL(req.url);
  const year = Number(url.searchParams.get("year")) || new Date().getFullYear();
  const pdf = url.searchParams.get("format") === "pdf";
  const tiers = url.searchParams.get("tiers") === "all" ? ["fix", "look"] as const : ["fix"] as const;
  try {
    // The kept sweep when current; otherwise one STEP of the review — a
    // download that cannot finish in one request shows a page that reloads
    // itself until the sweep is built.
    const step = await sweepStep(year, { useKept: url.searchParams.get("snapshot") === "1" });
    if (!step.result) return stillBuilding(step.done, step.total);
    const r = step.result;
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
