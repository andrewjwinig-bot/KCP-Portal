import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { SITE_COOKIE, verifySiteToken } from "@/lib/site-auth";
import { ALL_USERS, isPathAllowed, type UserId } from "@/lib/users";
import { GL_UPLOAD_PREFIX, GL_UPLOAD_MAX_BYTES } from "@/lib/financials/operating-statements/glUpload";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function authed(): Promise<boolean> {
  const secret = process.env.SITE_AUTH_SECRET;
  if (!secret) return false;
  const id = await verifySiteToken((await cookies()).get(SITE_COOKIE)?.value, secret);
  return !!id && (ALL_USERS as readonly string[]).includes(id) && isPathAllowed(id as UserId, "/financials/operating-statements");
}

/** Authorizes a browser → Vercel Blob direct upload of a General Ledger file
 *  too big for a request to the app (4.5 MB) — a year-to-date PALL runs ~17 MB
 *  (owner, 12/2026). The import then reads it from the blob by URL
 *  (`blobUrl` on the GL POST) and deletes it. */
export async function POST(req: Request): Promise<Response> {
  const body = (await req.json()) as HandleUploadBody;
  try {
    const json = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!(await authed())) throw new Error("Not authorized");
        if (!pathname.startsWith(GL_UPLOAD_PREFIX)) throw new Error("Bad upload path");
        return { addRandomSuffix: true, maximumSizeInBytes: GL_UPLOAD_MAX_BYTES };
      },
      onUploadCompleted: async () => { /* read and deleted by the GL import */ },
    });
    return NextResponse.json(json);
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? "Upload authorization failed" }, { status: 400 });
  }
}
