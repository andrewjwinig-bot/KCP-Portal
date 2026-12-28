// What makes up a tenant's budgeted CAM / INS / RET estimate, expense by
// expense, beside the recon year, and from it the expenses DRIVING the change
// from what the tenant is billed today (the WHY column). Pure; read by
// `estimatesByTenant.ts` (the one-line why) and the set-by-hand modal.

import { lineSnowShare, snowShareText } from "./snowAverage";
import type { EstimateRow, WhyPart } from "./estimatesByTenant";
import type { EstimatePart } from "./estimateOverrides";
import { methodBasis } from "@/lib/financials/budgets/methodBasis";

const money0 = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");
const LABEL: Record<EstimatePart, string> = { cam: "CAM", ins: "INS", ret: "RET" };

type BPart = EstimatePart;
export type BRow = {
  key: string; label: string; part: BPart;
  /** The expense line: the recon year's actual and this budget. */
  priorPool: number | null; pool: number | null;
  /** The tenant's part of it, a year: on this budget, and on the recon year's actual. */
  annual: number; prior: number | null;
  /** THIS year (the one being billed): the expense's projected cost, and the
   *  tenant's part of it. What the WHY compares with (owner, 12/22/26: "its
   *  confusing when you like compare vs 2025 … the increase … is over 2026").
   *  Null where this year is not known by line. */
  lastPool?: number | null; last?: number | null;
  struck?: boolean; note?: string;
};

/** Every expense behind the tenant's computed estimate, as its own row: each
 *  CAM line's slice of the pool at the tenant's share, the admin fee, insurance
 *  and taxes — beside the same line in the recon year, so the change in the
 *  estimate can be explained expense by expense. Both columns add to the
 *  totals (a recovery-ratio trim, or the recon's cap / occupancy, is its own
 *  row). */
