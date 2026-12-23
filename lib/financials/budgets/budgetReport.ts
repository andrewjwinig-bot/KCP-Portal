// THE BUDGET REPORT — the budgets at a glance and WHY, before the detail
// (owner, 12/2026: "a budget report file that summarizes the budgets before
// showing the detail … changes over last year as well as big things that sway
// the budget ex big project or loss of major tenant … also include the tenant
// estimates in the summary … call out crazy increases"; internal — for Alison
// and Greg to review and approve).
//
// PURE. Everything is read off the SAME drafts the grid shows, measured
// against the same comparison the grid's Change column uses (the 2026
// reprojection; a tax line's 2026 bills; insurance's 2026 policies), so the
// summary ties to the detail printed behind it.

import type { BudgetDraft, BudgetDraftLine, BudgetDraftSection } from "./draft";
import type { SectionRole } from "@/lib/financials/operating-statements/types";
import { keepRowsOf, type KeptTenant } from "./keptEstimates";
import { reviewFlag } from "./estimateReviewSummary";
import { billedAtLock } from "./estimateLock";
import { notInOf } from "./estimateReview";
import { estimateRows } from "./estimatesByTenant";
import type { LineNotes } from "./lineNoteStore";

const REVENUE: SectionRole[] = ["revenue", "reimbursement"];
const OPEX: SectionRole[] = ["reimbursable-expense", "non-reimbursable-expense", "residential-expense"];

/** A driver must move the property's figure by at least this to be named. */
export const DRIVER_MIN = 2500;
/** A Big Project, deal or rent event at least this large is listed. */
export const ITEM_MIN = 1000;

export type Pair = { basis: number; budget: number };
export type Driver = {
  /** Where it sits: a revenue line, an expense line, capital, debt. */
  kind: "revenue" | "expense" | "capital" | "debt";
  label: string;
  /** The change in dollars, signed as its effect on cash flow (+ helps). */
  effect: number;
  basis: number;
  budget: number;
  why?: string;
};
export type RentEvent = {
  tenant: string; unitRef: string;
  kind: "Backed out" | "Leaving" | "Lease-up" | "Renewal";
  /** The budget year's rent effect against a full year at today's rent (+ adds). */
  effect: number;
  when: string;
  note?: string;
};
export type ProjectItem = { line: string; name: string; amount: number };
export type DealItem = { tenant: string; unitRef: string; kind: string; ti: number; lc: number; commission: number;
  /** The new lease's term (years) and annual rent — what the 2027 outlay buys. */
  termYears: number | null; annualRent: number;
  /** Months of the new rent it takes to earn the outlay back; null with no rent. */
  paybackMonths: number | null };
/** A tax line against last year's bills, and what it does to the tenants' RET. */
export type TaxNote = { line: string; basis: number; budget: number; why: string };
/** An office tenant whose base year resets (`method.reset`). */
export type BaseYearReset = { tenant: string; unitRef: string; date: string; from: number | null; to: number | null;
  /** The recon year's CAM + RET due, and the budget year's. */
  before: number; after: number };
export type EstimateCallout = { tenant: string; unitRef: string; now: number | null; next: number; change: number; pct: number | null; flag: string; why: string };
export type EstimateSummary = {
  tenants: number; now: number; next: number; up: number; down: number; flat: number;
  callouts: EstimateCallout[];
};
export type PropertyReport = {
  code: string; name: string; year: number; basisYear: number;
  revenue: Pair; opex: Pair; noi: Pair; capital: Pair; debt: Pair; cashFlow: Pair;
  occupancy: { jan: number; dec: number } | null;
  drivers: Driver[];
  rent: RentEvent[];
  projects: ProjectItem[];
  deals: DealItem[];
  estimates: EstimateSummary | null;
  taxes: TaxNote[];
  /** Tenants' RET recoveries, last year's line vs the budget. */
  retRecovery: Pair | null;
  /** Base-year tenants whose RET drops to $0 (taxes now under their base). */
  retBelowBase: string[];
  resets: BaseYearReset[];
  /** One sentence: the headline. */
  headline: string;
  /** A few sentences: what is going on, in words. */
  synopsis: string[];
};

