// The DATA AUDIT key (admin only — middleware gates this path behind the admin
// cookie, `ADMIN_PATH_PREFIXES`). GET → whether one exists; POST → a NEW key,
// shown once, replacing any before it; DELETE → revoke. Only its hash is kept.
import { NextRequest, NextResponse } from "next/server";
import { SITE_COOKIE, verifySiteToken } from "@/lib/site-auth";
import { auditKeyStatus, createAuditKey, revokeAuditKey } from "@/lib/dataAudit/key";
import { logAudit, auditIp } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function who(req: NextRequest): Promise<string | null> {
  const secret = process.env.SITE_AUTH_SECRET;
  if (!secret) return null;
  return verifySiteToken(req.cookies.get(SITE_COOKIE)?.value, secret);
}

export async function GET(req: NextRequest) {
  if (!(await who(req))) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  return NextResponse.json({ key: await auditKeyStatus() });
}

export async function POST(req: NextRequest) {
  const by = await who(req);
  if (!by) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { key, record } = await createAuditKey(by);
  await logAudit({ event: "data-audit.key.create", user: by, ip: auditIp(req), detail: `…${record.last4}` });
  return NextResponse.json({ key, record });
}

export async function DELETE(req: NextRequest) {
  const by = await who(req);
  if (!by) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  await revokeAuditKey();
  await logAudit({ event: "data-audit.key.revoke", user: by, ip: auditIp(req) });
  return NextResponse.json({ ok: true });
}
