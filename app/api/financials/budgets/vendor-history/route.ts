import { NextResponse } from "next/server";
import { vendorHistory } from "@/lib/financials/budgets/vendorHistory";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
export const maxDuration = 60;

// GET ?key=&vendor=&accounts=a,b — every charge the vendor billed the
// property (on the line's accounts), every year imported.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const key = url.searchParams.get("key");
  const vendor = url.searchParams.get("vendor");
  const accounts = (url.searchParams.get("accounts") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!key || !vendor) return NextResponse.json({ error: "key and vendor are required" }, { status: 400 });
  try {
    return NextResponse.json(await vendorHistory(key, vendor, accounts));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed" }, { status: 500 });
  }
}