const r0 = (n: number) => Math.round(n || 0);
const sum = (a: number[]) => a.reduce((t, v) => t + (v || 0), 0);
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;

/** The line's comparison figure — the grid's own rule (BudgetStatementTable's
 *  `lineBasis`): a tax line's prior-year bills; an insurance line whose rows
 *  are all seeded, their prior-year policies; else the reprojection. */
export function lineBasis(l: BudgetDraftLine): number {
  if (l.priorBills != null) return l.priorBills;
  const subs = l.subLines ?? [];
  if (l.inputKind === "insurance" && subs.length && subs.every((x) => x.bucket === "seeded")) return sum(subs.map((x) => x.prior ?? 0));
  return l.basisTotal ?? 0;
}

const SOURCE_WHY: Partial<Record<string, string>> = {
  fee: "management fee on revenue",
  leases: "rent schedule & leasing calls",
  "cam-estimate": "tenants' recoveries off the budget",
  loans: "loan schedule",
  pool: "payroll budget",
  vacancy: "vacant SF × utilities rate",
  "electric-occ": "electric × occupancy",
  "tax-pass": "the tenant reimburses the building's own bill",
  condo: "condo budget",
  "prior-budget": "prior budget +3%",
  "snow-avg": "3-year snow average",
  manual: "typed",
  entered: "keyed figure",
  "fee-rollup": "the buildings' management fees",
};

/** Why a line moved, in a few words: a person's note first, then what the
 *  line is built from. */
function whyOf(sec: BudgetDraftSection, l: BudgetDraftLine, notes?: LineNotes | BudgetDraft["notes"]): string | undefined {
  const n = notes?.[`${sec.name}::${l.label}`];
  const text = (n as { text?: string } | undefined)?.text?.trim();
  if (text) return text;
  if (l.reassessment) return l.reassessment;
  if (l.renewalNote) return l.renewalNote;
  if (l.inputKind === "ret") return "tax bills on the assessed values";
  if (l.inputKind === "insurance") return "insurance renewal";
  if (l.glPriced && l.source !== "tax-pass") return "priced off the GL's vendor bills";
  if (l.source === "items") {
    const big = bigProjects(l).reduce((t, p) => t + p.amount, 0);
    return big >= ITEM_MIN ? `includes ${usd(big)} of big projects` : "itemized (contracts priced off the GL)";
  }
  return SOURCE_WHY[l.source] ?? (l.source === "reproj-growth" ? "+3% over the reprojection" : undefined);
}

function bigProjects(l: BudgetDraftLine): { name: string; amount: number }[] {
  const out: { name: string; amount: number }[] = [];
  for (const s of l.subLines ?? []) {
    if (!/big project/i.test(s.label ?? s.account)) continue;
    const items = (s.items ?? []).filter((it) => Math.abs(it.total) >= 0.5);
    if (items.length) for (const it of items) out.push({ name: it.label ?? it.account, amount: r0(it.total) });
    else if (Math.abs(s.total) >= 0.5) out.push({ name: "Big Projects", amount: r0(s.total) });
  }
  return out;
}

/** Occupancy (by SF paying rent) in January and December of the budget year —
 *  the draft's own rule: a suite is occupied in a month it pays rent. */
function occupancyOf(d: BudgetDraft): { jan: number; dec: number } | null {
  const rows = (d.tenantRevenue ?? []).filter((r) => !r.recoveryOnly && r.sqft > 0);
  const total = sum(rows.map((r) => r.sqft));
  if (total <= 0) return null;
  const occ = (m: number) => sum(rows.filter((r) => (r.rent[m] ?? 0) > 0.5).map((r) => r.sqft)) / total;
  return { jan: occ(0), dec: occ(11) };
}

