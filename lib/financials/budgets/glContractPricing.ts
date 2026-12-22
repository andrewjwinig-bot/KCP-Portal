// CONTRACTUAL ITEMS PRICED FROM THE GL (owner, 12/2026: "verizon for example
// we get a bill every month and its in the GL so we should seed the
// contractual items with the actual expense amounts … instead of just budget
// +3% … actually want you to utilize our data").
//
// A bucketed line's Contractual items (Verizon, Comcast, Kastle Security,
// Elevator Service, HVAC Contracts…) carry over from last year's budget of
// record by NAME. Each is matched to the vendor that bills it on the line's
// own GL accounts, and priced off that vendor's bills over the last twelve
// posted months:
//   • a FLAT contract (the last three bills within 5%) is the latest bill —
//     held flat, no +3%: the latest bill already carries any escalation —
//     every month if billed in 9+ of the 12, else × the bills it sent;
//   • a vendor whose bills VARY (HVAC, elevator — owner: "arent the exact
//     same every month") is what it actually billed over those 12 months;
//   • a year not billed monthly is laid on the months the budget item already
//     uses (the contract's schedule), else the months the GL shows.
// An item no vendor matches keeps its +3%. Typed months still win.
//
// Pure: the caller hands in the line's transactions.

export type ContractBill = { ym: number; vendor: string; amount: number };
export type VendorPricing = {
  vendor: string;
  /** Months in the window the vendor billed (net > 0). */
  bills: number;
  monthly: boolean;
  rate: number;
  /** The rate is the latest bill (last three within 5%). */
  flat: boolean;
  latestYm: number;
  /** What the vendor billed over the twelve months. */
  total: number;
  /** Calendar months (0–11) the vendor billed in the window. */
  months: boolean[];
  /** Its REGULAR bill, where one amount recurs most months beside extra
   *  charges (Sharp's Landscaping $668 a month plus the odd extra — owner,
   *  12/2026: "at least as a baseline … that to me would be contractual").
   *  `extras` is what it billed over the twelve months beyond the regular bill. */
  base?: { rate: number; months: boolean[]; count: number; extras: number;
    /** The regular bill a MONTH: the rate × how many such charges a month it
     *  averages (a weekly patrol — Allied — bills 4–5 a month). */
    perMonth: number;
    /** No one recurring amount, but billed every month at a steady level (a
     *  weekly patrol billed monthly — 4 or 5 weeks a month): priced at its
     *  average month, every charge part of the contract. */
    steady?: boolean };
  /** Bills a YEAR for a flat, non-monthly vendor. Twelve months hold three
   *  bills of a twice-a-year job when one posts a month late (LWC's November
   *  2025 windows posted in December), so it is read off their spacing. */
  perYear?: number;
  /** A year-round contract that started inside the window (the elevator
   *  company since April): its regular bill, all twelve months. */
  newContract?: number;
  /** Every charge in the window (to tell a one-off repair from the item's work). */
  charges?: { ym: number; amount: number }[];
};

/** year × 12 + (month − 1). */
export const ymOf = (year: number, month: number) => year * 12 + (month - 1);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export const ymLabel = (ym: number) => `${MON[ym % 12]} ${String(Math.floor(ym / 12) % 100).padStart(2, "0")}`;

