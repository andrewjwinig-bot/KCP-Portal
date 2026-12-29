// Remove duplicate past check requests (owner: "just delete the duplicates").
// GET → the plan (which stays, which go). POST { remove: string[] } → removes
// the ids the confirm showed AND the server's own plan agrees on — never a
// request made in the portal, never one the plan would keep. Gated with the
// rest of /api/check-requests; every removal is in the audit log. The nightly
// backup still holds each removed record.
import { NextResponse } from "next/server";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { logAudit, auditIp } from "@/lib/audit";
import { requests } from "@/lib/checkRequests/store";
import { duplicatePlan } from "@/lib/checkRequests/duplicates";

export const dynamic = "force-dynamic";

export async function GET() {
  const all = Object.values(await requests.all());
  return NextResponse.json({ plan: duplicatePlan(all) });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { remove?: unknown };
  const asked = new Set(Array.isArray(body.remove) ? body.remove.filter((x): x is string => typeof x === "string") : []);
  if (!asked.size) return NextResponse.json({ error: "Nothing to remove." }, { status: 400 });
  const all = await requests.all();
  const plan = duplicatePlan(Object.values(all));
  const allowed = new Set(plan.flatMap((g) => g.remove));
  const ids = [...asked].filter((id) => allowed.has(id) && all[id]?.status === "past");
  for (const id of ids) await requests.remove(id);
  const user = await budgetUser().catch(() => null);
  await logAudit({
    event: "check-requests.duplicates-removed", user: user ?? null, ip: auditIp(req),
    detail: `${ids.length} past request(s): ${ids.map((id) => all[id]?.number ?? id).join(", ")}`.slice(0, 900),
  });
  return NextResponse.json({ removed: ids.length, skipped: asked.size - ids.length });
}