/** The tenants whose rent moves the year: backed out, leaving, leased up, renewed. */
function rentEvents(d: BudgetDraft): RentEvent[] {
  const out: RentEvent[] = [];
  for (const r of d.leasing?.rentRows ?? []) {
    const months = r.months.map((v) => v || 0);
    const yearRent = sum(months);
    const today = r.billing?.rent ?? 0;
    const firstOn = months.findIndex((v) => v > 0.5);
    const lastOn = 11 - [...months].reverse().findIndex((v) => v > 0.5);
    const tenant = r.tenant?.trim() || "Vacant";
    if (r.stopped) {
      const lost = today > 0 ? today * 12 - yearRent : -yearRent;
      out.push({ tenant, unitRef: r.unitRef, kind: "Backed out", effect: -Math.abs(r0(lost)), when: `from ${MON[r.stopped.from] ?? "Jan"}`, note: r.stopped.notes });
      continue;
    }
    if (r.status === "lease-up" || (today <= 0.5 && yearRent > 0.5 && r.assumed.some(Boolean))) {
      if (yearRent >= ITEM_MIN) out.push({ tenant: tenant === "Vacant" ? "Assumed lease-up" : tenant, unitRef: r.unitRef, kind: "Lease-up", effect: r0(yearRent), when: firstOn >= 0 ? `from ${MON[firstOn]}` : "" });
      continue;
    }
    if (today > 0.5 && lastOn >= 0 && lastOn < 11 && !months.slice(lastOn + 1).some((v) => v > 0.5)) {
      const lost = today * 12 - yearRent;
      if (lost >= ITEM_MIN) out.push({ tenant, unitRef: r.unitRef, kind: "Leaving", effect: -r0(lost), when: `after ${MON[lastOn]}` });
      continue;
    }
    if (today > 0.5 && yearRent <= 0.5 && (r.status === "expiring" || r.status === "holdover")) {
      out.push({ tenant, unitRef: r.unitRef, kind: "Leaving", effect: -r0(today * 12), when: "all year" });
      continue;
    }
    if (r.assumed.some(Boolean) && today > 0.5 && (r.status === "expiring" || r.status === "holdover")) {
      const delta = yearRent - today * 12;
      if (Math.abs(delta) >= ITEM_MIN) out.push({ tenant, unitRef: r.unitRef, kind: "Renewal", effect: r0(delta), when: firstOn >= 0 ? `assumed from ${MON[r.assumed.indexOf(true)]}` : "" });
    }
  }
  return out.sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));
}

/** `locked` are the estimates signed off (`estimateLock.ts`) — what tenants
 *  will be billed, whatever the budget has done since. */
function estimateSummary(d: BudgetDraft, locked?: KeptTenant[] | null): EstimateSummary | null {
  if (!d.tenantRevenue?.length || !d.reimbursementEstimate) return null;
  const tenants = locked ? billedAtLock(locked, notInOf(estimateRows(d.tenantRevenue, d.reimbursementEstimate))) : keepRowsOf(d, (d.notes ?? undefined) as LineNotes | undefined);
  if (!tenants.length) return null;
  let up = 0, down = 0, flat = 0, now = 0, next = 0;
  const callouts: EstimateCallout[] = [];
  for (const t of tenants) {
    const n = t.now?.total ?? null, x = t.next.total;
    now += n ?? 0; next += x;
    const ch = x - (n ?? 0);
    if (ch > 0.5) up++; else if (ch < -0.5) down++; else flat++;
    const flag = reviewFlag(n, x);
    if (flag && flag !== "Big decrease") callouts.push({
      tenant: t.tenant, unitRef: t.unitRef, now: n, next: x, change: r0(ch),
      pct: n && n > 0.5 ? (ch / n) * 100 : null, flag, why: t.why.slice(0, 2).join(" · "),
    });
  }
  callouts.sort((a, b) => b.change - a.change);
  return { tenants: tenants.length, now: r0(now), next: r0(next), up, down, flat, callouts };
}

