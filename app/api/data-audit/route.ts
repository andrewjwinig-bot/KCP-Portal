// THE DATA AUDIT — read-only access to the portal for an audit agent (owner,
// 12/2026: "a skill or routine audit of all the data here … a whole team of
// agents"). `GET /api/data-audit?path=/api/...` with
// `Authorization: Bearer <the audit key>` (created on Security, admin only)
// reads that portal API AS DREW'S LOGIN, GET ONLY — so an agent sees exactly
// what the pages show, and can change nothing. Paths that are never readable
// (security, payroll by employee, investors, files, jobs) are refused by
// `auditPathAllowed`. The middleware lets this path through to its own check.
import { NextRequest, NextResponse } from "next/server";
import { SITE_COOKIE, signSiteToken } from "@/lib/site-auth";
import { auditKeyValid } from "@/lib/dataAudit/key";
import { AUDIT_DENIED, auditPathAllowed } from "@/lib/dataAudit/paths";
import { checkSharedRateLimit } from "@/lib/rate-limit";
import { auditIp } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const AS_USER = "drew";

function bearer(req: NextRequest): string | null {
  const h = req.headers.get("authorization") ?? "";
  const m = /^Bearer\s+(.+)$/i.exec(h.trim());
  return m ? m[1].trim() : null;
}

export async function GET(req: NextRequest) {
  const ip = auditIp(req) ?? "unknown";
  if (!(await auditKeyValid(bearer(req)))) {
    // A wrong key counts against the caller (across servers), so the key cannot be guessed.
    await checkSharedRateLimit(`data-audit:${ip}`, 30);
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const raw = req.nextUrl.searchParams.get("path");
  if (!raw) {
    return NextResponse.json({
      about: "Read-only portal API, as Drew's login, GET only. Call ?path=/api/<route>?<its query>.",
      denied: AUDIT_DENIED,
    });
  }
  const pathPart = auditPathAllowed(raw);
  if (!pathPart) return NextResponse.json({ error: "That path is not readable with the audit key." }, { status: 403 });

  const secret = process.env.SITE_AUTH_SECRET;
  if (!secret) return NextResponse.json({ error: "Site authentication is not configured." }, { status: 503 });
  const { value } = await signSiteToken(secret, AS_USER);
  const query = raw.includes("?") ? raw.slice(raw.indexOf("?")) : "";
  const target = new URL(pathPart + query, req.nextUrl.origin);
  console.log(`[data-audit] GET ${target.pathname}${target.search}`);

  const res = await fetch(target, {
    method: "GET",
    headers: { cookie: `${SITE_COOKIE}=${value}`, "x-data-audit": "1" },
    cache: "no-store",
    redirect: "manual",
  });
  const headers = new Headers();
  for (const h of ["content-type", "content-disposition"]) {
    const v = res.headers.get(h);
    if (v) headers.set(h, v);
  }
  headers.set("cache-control", "no-store");
  return new NextResponse(res.body, { status: res.status, headers });
}
