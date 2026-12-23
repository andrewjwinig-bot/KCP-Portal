import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { SITE_COOKIE, verifySiteToken } from "@/lib/site-auth";
import { ALL_USERS, isPathAllowed, type UserId } from "@/lib/users";
import { ATTACHMENT_TYPES } from "@/lib/checkRequests/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function authed(): Promise<boolean> {
  const secret = process.env.SITE_AUTH_SECRET;
  if (!secret) return false;
  const id = await verifySiteToken((await cookies()).get(SITE_COOKIE)?.value, secret);
  return !!id && (ALL_USERS as readonly string[]).includes(id) && isPathAllowed(id as UserId, "/check-requests");
}

/** Authorizes a browser → Vercel Blob direct upload of a check request's
 *  backup (an invoice, a quote), so a scanned PDF never hits the 4.5 MB
 *  request limit. The request carries the blob URL when it is saved. */
export async function POST(req: Request): Promise<Response> {
  const body = (await req.json()) as HandleUploadBody;
  try {
    const json = await handleUpload({
      body,
      request: req,
      onBeforeGenerateToken: async (pathname) => {
        if (!(await authed())) throw new Error("Not authorized");
        if (!pathname.startsWith("check-requests/")) throw new Error("Bad upload path");
        return { addRandomSuffix: true, maximumSizeInBytes: 25 * 1024 * 1024, allowedContentTypes: ATTACHMENT_TYPES };
      },
      onUploadCompleted: async () => { /* attached when the request is saved */ },
    });
    return NextResponse.json(json);
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? "Upload authorization failed" }, { status: 400 });
  }
}
