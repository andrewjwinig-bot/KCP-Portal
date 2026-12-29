import { NextResponse } from "next/server";
import { setFlagDismissed, logDismissal, listDismissals } from "@/lib/financials/operating-statements/statementStore";
import { cleanDismissEntry, summarizeDismissals } from "@/lib/financials/operating-statements/dismissReasons";
import { actingAsUser } from "@/lib/financials/budgets/currentUser";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// POST { key, year, period, lineKey, dismissed, reason?, note?, flag? } —
// mark a line's flag as dismissed (checked and fine) or restore it. A
// person's dismissal carries WHY (`DISMISS_REASONS`) and is logged, so the
// wrong flags can be read in bulk and fixed by rule.
export async function POST(req: Request) {
  try {
    const body = (await req.json()) ?? {};
    const by = await actingAsUser().catch(() => null);
    const entry = cleanDismissEntry(body, by, new Date());
    if (!entry) {
      return NextResponse.json({ error: "key, year, period and lineKey are required" }, { status: 400 });
    }
    const dismissed = body.dismissed !== false;
    const lineKeys = await setFlagDismissed(entry.key, entry.year, entry.period, entry.lineKey, dismissed, undefined,
      dismissed ? { reason: entry.reason, note: entry.note, by: entry.by } : undefined);
    // The log is a record, never a gate: a failed write does not undo the dismissal.
    await logDismissal({ ...entry, dismissed }).catch((e) => console.error("[dismiss-flag] log failed", e));
    return NextResponse.json({ ok: true, dismissed: lineKeys });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to update" }, { status: 500 });
  }
}

// GET ?since=YYYY-MM-DD — every dismissal with its reason, newest first, and
// a tally by reason and property. Read by the data audit.
export async function GET(req: Request) {
  const since = new URL(req.url).searchParams.get("since") ?? undefined;
  const log = await listDismissals(since);
  return NextResponse.json({ summary: summarizeDismissals(log.filter((e) => e.dismissed)), log });
}