export function breakdownRows(m: EstimateRow["method"], why: WhyPart[]): BRow[] {
  const out: BRow[] = [];
  for (const p of ["cam", "ins", "ret"] as const) {
    const w = why.find((x) => x.part === p);
    if (!w) continue;
    const final = w.annual ? w.annual : w.year ?? (w.computed ?? w.next) * (w.months || 12);
    const priorTotal = w.recon != null ? w.recon * 12 : null;
    let sum = 0, priorSum = 0;
    const b = methodBasis(m)?.[p];
    // A tenant there part of the year pays part of the year: its share of each
    // line is cut to its months, or a full year's line was read over ten.
    const part = b && b.year > 0 && w.annual == null && !w.overridden && w.held == null && (w.months ?? 12) > 0 && (w.months ?? 12) < 12 ? Math.min(1, final / b.year) : 1;
    if (b?.lines?.length) {
      const billed = b.lines.filter((l) => l.billed);
      const tot = billed.reduce((a, l) => a + l.budget, 0);
      const scale = tot > 0 ? b.expense / tot : 0;
      const share = b.prs / 100;
      for (const l of b.lines) {
        const v = l.billed ? l.budget * scale * share * part : 0;
        const pv = l.billed ? l.actual * share : 0;
        const lv = l.projected == null ? null : l.billed ? l.projected * scale * share : 0;
        sum += v; priorSum += pv;
        out.push({ key: `${p}:${l.label}`, label: `${l.label}${l.from === "ratio" ? " *" : ""}`, part: p,
          priorPool: l.actual, pool: l.budget, annual: v, prior: pv, lastPool: l.projected, last: lv,
          struck: !l.billed, note: !l.billed ? "Excluded by lease" : l.fullBudget != null ? `Estimate carries ${l.from === "snow-avg" ? snowShareText(lineSnowShare(l)) : snowShareText(lineSnowShare(l)).replace("the 3-year average", "the budget")} (budget $${Math.round(l.fullBudget).toLocaleString("en-US")})` : l.from === "snow-avg" ? "Budget is the trailing 3-year average" : undefined });
      }
      if (b.adminPct && (Math.abs(b.admin) >= 0.5)) {
        const priorBase = billed.filter((l) => !l.adminExcluded).reduce((a, l) => a + l.actual, 0);
        const pv = (b.adminPct / 100) * share * priorBase;
        const feeOn = billed.filter((l) => !l.adminExcluded);
        const lv = feeOn.some((l) => l.projected == null) ? null : (b.adminPct / 100) * share * scale * feeOn.reduce((a, l) => a + (l.projected ?? 0), 0);
        sum += b.admin * part; priorSum += pv;
        out.push({ key: `${p}:admin`, label: `Administrative fee ${b.adminPct}%`, part: p,
          priorPool: null, pool: null, annual: b.admin * part, prior: pv, last: lv,
          note: billed.some((l) => l.adminExcluded) ? "Not charged on every line" : undefined });
      }
      if (b.capped) out.push({ key: `${p}:cap`, label: "Controllable CAM cap", part: p, priorPool: null, pool: b.expense - tot, annual: 0, prior: null, note: "Already taken off each line above" });
    } else if (m?.kind === "office" && (p === "cam" || (p === "ins" && m.insSeparate)) && m.lines?.length) {
      // There part of the year: its months' part of each line, as retail is cut
      // above — a full year's line over three months read four times the bill.
      const months = w.months ?? 12;
      const yr = w.annual == null && !w.overridden && months > 0 && months < 12 ? months / 12 : 1;
      for (const l of m.lines) {
        if (m.insSeparate && /insurance/i.test(l.label) !== (p === "ins")) continue;
        const v = l.over > 0 ? ((l.over * m.proRataPct) / 100) * yr : 0;
        sum += v;
        out.push({ key: `${p}:${l.label}`, label: `${l.label}${l.fromLine ? "" : " *"}`, part: p,
          priorPool: null, pool: l.budget, annual: v, prior: null, struck: v === 0,
          note: m.snowOut && SNOW.test(l.label) ? "Billed direct per lease, not in the estimate" : v === 0 ? `At or under its ${m.baseYear ?? "base-year"} base of ${money0(l.base)}` : `Over its base of ${money0(l.base)} by ${money0(l.over)}` });
      }
      // Office recons are not kept line by line, so last year is one row.
      if (priorTotal != null) {
        out.push({ key: `${p}:prior`, label: "Last reconciliation (not split by line)", part: p, priorPool: null, pool: null, annual: 0, prior: priorTotal });
        priorSum = priorTotal;
      }
    } else if (p === "cam" && b?.snow && (final || priorTotal)) {
      // A pool-ratio CAM estimate (a mixed centre, 7010) carrying snow: the
      // snow is NAMED (owner: "surprised to see the addition of snow isnt one
      // of the call outs") — the tenant's share of the snow the estimate
      // carries, with its admin fee — and the rest is "All other CAM", so the
      // two still add to the category.
      const s = b.snow;
      const k = (b.prs / 100) * (1 + (s.adminExcluded ? 0 : (b.adminPct || 0)) / 100);
      const snowYear = s.budget * k * part, snowPrior = s.recon * k;
      const eased = s.full > s.budget + 0.5;
      out.push({ key: `${p}:snow`, label: "Snow Removal", part: p, priorPool: s.recon, pool: s.budget, annual: snowYear, prior: priorTotal != null ? snowPrior : null, last: null,
        note: eased ? `Estimate carries ${s.avg ? snowShareText(lineSnowShare({ budget: s.budget, fullBudget: s.full })) : snowShareText(lineSnowShare({ budget: s.budget, fullBudget: s.full })).replace("the 3-year average", "the budget")} (budget $${Math.round(s.full).toLocaleString("en-US")})` : s.avg ? "Budget is the trailing 3-year average" : undefined });
      out.push({ key: `${p}:all`, label: "All other CAM", part: p, priorPool: null, pool: b.expense - s.budget, annual: final - snowYear,
        prior: priorTotal != null ? priorTotal - snowPrior : null,
        ...(b.other && b.other.budget > 0 ? { pool: b.other.budget, lastPool: b.other.projected, last: (b.year - s.budget * k) * b.other.projected / b.other.budget } : {}) });
      sum = final; priorSum = priorTotal ?? 0;
    } else if (final || priorTotal) {
      const label = p === "cam" ? "Common Area Maintenance" : p === "ins" ? "Property Insurance" : "Real Estate Taxes";
      out.push({ key: `${p}:all`, label, part: p, priorPool: b?.actual ?? null, pool: b ? b.expense : null, annual: final, prior: priorTotal,
        lastPool: b?.projected ?? null, last: b?.projected != null ? b.projected * (b.prs / 100) * (1 - (b.discountPct || 0) / 100) : null,
        note: b?.flat ? "Own parcel — a fixed amount" : w.annual ? "Collected at reconciliation, not monthly" : undefined });
      sum = final; priorSum = priorTotal ?? 0;
    }
    if (Math.abs(final - sum) >= 1) out.push({ key: `${p}:check`, label: `${LABEL[p]} recovery-ratio check`, part: p, priorPool: null, pool: null, annual: final - sum, prior: 0 });
    // What the recon billed beyond its lines at that share: cap, part year, rounding.
    if (priorTotal != null && Math.abs(priorTotal - priorSum) >= 1)
      out.push({ key: `${p}:recon-adj`, label: `${LABEL[p]} cap, occupancy & rounding (last recon)`, part: p, priorPool: null, pool: null, annual: 0, prior: priorTotal - priorSum });
  }
  return out;
}

