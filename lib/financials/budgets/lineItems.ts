// THE ITEMS BEHIND A BUCKETED LINE — the detail the owner's budget workbook
// carries on its "Building Maint" and "INS RET DEBT" tabs and the Operating
// Budgets page already shows: Building Maintenance is not one number, it is
// Contractual (Sprinkler Inspection, Backflow Inspections, Roof
// Inspections…) + Recurring (Fire Extinguisher Service, Misc Expenses) + Big
// Projects. The draft used to grow the line's total by 3% and lose all of it —
// one hard-coded figure with no context.
//
// So a bucketed line (`lineBuckets.ts`) is SEEDED from last year's budget of
// record, item by item:
//   • every contractual / recurring item carries forward, its months +3%;
//   • INSURANCE RENEWS IN NOVEMBER: Jan–Oct hold the rate last year's plan
//     carries in Nov / Dec (the policy already bound), Nov–Dec take the 3%;
//   • BIG PROJECTS START AT $0 — a project is decided each year, and last
//     year's roof or repaving is not assumed to repeat (the owner's call);
//     last year's figure stays visible beside it for reference;
//   • a bucket with no items (Parking Lot Recurring $11,000) is budgeted at
//     the bucket.
// The line is the SUM of its buckets, a bucket the sum of its items. Typed
// months lay over the seed through the same typed-month store the rest of
// the grid uses, keyed `section::label#<bucket>` or `…#<bucket>/<item>` — ONE
// store behind the draft grid and Greg's Budget Inputs page, so the two
// cannot disagree.
//
// Pure: the caller loads the prior budget and the overrides.

import type { BudgetLine, PropertyBudget } from "./types";
import { bucketsFor, type BucketSet } from "./lineBuckets";
import { renewalMonths } from "./expenseInputs";
import { renewalSpread, type RenewalSeed } from "./insuranceRenewal";
import { lineKey, mergeMonths, type LineOverrides, type LineOverride } from "./lineOverrides";
import type { SectionRole } from "@/lib/financials/operating-statements/types";
import { isContractVendor, matchVendor, matchByAmount, pricedItem, tokens, vendorKey, type VendorPricing } from "./glContractPricing";

/** An item's key for the vendors learned across buildings: its label, folded. */
export const itemKey = (label: string) => label.trim().toLowerCase().replace(/\s+/g, " ");
/** Item → vendor matches learned at the other buildings of the group (`known`),
 *  and this building's own name matches to keep (`seen`) — itemVendorStore.ts. */
export type ItemVendorLearning = { known: Record<string, string>; seen: Record<string, string> };

export const ITEM_GROWTH = 1.03;

export type SeedItem = {
  name: string;
  /** Last year's budget, month by month (the reference). */
  prior: number[];
  /** The seed before anything is typed. */
  seed: number[];
  /** The workbook's own note on the row, when it has one. */
  note?: string;
  /** The GL vendor the item is priced from (glContractPricing.ts). */
  vendor?: string;
};
export type SeedBucket = {
  name: string;
  prior: number[];
  /** Budgeted at the bucket — only when it has no items. */
  seed?: number[];
  note?: string;
  items: SeedItem[];
};

const r0 = (n: number) => Math.round(n);
const zero = () => new Array(12).fill(0) as number[];
const grown = (m: number[]) => m.map((v) => r0((v || 0) * ITEM_GROWTH));
const isBig = (b: string) => /big project/i.test(b);
/** Insurance renews in November: Jan–Oct hold last year's Nov/Dec rate, Nov–
 *  Dec take the 3% (`renewalMonths`). */
const renewed = (m: number[]) => renewalMonths(m.map((v) => v || 0), ITEM_GROWTH) ?? grown(m);

/** Which of the line's buckets a workbook sub-line belongs to. */
function bucketOf(set: BucketSet, label: string): string | null {
  const l = label.toLowerCase();
  if (set.buckets.includes("Liability")) {
    if (/propert/.test(l)) return "Property";
    if (/liab|umbrella/.test(l)) return "Liability";
    return "Other";
  }
  if (/contract/.test(l)) return set.buckets.includes("Contractual") ? "Contractual" : null;
  if (/recurring/.test(l)) return "Recurring";
  if (/big\s*project/.test(l)) return "Big Projects";
  if (/vacanc/.test(l)) return "Vacancies";
  if (set.buckets.includes("Cleaning & Supplies")) return "Cleaning & Supplies";
  return null;
}

