// THE RENT ROLL, CHECKED FOR WHAT TO FIX IN SKYLINE (owner, 12/2026: "when
// the rent roll is imported … send emails to harry and nancy to fix things in
// their respective properties that look wrong … just once a month … just
// known things for him to fix in skyline … missing lease terms where theres
// rent, rent on vacant spaces, things like that"). The owner's own email to
// Harry is the model: Ferry Good Treats billing with no lease terms, a named
// suite with no dates or rent, a missing expiration, a live lease with no
// rent, a lease ending this month, a vacant suite carrying rent, Tesla listed
// as a tenant, From The Boot's second suite listed vacant.
//
// Only what is plainly WRONG ON THE ROLL — never a budget call, a renewal
// opinion or anything the roll cannot show. Each finding names the suite, the
// tenant and the fix in a short line. Pure — the loader and the email are in
// rollReviewSend.ts.

export type ReviewGroup = "sc" | "office";

type Unit = {
  unitRef: string; occupantName: string; isVacant: boolean; amenity?: unknown; sqft: number;
  leaseFrom: string | null; leaseTo: string | null;
  baseRent: number; opexMonth: number; reTaxMonth: number; otherMonth: number;
};
type Prop = { propertyCode: string; units?: Unit[] };

export type RollIssueKind =
  | "vacant-billing" | "no-dates-billing" | "no-dates-no-rent" | "no-expiration"
  | "no-rent" | "expires-this-month" | "past-term-billing" | "not-a-tenant" | "storefront-vacant";

export type RollIssue = { kind: RollIssueKind; unitRef: string; suite: string; tenant: string; text: string };
export type PropertyIssues = { code: string; name: string; issues: RollIssue[] };

export type ReviewContext = {
  /** The roll's month, YYYY-MM — "this month" for an expiring lease. */
  month: string;
  group: ReviewGroup;
  groupOf: (code: string) => ReviewGroup | null;
  nameOf: (code: string) => string;
  /** Month-to-month properties (The Office Works, Korman Homes): no lease
   *  date is expected, so only the money checks run. */
  noDateChecks: (code: string) => boolean;
  /** A shared room / common space on the roll that is not a tenant. */
  isCommon: (code: string, suite: string, name: string) => boolean;
  /** Storefronts drawn as several roll suites (From The Boot = 400 + 404),
   *  by property: each a list of suites. */
  storefronts: Record<string, string[][]>;
};

/** Names on a roll that are not a tenant (owner: "tesla is not a tenant"). */
const NOT_A_TENANT = [/^tesla\b/i];
/** Charge lines, not suites: no lease or SF is expected of them. */
const CHARGE_LINE = [/\bgym\b/i, /\bout\s*front\b/i, /\bclear\s*channel\b/i, /\bbillboard\b/i];

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
const mdy = (d: string) => {
  const us = String(d).trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (us) return `${Number(us[1])}/${Number(us[2])}/${us[3].slice(-2)}`;
  const t = new Date(d); return Number.isNaN(t.getTime()) ? d : `${t.getUTCMonth() + 1}/${t.getUTCDate()}/${String(t.getUTCFullYear()).slice(2)}`;
};
const charges = (u: Unit) => (u.baseRent || 0) + (u.opexMonth || 0) + (u.reTaxMonth || 0) + (u.otherMonth || 0);
const named = (u: Unit) => !!u.occupantName?.trim() && !/^vacant\b/i.test(u.occupantName.trim());
const vacant = (u: Unit) => u.isVacant || !named(u);
const suiteOf = (code: string, ref: string) => (ref.toUpperCase().startsWith(`${code.toUpperCase()}-`) ? ref.slice(code.length + 1) : ref);
/** A roll date as "YYYY-MM". The rent roll carries Skyline's "M/D/YYYY"
 *  (12/17/26: reading it as ISO text made every lease look ended — "2/28/20"
 *  sorts before "2026-12" — and the December email told Nancy and Harry 182
 *  live leases had expired). ISO is read too. */
