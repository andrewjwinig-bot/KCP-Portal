import { NextRequest, NextResponse } from "next/server";
import { parseStatementFile } from "@/lib/statements/parseStatementFile";
import { wholeExportProperties } from "@/lib/statements/store";
import { recordImport } from "@/lib/tracker/importEvents";
import { markTaskComplete } from "@/lib/tracker/completionStore";
import { allRuns, mergeIntoPeriod, PERIOD_RE, setPublished, shouldAutoPublish } from "@/lib/statements/store";
import { summarize } from "@/lib/statements/summary";
import { logAudit, auditIp } from "@/lib/audit";
import { combineStatementChanges, diffStatements, sameImport, type StatementChanges } from "@/lib/statements/importDiff";
import { rollAsOf } from "@/lib/rentroll/current";
import { getJSON, listJSON, storeJSON } from "@/lib/storage";

// The latest import's checks and changes (lib/statements/importDiff.ts) — the
// popup after an import, and "What changed" on Receivables.
const CHANGES_PREFIX = "laser-statement-import-changes";
const CHANGES_ID = "latest";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

/** GET — every statement period, newest first, with the roster-level totals the
 *  Monthly Statements page shows before you open one. */
export async function GET(req: NextRequest) {
  if (req.nextUrl.searchParams.get("lastChanges")) {
    const changes = await getJSON(CHANGES_PREFIX, CHANGES_ID).catch(() => null);
    return NextResponse.json({ changes: changes ?? null });
  }
  const runs = await allRuns();
  return NextResponse.json({
    ok: true,
    periods: runs.map((r) => {
      let open = 0, pastDue = 0, owing = 0, untied = 0;
      for (const st of r.statements) {
        const s = summarize(st, r.period);
        open += s.totalDue;
        pastDue += s.pastDueAmount;
        if (s.totalDue > 0.005) owing += 1;
        if (!st.tiesOut) untied += 1;
      }
      return {
        period: r.period,
        published: r.published,
        publishedAt: r.publishedAt,
        updatedAt: r.updatedAt,
        tenants: r.statements.length,
        properties: new Set(r.statements.map((s) => s.propertyCode)).size,
        openBalance: Math.round(open * 100) / 100,
        pastDue: Math.round(pastDue * 100) / 100,
        tenantsOwing: owing,
        untied,
        sources: r.sources,
      };
    }),
  });
}

/** POST (multipart) — import one Skyline "Statement" export.
 *  Fields: file, period? ("YYYY-MM", defaults to the newest charge date in the
 *  file), uploadedBy?, autoPublish? ("0" to hold back).
 *
 *  The tie-out is the gate: when every tenant in the month reconciles to the
 *  balance Skyline printed, the month publishes itself — a clean import needs no
 *  ceremony. A single tenant that doesn't reconcile holds the whole month back
 *  for review, because a statement we can't reconcile is one we shouldn't be
 *  asking anyone to pay. */