/**
 * Seed a bucketed line's buckets from last year's budget line. Returns null
 * when that line carries no breakdown to seed from (the draft then keeps its
 * base-bucket behaviour).
 */
const sumOf = (m: number[]) => m.reduce((a, b) => a + (b || 0), 0);
const avgOn = (m: number[]) => { const on = m.filter((x) => x > 0); return on.length ? sumOf(on) / on.length : 0; };
const monthlyRate = (v: VendorPricing) => (v.base ? v.base.perMonth : v.flat ? v.rate : v.total / Math.max(1, v.bills));

export function seedBuckets(
  set: BucketSet, prior: BudgetLine | null | undefined, vendors?: VendorPricing[] | null,
  /** Whether anything is typed on `bucket/item` — such an item is never moved. */
  typedItem?: (bucket: string, item: string) => boolean,
  /** The line's own months — for a line last year's budget never split. */
  lineMonths?: number[],
  /** The line's 2026 reprojection total (its comparison column). */
  lineBasis?: number,
  /** Vendors matched to the same item at the other buildings (owner, 12/21/26:
   *  "most of them share the same vendors … you should be able to find them"). */
  learn?: ItemVendorLearning,
): SeedBucket[] | null {
  const subs = (prior?.subLines ?? []).filter((s) => !s.isSubtotal);
  if (!subs.length) return contractOnlySeeds(set, prior, vendors, lineMonths);
  const out = new Map<string, SeedBucket>(set.buckets.map((b) => [b, { name: b, prior: zero(), items: [] }]));
  // WHICH VENDOR PRICES WHICH ITEM, decided before any item is laid: by name
  // first (each vendor once), then — for an item named for the service
  // ("Exterminator") — the one remaining vendor whose usual bill is its amount.
  const assigned = new Map<string, { v: VendorPricing; byAmount: boolean; only?: boolean; learned?: boolean }>();
  if (vendors?.length && set.buckets.includes("Contractual")) {
    const eligible: { key: string; label: string; prior: number[] }[] = [];
    for (const s of subs) {
      const b = bucketOf(set, s.label);
      if (b !== "Contractual" && b !== "Recurring") continue;
      for (const x of (s.subLines ?? []).filter((y) => !y.isSubtotal)) eligible.push({ key: `${b}/${x.label.trim()}`, label: x.label, prior: x.months.map((m) => m || 0) });
    }
    const used = new Set<string>();
    for (const e of eligible) {
      const v = matchVendor(e.label, vendors.filter((y) => !used.has(y.vendor)));
      if (v) {
        used.add(v.vendor); assigned.set(e.key, { v, byAmount: false });
        if (learn) learn.seen[itemKey(e.label)] = vendorKey(v.vendor);
      }
    }
    // THE SAME ITEM'S VENDOR AT THE OTHER BUILDINGS: the buildings share their
    // vendors, so an item no name matches here takes the vendor it has there,
    // when that vendor bills this building too.
    for (const e of eligible) {
      if (assigned.has(e.key) || !learn) continue;
      const k = learn.known[itemKey(e.label)];
      const v = k ? vendors.find((y) => !used.has(y.vendor) && vendorKey(y.vendor) === k) : undefined;
      if (v) { used.add(v.vendor); assigned.set(e.key, { v, byAmount: true, learned: true }); }
    }
    for (const e of eligible) {
      if (assigned.has(e.key)) continue;
      const v = matchByAmount(e.prior, vendors.filter((y) => !used.has(y.vendor)));
      if (v) { used.add(v.vendor); assigned.set(e.key, { v, byAmount: true }); }
    }
    // THE GL SAYS WHAT IS A CONTRACT (owner, 12/18/26: "GL trends tell you
    // whats a contract. applied to all the respective buildings"). Every GL
    // contract vendor nothing has taken prices an open Contractual item —
    // nearest in size, one to one, largest first — whatever it is called.
    const openItems = eligible.filter((e) => !assigned.has(e.key) && e.key.startsWith("Contractual/"));
    const openContracts = vendors.filter((y) => !used.has(y.vendor) && isContractVendor(y))
      .sort((x, y) => monthlyRate(y) - monthlyRate(x));
    for (const v of openContracts) {
      const left = openItems.filter((e) => !assigned.has(e.key));
      if (!left.length) break;
      const want = monthlyRate(v);
      const e = [...left].sort((x, y) => Math.abs(avgOn(x.prior) - want) - Math.abs(avgOn(y.prior) - want))[0];
      // Never an item twice or half the size — that is a different service.
      // Same rhythm (monthly ↔ monthly) and within 3× — else a different service.
      const size = avgOn(e.prior);
      const onCount = e.prior.filter((x) => x > 0).length;
      const rhythm = (v.bills >= 9 && onCount >= 9) || Math.abs(v.bills - onCount) <= 2;
      if (size > 0 && (!rhythm || want > size * 3 || want < size / 3)) continue;
      used.add(v.vendor);
      assigned.set(e.key, { v, byAmount: true, only: true });
    }
  }
  // ONE VENDOR, ONE ROW (owner, 12/18/26: "Fluidics is all HVAC, budget it on
  // one line"): a second item naming the SAME vendor (by name or its service —
  // "HVAC Repairs" beside "HVAC Maintenance", both Fluidics) folds into the
  // item that vendor prices, which then carries ALL its GL bills. The folded
  // item's prior rides on that row; a folded item someone typed on stays.
  const folded = new Map<string, string>(); // folded item key → primary key
  for (const [key, { v }] of assigned) {
    // Same SERVICE: every word of the item is the primary item's or the
    // vendor's — "HVAC Repairs" folds into "HVAC Maintenance", "Elevator
    // Phone" does not fold into "Elevator Service".
    const own = new Set([...tokens(key.slice(key.indexOf("/") + 1)), ...tokens(v.vendor)]);
    for (const s of subs) {
      const b = bucketOf(set, s.label);
      if (b !== "Contractual" && b !== "Recurring") continue;
      for (const x of (s.subLines ?? []).filter((y) => !y.isSubtotal)) {
        const k = `${b}/${x.label.trim()}`;
        if (k === key || assigned.has(k) || folded.has(k) || typedItem?.(b, x.label.trim())) continue;
        const words = tokens(x.label);
        if (words.length && words.every((t) => own.has(t)) && matchVendor(x.label, [v])) folded.set(k, key);
      }
    }
  }
  const foldedInto = new Map<string, { labels: string[]; prior: number[] }>();
  for (const s of subs) for (const x of (s.subLines ?? []).filter((y) => !y.isSubtotal)) {
    const b = bucketOf(set, s.label);
    const k = `${b}/${x.label.trim()}`;
    const into = folded.get(k);
    if (!into) continue;
    const f = foldedInto.get(into) ?? { labels: [], prior: zero() };
    f.labels.push(x.label.trim());
    f.prior = f.prior.map((p, i) => p + (x.months[i] || 0));
    foldedInto.set(into, f);
  }
  // Insurance lists its policies directly under the line; the other lines put
  // a bucket row ("Building Maint.-Contractual") with its items beneath.
  for (const s of subs) {
    const b = bucketOf(set, s.label);
    if (!b || !out.has(b)) continue;
    const bucket = out.get(b)!;
    const items = (s.subLines ?? []).filter((x) => !x.isSubtotal);
    const insurance = set.buckets.includes("Liability");
    const direct = insurance && !(b === "Property" && /^property$/i.test(s.label.trim()));
    const seedOf = (prior: number[]) => (isBig(b) ? zero() : insurance ? renewed(prior) : grown(prior));
    const add = (x: BudgetLine) => {
      if (folded.has(`${b}/${x.label.trim()}`)) {
        // Its prior counts in the bucket (and on the row it folded into).
        bucket.prior = bucket.prior.map((p, i) => p + (x.months[i] || 0));
        return;
      }
      const fold = foldedInto.get(`${b}/${x.label.trim()}`);
      const prior = x.months.map((v, i) => (v || 0) + (fold ? fold.prior[i] : 0));
      // A Contractual item is priced off its vendor's actual GL bills
      // (glContractPricing.ts); no match keeps last year +3%.
      // Each vendor prices ONE item — a second item naming it keeps its +3%.
      const hit = assigned.get(`${b}/${x.label.trim()}`);
      const v = hit?.v ?? null;
      const p0 = v ? pricedItem(prior, v) : null;
      const p1 = fold && v ? allBills(prior, v, fold.labels) : p0;
      const priced = p1 && hit!.byAmount ? { ...p1, note: `${p1.note} · ${hit!.only ? "the GL's contract for this item" : hit!.learned ? "this item's vendor at the other buildings" : "matched to this item by amount"}` } : p1;
      // A Recurring item whose vendor bills a FLAT amount every month is a
      // contract (Orkin — owner: "maybe we move them to contractual") — moved
      // there, unless someone has typed on it where it sits.
      const target = v && b === "Recurring" && v.monthly && v.flat && !typedItem?.(b, x.label.trim()) ? out.get("Contractual")! : bucket;
      if (target !== bucket) {
        target.items.push({ name: x.label.trim(), prior, seed: priced!.seed, note: `${priced!.note} · moved from Recurring (billed monthly)`, vendor: v!.vendor });
        target.prior = target.prior.map((p, i) => p + prior[i]);
        return;
      }
      // The GL was read for this line and no vendor matched — say so, so a
      // +3% here reads as "nothing in the GL bills it", not "never looked".
      const unmatched = !priced && vendors?.length && (b === "Contractual" || b === "Recurring") && set.buckets.includes("Contractual") && !isBig(b)
        ? `No GL vendor matched — +3% over the prior budget` : undefined;
      bucket.items.push({ name: x.label.trim(), prior, seed: priced?.seed ?? seedOf(prior), note: priced?.note ?? unmatched ?? x.notes ?? undefined, ...(v ? { vendor: v.vendor } : {}) });
      bucket.prior = bucket.prior.map((v, i) => v + (x.months[i] || 0));
    };
    if (items.length) items.forEach(add);
    else if (direct) add(s);
    else {
      const prior = s.months.map((v) => v || 0);
      bucket.prior = bucket.prior.map((v, i) => v + prior[i]);
      bucket.seed = seedOf(prior);
      if (s.notes) bucket.note = s.notes;
    }
  }
  // A CONTRACT VENDOR NO ITEM NAMES (owner, 12/2026: "add sharps as a
  // contractual item from the GL"): where last year's Contractual was one
  // figure with no items, the GL's contract vendors become its items and
  // replace that figure. A Contractual bucket that has items is left alone —
  // adding beside them could count the contract twice.
  const contractual = out.get("Contractual");
  if (contractual && vendors?.length) {
    const used = new Set([...assigned.values()].map((x) => x.v.vendor));
    const extra = vendors.filter((v) => !used.has(v.vendor) && isContractVendor(v));
    if (extra.length) {
      // No items: the contracts replace last year's single figure. With items
      // (every one already priced), each contract left is a row of its own.
      if (!contractual.items.length) { contractual.seed = undefined; if (contractual.note) contractual.note = undefined; }
      contractual.items = [...contractual.items, ...extra.map((v) => contractItem(v))];
    }
  }
  // THE BASE BUCKET IS THE REST OF THE LINE (owner, 12/18/26, 4080's
  // non-recoverable Building Maint.: Recurring read $16,560 → $17,052 off the
  // 2026 BUDGET while the line's 2026 reprojection was $9,096 — "shouldnt the
  // circled numbers be the same"). A base bucket with no items of its own
  // (Recurring) is the line's reprojection-based figure less the rows beside
  // it — never last year's budget grown — and compares with the reprojection
  // less theirs, so the rows add to the line in both columns.
  const base = !isInsurance(set) ? out.get(set.base) : undefined;
  if (base && !base.items.length && lineMonths?.length === 12) {
    const others = zero(), othersPrior = zero();
    for (const b of set.buckets) {
      const x = out.get(b);
      if (!x || x === base) continue;
      const m = x.items.length ? x.items.reduce((a, it) => a.map((v, i) => v + (it.seed[i] || 0)), zero()) : x.seed ?? zero();
      if (!isBig(b)) m.forEach((v, i) => { others[i] += v; });
      x.prior.forEach((v, i) => { othersPrior[i] += v || 0; });
    }
    base.seed = lineMonths.map((v, i) => Math.max(0, Math.round((v || 0) - others[i])));
    base.note = others.some((v) => v) ? "The line's 2026 reprojection +3%, less the rows above" : "The line's 2026 reprojection +3%";
    if (lineBasis != null) {
      const lineTot = lineMonths.reduce((a, v) => a + (v || 0), 0);
      const rest = Math.max(0, lineBasis - othersPrior.reduce((a, v) => a + v, 0));
      base.prior = lineMonths.map((v) => (lineTot ? Math.round((rest * (v || 0)) / lineTot) : Math.round(rest / 12)));
    }
  }
  return set.buckets.map((b) => {
    const x = out.get(b)!;
    if (!x.items.length && !x.seed) x.seed = zero();
    return x;
  });
}