export function monthOf(d: string | null): string {
  if (!d) return "";
  const s = String(d).trim();
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (us) {
    const y = us[3].length === 2 ? 2000 + Number(us[3]) : Number(us[3]);
    return `${y}-${us[1].padStart(2, "0")}`;
  }
  const iso = s.match(/^(\d{4})-(\d{2})/);
  return iso ? `${iso[1]}-${iso[2]}` : "";
}

/** What a vacant suite bills, in words: "$1,500/mo rent ($17.00/SF)". */
function billingText(u: Unit, perMonth = false): string {
  if (u.baseRent >= 0.5) {
    // A home or an office rents by the month — $/SF says nothing there.
    const psf = !perMonth && u.sqft > 0 ? ` ($${((u.baseRent * 12) / u.sqft).toFixed(2)}/SF)` : "";
    return `${usd(u.baseRent)}/mo rent${psf}`;
  }
  return `${usd(charges(u))}/mo in charges`;
}

/** Everything on the roll for one person to fix, by property. Pure. */
export function rollIssues(properties: Prop[], ctx: ReviewContext): PropertyIssues[] {
  const out: PropertyIssues[] = [];
  for (const p of properties) {
    const code = String(p.propertyCode ?? "").toUpperCase();
    if (ctx.groupOf(code) !== ctx.group) continue;
    const units = (p.units ?? []).filter((u) => u?.unitRef && !u.amenity);
    const issues: RollIssue[] = [];
    const byRef = new Map(units.map((u) => [suiteOf(code, u.unitRef).toUpperCase(), u]));
    for (const u of units) {
      const suite = suiteOf(code, u.unitRef);
      const tenant = named(u) ? u.occupantName.trim() : "Vacant";
      if (ctx.isCommon(code, suite, tenant)) continue;
      const add = (kind: RollIssueKind, text: string) => issues.push({ kind, unitRef: u.unitRef, suite, tenant, text });
      const billed = charges(u) >= 0.5;

      if (vacant(u)) {
        if (billed) { add("vacant-billing", `Vacant but billing ${billingText(u, ctx.noDateChecks(code))}`); continue; }
        // A suite drawn as part of a tenant's storefront, listed vacant.
        const front = (ctx.storefronts[code] ?? []).find((g) => g.some((s) => s.toUpperCase() === suite.toUpperCase()));
        const with_ = front?.map((s) => byRef.get(s.toUpperCase())).find((o) => o && !vacant(o));
        if (with_) add("storefront-vacant", `Listed vacant${u.sqft ? ` (${Math.round(u.sqft).toLocaleString("en-US")} SF)` : ""}, but it's part of ${with_.occupantName.trim()}'s space (${front!.join(" + ")}) — combine, or is it theirs?`);
        continue;
      }
      if (NOT_A_TENANT.some((r) => r.test(tenant))) { add("not-a-tenant", "Listed as the tenant, but it isn't one — rename or clear the suite"); continue; }
      if (CHARGE_LINE.some((r) => r.test(tenant)) || /-GYM$/i.test(u.unitRef)) continue;
      if (ctx.noDateChecks(code)) continue;

      const from = u.leaseFrom, to = u.leaseTo;
      if (!from && !to) {
        add(billed ? "no-dates-billing" : "no-dates-no-rent", billed
          ? `No lease start or end, but billing ${billingText(u)}`
          : "In Skyline with no lease dates or rent — still vacant / not signed?");
        continue;
      }
      if (!to) { add("no-expiration", "No lease expiration date"); continue; }
      const toMonth = monthOf(to);
      if (toMonth < ctx.month) {
        if (u.baseRent >= 0.5) add("past-term-billing", `Lease ended ${mdy(to)} but still billing ${usd(u.baseRent)}/mo rent — key the renewal, or holding over?`);
        continue; // no rent after the term = a move-out waiting on its close-out
      }
      if (toMonth === ctx.month) { add("expires-this-month", `Lease expires ${mdy(to)} — renewing or leaving?`); continue; }
      const started = !from || monthOf(from) <= ctx.month;
      if (started && u.baseRent < 0.5) add("no-rent", `No base rent, but the lease runs to ${mdy(to)} — free rent, or rent not keyed?`);
    }
    if (issues.length) out.push({ code, name: ctx.nameOf(code), issues });
  }
  return out.sort((a, b) => a.code.localeCompare(b.code));
}
