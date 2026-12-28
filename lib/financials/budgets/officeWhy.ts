// WHY AN OFFICE TENANT'S ESTIMATE IS WHAT IT IS (owner, 12/2026: "for office
// tenants since theyre against a base year on a line by line basis the notes
// should be about specific lines that are above their base year … that are
// contributing the most to their share … need to review each tenant against
// their stipulated base year"). An office tenant pays its share of each Op Ex
// line OVER ITS OWN BASE YEAR (and of RET over base), so the why names the
// lines doing that, biggest first — never a catch-up to the recon year, which
// is a retail idea (owner: "i thought we said wed remove that catch up line").
// Pure: it reads the estimate's own working (`method.lines` / `method.check`),
// so it cannot disagree with the figure beside it.

import type { ReimbMethod } from "./reimbursementEstimate";
import { snowEstimateShare } from "./snowAverage";

type Office = Extract<ReimbMethod, { kind: "office" }>;
type Notes = { find(label: string, glAccount?: string): string | null };

const yy = (y: number | null | undefined) => (y != null ? `'${String(y).slice(-2)}` : "base");
const usd = (n: number) => `$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const short = (s: string) => s.replace(/\bMaintenance\b/, "Maint.");

/** "$207K" — a building's cost for the year, to read at a glance. */
const kUsd = (n: number) => (Math.abs(n) >= 9_950 ? `$${Math.round(n / 1000)}K` : Math.abs(n) >= 1_000 ? `$${(n / 1000).toFixed(1)}K` : usd(n));
/** One line's (or RET's) monthly part of the estimate, and the building's own
 *  cost behind it: the base year's against the budget year's. */
type Part = { name: string; account?: string; monthly: number; base: number; budget: number; grossedUp?: boolean };

/** "$207K in '23, $232K in '27 (+12%), both at 95% occupied" (owner, 12/22/26:
 *  "a little more specific … the base years have so many variables and years
 *  and sub expenses its hard to keep track"). A grossed-up line says so: it is
 *  not the figure on the budget line. */
function cost(p: Part, base: number | null | undefined, budgetYear: number, noBase?: boolean, snowOut = 0): string {
  const snow = /snow/i.test(p.name) && snowEstimateShare(budgetYear) < 1 ? ", at half the 3-yr avg" : "";
  if (noBase) return `building cost ${kUsd(p.budget)}${p.grossedUp ? " at 95% occupied" : ""}${snow}`;
  // Billed direct from a month inside the year: only the months before it.
  if (snowOut > 0 && /snow/i.test(p.name)) return `until billed direct, ${kUsd(p.budget)} of ${yy(budgetYear)}${snow}`;
  if (!(p.base > 0.5)) return `none in ${yy(base)}, ${kUsd(p.budget)} in ${yy(budgetYear)}${snow}`;
  const pct = Math.round((p.budget / p.base - 1) * 100);
  return `${kUsd(p.base)} in ${yy(base)}, ${kUsd(p.budget)} in ${yy(budgetYear)} (${pct >= 0 ? "+" : "−"}${Math.abs(pct)}%)${p.grossedUp ? ", both at 95% occupied" : ""}${snow}`;
}

/** What each line adds a month, over the tenant's base (line-by-line stop),
 *  as its whole share (no base stop), or as its rise over base (a stop on
 *  the total, where the TOTAL decides). */
export function officeParts(m: Office): { opex: Part[]; ret: Part | null; aggregate: number | null } {
  const share = (m.proRataPct || 0) / 100;
  const lines = m.lines ?? [];
  const per = (n: number) => (n * share) / 12;
  const aggregate = !m.noBaseStop && m.check?.aggregate
    ? per(Math.max(0, lines.reduce((a, l) => a + l.budget, 0) - (m.check.opexBaseTotal ?? 0)))
    : null;
  const opex = lines
    .map((l) => ({ name: l.label.replace(/\s*\(95%\)$/, ""), account: l.account, base: l.base, budget: l.budget, ...(l.grossedUp ? { grossedUp: true } : {}), monthly: per(m.noBaseStop ? l.budget : aggregate != null ? l.budget - l.base : l.over) }))
    .filter((p) => p.monthly > 0.5)
    .sort((a, b) => b.monthly - a.monthly);
  const k = m.check?.ret;
  const r = k ? per(Math.max(0, k.budget - k.base)) : 0;
  return { opex, ret: r > 0.5 && k ? { name: "RET", monthly: r, base: k.base, budget: k.budget } : null, aggregate };
}

/** The staff lines: the base-year reset (when one moved it), then the lines
 *  over base that make up the estimate, biggest first, up to three. */
export function officeWhy(m: Office, budgetYear: number, notes?: Notes): string[] {
  return [...officeLines(m, budgetYear, notes), ...(m.snowOut ? [SNOW_DIRECT] : [])];
}

/** The lease takes snow out of Operating Costs and bills the tenant its share
 *  of each snow invoice, so none of it is in the monthly estimate (owner,
 *  12/28/26). Said on the row, so nobody adds it back. */
const SNOW_DIRECT = "**Snow** billed direct per lease, not in the estimate.";
/** The same, as the tenant's PDF and breakdown say it. */
export const SNOW_DIRECT_TENANT = "Snow Removal — billed separately under your lease, not part of this estimate.";

/** The lines a budget NOTE explains, for the tenant's PDF: the expense and the
 *  note, never the building's cost (that is our budget). */
export function officeNotedLines(m: Office, budgetYear: number, notes?: Notes): string[] {
  return [...officeLines(m, budgetYear, notes, true).filter((l) => / — /.test(l) && !/^\*\*Base year/.test(l)), ...(m.snowOut ? [SNOW_DIRECT_TENANT] : [])];
}

function officeLines(m: Office, budgetYear: number, notes?: Notes, forTenant = false): string[] {
  const out: string[] = [];
  const base = m.baseYear;
  const share = m.proRataPct ? ` · ${Number(m.proRataPct.toFixed(2))}% share` : "";
  // Bold: a reset explains a dramatic change on its own (owner).
  // "Base year reset 10/25 from '20 to '25" (owner, 12/17/26).
  if (m.reset) {
    const [ry, rm] = m.reset.date.slice(0, 7).split("-");
    out.push(`**Base year reset ${Number(rm)}/${ry.slice(-2)}${m.reset.from != null ? ` from ${yy(m.reset.from)}` : ""} to ${yy(base)}**${share}`);
  }
  if (!m.noBaseStop && (m.check?.baseUnknown || (base != null && base >= budgetYear))) {
    out.push(`Base year ${yy(base)} — nothing over it to recover until ${yy((base ?? budgetYear) + 1)}.`);
    return out;
  }
  const { opex, ret, aggregate } = officeParts(m);
  // Which base, at what share, before the lines: every figure below hangs off it.
  if (!m.reset && m.noBaseStop) out.push(`**NNN, no base year**${share}`);
  else if (!m.reset && base != null) out.push(`**Base year ${yy(base)}**${share}`);
  const tail = (p: Part) => {
    const n = notes?.find(p.name, p.account);
    return n ? `${forTenant ? " — " : "; "}${n.replace(/[.\s]+$/, "")}` : "";
  };
  const costs = (p: Part, noBase?: boolean) => (forTenant ? "" : ` — ${cost(p, base, budgetYear, noBase, m.snowOut)}`);
  if (aggregate != null) {
    if (aggregate > 0.5) {
      const risers = opex.slice(0, 2).map((p) => short(p.name));
      const total = { name: "Op Ex total", monthly: aggregate, base: m.check?.opexBaseTotal ?? 0, budget: (m.lines ?? []).reduce((a, l) => a + l.budget, 0) };
      out.push(`**Op Ex total** (+${usd(aggregate)}/mo)${costs(total)}${forTenant ? "" : `, stop on the total${risers.length ? `; mostly ${risers.join(" and ")}` : ""}`}.`);
    }
    if (ret) out.push(`**RET** (+${usd(ret.monthly)}/mo)${costs(ret)}${tail(ret)}.`);
  } else {
    const named = [...opex.filter((p) => p.monthly >= 5), ...(ret && ret.monthly >= 5 ? [ret] : [])]
      .sort((a, b) => b.monthly - a.monthly).slice(0, 3);
    // Spread thin over many lines: still name the biggest.
    const pick = named.length ? named : [...opex, ...(ret ? [ret] : [])].sort((a, b) => b.monthly - a.monthly).slice(0, 2);
    for (const p of pick) out.push(`**${short(p.name)}** (${m.noBaseStop ? "" : "+"}${usd(p.monthly)}/mo)${costs(p, m.noBaseStop)}${tail(p)}.`);
  }
  if (!opex.length && !ret && aggregate == null) out.push(`Every line at or under its ${yy(base)} base — nothing to recover.`);
  else if (aggregate != null && aggregate <= 0.5 && !ret) out.push(`Op Ex total at or under its ${yy(base)} base — nothing to recover.`);
  return out;
}

/** What the tenant's PDF says: how an office estimate is made, and the
 *  expenses doing most of it — no figures. */
export function officeTenantWhy(m: Office, budgetYear: number): string | null {
  const share = m.proRataPct ? `${Number(m.proRataPct.toFixed(2))}%` : null;
  if (!share) return null;
  if (!m.noBaseStop && (m.check?.baseUnknown || (m.baseYear != null && m.baseYear >= budgetYear))) {
    return `${m.baseYear} is your base year, so no increase over it is estimated for ${budgetYear}.`;
  }
  const { opex, ret } = officeParts(m);
  const top = [...opex, ...(ret ? [{ ...ret, name: "Real Estate Taxes" }] : [])].sort((a, b) => b.monthly - a.monthly).slice(0, 2).map((p) => p.name);
  const mainly = top.length ? ` — mainly ${top.join(" and ")}` : "";
  return m.noBaseStop
    ? `Your ${budgetYear} estimate is your ${share} share of the ${budgetYear} operating expenses and real estate taxes${mainly}.`
    : `Your ${budgetYear} estimate is your ${share} share of each expense's increase over your ${m.baseYear} base year${mainly}.`;
}