/** An item carrying ALL of a vendor's GL bills — the items folded into it
 *  were the same vendor's other work. Its twelve months' actual, by the
 *  months it billed (every month when it bills most months). */
function allBills(prior: number[], v: VendorPricing, folded: string[]): { seed: number[]; note: string } {
  const on = v.months.filter(Boolean).length >= 9 ? new Array(12).fill(true) : v.months.some(Boolean) ? v.months : prior.map((x) => x > 0);
  const k = on.filter(Boolean).length || 1;
  return {
    seed: on.map((x: boolean) => (x ? Math.round(v.total / k) : 0)),
    note: `From the GL: ${v.vendor} — ${Math.round(v.total).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })} billed over the last 12 months, all its work on this one row (includes ${folded.join(", ")})`,
  };
}

/** A Contractual item made from a GL contract vendor. */
function contractItem(v: VendorPricing): SeedItem {
  const p = pricedItem(new Array(12).fill(0), v);
  return { name: v.vendor, prior: zero(), seed: p.seed, note: `${p.note} · added from the GL`, vendor: v.vendor };
}

/** A line last year's budget never split into items: the GL's contract
 *  vendors become Contractual items, Recurring is what is left of the line's
 *  figure month by month (never below zero), Big Projects start at $0. Null
 *  where the GL shows no contract — the line stays as it was. */