const GENERIC = new Set([
  "service", "services", "contract", "contracts", "contractual", "inc", "llc", "co", "corp", "corporation",
  "company", "systems", "system", "repair", "repairs", "maintenance", "maint", "the", "and", "of", "monthly",
  "fee", "fees", "cable", "group", "lp", "ltd", "construction", "llp", "usa", "pa", "solutions", "misc", "miscellaneous", "expense", "expenses", "other", "general",
]);
/** An item named for the service rather than the vendor. */
const ALIASES: Record<string, string[]> = {
  // Cintas Corporation is the rug / mat rental (owner, 12/21/26: "cintas is the
  // vendor for rug rental") — every way the item is named.
  rug: ["cintas", "unifirst", "aramark"],
  rugs: ["cintas", "unifirst", "aramark"],
  mat: ["cintas", "unifirst", "aramark"],
  mats: ["cintas", "unifirst", "aramark"],
  matting: ["cintas", "unifirst", "aramark"],
  runner: ["cintas", "unifirst", "aramark"],
  runners: ["cintas", "unifirst", "aramark"],
  pest: ["orkin", "terminix", "rentokil", "ehrlich", "western", "aptive"],
  exterminator: ["orkin", "terminix", "rentokil", "ehrlich", "western", "aptive"],
  exterminating: ["orkin", "terminix", "rentokil", "ehrlich", "western", "aptive"],
  elevator: ["otis", "schindler", "kone", "thyssenkrupp", "fujitec", "nouveau"],
  elevators: ["otis", "schindler", "kone", "thyssenkrupp", "fujitec", "nouveau"],
  // Fluidics, Inc. is the Interplex's HVAC contractor (owner, 12/18/26: "Fluidics is all HVAC").
  hvac: ["fluidics", "trane", "carrier", "york", "daikin", "lennox"],
  heating: ["fluidics", "trane", "carrier", "york", "daikin", "lennox"],
  cooling: ["fluidics", "trane", "carrier", "york", "daikin", "lennox"],
  fire: ["simplex", "grinnell", "siemens", "vfp"],
  sprinkler: ["simplex", "grinnell", "vfp"],
  alarm: ["adt", "kastle", "simplex", "vector"],
  phone: ["verizon", "comcast"],
  internet: ["verizon", "comcast"],
  telephone: ["verizon", "comcast"],
  uniform: ["cintas", "unifirst", "aramark"],
  // Landscaping: the item names the work, the GL the company (owner, 12/2026:
  // "what about contractual/recurring landscaping?").
  landscape: ["landscaping", "landscapes", "lawn", "brightview", "yellowstone", "davey"],
  landscaping: ["landscape", "landscapes", "lawn", "brightview", "yellowstone", "davey"],
  lawn: ["landscape", "landscaping", "landscapes", "brightview", "yellowstone"],
  grounds: ["landscape", "landscaping", "landscapes", "lawn", "brightview", "yellowstone"],
  mowing: ["landscape", "landscaping", "landscapes", "lawn", "brightview", "yellowstone"],
  // LWC Services Inc is the Interplex's window cleaner (owner, 12/21/26: "LWC
  // Services Inc is our window cleaning vendor") — the "Window Cleaning" item
  // shares no word with it, and twice a year is too few bills to match by amount.
  window: ["lwc"],
  windows: ["lwc"],
  tree: ["davey", "bartlett", "arborist"],
  trees: ["davey", "bartlett", "arborist"],
};

/** "Sharp's" (the GL) and "Sharps" (an item) are one word — the apostrophe
 *  used to split the GL's into "sharp". */
