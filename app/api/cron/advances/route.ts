import { NextResponse } from "next/server";
import { cronAuthorized } from "@/lib/cronAuth";
import { remindAdvances } from "@/lib/bankTransfers/advanceReminder";
import { recordedJob } from "@/lib/jobs/runStore";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily: an advance between our accounts a week old and not yet repaid is
 * emailed to Drew, then weekly until it comes back (lib/bankTransfers/).
 * GET: Vercel cron (`Authorization: Bearer <CRON_SECRET>`) only (lib/cronAuth.ts).
 * Sits outside the site-auth middleware — see middleware.ts matcher.
 */
async function handleGET(req: Request) {
  if (!(await cronAuthorized(req))) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json(await remindAdvances());
}

// Recorded for the job watchdog (lib/jobs) — a run that fails, or never
// finishes, shows on Data Health.
export const GET = recordedJob("/api/cron/advances", handleGET);