function contractOnlySeeds(set: BucketSet, prior: BudgetLine | null | undefined, vendors: VendorPricing[] | null | undefined, lineMonths?: number[]): SeedBucket[] | null {
  if (!lineMonths || !vendors?.length || !set.buckets.includes("Contractual") || !set.buckets.includes("Recurring")) return null;
  const contracts = vendors.filter(isContractVendor);
  if (!contracts.length) return null;
  const items = contracts.map(contractItem);
  const contract = zero();
  for (const it of items) it.seed.forEach((x, i) => { contract[i] += x; });
  const rest = lineMonths.map((v, i) => Math.max(0, Math.round((v || 0) - contract[i])));
  const priorMonths = (prior?.months ?? zero()).map((v) => v || 0);
  return set.buckets.map((b) => {
    if (b === "Contractual") return { name: b, prior: zero(), items };
    if (b === "Recurring") return { name: b, prior: priorMonths, items: [], seed: rest, note: "The rest of the line, less the GL contracts" };
    return { name: b, prior: zero(), items: [], seed: zero() };
  });
}

/** Last year's budget line for a draft line — same section and label, else
 *  the same label alone when only one section carries it. */
export function priorLineFor(prior: PropertyBudget | null | undefined, section: string, label: string): BudgetLine | null {
  if (!prior) return null;
  const norm = (s: string) => s.trim().toLowerCase();
  const inSec = prior.sections.find((s) => norm(s.name) === norm(section))?.lines.find((l) => norm(l.label) === norm(label));
  if (inSec) return inSec;
  const all = prior.sections.flatMap((s) => s.lines.filter((l) => norm(l.label) === norm(label)));
  return all.length === 1 ? all[0] : null;
}