/** One property's report. Pure. */
export function propertyReport(d: BudgetDraft, locked?: KeptTenant[] | null): PropertyReport {
  const secs = (roles: SectionRole[]) => d.sections.filter((s) => roles.includes(s.role));
  const pair = (roles: SectionRole[]): Pair => {
    const ss = secs(roles);
    return { basis: r0(sum(ss.flatMap((s) => s.lines.map(lineBasis)))), budget: r0(sum(ss.map((s) => s.total))) };
  };
  const revenue = pair(REVENUE), opex = pair(OPEX), capital = pair(["capital"]), debt = pair(["debt-service"]);
  const noi = { basis: revenue.basis - opex.basis, budget: revenue.budget - opex.budget };
  const cashFlow = { basis: noi.basis - capital.basis - debt.basis, budget: noi.budget - capital.budget - debt.budget };

  const drivers: Driver[] = [];
  for (const sec of d.sections) {
    const sign = REVENUE.includes(sec.role) ? 1 : -1;
    const kind: Driver["kind"] = REVENUE.includes(sec.role) ? "revenue" : sec.role === "capital" ? "capital" : sec.role === "debt-service" ? "debt" : "expense";
    for (const l of sec.lines) {
      const basis = r0(lineBasis(l)), budget = r0(l.total);
      const effect = sign * (budget - basis);
      if (Math.abs(effect) < DRIVER_MIN) continue;
      drivers.push({ kind, label: l.label, effect, basis, budget, why: whyOf(sec, l, d.notes) });
    }
  }
  drivers.sort((a, b) => Math.abs(b.effect) - Math.abs(a.effect));

  const projects: ProjectItem[] = [];
  for (const sec of d.sections) for (const l of sec.lines) for (const p of bigProjects(l)) {
    if (Math.abs(p.amount) >= ITEM_MIN) projects.push({ line: l.label, name: p.name, amount: p.amount });
  }
  projects.sort((a, b) => b.amount - a.amount);

  const deals: DealItem[] = (d.deals ?? [])
    .filter((x) => x.ti + x.lc + x.commission >= ITEM_MIN)
    .map((x) => {
      const cost = x.ti + x.lc + x.commission;
      return {
        tenant: x.tenant || "Assumed lease-up", unitRef: x.unitRef, kind: x.kind, ti: r0(x.ti), lc: r0(x.lc), commission: r0(x.commission),
        termYears: x.termYears, annualRent: r0(x.annualRent),
        paybackMonths: x.annualRent > 0.5 ? Math.round((cost / (x.annualRent / 12)) * 10) / 10 : null,
      };
    });

  // TAXES: each tax line against last year's bills, with its reassessment.
  const taxes: TaxNote[] = [];
  for (const sec of secs(OPEX)) for (const l of sec.lines) {
    if (l.inputKind !== "ret") continue;
    const basis = r0(lineBasis(l)), budget = r0(l.total);
    if (Math.abs(budget - basis) < ITEM_MIN && !l.reassessment) continue;
    const pc = basis > 0.5 ? ((budget - basis) / basis) * 100 : null;
    taxes.push({ line: l.label, basis, budget, why: l.reassessment ?? (pc != null && pc < -2 ? "lower on the 2027 assessed values (appeals)" : pc != null && pc > 2 ? "higher on the 2027 values / rates" : "on the 2027 values") });
  }
  const retLines = secs(["reimbursement"]).flatMap((x) => x.lines).filter((l) => /tax/i.test(l.label));
  const retRecovery = retLines.length ? { basis: r0(sum(retLines.map(lineBasis))), budget: r0(sum(retLines.map((l) => l.total))) } : null;
  const retBelowBase: string[] = [];
  const resets: BaseYearReset[] = [];
  for (const t of d.reimbursementEstimate?.tenants ?? []) {
    const m = t.method;
    if (m?.kind !== "office") continue;
    if (!m.noBaseStop && m.recon.ret > 0.5 && t.retAnnual < 0.5) retBelowBase.push(t.name);
    if (m.reset) resets.push({ tenant: t.name, unitRef: t.unitRef, date: m.reset.date, from: m.reset.from, to: m.baseYear,
      before: r0(m.recon.cam + m.recon.ret), after: r0(t.camAnnual + t.retAnnual) });
  }

  const ch = noi.budget - noi.basis;
  const pct = Math.abs(noi.basis) > 0.5 ? (ch / Math.abs(noi.basis)) * 100 : null;
  const top = drivers.filter((x) => x.kind === "revenue" || x.kind === "expense").slice(0, 2).map((x) => `${x.label} ${x.effect >= 0 ? "+" : "-"}${usd(Math.abs(x.effect)).replace("-", "")}`);
  const headline = `NOI ${ch >= 0 ? "up" : "down"} ${usd(Math.abs(ch)).replace("-", "")}${pct != null ? ` (${ch >= 0 ? "+" : "-"}${Math.abs(pct).toFixed(1)}%)` : ""} vs the ${d.basisYear} reprojection${top.length ? ` — mainly ${top.join(", ")}` : ""}.`;

  const rent = rentEvents(d), estimates = estimateSummary(d, locked), occupancy = occupancyOf(d);
  const synopsis = synopsisOf({ year: d.budgetYear, basisYear: d.basisYear, noi, occupancy, drivers, rent, projects, deals, estimates, taxes, retRecovery, retBelowBase, resets, headline });
  return {
    code: d.propertyCode, name: d.propertyName, year: d.budgetYear, basisYear: d.basisYear,
    revenue, opex, noi, capital, debt, cashFlow,
    occupancy, drivers, rent, projects, deals, estimates, taxes, retRecovery, retBelowBase, resets, headline, synopsis,
  };
}