export type Driver = {
  label: string; part: EstimatePart;
  /** The change it makes to the monthly bill against today. */
  monthly: number;
  /** Left out of today's estimate (snow), so the whole line is new. */
  notInToday?: boolean;
  /** An amortized capital project billed for the first time in the budget
   *  year (its recon-year actual is $0) — new, and named as such. */
  newCapex?: boolean;
  /** The part of the catch-up (today to the recon actual) it accounts for, a month. */
  catchUp?: number;
  /** The expense's own change against the recon year, %. */
  poolPct?: number | null;
};

const SNOW = /snow/i;

/** The months a part's year is spread over to read it "a month". A charge
 *  SETTLED AT RECONCILIATION is booked as one May amount, so its own month
 *  count is 1 and its whole YEAR read as a monthly figure (owner, 12/22/26:
 *  McDonald's 4500-2851 RET "+$7,724/mo … that cant be right") — it is always
 *  read over twelve. */
export function monthsOf(why: WhyPart[], p: EstimatePart): number {
  const w = why.find((x) => x.part === p);
  return w?.annual != null ? 12 : w?.months || 12;
}

/** The expenses moving a tenant's monthly bill from today to the budget,
 *  biggest first. The bill moves in two steps: today to the recon year's
 *  actual (the catch-up, which no ledger splits by line) and the recon year to
 *  the budget (split line by line here). One catch-up IS read: when today's
 *  CAM sits short of the recon actual by about the tenant's share of SNOW, the
 *  estimate was set without snow, so the whole snow line is the driver. */