export type ResolvedItem = { name: string; months: number[]; typed?: boolean[]; prior: number[]; note?: string; key: string; vendor?: string };
export type ResolvedBucket = { name: string; months: number[]; typed?: boolean[]; prior: number[]; note?: string; key: string; items: ResolvedItem[] };

/** The seed with typed months laid over, and the sums rolled up. */
/** GL vendor pricing went live (PR #2751). A figure typed on an item BEFORE
 *  it was a stand-in for the GL figure the draft could not see yet (owner,
 *  12/18/26: "i only typed it because it was wrong before … override it with
 *  the actual GL stuff"), so on an item the GL now prices it gives way. One
 *  typed after this still wins. */
export const GL_PRICED_SINCE = "2026-12-18T14:43:07Z";
export const typedBeforeGlPricing = (ov: LineOverride | undefined | null) =>
  !!ov && !ov.source && (!ov.at || ov.at < GL_PRICED_SINCE);

export function resolveBuckets(section: string, label: string, seeds: SeedBucket[], doc: LineOverrides): ResolvedBucket[] {
  const base = lineKey(section, label);
  return seeds.map((b) => {
    const bKey = `${b.name}`;
    const items: ResolvedItem[] = b.items.map((it) => {
      const key = `${b.name}/${it.name}`;
      const stored = doc[`${base}#${key}`];
      const ov = it.vendor && typedBeforeGlPricing(stored) ? undefined : stored;
      const { months, typed } = mergeMonths(it.seed, ov);
      return { name: it.name, months, typed: typed.some(Boolean) ? typed : undefined, prior: it.prior, note: ov?.source ?? it.note, key, vendor: it.vendor };
    });
    if (items.length) {
      const months = zero();
      for (const it of items) it.months.forEach((v, i) => { months[i] += v; });
      const typed = months.map((_, i) => items.some((it) => it.typed?.[i]));
      return { name: b.name, months, typed: typed.some(Boolean) ? typed : undefined, prior: b.prior, note: b.note, key: bKey, items };
    }
    const ov = doc[`${base}#${bKey}`];
    const { months, typed } = mergeMonths(b.seed ?? zero(), ov);
    return { name: b.name, months, typed: typed.some(Boolean) ? typed : undefined, prior: b.prior, note: ov?.source ?? b.note, key: bKey, items: [] };
  });
}

