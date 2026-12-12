// WHAT CHANGED IN A RENT SCHEDULE RE-IMPORT (owner, 12/2026: "i just reran and
// reimported the Rent Schedule and i wish it had popped up and told me what
// changed"). A re-import REPLACES the year (inPlaceStore.ts), so the only
// moment the two runs sit side by side is the import itself: the route
// compares them there, keeps the result on the new record (`lastChange`) and
// the card opens it.
//
// Compared SUITE BY SUITE (property + unit), every charge code summed per
// month — the schedule is what the suite pays, and a charge re-coded with the
// same amount is not a change anyone acts on. Under $1 a year is rounding.
//
// Pure — no storage, no I/O.

import type { InPlaceCharge } from "./inPlaceRevenue";

export type SuiteChangeKind = "added" | "removed" | "changed";

export type SuiteChange = {
  propertyCode: string;
  unitRef: string;
  tenant: string;
  /** The tenant the previous run named, where it differs. */
  priorTenant?: string;
  kind: SuiteChangeKind;
  before: number[];
  after: number[];
  beforeTotal: number;
  afterTotal: number;
  change: number;
  /** What moved, in words: "Jun–Dec $2,000 → $2,100/mo". */
  what: string;
};

export type PropertyChange = { propertyCode: string; before: number; after: number; change: number; suites: number };

export type InPlaceChanges = {
  /** The run this one replaced. */
  previous: { importedAt: string; importedBy: string; fileName: string };
  before: number;
  after: number;
  change: number;
  suites: SuiteChange[];
  properties: PropertyChange[];
  /** Properties a run carried that the other did not. */
  propertiesAdded: string[];
  propertiesRemoved: string[];
};

const MIN_CHANGE = 1;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const r2 = (n: number) => Math.round(n * 100) / 100;
const sum = (a: number[]) => r2(a.reduce((x, y) => x + y, 0));
const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

type Suite = { propertyCode: string; unitRef: string; tenant: string; months: number[] };

function bySuite(charges: InPlaceCharge[]): Map<string, Suite> {
  const out = new Map<string, Suite>();
  for (const c of charges) {
    const code = c.propertyCode.toUpperCase();
    const key = `${code}|${c.unitRef.toUpperCase()}`;
    const s = out.get(key) ?? { propertyCode: code, unitRef: c.unitRef, tenant: c.tenant, months: new Array(12).fill(0) };
    if (c.month >= 1 && c.month <= 12) s.months[c.month - 1] = r2(s.months[c.month - 1] + (c.amount || 0));
    if (!s.tenant && c.tenant) s.tenant = c.tenant;
    out.set(key, s);
  }
  return out;
}

const range = (idx: number[]) => {
  if (!idx.length) return "";
  const contiguous = idx.every((v, i) => i === 0 || v === idx[i - 1] + 1);
  if (contiguous) return idx.length === 1 ? MONTHS[idx[0]] : `${MONTHS[idx[0]]}–${MONTHS[idx[idx.length - 1]]}`;
  return idx.map((i) => MONTHS[i]).join(", ");
};
const flat = (vals: number[]) => vals.every((v) => Math.abs(v - vals[0]) < 0.5);
const billed = (m: number[]) => m.map((v, i) => (Math.abs(v) >= 0.5 ? i : -1)).filter((i) => i >= 0);

