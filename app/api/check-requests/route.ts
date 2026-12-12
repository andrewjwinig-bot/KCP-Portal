// Check requests (lib/checkRequests). GET lists them, GET ?id=&pdf=1 the PDF;
// POST saves one (new or edited); DELETE ?id= removes one. Gated to the Check
// Requests page (SENSITIVE_API_PREFIXES).

import { NextResponse } from "next/server";
import { budgetUser, actingAsUser } from "@/lib/financials/budgets/currentUser";
import { titleCase } from "@/lib/email/portalEmail";
import { USERS, READ_ONLY_USERS } from "@/lib/users";
import { submitterFullName } from "@/lib/checkRequests/initials";
import { withPortalEntityName } from "@/lib/checkRequests/entityName";
import { requests, learnVendor, retireNumber, usedRequestNumbers } from "@/lib/checkRequests/store";
import { checkRequestFileName } from "@/lib/checkRequests/pdf";
import { checkRequestPdf } from "@/lib/checkRequests/withAttachments";
import { sendToAvid } from "@/lib/checkRequests/send";
import { notifyMarie, NOTIFY_MARIE_FOR } from "@/lib/checkRequests/notifyMarie";
import { ATTACHMENT_TYPES, cashAccountOf, cents, cleanRequestNumber, freeVariant, nextRequestNumber, requestTotal, statusOf, withKnownNumber, type CheckRequest, type CheckRequestAttachment, type CheckRequestLine } from "@/lib/checkRequests/types";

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
    const stored = await requests.get(id);
    if (!stored) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const r = withPortalEntityName(withKnownNumber(stored));
    if (u.searchParams.get("pdf")) {
      const disp = u.searchParams.get("download") ? "attachment" : "inline";
      return new NextResponse(Buffer.from(await checkRequestPdf(r)), { headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disp}; filename="${checkRequestFileName(r)}"`,
      } });
    }
    return NextResponse.json({ request: r });
  }
  const all = Object.values(await requests.all()).map((r) => withPortalEntityName(withKnownNumber(r))).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  // Every number ever issued (deleted and sent ones too), so the page's preview
  // never offers one AvidXchange already has.
  return NextResponse.json({ requests: all, usedNumbers: await usedRequestNumbers().catch(() => []) });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const myId = await budgetUser().catch(() => null);
  // Stamped as the profile being viewed: Drew switched to Randy submits as
  // Randy ("RL", Randy Lee). What is ALLOWED stays the signed-in user's.
  const asId = (await actingAsUser().catch(() => null)) ?? myId;
  const nameOf = (id: string) => submitterFullName(titleCase(USERS[id as keyof typeof USERS]?.label ?? id));
  const me = asId ? nameOf(asId) : null;
  const signedInName = myId ? nameOf(myId) : null;
  const prior = typeof body.id === "string" && body.id ? await requests.get(body.id) : null;

  // A request goes to AvidXchange when it is saved; approval happens in Avid.
  // `action: "send"` retries one that did not get there.
  // A read-only login (Randy) submits his own requests — never someone else's.
  if (prior && myId && READ_ONLY_USERS.has(myId) && prior.preparedBy !== signedInName && !prior.origin) {
    return NextResponse.json({ error: "You can change and send only the check requests you submitted." }, { status: 403 });
  }
  if (prior && statusOf(prior) !== "pending") {
    return NextResponse.json({ error: statusOf(prior) === "past" ? "A past request is kept as it was — it can't be changed." : "This request went to AvidXchange — it can no longer be changed." }, { status: 409 });
  }
  if (body.action === "send") {
    if (!prior) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const { request, res } = await sendToAvid(prior, me);
    return NextResponse.json({ request, avid: { sent: statusOf(request) === "sent", mailConfigured: res.mailConfigured, inProgress: !!res.inProgress } });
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
  if (!str(body.vendorName)) return NextResponse.json({ error: "Enter the vendor." }, { status: 400 });
  if (!lines.length) return NextResponse.json({ error: "Add at least one line." }, { status: 400 });
  if (lines.some((l) => !(l.amount > 0))) return NextResponse.json({ error: "Every line needs an amount." }, { status: 400 });
  // An account the requester doesn't know may be left blank — AvidXchange codes
  // it (owner); the form still tries to fill it (the vendor's default account).
  const dueDate = str(body.dueDate, 10);
  if (dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) return NextResponse.json({ error: "Due date must be YYYY-MM-DD." }, { status: 400 });

  const now = new Date().toISOString();
  // Backup uploaded straight to Blob by the page — only our own upload folder,
  // PDFs and images, at most 20; one already on the request keeps its stamp.
  const kept = new Map((prior?.attachments ?? []).map((a) => [a.url, a]));
  const attachments: CheckRequestAttachment[] = (Array.isArray(body.attachments) ? body.attachments : [])
    .filter((a: Record<string, unknown>) => /^https:\/\/[a-z0-9.-]+\.blob\.vercel-storage\.com\/check-requests\//i.test(String(a?.url ?? "")))
    .filter((a: Record<string, unknown>) => ATTACHMENT_TYPES.includes(String(a?.contentType ?? "").toLowerCase()) || /\.pdf$/i.test(String(a?.name ?? "")))
    .slice(0, 20)
    .map((a: Record<string, unknown>) => kept.get(String(a.url)) ?? {
      url: String(a.url), name: str(a.name, 200) || "attachment", contentType: str(a.contentType, 80) || "application/pdf",
      size: Number(a.size) || 0, uploadedAt: now, uploadedBy: me,
    });
  // The number: typed by the user (a voided request resubmitted as …01A), else
  // the request's own, else the next one — never a number already issued.
  let number = prior?.number ?? "";
  const typed = body.number == null || body.number === "" ? null : cleanRequestNumber(body.number);
  if (body.number != null && body.number !== "" && !typed) {
    return NextResponse.json({ error: "A request # is letters, digits and hyphens, up to 20 characters." }, { status: 400 });
  }
  if (typed && typed !== prior?.number) {
    const used = (await usedRequestNumbers()).filter((n) => n !== prior?.number);
    if (used.some((n) => n.toUpperCase() === typed)) {
      return NextResponse.json({ error: `${typed} has already been used. Try ${freeVariant(typed, used)}.`, suggest: freeVariant(typed, used) }, { status: 409 });
    }
    number = typed;
  } else if (!typed && (!prior || prior.entity !== entity)) {
    number = nextRequestNumber(entity, etDate(), await usedRequestNumbers(), Object.values(await requests.all()).map((x) => x.number));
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
    cashAccount: cashAccountOf(body.cashAccount),
    lines,
    total: requestTotal(lines),
    attachments,
    preparedBy: prior?.preparedBy ?? me,
    status: "pending",
    sentAt: null,
    ...(prior?.origin ? { origin: prior.origin } : {}),
    ...(prior?.journal ? { journal: prior.journal } : {}),
    ...(prior?.interestBackup ? { interestBackup: prior.interestBackup } : {}),
    createdAt: prior?.createdAt ?? now,
    updatedAt: now,
  };
  await requests.set(r.id, r);
  await learnVendor(r).catch(() => {});
  // Straight to AvidXchange (owner: "follow that workflow of approvals in avid").
  const sent = await sendToAvid(r, me);
  const res = sent.res;
  // Randy's requests are copied to Marie (owner, 12/2026), once each.
  const request = asId && NOTIFY_MARIE_FOR.has(asId) && me
    ? await notifyMarie(sent.request, me, statusOf(sent.request) === "sent").catch(() => sent.request)
    : sent.request;
  return NextResponse.json({ request, avid: { sent: statusOf(request) === "sent", mailConfigured: res.mailConfigured, inProgress: !!res.inProgress } });
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id required" }, { status: 400 });
  const r = await requests.get(id);
  if (r && statusOf(r) === "sent") return NextResponse.json({ error: "This request went to AvidXchange — it is kept as the record." }, { status: 409 });
  await requests.remove(id);
  if (r?.number) await retireNumber(r.number).catch(() => {});
  return NextResponse.json({ ok: true });
}
