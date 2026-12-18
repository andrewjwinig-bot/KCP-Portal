import { NextResponse } from "next/server";
import { loadUnsent } from "@/lib/invoicing/unsentLoad";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;

// GET [?limit=] — the AP outbox: recent batches released to AvidXchange across
// every flow (Allocated, Credit Card, Payroll, Commissions), newest first —
// plus `unsent`: each flow's newest PROCESSED batch with no send at or after
// it (`unsentBatches`). Generating or downloading a batch is not sending it.
export async function GET(req: Request) {
  const limit = Number(new URL(req.url).searchParams.get("limit")) || 40;
  const { sends, unsent } = await loadUnsent();
  return NextResponse.json({ sends: sends.slice(0, limit), unsent });
}
