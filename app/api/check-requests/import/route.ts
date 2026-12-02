// Marie's past check requests (owner, 12/2026): POST a batch of the "REQUEST
// FOR CHECK" workbooks from Data\Accounting\Check Requests; every sheet that is
// a request becomes a read-only PAST request (status "past") — searchable, with
// its PDF, never sent to AvidXchange. Re-importing a file updates its own
// records (keyed by folder + file + sheet), never duplicates them.

import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { createHash } from "crypto";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { titleCase } from "@/lib/email/portalEmail";
import { USERS } from "@/lib/users";
import { requests } from "@/lib/checkRequests/store";
import { parseLegacyRequest } from "@/lib/checkRequests/legacy";
import { nextRequestNumber, type CheckRequest } from "@/lib/checkRequests/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 120;

const MAX_FILES = 40;

export async function POST(req: Request) {
  const form = await req.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "No files." }, { status: 400 });
  const files = form.getAll("files").filter((f): f is File => f instanceof File).slice(0, MAX_FILES);
  const paths = (() => { try { return JSON.parse(String(form.get("meta") ?? "[]")) as { path?: string; lastModified?: number }[]; } catch { return []; } })();
  const me = await budgetUser().then((u) => (u ? titleCase(USERS[u]?.label ?? u) : null)).catch(() => null);

  const all = await requests.all();
  const numbers = Object.values(all).map((r) => r.number);
  const now = new Date().toISOString();
  let imported = 0, updated = 0;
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
      const number = prior?.number ?? nextRequestNumber(p.entity, day, numbers);
      if (!prior) numbers.push(number);
      const r: CheckRequest = {
        id, number,
        entity: p.entity, entityName: p.entityName,
        vendorCode: p.vendorCode, vendorName: p.vendorName || "—", vendorAddress: p.vendorAddress,
        dueDate: p.dueDate, poNumber: p.poNumber, purpose: p.purpose,
        lines: p.lines, total: p.total,
        preparedBy: p.preparedBy || null, approvedBy: p.approvedBy,
        status: "past", sentAt: null,
        importedFrom: { file: f.name, sheet, folder, at: now, by: me },
        createdAt: `${day}T12:00:00.000Z`, updatedAt: now,
      };
      await requests.set(id, r);
      if (prior) updated++; else imported++;
    }
    if (!found) skipped.push({ file: path, reason: "no Request for Check in it" });
  }
  return NextResponse.json({ imported, updated, skipped });
}
