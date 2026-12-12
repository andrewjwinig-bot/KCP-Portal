// Management fees on interest income (lib/financials/mgmtFeeInterest).
// GET ?year= the schedule; GET ?year=&format=xlsx the workbook.
// POST multipart `files` + `year` — import Liberty's Credit Interest report
//   (or statements); POST JSON { year, interest?, uo?, rate? } — a typed cell.
// Randy, read-only, may POST here (READ_ONLY_EXTRA_WRITES) — it is his task.

import { NextResponse } from "next/server";
import { actingAsUser } from "@/lib/financials/budgets/currentUser";
import { applyCredits, INTEREST_ACCOUNTS, type InterestCredit } from "@/lib/financials/mgmtFeeInterest/compute";
import { getDoc, loadView, saveDoc } from "@/lib/financials/mgmtFeeInterest/load";
import { creditsFromFile } from "@/lib/financials/mgmtFeeInterest/readFiles";
import { buildXlsx } from "@/lib/financials/mgmtFeeInterest/export";
import { syncFeeCheckRequests } from "@/lib/financials/mgmtFeeInterest/checkRequestSync";
import { titleCase } from "@/lib/email/portalEmail";
import { USERS } from "@/lib/users";
import { submitterFullName } from "@/lib/checkRequests/initials";

/** The view plus the year's fee check requests — drafted once every month is
 *  in (one per entity, to KORM1, 6610-8501, pending until someone sends it). */
async function withChecks(view: Awaited<ReturnType<typeof loadView>>, actor: string | null) {
  const by = actor ? submitterFullName(titleCase(USERS[actor as keyof typeof USERS]?.label ?? actor)) : null;
  const checkRequests = await syncFeeCheckRequests(view, by).catch(() => []);
  return { ...view, checkRequests };
}

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const yearOf = (v: unknown) => { const y = Number(v); return y >= 2020 && y <= 2100 ? y : new Date().getFullYear(); };
const KNOWN = new Set(INTEREST_ACCOUNTS.map((a) => a.last4));

export async function GET(req: Request) {
  const url = new URL(req.url);
  const year = yearOf(url.searchParams.get("year"));
  try {
    const view = await loadView(year);
    if (url.searchParams.get("format") === "xlsx") {
      const buf = await buildXlsx(view);
      return new NextResponse(new Uint8Array(buf), { headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${year} Mgmt Fees on Interest Income.xlsx"`,
      } });
    }
    return NextResponse.json(await withChecks(view, await actingAsUser().catch(() => null)));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}

export async function POST(req: Request) {
  const me = await actingAsUser();
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("multipart/form-data")) {
    const form = await req.formData();
    const year = yearOf(form.get("year"));
    const files = form.getAll("files").filter((f): f is File => typeof f === "object" && "arrayBuffer" in f);
    if (!files.length) return NextResponse.json({ error: "Choose the Credit Interest report." }, { status: 400 });
    const credits: InterestCredit[] = [];
    const report: { name: string; read: number; note: string }[] = [];
    for (const f of files.slice(0, 40)) {
      try {
        const r = await creditsFromFile(f.name, Buffer.from(await f.arrayBuffer()), year);
        credits.push(...r.credits);
        report.push({ name: f.name, read: r.credits.length, note: r.note });
      } catch (e) {
        report.push({ name: f.name, read: 0, note: e instanceof Error ? e.message : "couldn't be read" });
      }
    }
    const inYear = credits.filter((c) => Number(c.dateISO.slice(0, 4)) === year && KNOWN.has(c.last4));
    if (!inYear.length) {
      return NextResponse.json({ error: `No ${year} interest credits for the Liberty accounts were found in ${files.length === 1 ? "that file" : "those files"}.`, report }, { status: 422 });
    }
    const { doc, applied } = applyCredits(await getDoc(year), inYear);
    const at = new Date().toISOString();
    await saveDoc({ ...doc, updatedAt: at, updatedBy: me, lastImport: { at, by: me, files: files.map((f) => f.name), credits: inYear.length } });
    return NextResponse.json({ ok: true, applied, credits: inYear, report, view: await withChecks(await loadView(year), me) });
  }

  const body = await req.json().catch(() => ({}));
  const year = yearOf(body.year);
  const last4 = String(body.last4 ?? "");
  if (!KNOWN.has(last4)) return NextResponse.json({ error: "Unknown account." }, { status: 400 });
  const num = (v: unknown) => (v === null || v === "" || v === undefined ? null : Number.isFinite(Number(v)) ? Math.round(Number(v) * 100) / 100 : NaN);
  const doc = await getDoc(year);
  if ("month" in body) {
    const m = Number(body.month);
    const v = num(body.value);
    if (!(m >= 1 && m <= 12) || Number.isNaN(v)) return NextResponse.json({ error: "Enter an amount." }, { status: 400 });
    const row = [...(doc.interest[last4] ?? Array(12).fill(null))];
    row[m - 1] = v;
    doc.interest = { ...doc.interest, [last4]: row };
  } else if ("uo" in body) {
    if (!INTEREST_ACCOUNTS.find((a) => a.last4 === last4)?.uoProperty) return NextResponse.json({ error: "That account has no U&O income." }, { status: 400 });
    const v = num(body.uo);
    if (Number.isNaN(v)) return NextResponse.json({ error: "Enter an amount." }, { status: 400 });
    doc.uoOverride = { ...(doc.uoOverride ?? {}), [last4]: v };
  } else {
    return NextResponse.json({ error: "Nothing to save." }, { status: 400 });
  }
  await saveDoc({ ...doc, updatedAt: new Date().toISOString(), updatedBy: me });
  return NextResponse.json({ ok: true, view: await withChecks(await loadView(year), me) });
}
