import "server-only";
import { listJSON } from "@/lib/storage";
import { liveSiteListings } from "@/lib/site/liveListings";
import type { SiteListing } from "@/lib/site/content";
import { spacePath, spaceSlug } from "@/lib/site/spaces";
import { canonicalUrl } from "@/lib/site/seo";
import { listLeads } from "@/lib/site/leadStore";
import { centerByCode } from "@/lib/centers/registry";
import { getLeasingAssumptions } from "@/lib/financials/budgets/leasingAssumptions";
import { isPathAllowed, WEBSITE_LEADS_PAGE, type UserId } from "@/lib/users";
import { lastTenantOf, listingForUnit, type LastTenant } from "./vacancy";

// What the vacant unit page shows about leasing the suite up. Each part is
// read on its own and a part the viewer may not see (leads, the budget call)
// is left out — never an error for the whole card.

export type VacancyLeasing = {
  listing: { listed: boolean; url: string | null; flyerUrl: string | null; rate: string | null; available: string | null; contactName: string | null; contactPhone: string | null; contactEmail: string | null } | null;
  leads: { count: number; recent: { at: string; name: string; company: string; source: string }[] } | null;
  lastTenant: LastTenant | null;
  budget: { year: number; kind: string; startMonth: number | null; rentPsf: number | null; monthlyRent: number | null; termYears: number | null; tiPsf: number | null; by: string | null } | null;
};

export async function loadVacancyLeasing(unitRef: string, me: UserId): Promise<VacancyLeasing> {
  const code = unitRef.split("-")[0].toUpperCase();
  const centreSlug = centerByCode(code)?.slug ?? null;
  const budgetYear = new Date().getFullYear() + 1;

  const [listings, leads, history, calls] = await Promise.all([
    liveSiteListings().catch(() => null),
    isPathAllowed(me, WEBSITE_LEADS_PAGE) ? listLeads().catch(() => null) : Promise.resolve(null),
    listJSON("rentroll-history").catch(() => []),
    isPathAllowed(me, "/financials/budgets") ? getLeasingAssumptions(budgetYear, [code]).catch(() => null) : Promise.resolve(null),
  ]);

  const l: SiteListing | null = listings ? listingForUnit<SiteListing>(listings, unitRef, centreSlug) : null;
  const slug = l ? spaceSlug(l) : null;
  const url = l ? canonicalUrl(spacePath(l)) : null;
  const listing = listings ? {
    listed: !!l, url, flyerUrl: url ? `${url}?flyer=1` : null,
    rate: l?.rentalRate ?? null, available: l?.available ?? null,
    contactName: l?.contactName ?? null, contactPhone: l?.contactPhone ?? null, contactEmail: l?.requestMoreInfoEmail ?? null,
  } : null;

  const mine = leads && slug ? leads.filter((x) => x.slug === slug).sort((a, b) => (a.at < b.at ? 1 : -1)) : null;
  const a = calls?.[unitRef] ?? calls?.[unitRef.toUpperCase()] ?? null;

  return {
    listing,
    leads: mine ? { count: mine.length, recent: mine.slice(0, 3).map((x) => ({ at: x.at, name: x.name, company: x.company, source: x.source })) } : null,
    lastTenant: lastTenantOf(history as never[], unitRef),
    budget: a ? {
      year: budgetYear, kind: a.kind, startMonth: a.startMonth ?? null, rentPsf: a.rentPsf ?? null,
      monthlyRent: a.monthlyRent ?? null, termYears: a.termYears ?? null, tiPsf: a.tiPsf ?? null,
      by: (a as { updatedBy?: string }).updatedBy ?? null,
    } : null,
  };
}