export function expenseDrivers(m: EstimateRow["method"], why: WhyPart[]): Driver[] {
  const rows = breakdownRows(m, why);
  const months = (p: EstimatePart) => monthsOf(why, p);
  // Settled at reconciliation: never on the monthly bill, so never a reason
  // the monthly bill moved.
  const atRecon = new Set(why.filter((w) => w.annual != null).map((w) => w.part));
  const out: Driver[] = [];
  // Against THIS year wherever it is known by line; a kept or office basis
  // that carries none has no line to name.
  const pools = new Map<Driver, { pool: number; prior: number }>();
  const snow = rows.find((r) => r.part === "cam" && SNOW.test(r.label) && !r.struck && r.prior != null);
  // The 2026 SHOPPING-CENTRE estimates were set with Snow Removal (6370-8502)
  // zeroed out — every one of the five centres' ESTIMATED CAM Billings
  // workbooks adjusts it to $0 (owner, 12/2026: "now were adding in a new
  // expense"). So for a retail tenant budgeted line by line the WHOLE snow
  // share is new. Office estimates are read by the catch-up test below.
  // Office: no record says snow was left out of today's estimate, so it is
  // never CLAIMED — it was guessed (today short of the recon by 60–160% of
  // the snow share) and said as fact. An office tenant's snow is an ordinary
  // line against the recon year; any gap shows as the catch-up.
  const snowOut = !!snow && m?.kind === "retail";
  for (const r of rows) {
    if (r.struck || atRecon.has(r.part)) continue;
    if (/cap, occupancy|recovery-ratio/.test(r.label)) continue;
    const isSnow = snowOut && r === snow;
    const capex = methodBasis(m)?.[r.part]?.lines?.find((l) => l.label === r.label.replace(/ \*$/, ""))?.from === "capex";
    // Billed for the first time — or, billed at year-end until now, first in
    // the MONTHLY estimate: its whole share is new to the bill.
    const newCapex = capex && !(r.priorPool && r.priorPool > 0);
    const whole = isSnow || newCapex;
    if (!whole && r.last == null) continue;
    const monthly = whole ? r.annual / months(r.part) : r.annual / months(r.part) - r.last! / 12;
    if (Math.abs(monthly) < 1) continue;
    const pct = r.lastPool && r.pool != null && r.lastPool > 0 ? ((r.pool - r.lastPool) / r.lastPool) * 100 : null;
    out.push({ label: r.label.replace(/ \*$/, ""), part: r.part, monthly, notInToday: isSnow || undefined, newCapex: newCapex || undefined, ...(isSnow ? { catchUp: (r.prior ?? 0) / 12 } : {}), poolPct: pct });
    pools.set(out[out.length - 1], { pool: r.pool ?? 0, prior: r.lastPool ?? 0 });
  }
  return mergeReclassPairs(out, pools).sort((a, b) => Math.abs(b.monthly) - Math.abs(a.monthly));
}

/** What the tenant's share of THIS year's costs runs a month against what the
 *  current estimate bills — the part of a change no 2027 line explains (the
 *  estimate itself was set low, or high). Snow and a new capital project are
 *  left out: the current estimate never carried them and each is named whole.
 *  Null when any line's cost this year is not known, or a cap applies. */
export function thisYearGap(m: EstimateRow["method"], why: WhyPart[], opts?: { withHeld?: boolean }): { cost: number; billed: number; gap: number } | null {
  const basis = methodBasis(m);
  if (!(m?.kind === "retail" || (opts?.withHeld && m?.kind === "new")) || !basis || basis.cam?.capped) return null;
  let cost = 0, billed = 0;
  const out = (w?: WhyPart) => w?.annual != null || (w?.held != null && !opts?.withHeld);
  // A charge held at today's billing explains none of the change.
  for (const w of why) if (!out(w)) billed += w.now;
  for (const r of breakdownRows(m, why)) {
    const w = why.find((x) => x.part === r.part);
    if (r.struck || out(w)) continue;
    if (/cap, occupancy|recovery-ratio/.test(r.label) || SNOW.test(r.label)) continue;
    const line = basis[r.part]?.lines?.find((l) => l.label === r.label.replace(/ \*$/, ""));
    if (line?.from === "capex" && !(r.priorPool && r.priorPool > 0)) continue;
    if (r.last == null) return null;
    cost += r.last / 12;
  }
  return { cost, billed, gap: cost - billed };
}