const abs = (n: number) => usd(Math.abs(n)).replace("-", "");
const names = (a: string[], n = 3) => (a.length <= n ? a.join(", ") : `${a.slice(0, n).join(", ")} and ${a.length - n} more`);

/** A FEW SENTENCES, in words — what is going on at the property: the NOI
 *  move, the tenants and lines behind it, taxes and base years, what 2027's
 *  leasing costs buy, and how the tenants' estimates land. Only what is there. */
export function synopsisOf(p: Omit<PropertyReport, "code" | "name" | "revenue" | "opex" | "capital" | "debt" | "cashFlow" | "synopsis">): string[] {
  const out: string[] = [p.headline];
  const lost = p.rent.filter((r) => r.effect < 0 && r.kind !== "Renewal");
  const gained = p.rent.filter((r) => r.kind === "Lease-up");
  if (lost.length || gained.length) {
    const parts: string[] = [];
    if (lost.length) parts.push(`${names(lost.map((r) => `${r.tenant} (${r.kind.toLowerCase()} ${r.when})`), 2)} take${lost.length === 1 ? "s" : ""} ${abs(sum(lost.map((r) => r.effect)))} of rent out of the year`);
    if (gained.length) parts.push(`assumed lease-up${gained.length === 1 ? "" : "s"} add ${abs(sum(gained.map((r) => r.effect)))}`);
    let sent = parts.join("; ");
    if (p.occupancy) sent += `, occupancy ${(p.occupancy.jan * 100).toFixed(0)}% in January to ${(p.occupancy.dec * 100).toFixed(0)}% in December`;
    out.push(sent.charAt(0).toUpperCase() + sent.slice(1) + ".");
  }
  const exp = p.drivers.filter((x) => x.kind === "expense").slice(0, 2);
  if (exp.length) out.push(`On expenses, ${exp.map((x) => `${x.label} is ${x.effect < 0 ? "up" : "down"} ${abs(x.effect)}${x.why ? ` (${x.why})` : ""}`).join(" and ")}.`);
  if (p.taxes.length || p.resets.length) {
    const bits: string[] = [];
    const t = p.taxes.reduce((a, x) => ({ basis: a.basis + x.basis, budget: a.budget + x.budget }), { basis: 0, budget: 0 });
    if (p.taxes.length) bits.push(`Real estate taxes go from ${abs(t.basis)} to ${abs(t.budget)}${p.taxes.some((x) => /reassess|appeal/i.test(x.why)) ? " on the reassessed values" : ""}`);
    if (p.retRecovery && Math.abs(p.retRecovery.budget - p.retRecovery.basis) >= ITEM_MIN) bits.push(`tenants' RET recoveries ${p.retRecovery.budget < p.retRecovery.basis ? "fall" : "rise"} ${abs(p.retRecovery.budget - p.retRecovery.basis)} with them`);
    if (p.retBelowBase.length) bits.push(`${p.retBelowBase.length} base-year tenant${p.retBelowBase.length === 1 ? " pays" : "s pay"} no RET (taxes now under their base)`);
    if (p.resets.length) bits.push(`${p.resets.length} base year${p.resets.length === 1 ? " resets" : "s reset"} (${names(p.resets.map((r) => r.tenant), 2)}), so ${p.resets.length === 1 ? "that tenant recovers" : "those tenants recover"} ${abs(sum(p.resets.map((r) => r.after)))} against ${abs(sum(p.resets.map((r) => r.before)))} on the last recon`);
    if (bits.length) out.push(bits.join("; ") + ".");
  }
  const cost = sum(p.deals.map((x) => x.ti + x.lc + x.commission));
  if (cost >= ITEM_MIN) {
    const rent = sum(p.deals.map((x) => x.annualRent));
    const term = p.deals.map((x) => x.termYears ?? 0).filter(Boolean);
    const avgTerm = term.length ? sum(term) / term.length : null;
    out.push(`Leasing costs ${abs(cost)} in ${p.year} on ${p.deals.length} deal${p.deals.length === 1 ? "" : "s"}${rent > 0.5 ? `, earned back in about ${Math.round((cost / (rent / 12)) * 10) / 10} months of the new rent${avgTerm ? ` on ${avgTerm.toFixed(avgTerm % 1 ? 1 : 0)}-year terms (${abs(rent * avgTerm)} of rent over the leases)` : ""}` : ""}.`);
  }
  const big = sum(p.projects.map((x) => x.amount));
  if (big >= ITEM_MIN) out.push(`Big projects budgeted: ${names(p.projects.map((x) => `${x.name} ${abs(x.amount)}`), 3)}.`);
  const e = p.estimates;
  if (e) {
    const ch = e.next - e.now;
    out.push(`Tenant estimates ${Math.abs(ch) < 0.5 ? "hold flat" : `${ch > 0 ? "rise" : "fall"} ${abs(ch)} a month in total`} (${e.up} up, ${e.down} down, ${e.flat} flat)${e.callouts.length ? `; look at ${names(e.callouts.map((c) => `${c.tenant} ${c.flag === "New charge" ? "(new charge)" : `(+${c.pct != null ? c.pct.toFixed(0) : "?"}%)`}`), 3)}` : "; none jumps 15% and $100+ a month"}.`);
  }
  return out;
}

/** A book's report: every property, and the totals. Pure. */
export function bookReport(name: string, drafts: BudgetDraft[], locks?: Record<string, { tenants: KeptTenant[] }>): { name: string; year: number; basisYear: number; properties: PropertyReport[]; total: Pick<PropertyReport, "revenue" | "opex" | "noi" | "capital" | "debt" | "cashFlow"> } {
  const properties = drafts.map((d) => propertyReport(d, locks?.[d.propertyCode.toUpperCase()]?.tenants));
  const add = (k: "revenue" | "opex" | "noi" | "capital" | "debt" | "cashFlow"): Pair => ({
    basis: sum(properties.map((p) => p[k].basis)), budget: sum(properties.map((p) => p[k].budget)),
  });
  return {
    name, year: drafts[0]?.budgetYear ?? 0, basisYear: drafts[0]?.basisYear ?? 0, properties,
    total: { revenue: add("revenue"), opex: add("opex"), noi: add("noi"), capital: add("capital"), debt: add("debt"), cashFlow: add("cashFlow") },
  };
}
