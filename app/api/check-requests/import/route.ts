// Marie's past check requests (owner, 12/2026): POST a batch of the "REQUEST
// FOR CHECK" workbooks from Data\Accounting\Check Requests; every sheet that is
// a request becomes a read-only PAST request (status "past") — searchable, with
// its PDF, never sent to AvidXchange. NO DUPLICATES (owner): a request is
// identified by what it SAYS (`requestFingerprint` — entity, vendor, day,
// total, purpose, lines), not by its file path, so a copy saved under another
// name or re-imported from another folder is skipped, and any duplicate past
// records already stored are collapsed to the first one imported.

import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { createHash } from "crypto";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { titleCase } from "@/lib/email/portalEmail";
import { USERS } from "@/lib/users";
import { requests } from "@/lib/checkRequests/store";
import { parseLegacyRequest, requestFingerprint } from "@/lib/checkRequests/legacy";
import { legacyInvoiceNumber, nextRequestNumber, type CheckRequest } from "@/lib/checkRequests/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 120;

const MAX_FILES = 40;

const fingerprintOf = (r: CheckRequest) => requestFingerprint({
  entity: r.entity, vendorCode: r.vendorCode, vendorName: r.vendorName,
  day: r.createdAt.slice(0, 10), total: r.total, purpose: r.purpose, lines: r.lines,
});

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "No files." }, { status: 400 });
  const files = form.getAll("files").filter((f): f is File => f instanceof File).slice(0, MAX_FILES);
  const paths = (() => { try { return JSON.parse(String(form.get("meta") ?? "[]")) as { path?: string; lastModified?: number }[]; } catch { return []; } })();
  const me = await budgetUser().then((u) => (u ? titleCase(USERS[u]?.label ?? u) : null)).catch(() => null);

  const all = await requests.all();
  const now = new Date().toISOString();

  // Collapse duplicate PAST records already stored: keep the first imported.
  const seen = new Map<string, string>(); // fingerprint → id kept
  let removed = 0;
  const ordered = Object.values(all).sort((a, b) =>
    (a.status === "past" ? 1 : 0) - (b.status === "past" ? 1 : 0)
    || (a.importedFrom?.at ?? a.createdAt).localeCompare(b.importedFrom?.at ?? b.createdAt)
    || a.id.localeCompare(b.id));
  for (const r of ordered) {
    const fp = fingerprintOf(r);
    if (seen.has(fp) && r.status === "past") { await requests.remove(r.id); delete all[r.id]; removed++; continue; }
    if (!seen.has(fp)) seen.set(fp, r.id);
  }

  const numbers = Object.values(all).map((r) => r.number);
  let imported = 0, updated = 0, duplicates = 0;
  const skipped: { file: string; reason: string }[] = [];

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const path = paths[i]?.path || f.name;
    const folder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    if (!/\.xlsx?$/i.test(f.name)) { skipped.push({ file: path, reason: "not a workbook" }); continue; }
    let wb: XLSX.WorkBook;
    try { wb = XLSX.read(Buffer.from(await f.arrayBuffer()), { type: "buffer", cellDates: true }); }
    catch { skipped.push({ file: path, reason: "couldn't be read" }); continue; }
    let found = 0;
    for (const sheet of wb.SheetNames) {
      const grid = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheet], { header: 1, raw: true, defval: "" });
      const p = parseLegacyRequest(grid);
      if (!p || !p.entity) continue;
      found++;
      const id = `crp-${createHash("sha1").update(`${path}|${sheet}`).digest("hex").slice(0, 16)}`;
      const prior = all[id];
      const lastMod = paths[i]?.lastModified;
      const day = p.date || p.dueDate || (lastMod ? new Date(lastMod).toISOString().slice(0, 10) : now.slice(0, 10));
      const fp = requestFingerprint({ entity: p.entity, vendorCode: p.vendorCode, vendorName: p.vendorName || "—", day, total: p.total, purpose: p.purpose, lines: p.lines });
      const owner = seen.get(fp);
      if (owner && owner !== id) { duplicates++; continue; }
      const number = legacyInvoiceNumber(p) || (prior?.number ?? nextRequestNumber(p.entity, day, numbers));
      if (!prior) numbers.push(number);
      const r: CheckRequest = {
        id, number,
        entity: p.entity, entityName: p.entityName,
        vendorCode: p.vendorCode, vendorName: p.vendorName || "—", vendorAddress: p.vendorAddress,
        dueDate: p.dueDate, poNumber: p.poNumber, purpose: p.purpose,
        lines: p.lines, total: p.total,
        preparedBy: p.preparedBy || null, approvedBy: p.approvedBy,
        status: "past", sentAt: null,
        importedFrom: { file: f.name, sheet, folder, at: prior?.importedFrom?.at ?? now, by: prior?.importedFrom?.by ?? me },
        createdAt: `${day}T12:00:00.000Z`, updatedAt: now,
      };
      await requests.set(id, r);
      all[id] = r;
      seen.set(fp, id);
      if (prior) updated++; else imported++;
    }
    if (!found) skipped.push({ file: path, reason: "no Request for Check in it" });
  }
  return NextResponse.json({ imported, updated, duplicates, removed, skipped });
}
