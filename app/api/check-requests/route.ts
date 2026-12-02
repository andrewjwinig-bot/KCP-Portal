// Check requests (lib/checkRequests). GET lists them, GET ?id=&pdf=1 the PDF;
// POST saves one (new or edited); DELETE ?id= removes one. Gated to the Check
// Requests page (SENSITIVE_API_PREFIXES).

import { NextResponse } from "next/server";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { titleCase } from "@/lib/email/portalEmail";
import { USERS } from "@/lib/users";
import { requests, learnVendor } from "@/lib/checkRequests/store";
import { buildCheckRequestPdf, checkRequestFileName } from "@/lib/checkRequests/pdf";
import { notifyApprover, sendToAvid } from "@/lib/checkRequests/approval";
import { cents, isApprover, nextRequestNumber, requestTotal, statusOf, APPROVERS, type CheckRequest, type CheckRequestLine } from "@/lib/checkRequests/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 120;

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
  const myId = await budgetUser().catch(() => null);
  const me = myId ? titleCase(USERS[myId]?.label ?? myId) : null;
  const prior = typeof body.id === "string" && body.id ? await requests.get(body.id) : null;

  // APPROVE → stamp it and send it to AvidXchange. Only its approver (or
  // admin). A request already approved but not yet at Avid is retried.
  if (body.action === "approve") {
    if (!prior) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (statusOf(prior) === "sent") return NextResponse.json({ request: prior, alreadySent: true });
    if (!prior.approver) return NextResponse.json({ error: "Pick who approves it first." }, { status: 400 });
    if (myId !== prior.approver && myId !== "admin") {
      return NextResponse.json({ error: `Only ${APPROVERS[prior.approver]} can approve this request.` }, { status: 403 });
    }
    const approved: CheckRequest = statusOf(prior) === "approved" ? prior : {
      ...prior, status: "approved", approvedBy: me ?? APPROVERS[prior.approver], approvedAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
    };
    await requests.set(approved.id, approved);
    const { request, res } = await sendToAvid(approved, me);
    return NextResponse.json({
      request,
      avid: { sent: statusOf(request) === "sent", mailConfigured: res.mailConfigured, inProgress: !!res.inProgress },
    });
  }

  if (prior && statusOf(prior) !== "pending") {
    return NextResponse.json({ error: "This request is approved — it can no longer be changed." }, { status: 409 });
  }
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
  if (!isApprover(body.approver)) return NextResponse.json({ error: "Pick who approves it — Drew or Greg." }, { status: 400 });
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
    approver: body.approver,
    status: "pending",
    approvedBy: "",
    approvedAt: null,
    sentAt: null,
    createdAt: prior?.createdAt ?? now,
    updatedAt: now,
  };
  await requests.set(r.id, r);
  await learnVendor(r).catch(() => {});
  // A new request, or one handed to the other approver, emails its approver.
  let notified: { ok: boolean; to: string; error?: string } | null = null;
  if (!prior || prior.approver !== r.approver) notified = await notifyApprover(r).catch((e) => ({ ok: false, to: "", error: String(e) }));
  return NextResponse.json({ request: r, notified });
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const r = await requests.get(id);
  if (r && statusOf(r) === "sent") return NextResponse.json({ error: "This request went to AvidXchange — it is kept as the record." }, { status: 409 });
  await requests.remove(id);
  return NextResponse.json({ ok: true });
}
