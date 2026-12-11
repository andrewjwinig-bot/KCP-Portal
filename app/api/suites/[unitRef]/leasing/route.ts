import { NextResponse } from "next/server";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { accessGroup, isPathAllowed } from "@/lib/users";
import { loadVacancyLeasing } from "@/lib/leasing/vacancyLoad";

// The vacant unit page's Leasing card: the website listing, the inquiries it
// drew, the last tenant and the budget's leasing call (lib/leasing). Unit Info
// only, never a service login (rents and leads).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: { unitRef: string } }) {
  const me = await budgetUser();
  if (!me || !isPathAllowed(me, "/units") || accessGroup(me) === "service") {
    return NextResponse.json({ error: "Not available." }, { status: 403 });
  }
  try {
    return NextResponse.json(await loadVacancyLeasing(decodeURIComponent(params.unitRef).toUpperCase(), me));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Could not read the leasing picture." }, { status: 503 });
  }
}