const isInsurance = (set: BucketSet) => set.buckets.includes("Liability");

/** "26-27 LIK Management Allocation (bound renewal 11/1/26–11/1/27)" — the
 *  broker's workbook the renewal premiums were keyed from. */
export function renewalSourceLabel(policyYear: number): string {
  const a = String(policyYear % 100).padStart(2, "0"), b = String((policyYear + 1) % 100).padStart(2, "0");
  return `${a}-${b} LIK Management Allocation (bound renewal 11/1/${a}–11/1/${b})`;
}
const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

/**
 * An Insurance line seeded from the BOUND RENEWAL (`insuranceRenewal.ts`)
 * rather than last year's plan: Liability = General Liability + Excess,
 * Property = property + terrorism, each Jan – Oct at the policy's ÷ 12 and
 * Nov – Dec at the next renewal. Last year's policies stay beside them as the
 * reference (matched by name — General Liability, Umbrella / Excess); Other
 * (D&O, flood) carries forward as before. `whole: false` is a second
 * Insurance line on the same property — the premium is already on the first,
 * so this one seeds at $0 rather than counting it twice.
 */
export function renewalBuckets(set: BucketSet, prior: BudgetLine | null | undefined, r: RenewalSeed, whole = true): SeedBucket[] {
  const fromPrior = seedBuckets(set, prior);
  const was = (name: string) => fromPrior?.find((b) => b.name === name);
  const liabPrior = was("Liability")?.items ?? [];
  const pick = (re: RegExp) => liabPrior.find((it) => re.test(it.name));
  const glPrior = pick(/gen|general|\bgl\b/i);
  const exPrior = pick(/umbrella|excess/i);
  const next = r.next;
  // Cited by the document it came from (owner: "make sure all the insurance
  // lines from that allocation doc are cited properly").
  const label = renewalSourceLabel(r.policyYear);
  const nov = next ? `Nov ${r.policyYear + 1} renewal bound` : `Nov ${r.policyYear + 1} +3%`;
  const items: SeedItem[] = [];
  if (r.premium.gl || glPrior) items.push({
    name: glPrior?.name ?? "General Liability", prior: glPrior?.prior ?? zero(),
    seed: whole ? renewalSpread(r.premium.gl, next?.gl ?? null) : zero(),
    note: whole ? `${label} ${usd(r.premium.gl)} · ${nov}` : undefined,
  });
  if (r.premium.excess || exPrior) items.push({
    name: exPrior?.name ?? "Excess Liability", prior: exPrior?.prior ?? zero(),
    seed: whole ? renewalSpread(r.premium.excess, next?.excess ?? null) : zero(),
    note: whole ? `${label} ${usd(r.premium.excess)} · ${nov}` : undefined,
  });
  // Any other liability policy on last year's plan is inside the renewal now.
  for (const it of liabPrior) if (it !== glPrior && it !== exPrior) items.push({ ...it, seed: zero() });
  const liability: SeedBucket = {
    name: "Liability", prior: was("Liability")?.prior ?? zero(), items,
    note: whole && (r.premium.gl || r.premium.excess) ? `${label} · GL ${usd(r.premium.gl)} + excess ${usd(r.premium.excess)} · ${nov}` : undefined,
  };
  const property: SeedBucket = {
    name: "Property", prior: was("Property")?.prior ?? zero(), items: [],
    seed: whole ? renewalSpread(r.property, next ? next.property + next.terrorism : null) : zero(),
    note: whole && r.property ? `${label} · property ${usd(r.premium.property)} + terrorism ${usd(r.premium.terrorism)} · ${nov}` : undefined,
  };
  const other: SeedBucket = was("Other") ?? { name: "Other", prior: zero(), items: [], seed: zero() };
  if (!whole) {
    other.items = other.items.map((it) => ({ ...it, seed: zero() }));
    if (!other.items.length) other.seed = zero();
  }
  const out = new Map([liability, property, other].map((b) => [b.name, b]));
  return set.buckets.map((b) => out.get(b) ?? { name: b, prior: zero(), items: [], seed: zero() });
}

