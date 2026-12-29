// The vendor search behind a check request. GET ?q= → the best dozen matches
// from Skyline's vendor list + vendors typed on earlier requests; GET alone →
// how many are on file and when the list was imported. POST (a file) replaces
// the Skyline list — the Vendor List report exported to Excel or CSV.

import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { titleCase } from "@/lib/email/portalEmail";
import { USERS } from "@/lib/users";
import { allVendors, saveSkylineVendors, skylineVendors } from "@/lib/checkRequests/store";
import { markTaskComplete } from "@/lib/tracker/completionStore";
import { vendorTaskOccurrence } from "@/lib/tracker/taskDefs";
import { searchVendors, vendorsFromRows, type Vendor } from "@/lib/checkRequests/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams.get("q") ?? "";
  const [all, sky] = await Promise.all([allVendors(), skylineVendors()]);
  return NextResponse.json({
    vendors: q ? searchVendors(all, q) : [],
    count: all.length,
    skyline: sky ? { count: sky.vendors.length, importedAt: sky.importedAt, importedBy: sky.importedBy, fileName: sky.fileName } : null,
  });
}

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return NextResponse.json({ error: "Choose the vendor list file." }, { status: 400 });
  let best: { vendors: Vendor[]; skipped: number } = { vendors: [], skipped: 0 };
  try {
    const wb = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: "buffer" });
    for (const name of wb.SheetNames) {
      const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[name], { header: 1, raw: false, defval: "" });
      const got = vendorsFromRows(rows);
      if (got.vendors.length > best.vendors.length) best = got;
    }
  } catch {
    return NextResponse.json({ error: "Couldn't read that file — export the vendor list from Skyline as Excel or CSV." }, { status: 400 });
  }
  if (!best.vendors.length) {
    return NextResponse.json({ error: "No vendors found — the file needs a vendor # column and a name column." }, { status: 400 });
  }
  const me = await budgetUser().then((u) => (u ? titleCase(USERS[u]?.label ?? u) : null)).catch(() => null);
  await saveSkylineVendors({ vendors: best.vendors, importedAt: new Date().toISOString(), importedBy: me, fileName: file.name });
  // Ticks this quarter's "Vendor List Import" on the task tracker.
  try {
    const now = new Date(), occ = vendorTaskOccurrence(now);
    await markTaskComplete(occ.year, occ.month0, occ.id, { at: now.toISOString(), by: me ?? undefined, source: "vendor-import" });
  } catch { /* the import still landed */ }
  return NextResponse.json({ imported: best.vendors.length, skipped: best.skipped });
}