/** What this year is COSTING the tenant a month beside what it is billed —
 *  said on every current estimate (owner, 12/22/26: "hovering over any 26
 *  estimate should show the 26 actual cost … especially now that we have 11
 *  months of actuals in"). Retail leaves snow out of the cost (their 2026
 *  estimates never carried it); an office tenant's carries it (`snowIn`).
 *  Null where this year is not known by line. */
export type ThisYearCost = { cost: number; billed: number; snowIn?: boolean };
export function thisYearCost(m: EstimateRow["method"], why: WhyPart[]): ThisYearCost | null {
  if (m?.kind === "office") {
    if (!m.thisYear) return null;
    const year: Partial<Record<EstimatePart, number>> = { cam: m.thisYear.cam, ret: m.thisYear.ret };
    let cost = 0, billed = 0;
    for (const w of why) { if (w.annual != null) continue; cost += (year[w.part] ?? 0) / 12; billed += w.now; }
    return { cost, billed, snowIn: true };
  }
  const g = thisYearGap(m, why, { withHeld: true });
  return g ? { cost: g.cost, billed: g.billed } : null;
}

/** Lines a charge is RECLASSED between (owner, 12/21/26, Brookwood: "a lot
 *  have parking lot cleaning is up but really only because we reclassed it out
 *  of parking lot maintenance"). The recon year booked sweeping inside Parking
 *  Lot Maintenance; the budget carries it on Parking Lot Cleaning — so one line
 *  read up and the other down by the same money. Where the two move OPPOSITE
 *  ways they are one driver, their net change; a pure reclass nets to nothing
 *  and leaves the Why. Both moving the same way are left as two real changes. */
const RECLASS_PAIRS: { a: RegExp; b: RegExp; label: string }[] = [
  { a: /^parking lot cleaning/i, b: /^parking lot maint/i, label: "Parking Lot Cleaning & Maint." },
];

function mergeReclassPairs(out: Driver[], pools: Map<Driver, { pool: number; prior: number }>): Driver[] {
  let list = out;
  for (const pair of RECLASS_PAIRS) {
    const a = list.find((d) => d.part === "cam" && !d.notInToday && !d.newCapex && pair.a.test(d.label));
    const b = list.find((d) => d.part === "cam" && !d.notInToday && !d.newCapex && pair.b.test(d.label));
    if (!a || !b || Math.sign(a.monthly) === Math.sign(b.monthly)) continue;
    const pa = pools.get(a), pb = pools.get(b);
    const pool = (pa?.pool ?? 0) + (pb?.pool ?? 0), prior = (pa?.prior ?? 0) + (pb?.prior ?? 0);
    const merged: Driver = { label: pair.label, part: "cam", monthly: a.monthly + b.monthly, poolPct: prior > 0 ? ((pool - prior) / prior) * 100 : null };
    list = [...list.filter((d) => d !== a && d !== b), merged];
  }
  return list;
}

/** "Snow Removal +$140 (not in today's estimate) · Real Estate Taxes +$30,
 *  line up 6% · …": the drivers moving the bill the SAME way as the change,
 *  up to three, each at least $5 a month. */
export function driverText(drivers: Driver[], change: number): string | null {
  const dir = Math.sign(change);
  const pick = drivers.filter((d) => Math.sign(d.monthly) === dir && Math.abs(d.monthly) >= 5).slice(0, 3);
  if (!pick.length) return null;
  const sgn = (n: number) => `${n >= 0 ? "+" : "−"}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
  return pick.map((d) => {
    if (d.notInToday) return `${d.label} ${sgn(d.monthly)} (full share — not in today's estimate)`;
    const pct = d.poolPct != null && Math.abs(d.poolPct) >= 1 ? `, line ${d.poolPct >= 0 ? "up" : "down"} ${Math.abs(d.poolPct).toFixed(0)}%` : "";
    return `${d.label} ${sgn(d.monthly)} vs this year${pct}`;
  }).join(" · ");
}