export const tokens = (s: string) => s.toLowerCase().replace(/&/g, " ").replace(/['’]s\b/g, "s").split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !GENERIC.has(t));
/** A vendor's KEY is its first distinctive word with no digits — a GL charge's
 *  vendor text often carries an invoice #, account # or month ("VERIZON
 *  123456789 SEP"), and keyed on every word the same vendor read as a new one
 *  each month, so nothing ever looked like a monthly bill. */
export const vendorKey = (v: string) => {
  const k = tokens(v).find((t) => !/\d/.test(t)) ?? (tokens(v).join(" ") || v.trim().toLowerCase());
  // "TK Elevator Corporation" and "Elevator Construction & Repair Co" are two
  // companies (the Interplex changed over in April 2026): keyed on "elevator"
  // alone, one's contract carried the other's repairs.
  return k === "elevator" ? `${v.trim().split(/\s+/)[0].toLowerCase()} elevator` : k;
};
/** The vendor a GL charge names: the parser's vendor, else the description's
 *  lead (a Detailed GL's description is "vendor — memo"). */
export const vendorOfTx = (t: { vendor?: string; description?: string }) =>
  (t.vendor ?? "").trim() || String(t.description ?? "").split(" — ")[0].trim();

/** Each vendor's billing over the twelve months ending `throughYm`. */
/** A vendor's REGULAR bill: the one amount (charges within 2% of each other)
 *  that recurs in the most months — at least four, and three of every four
 *  months it billed. Its rate is the latest such charge. */
export function regularBill(charges: { ym: number; amount: number }[], billedMonths: number, total: number): VendorPricing["base"] {
  const pos = charges.filter((c) => c.amount > 0.005).sort((a, b) => a.ym - b.ym);
  let best: { ym: number; amount: number }[] = [];
  let bestMonths = 0;
  for (const c of pos) {
    const group = pos.filter((x) => Math.abs(x.amount - c.amount) <= c.amount * 0.02);
    const n = new Set(group.map((x) => x.ym)).size;
    if (n > bestMonths) { best = group; bestMonths = n; }
  }
  if (bestMonths < 4 || bestMonths < billedMonths * 0.75) return undefined;
  const rate = Math.round(best[best.length - 1].amount * 100) / 100;
  const months = new Array(12).fill(false) as boolean[];
  for (const x of best) months[x.ym % 12] = true;
  const baseTotal = best.reduce((t, x) => t + x.amount, 0);
  const perMonth = Math.round(rate * (best.length / bestMonths) * 100) / 100;
  return { rate, months, count: bestMonths, perMonth, extras: Math.max(0, Math.round((total - baseTotal) * 100) / 100) };
}

/** A vendor billed in 10+ of the twelve months with every month within 30% of
 *  its usual month (owner, 12/2026: Allied Universal's patrol still read +3% —
 *  billed by the week, so a month is 4 or 5 weeks and no one amount recurs). */
export function steadyMonthly(billed: [number, number][], throughYm: number): VendorPricing["base"] {
  const inWin = billed.filter(([ym]) => ym > throughYm - 12 && ym <= throughYm);
  // In season too (owner, 12/18/26: Sharp's "doesnt seem to carry through all
  // the buildings"): a landscaper billing every month April–November at a
  // steady level, no one amount repeating, is its average month in season.
  const off = new Set(inWin.map(([ym]) => ym % 12));
  const inSeason = inWin.length >= 6 && Array.from({ length: 12 }, (_, i) => i).every((i) => off.has(i) || i === 11 || i <= 2);
  if (inWin.length < 10 && !inSeason) return undefined;
  const amts = inWin.map(([, a]) => a).sort((a, b) => a - b);
  const median = amts[Math.floor(amts.length / 2)];
  if (!(median > 0) || amts.some((a) => Math.abs(a - median) > median * 0.3)) return undefined;
  const avg = Math.round((amts.reduce((a, b) => a + b, 0) / amts.length) * 100) / 100;
  const months = new Array(12).fill(false) as boolean[];
  for (const [ym] of inWin) months[ym % 12] = true;
  return { rate: avg, months, count: inWin.length, perMonth: avg, extras: 0, steady: true };
}

/** Work that runs all year, so a vendor billing part of it is new, not seasonal. */
const YEAR_ROUND = /elevator|alarm|security|verizon|comcast|pest|termite|orkin/i;

export function vendorPricing(bills: ContractBill[], throughYm: number): VendorPricing[] {
  const from = throughYm - 11;
  const by = new Map<string, { name: string; months: Map<number, number>; charges: { ym: number; amount: number }[] }>();
  for (const b of bills) {
    if (b.ym < from || b.ym > throughYm || !b.vendor?.trim()) continue;
    const k = vendorKey(b.vendor);
    const v = by.get(k) ?? { name: b.vendor.split(/\s+/).filter((w) => !/\d/.test(w)).join(" ").trim() || b.vendor.trim(), months: new Map(), charges: [] };
    v.months.set(b.ym, (v.months.get(b.ym) ?? 0) + b.amount);
    v.charges.push({ ym: b.ym, amount: b.amount });
    by.set(k, v);
  }
  const out: VendorPricing[] = [];
  for (const v of by.values()) {
    const billed = [...v.months.entries()].filter(([, a]) => a > 0.005).sort((a, b) => a[0] - b[0]);
    if (billed.length < 2) continue;
    const amts = billed.map(([, a]) => a);
    const last3 = amts.slice(-3);
    const flat = last3.length >= 2 && Math.max(...last3) <= Math.min(...last3) * 1.05;
    const sorted = [...amts].sort((a, b) => a - b);
    const median = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
    const months = new Array(12).fill(false) as boolean[];
    for (const [ym] of billed) months[ym % 12] = true;
    const span = billed[billed.length - 1][0] - billed[0][0];
    const perYear = span > 0 && billed.length <= 6 ? Math.min(billed.length, Math.max(1, Math.round((12 * (billed.length - 1)) / span))) : billed.length;
    const base = regularBill(v.charges, billed.length, amts.reduce((a, b) => a + b, 0)) ?? steadyMonthly(billed, throughYm);
    const newContract = YEAR_ROUND.test(v.name) && base && !base.steady && base.count >= 5 && base.count < 9 && billed[billed.length - 1][0] >= throughYm - 1 ? base.perMonth : undefined;
    out.push({
      perYear, ...(newContract ? { newContract } : {}),
      vendor: v.name, bills: billed.length, monthly: billed.length >= 9,
      rate: Math.round((flat ? amts[amts.length - 1] : median) * 100) / 100,
      flat, latestYm: billed[billed.length - 1][0], months,
      total: Math.round(amts.reduce((a, b) => a + b, 0) * 100) / 100,
      base,
      charges: v.charges.filter((c) => c.ym >= from && c.ym <= throughYm),
    });
  }
  return out;
}

/** The one vendor a budget item names (a shared distinctive word, or a
 *  service alias — "Rug Rental" → Cintas). Ambiguous → the one billing most. */
export function matchVendor(item: string, vendors: VendorPricing[]): VendorPricing | null {
  const it = tokens(item);
  if (!it.length) return null;
  const want = new Set(it.flatMap((t) => [t, ...(ALIASES[t] ?? [])]));
  let hits = vendors.filter((v) => tokens(v.vendor).some((t) => want.has(t)));
  if (!hits.length) return null;
  // A vendor that stopped billing six months ago gives way to one still billing.
  const latest = Math.max(...vendors.map((v) => v.latestYm));
  const current = hits.filter((v) => v.latestYm > latest - 6);
  if (current.length) hits = current;
  // The item that NAMES the vendor ("Kastle Security" → Kastle, not another
  // security company) comes before one sharing a word of the service.
  const named = (v: VendorPricing) => (it.includes(vendorKey(v.vendor)) ? 1 : 0);
  return hits.sort((a, b) => named(b) - named(a) || b.bills * b.rate - a.bills * a.rate)[0];
}

/** A flat contract billed in season only — every month it skipped falls in
 *  December–March (a landscaping contract billing April–November). A month
 *  skipped any other time is a missed posting, and the contract runs all year. */
export const seasonal = (v: VendorPricing) => {
  const gaps = v.months.map((b, i) => (b ? -1 : i)).filter((i) => i >= 0);
  return gaps.length > 0 && gaps.every((i) => i === 11 || i <= 2);
};

/** A PLAIN line's (or one GL account's) twelve months priced off its GL
 *  (owner, 12/18/26: "anything thats like stable we should utilize"). The
 *  vendors billing a FLAT contract (the last three bills within 5%) every
 *  month or every month in season are priced at their latest bill, as an
 *  item is; whatever else posted there over the last twelve months (extra
 *  work, credits) carries +3% in the month it posted. Only where those
 *  contracts are 60%+ of what the account billed in the twelve months —
 *  otherwise the line is not a contract and keeps its own basis. Null when
 *  nothing qualifies. */
export const STABLE_SHARE = 0.6;
export function stablePricing(bills: ContractBill[], throughYm: number, growth = 1.03):
  { months: number[]; note: string; vendors: string[] } | null {
  const from = throughYm - 11;
  const inWin = bills.filter((b) => b.ym >= from && b.ym <= throughYm);
  const all = inWin.reduce((a, b) => a + b.amount, 0);
  if (all <= 0) return null;
  const regularIn = (v: VendorPricing) => !!v.base && (v.base.count >= 9 || (() => {
    const skipped = v.base!.months.map((on, i) => (on ? -1 : i)).filter((i) => i >= 0);
    return skipped.length > 0 && skipped.every((i) => i === 11 || i <= 2) && v.base!.count >= 4;
  })());
  const contracts = vendorPricing(inWin, throughYm)
    .filter((v) => ((v.flat && v.bills >= 3 && (v.monthly || seasonal(v))) || (useRegular(v) && regularIn(v))) && v.rate > 0);
  if (!contracts.length) return null;
  const keys = new Set(contracts.map((v) => vendorKey(v.vendor)));
  const contractTotal = contracts.reduce((a, v) => a + (useRegular(v) ? v.total - v.base!.extras : v.total), 0);
  const baseOf = new Map(contracts.filter((v) => useRegular(v) && !v.base!.steady).map((v) => [vendorKey(v.vendor), v.base!.rate]));
  if (contractTotal < all * STABLE_SHARE) return null;
  const months = new Array(12).fill(0) as number[];
  for (const v of contracts) {
    const seed = pricedItem(v.months.map((b) => (b ? 1 : 0)), v).seed;
    seed.forEach((x, i) => { months[i] += x; });
  }
  let other = 0;
  for (const b of inWin) {
    const k = vendorKey(b.vendor);
    const r = baseOf.get(k);
    // A regular-bill vendor's regular charges are the contract; its extras
    // are other charges like anyone else's.
    if (keys.has(k) && (r == null || Math.abs(b.amount - r) <= r * 0.02)) continue;
    months[b.ym % 12] += b.amount * growth;
    other += b.amount;
  }
  const parts = contracts.map((v) => (useRegular(v)
    ? `${v.vendor} ${usd(v.base!.perMonth)}/mo (${v.base!.steady ? "its average month, billed every month" : "its regular bill"})`
    : `${v.vendor} ${usd(v.rate)}/mo${seasonal(v) && !(v.bills >= 11) ? " in season" : ""} (latest bill)`));
  const note = `From the GL: ${parts.join(" · ")}, held flat${Math.abs(other) >= 1 ? ` · other charges (${usd(Math.round(other))} over the last 12 months) +3%` : ""}`;
  return { months: months.map((x) => Math.round(x)), note, vendors: contracts.map((v) => v.vendor) };
}

/** A vendor's usual monthly bill. */
const monthlyOf = (v: VendorPricing) => (v.flat ? v.rate : v.total / Math.max(1, v.bills));

/** For an item no vendor's NAME matched: the one vendor (3+ bills) whose
 *  usual bill is within 20% of the item's budgeted month, on the same rhythm
 *  (monthly, quarterly …) — the item is named
 *  for the service, the GL for the company. Two within range → none. */
export function matchByAmount(prior: number[], vendors: VendorPricing[]): VendorPricing | null {
  const on = prior.filter((x) => x > 0);
  if (!on.length) return null;
  const want = on.reduce((a, b) => a + b, 0) / on.length;
  // The bills must keep the item's RHYTHM too (monthly ↔ monthly, quarterly ↔
  // quarterly) — an amount alone could be anyone.
  const rhythm = (v: VendorPricing) => (v.bills >= 9 && on.length >= 9) || Math.abs(v.bills - on.length) <= 1;
  const near = vendors.filter((v) => v.bills >= 3 && rhythm(v) && Math.abs(monthlyOf(v) - want) <= want * 0.2);
  return near.length === 1 ? near[0] : null;
}

const usd = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;

/** An item's months priced from its vendor, and the note that says how. */
/** Priced at its regular bill: extra charges beside it, or several regular
 *  charges a month (weekly), where the month's total is no steady figure. */
export const useRegular = (v: VendorPricing) => !!v.base && (!v.flat || v.base.perMonth > v.base.rate * 1.2) && (!v.base.steady || !v.flat);

/** A single charge at least this large can be a one-off repair. */
export const ONE_OFF_MIN = 2500;
export function pricedItem(prior: number[], v: VendorPricing): { seed: number[]; note: string } {
  if (v.newContract) {
    const extras = v.base!.extras >= 1 ? ` · other charges (${usd(Math.round(v.base!.extras))} over the last 12 months) not included` : "";
    return { seed: new Array(12).fill(Math.round(v.newContract)), note: `From the GL: ${v.vendor} — ${usd(v.newContract)} a month, its regular bill since it started, all year${extras}` };
  }
  if (useRegular(v)) {
    const b = v.base!;
    // A regular bill beside extra charges: the contract is the regular bill,
    // every month (or in season), the extras left out of it.
    const skipped = b.months.map((on, i) => (on ? -1 : i)).filter((i) => i >= 0);
    const inSeason = skipped.length > 0 && skipped.every((i) => i === 11 || i <= 2);
    const on = b.count >= 9 ? new Array(12).fill(true) : inSeason ? b.months : b.months;
    const extras = b.extras >= 1 ? ` · extra charges (${usd(Math.round(b.extras))} over the last 12 months) not included` : "";
    const when = b.count >= 9 ? "a month" : inSeason ? `a month ${MON[b.months.indexOf(true)]}–${MON[11 - [...b.months].reverse().indexOf(true)]} (in season)` : `in the ${b.count} months it billed`;
    const per = b.perMonth > b.rate * 1.2 ? ` (${usd(b.rate)} a bill, about ${(b.perMonth / b.rate).toFixed(1)} bills a month)` : "";
    return { seed: on.map((x) => (x ? Math.round(b.perMonth) : 0)), note: `From the GL: ${v.vendor} — ${usd(b.perMonth)} ${when}${per}, ${b.steady ? "its average month (billed every month)" : "its regular bill"}${extras}` };
  }
  const latest = `latest bill (${ymLabel(v.latestYm)}), held flat`;
  if (v.flat && seasonal(v) && v.bills >= 3) {
    // In season only: the latest bill in each month it billed, nothing in the off months.
    const on = v.months.filter(Boolean).length;
    const first = MON[v.months.indexOf(true)], last = MON[11 - [...v.months].reverse().indexOf(true)];
    return {
      seed: v.months.map((b) => (b ? Math.round(v.rate) : 0)),
      note: `From the GL: ${v.vendor} — ${usd(v.rate)} a month ${first}–${last} (${on} bills, in season), the ${latest}`,
    };
  }
  if (v.monthly && v.flat) {
    return { seed: new Array(12).fill(Math.round(v.rate)), note: `From the GL: ${v.vendor} — ${usd(v.rate)} a month, the ${latest}` };
  }
  // Varying bills: the twelve months' actual; a flat schedule: rate × bills.
  // A ONE-OFF (owner, 12/18/26: Mechanical Resource at 4080 — an $850
  // backflow inspection and one $6,500 backflow repair "so i think you
  // budgeted too much"): a single charge $2,500+ and over 3× the item's own
  // usual bill (last year's budget per month it carried) is a repair, not the
  // item's recurring work — left out of the item, and said so.
  const priorOn = prior.filter((x) => (x || 0) > 0);
  const perBill = priorOn.length ? priorOn.reduce((a, b) => a + b, 0) / priorOn.length : 0;
  const oneOffs = !v.flat && perBill > 0 ? (v.charges ?? []).filter((c) => c.amount >= ONE_OFF_MIN && c.amount > perBill * 3) : [];
  const offTotal = oneOffs.reduce((a, c) => a + c.amount, 0);
  const total = Math.max(0, v.total - offTotal);
  const times = v.perYear ?? v.bills;
  const annual = v.flat ? v.rate * times : total;
  const off = oneOffs.length ? ` · one-off ${oneOffs.map((c) => `${usd(Math.round(c.amount))} (${ymLabel(c.ym)})`).join(", ")} not included — a repair, not this item's usual work` : "";
  const note = v.flat
    ? `From the GL: ${v.vendor} — ${times} bills ${times === v.bills ? "in the last 12 months" : "a year"} at ${usd(v.rate)} (${latest})`
    : `From the GL: ${v.vendor} — ${usd(Math.round(total))} billed over the last 12 months (${v.bills} bills, amounts vary)${off}`;
  const shape = v.monthly ? new Array(12).fill(true) : prior.map((x) => (x || 0) > 0);
  const on = shape.some(Boolean) ? shape : v.months;
  const k = on.filter(Boolean).length || 1;
  return { seed: on.map((x) => (x ? Math.round(annual / k) : 0)), note };
}

/** A vendor that is plainly a CONTRACT on a line: a flat bill monthly or in
 *  season, or a regular bill (`regularBill`) every month or in season. */
/** Vendors the owner has named as a property's contract. */
export const KNOWN_CONTRACT_VENDOR = /\b(sharp'?s?|cintas)\b/i;
/** Every month's bills within half to double the vendor's usual month. */
function steadyLevel(v: VendorPricing): boolean {
  const by = new Map<number, number>();
  for (const c of v.charges ?? []) by.set(c.ym, (by.get(c.ym) ?? 0) + c.amount);
  const m = [...by.values()].filter((x) => x > 0.005).sort((a, b) => a - b);
  if (m.length < 3) return false;
  const med = m.length % 2 ? m[(m.length - 1) / 2] : (m[m.length / 2 - 1] + m[m.length / 2]) / 2;
  return m.every((x) => x >= med * 0.5 && x <= med * 2);
}
export function isContractVendor(v: VendorPricing): boolean {
  if (!(v.rate > 0)) return false;
  if (v.flat && v.bills >= 3 && (v.monthly || seasonal(v))) return true;
  // A vendor the owner has named as a contract (Sharp's Landscaping).
  if (KNOWN_CONTRACT_VENDOR.test(v.vendor) && v.bills >= 3) return true;
  // THE GL'S TREND SAYS IT IS A CONTRACT (owner, 12/18/26: "GL trends tell
  // you whats a contract") — but a TREND, not just frequency: billed 9+ of
  // the last twelve months at a steady level (every month's bills within
  // half to double the usual month). A trade billing often for repairs of
  // every size (owner: "Charles G. Keller, Inc. does electrical repairs but
  // isnt a contract") is not one.
  if (v.bills >= 9 && steadyLevel(v)) return true;
  if (!useRegular(v)) return false;
  const b = v.base!;
  if (b.count >= 9) return true;
  const skipped = b.months.map((on, i) => (on ? -1 : i)).filter((i) => i >= 0);
  return b.count >= 4 && skipped.length > 0 && skipped.every((i) => i === 11 || i <= 2);
}
