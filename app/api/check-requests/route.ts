// Check requests (lib/checkRequests). GET lists them, GET ?id=&pdf=1 the PDF;
// POST saves one (new or edited); DELETE ?id= removes one. Gated to the Check
// Requests page (SENSITIVE_API_PREFIXES).

import { NextResponse } from "next/server";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { titleCase } from "@/lib/email/portalEmail";
import { USERS } from "@/lib/users";
import { requests, learnVendor } from "@/lib/checkRequests/store";
import { buildCheckRequestPdf, checkRequestFileName } from "@/lib/checkRequests/pdf";
import { cents, nextRequestNumber, requestTotal, type CheckRequest, type CheckRequestLine } from "@/lib/checkRequests/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

const str = (v: unknown, max = 500) => (typeof v === "string" ? v.trim().slice(0, max) : "");
const etDate = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

export async function GET(req: Request) {
  const u = new URL(req.url);
  const id = u.searchParams.get("id");
  if (id) {
    const r = await requests.get(id);
    if (!r) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (u.searchParams.get("pdf")) {
      const disp = u.searchParams.get("download") ? "attachment" : "inline";
      return new NextResponse(Buffer.from(buildCheckRequestPdf(r)), { headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disp}; filename="${checkRequestFileName(r)}"`,
      } });
    }
    return NextResponse.json({ request: r });
  }
  const all = Object.values(await requests.all()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return NextResponse.json({ requests: all });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const me = await budgetUser().then((u) => (u ? titleCase(USERS[u]?.label ?? u) : null)).catch(() => null);
  const prior = typeof body.id === "string" && body.id ? await requests.get(body.id) : null;
  const entity = str(body.entity, 12).toUpperCase();
  const lines: CheckRequestLine[] = (Array.isArray(body.lines) ? body.lines : [])
    .map((l: Record<string, unknown>) => ({
      invoice: str(l.invoice, 120),
      entity: str(l.entity, 12).toUpperCase() || entity,
      account: str(l.account, 12),
      sub: str(l.sub, 12),
      amount: cents(Number(l.amount)),
    }))
    .filter((l: CheckRequestLine) => l.invoice || l.account || l.amount);
  if (!entity) return NextResponse.json({ error: "Pick the entity paying." }, { status: 400 });
  if (!str(body.vendorName)) return NextResponse.json({ error: "Enter the vendor." }, { status: 400 });
  if (!lines.length) return NextResponse.json({ error: "Add at least one line." }, { status: 400 });
  if (lines.some((l) => !(l.amount > 0))) return NextResponse.json({ error: "Every line needs an amount." }, { status: 400 });
  if (lines.some((l) => !l.account)) return NextResponse.json({ error: "Every line needs an account." }, { status: 400 });
  const dueDate = str(body.dueDate, 10);
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return NextResponse.json({ error: "Due date must be YYYY-MM-DD." }, { status: 400 });

  const now = new Date().toISOString();
  let number = prior?.number ?? "";
  if (!prior || prior.entity !== entity) {
    const existing = Object.values(await requests.all()).map((r) => r.number);
    number = nextRequestNumber(entity, etDate(), existing);
  }
  const r: CheckRequest = {
    id: prior?.id ?? `cr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    number,
    entity,
    entityName: str(body.entityName, 120),
    vendorCode: str(body.vendorCode, 20),
    vendorName: str(body.vendorName, 120),
    vendorAddress: str(body.vendorAddress, 400),
    dueDate,
    poNumber: str(body.poNumber, 40),
    purpose: str(body.purpose, 1000),
    lines,
    total: requestTotal(lines),
    preparedBy: prior?.preparedBy ?? me,
    approvedBy: str(body.approvedBy, 60),
    createdAt: prior?.createdAt ?? now,
    updatedAt: now,
  };
  await requests.set(r.id, r);
  await learnVendor(r).catch(() => {});
  return NextResponse.json({ request: r });
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  await requests.remove(id);
  return NextResponse.json({ ok: true });
}
