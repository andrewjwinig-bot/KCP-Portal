import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cronAuth";
import { wednesdayFundingCheck } from "@/lib/payroll/fundingWednesday";
import { recordedJob } from "@/lib/jobs/runStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Weekdays: two days before a pay day (the Wednesday before Friday), is the
 * payroll account going to cover it? Short → Drew and Harry are emailed
 * (lib/payroll/fundingWednesday.ts). Any other day it does nothing.
 * GET: Vercel cron (`Authorization: Bearer <CRON_SECRET>`) only (lib/cronAuth.ts).
 * Sits outside the site-auth middleware — see middleware.ts matcher.
 */
async function handleGET(req: Request) {
  if (!(await cronAuthorized(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await wednesdayFundingCheck());
}

// Recorded for the job watchdog (lib/jobs) — a run that fails, or never
// finishes, shows on Data Health.
export const GET = recordedJob("/api/cron/payroll-funding", handleGET);