export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: "Expected a multipart upload." }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "No file was uploaded." }, { status: 400 });
  const uploadedBy = String(form.get("uploadedBy") ?? "").trim() || null;
  const requested = String(form.get("period") ?? "").trim();
  if (requested && !PERIOD_RE.test(requested)) {
    return NextResponse.json({ error: `"${requested}" isn't a valid period — use YYYY-MM.` }, { status: 400 });
  }

  let parsed;
  try {
    parsed = await parseStatementFile(Buffer.from(await file.arrayBuffer()));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not read that file." }, { status: 400 });
  }
  if (parsed.statements.length === 0) {
    return NextResponse.json(
      { error: "No tenant statements found. Upload Skyline's Laser Statement — the PDF or the Excel export — as it was saved." },
      { status: 400 },
    );
  }
  const period = requested || parsed.period;
  if (!period) {
    return NextResponse.json({ error: "No charge dates in the file — pick the statement month and try again." }, { status: 400 });
  }

  // The statements on file BEFORE this import, for the checks and the "what
  // changed" popup. Best-effort: a failed read must never stop an import.
  const runsBefore = await allRuns().catch(() => null);
  const importedAt = new Date().toISOString();

  const merge = await mergeIntoPeriod(period, parsed.statements, {
    filename: file.name,
    importedAt,
    exportedAt: parsed.exportedAt,
    importedBy: uploadedBy,
    tenantCount: parsed.statements.length,
  }, { clearAbsentInProperties: wholeExportProperties(parsed.statements) });
  let run = merge.run;

  // Judged on the WHOLE merged month, not just this file — a second export
  // can't auto-publish over an earlier one's unreconciled tenant.
  const untied = run.statements.filter((s) => !s.tiesOut);
  const wantsAutoPublish = String(form.get("autoPublish") ?? "1") !== "0";
  const autoPublish = shouldAutoPublish({ wants: wantsAutoPublish, untied: untied.length, alreadyPublished: run.published });
  if (autoPublish) run = (await setPublished(period, true)) ?? run;

  // Mark the Data Imports reminder satisfied. Best-effort — a bookkeeping
  // failure must never fail an import that has already been stored.
  try { await recordImport("imp-stmts", { at: new Date().toISOString(), by: uploadedBy }); } catch { /* best-effort */ }
  // …and tick that MONTH's "Laser Statements" task on the tracker / Work Queue
  // (owner: imported November and it still read overdue). The statement's own
  // period decides the month, so importing October and December ticks theirs.
  try {
    const [py, pm] = period.split("-").map(Number);
    await markTaskComplete(py, pm - 1, "m-stmts", { at: new Date().toISOString(), by: uploadedBy ?? undefined, source: "laser-statement" });
  } catch { /* best-effort */ }

  let statementChanges: StatementChanges | null = null;
  if (runsBefore) {
    try {
      const snapshots = await listJSON("rentroll-history", { fresh: true }).catch(() => []);
      const roll = snapshots.length ? rollAsOf(snapshots, period) : null;
      const now = diffStatements({
        incoming: parsed.statements, runs: runsBefore, period,
        wholeProperties: wholeExportProperties(parsed.statements), roll,
        meta: { at: importedAt, by: uploadedBy, file: file.name },
      });
      // Several building PDFs are one import: fold this file into the last if it
      // is the same person, month and moment.
      const prev = (await getJSON(CHANGES_PREFIX, CHANGES_ID).catch(() => null)) as StatementChanges | null;
      statementChanges = sameImport(prev, now) ? combineStatementChanges(prev, now) : now;
      await storeJSON(CHANGES_PREFIX, CHANGES_ID, statementChanges);
    } catch (e) {
      console.warn("[tenant-statements] import checks failed:", e);
    }
  }

  const openBalance = parsed.statements.reduce((a, s) => a + s.chargeTotal, 0);
  await logAudit({
    event: "tenant-statements.import",
    user: uploadedBy,
    ip: auditIp(req),
    detail: `${file.name} → ${period} · ${merge.stats.replaced} replaced, ${merge.stats.added} new, ${merge.stats.carriedOver} carried over · ${untied.length} untied${autoPublish ? " · auto-published" : ""}`,
  });

  return NextResponse.json({
    ok: true,
    period,
    published: run.published,
    /** This import is what put the month live. */
    autoPublished: autoPublish,
    /** Clean, but auto-publish was switched off — staff publish by hand. */
    heldByChoice: !wantsAutoPublish && untied.length === 0 && !run.published,
    /** Not live because something doesn't reconcile. */
    heldForReview: untied.length > 0 && !run.published,
    untied: untied.map((s) => s.unitRef),
    tenants: parsed.statements.length,
    totalTenants: run.statements.length,
    properties: [...new Set(parsed.statements.map((s) => s.propertyCode))].sort(),
    openBalance: Math.round(openBalance * 100) / 100,
    mismatched: parsed.mismatched,
    /** What this upload did to the month — replaced / added / left alone. */
    merge: merge.stats,
    /** The checks (possible duplicates, untied, off / over the rent roll) and
     *  what moved — this file folded into the rest of the same import. */
    statementChanges,
  });
}
