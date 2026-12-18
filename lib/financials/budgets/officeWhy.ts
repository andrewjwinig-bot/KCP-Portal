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

type Office = Extract<ReimbMethod, { kind: "office" }>;
type Notes = { find(label: string, glAccount?: string): string | null };

const yy = (y: number | null | undefined) => (y != null ? `'${String(y).slice(-2)}` : "base");
const usd = (n: number) => `$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const short = (s: string) => s.replace(/\bMaintenance\b/, "Maint.");

/** One line's (or RET's) monthly part of the estimate. */
type Part = { name: string; account?: string; monthly: number };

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
    .map((l) => ({ name: l.label, account: l.account, monthly: per(m.noBaseStop ? l.budget : aggregate != null ? l.budget - l.base : l.over) }))
    .filter((p) => p.monthly > 0.5)
    .sort((a, b) => b.monthly - a.monthly);
  const k = m.check?.ret;
  const r = k ? per(Math.max(0, k.budget - k.base)) : 0;
  return { opex, ret: r > 0.5 ? { name: "RET", monthly: r } : null, aggregate };
}

/** The staff lines: the base-year reset (when one moved it), then the lines
 *  over base that make up the estimate, biggest first, up to three. */
export function officeWhy(m: Office, budgetYear: number, notes?: Notes): string[] {
  const out: string[] = [];
  const base = m.baseYear;
  // Bold: a reset explains a dramatic change on its own (owner).
  // "Base year reset 10/25 from '20 to '25" (owner, 12/17/26).
  if (m.reset) {
    const [ry, rm] = m.reset.date.slice(0, 7).split("-");
    out.push(`**Base year reset ${Number(rm)}/${ry.slice(-2)}${m.reset.from != null ? ` from ${yy(m.reset.from)}` : ""} to ${yy(base)}**`);
  }
  if (!m.noBaseStop && (m.check?.baseUnknown || (base != null && base >= budgetYear))) {
    out.push(`Base year ${yy(base)} — nothing over it to recover until ${yy((base ?? budgetYear) + 1)}.`);
    return out;
  }
  const { opex, ret, aggregate } = officeParts(m);
  const tail = (p: Part) => {
    const n = notes?.find(p.name, p.account);
    return n ? ` — ${n.replace(/[.\s]+$/, "")}` : "";
  };
  if (aggregate != null) {
    if (aggregate > 0.5) {
      const risers = opex.slice(0, 2).map((p) => short(p.name));
      out.push(`**Op Ex total** (+${usd(aggregate)}/mo over ${yy(base)} base; stop on the total)${risers.length ? ` — mostly ${risers.join(" and ")}` : ""}.`);
    }
    if (ret) out.push(`**RET** (+${usd(ret.monthly)}/mo over ${yy(base)} base)${tail(ret)}.`);
  } else {
    const what = m.noBaseStop ? "full share, no base year" : `over ${yy(base)} base`;
    const named = [...opex.filter((p) => p.monthly >= 5), ...(ret && ret.monthly >= 5 ? [ret] : [])]
      .sort((a, b) => b.monthly - a.monthly).slice(0, 3);
    // Spread thin over many lines: still name the biggest.
    const pick = named.length ? named : [...opex, ...(ret ? [ret] : [])].sort((a, b) => b.monthly - a.monthly).slice(0, 2);
    for (const p of pick) out.push(`**${short(p.name)}** (${m.noBaseStop ? "" : "+"}${usd(p.monthly)}/mo ${what})${tail(p)}.`);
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