/** The change to one suite in words. */
export function describeSuiteChange(before: number[], after: number[]): string {
  const was = billed(before), now = billed(after);
  if (!was.length) return now.length ? `New — ${flat(now.map((i) => after[i])) ? `${usd(after[now[0]])}/mo` : usd(sum(after))} ${range(now)}` : "New";
  if (!now.length) return `No longer in the schedule (was ${usd(sum(before))})`;
  const lastWas = was[was.length - 1], lastNow = now[now.length - 1];
  const firstWas = was[0], firstNow = now[0];
  // A lease that now ends earlier, or runs longer, with the months it shares unchanged.
  const shared = now.filter((i) => was.includes(i));
  const sharedSame = shared.every((i) => Math.abs(after[i] - before[i]) < 0.5);
  if (sharedSame && lastNow < lastWas && firstNow === firstWas) return `Now ends after ${MONTHS[lastNow]} (was through ${MONTHS[lastWas]})`;
  if (sharedSame && lastNow > lastWas && firstNow === firstWas) return `Now runs through ${MONTHS[lastNow]} (was through ${MONTHS[lastWas]})`;
  if (sharedSame && firstNow < firstWas) return `Now starts ${MONTHS[firstNow]} (was ${MONTHS[firstWas]})`;
  if (sharedSame && firstNow > firstWas) return `Now starts ${MONTHS[firstNow]} (was ${MONTHS[firstWas]})`;
  const diff = after.map((v, i) => (Math.abs(v - before[i]) >= 0.5 ? i : -1)).filter((i) => i >= 0);
  const bv = diff.map((i) => before[i]), av = diff.map((i) => after[i]);
  if (flat(bv) && flat(av)) return `${range(diff)} ${usd(bv[0])} → ${usd(av[0])}/mo`;
  return `Changed in ${range(diff)}`;
}

/** Compare the schedule being replaced with the new one. */
export function diffInPlace(
  previous: { charges: InPlaceCharge[]; importedAt: string; importedBy: string; fileName: string },
  next: { charges: InPlaceCharge[] },
): InPlaceChanges {
  const was = bySuite(previous.charges), now = bySuite(next.charges);
  const suites: SuiteChange[] = [];
  for (const key of new Set([...was.keys(), ...now.keys()])) {
    const a = was.get(key), b = now.get(key);
    const before = a?.months ?? new Array(12).fill(0);
    const after = b?.months ?? new Array(12).fill(0);
    const beforeTotal = sum(before), afterTotal = sum(after);
    const monthMoved = after.some((v, i) => Math.abs(v - before[i]) >= 0.5);
    const renamed = !!(a && b && a.tenant && b.tenant && a.tenant.trim().toLowerCase() !== b.tenant.trim().toLowerCase());
    if (!monthMoved && !renamed) continue;
    if (!renamed && Math.abs(afterTotal - beforeTotal) < MIN_CHANGE && after.every((v, i) => Math.abs(v - before[i]) < MIN_CHANGE)) continue;
    const kind: SuiteChangeKind = !a || billed(before).length === 0 ? "added" : !b || billed(after).length === 0 ? "removed" : "changed";
    const s = (b ?? a)!;
    suites.push({
      propertyCode: s.propertyCode, unitRef: s.unitRef, tenant: (b?.tenant || a?.tenant || "").trim(),
      priorTenant: renamed ? a!.tenant.trim() : undefined,
      kind, before, after, beforeTotal, afterTotal, change: r2(afterTotal - beforeTotal),
      what: monthMoved ? describeSuiteChange(before, after) : "Tenant name changed",
    });
  }
  suites.sort((x, y) => x.propertyCode.localeCompare(y.propertyCode) || Math.abs(y.change) - Math.abs(x.change) || x.unitRef.localeCompare(y.unitRef));

  const totalsBy = (m: Map<string, Suite>) => {
    const t = new Map<string, number>();
    for (const s of m.values()) t.set(s.propertyCode, r2((t.get(s.propertyCode) ?? 0) + sum(s.months)));
    return t;
  };
  const tb = totalsBy(was), ta = totalsBy(now);
  const properties: PropertyChange[] = [...new Set([...tb.keys(), ...ta.keys()])].sort().map((code) => {
    const before = tb.get(code) ?? 0, after = ta.get(code) ?? 0;
    return { propertyCode: code, before, after, change: r2(after - before), suites: suites.filter((s) => s.propertyCode === code).length };
  }).filter((p) => p.suites > 0 || Math.abs(p.change) >= MIN_CHANGE);

  const before = sum([...tb.values()]), after = sum([...ta.values()]);
  return {
    previous: { importedAt: previous.importedAt, importedBy: previous.importedBy, fileName: previous.fileName },
    before, after, change: r2(after - before),
    suites, properties,
    propertiesAdded: [...ta.keys()].filter((c) => !tb.has(c)).sort(),
    propertiesRemoved: [...tb.keys()].filter((c) => !ta.has(c)).sort(),
  };
}