/** Every itemized line of a property: the prior budget's bucketed lines that
 *  carry a breakdown, resolved against the typed months. With a bound
 *  insurance RENEWAL the property's Insurance line is seeded from it — the
 *  reimbursable one where there are two; any other seeds at $0. */
export function itemizedLines(
  prior: PropertyBudget | null | undefined,
  sections: { name: string; role: SectionRole; lines: { label: string }[] }[],
  doc: LineOverrides,
  renewal?: RenewalSeed | null,
  /** Each line's vendors priced off its GL bills, by line key. */
  vendorsByLine?: Map<string, VendorPricing[]>,
  learn?: ItemVendorLearning,
): Map<string, ResolvedBucket[]> {
  const out = new Map<string, ResolvedBucket[]>();
  const insLines = sections.flatMap((sec) => sec.lines
    .filter((l) => { const set = bucketsFor(sec.role, l.label); return !!set && isInsurance(set); })
    .map((l) => ({ sec, l })));
  const premiumOn = insLines.find((x) => x.sec.role === "reimbursable-expense") ?? insLines[0];
  for (const sec of sections) for (const l of sec.lines) {
    const set = bucketsFor(sec.role, l.label);
    if (!set) continue;
    const priorLine = priorLineFor(prior, sec.name, l.label);
    const seeds = renewal && isInsurance(set)
      ? renewalBuckets(set, priorLine, renewal, premiumOn?.sec === sec && premiumOn.l === l)
      : seedBuckets(set, priorLine, vendorsByLine?.get(lineKey(sec.name, l.label)),
          (b, it) => { const ov = doc[`${lineKey(sec.name, l.label)}#${b}/${it}`]; return !!ov && !typedBeforeGlPricing(ov); },
          // A line someone typed on keeps its own shape (its typed months are the base bucket's).
          doc[lineKey(sec.name, l.label)] || doc[`${lineKey(sec.name, l.label)}#@line`] ? undefined : (l as { months?: number[] }).months,
          (l as { basisTotal?: number }).basisTotal, learn);
    if (!seeds) continue;
    out.set(lineKey(sec.name, l.label), resolveBuckets(sec.name, l.label, seeds, doc));
  }
  return out;
}
