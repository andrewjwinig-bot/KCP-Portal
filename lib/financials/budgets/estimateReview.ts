// THE ESTIMATES ARE CHECKED BEFORE THEY GO TO SKYLINE (owner, 12/2026: "i just
// cant stress how critical this is and how we need it to be right" — the
// estimates set a year of tenant billing). Three safeguards, all pure:
//
//  1. AN INDEPENDENT RECOMPUTE (`recomputeTenant`). Each tenant's monthly
//     estimate is worked out a second way from the working the engine shows
//     (each budget line × the tenant's share + the admin fee, the office
//     increase over base line by line) and from sources the engine did not
//     produce (the draft's own figure for each GL account and insurance
//     bucket, the rent roll's square feet). A difference over $5 a month is
//     an ERROR, named with both figures.
//  2. ONE SIGN-OFF PER PROPERTY (owner, 12/2026: "just a quick gut check and
//     sign off … the budgets are made … i dont know why tenant estimates is
//     the time to tell me something missing"). The budget is the decision, so
//     nothing about IT is raised here — no per-tenant exceptions, no missing
//     budget lines. A person looks over the table and signs the property off
//     (`estimateSignoffStore.ts`, key `PROPERTY_KEY`). The figures signed are
//     kept with it, and it stands until a tenant's own estimate moves
//     (`signedFigures.ts`) — then that tenant is named, old figure to new.
//  3. THE TIE-OUT (`estimateTie`): every tenant's estimate × the months it is
//     billed, plus what is NOT imported (lease-ups, charges collected at
//     reconciliation, rounding to $5), must add to the budget's CAM, insurance
//     and tax recovery lines. A gap is named and blocks the import.
//
// `gateOf` joins them with the sign-offs: the Skyline import is blocked while
// anything is open.

import { basisForLine } from "@/lib/financials/operating-statements/rentCheck";
import type { EstimateRow } from "./estimatesByTenant";
import type { EstimatePart } from "./estimateOverrides";
import { reconStanding, speculative, vacantSuite } from "./estimateWhy";
import { sameTenant } from "@/lib/leasing/confirmedMoveouts";
import { scheduleAccounts } from "@/lib/cam/office/glYear";
import { movedSince, signedFiguresOf, type MovedTenant, type SignedFigure } from "./signedFigures";

export type ReviewSeverity = "error" | "review";
export type ReviewItem = { kind: string; severity: ReviewSeverity; text: string };
export type TenantReview = { key: string; unitRef: string; tenant: string; fp: string; items: ReviewItem[]; notes?: string[] };

/** The draft as the checks read it — its sections and lines, loosely typed so
 *  the card (client) and the kept estimates (server) both pass it. */
type SubLite = { account: string; total: number };
type LineLite = { label: string; mask?: string; glAccounts?: string[]; total: number; months?: number[]; source?: string; subLines?: SubLite[] };
export type SectionLite = { name?: string; role?: string; lines: LineLite[] };

/** The revenue rows the recovery lines were built from (`TenantRevenueRow`). */
type RevenueLite = { unitRef: string; tenant: string; recoveryOnly?: boolean; cam: number[]; ins: number[]; ret: number[] };

const PARTS: EstimatePart[] = ["cam", "ins", "ret"];
const NAME: Record<EstimatePart, string> = { cam: "CAM", ins: "Insurance", ret: "Real Estate Taxes" };
/** A difference this size a month is an error (the estimate is billed in $5s). */
export const RECOMPUTE_TOLERANCE = 5;
/** The tie-out's tolerance a year, per category (line splitting rounds). */
export const TIE_TOLERANCE = 25;

const r0 = (n: number) => Math.round(n || 0);
const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(r0(n)).toLocaleString("en-US")}`;
const usdC = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pct = (n: number) => `${n.toFixed(2)}%`;
const sum = (a: number[] | undefined) => (a ?? []).reduce((x, y) => x + (y || 0), 0);
const ACCT = /^\d{4}-\d{4}$/;

/** The draft's own budget-year figure for one GL account — its sub-line, or a
 *  line that posts to that account alone. Null when the draft has no such
 *  account by itself (the check is then not made, never guessed). */
export function draftAccountBudget(sections: SectionLite[] | undefined, account: string): number | null {
  let total = 0, hit = false;
  for (const s of sections ?? []) for (const l of s.lines ?? []) {
    const subs = (l.subLines ?? []).filter((x) => ACCT.test(x.account));
    if (subs.length) {
      for (const x of subs) if (x.account === account) { total += x.total; hit = true; }
      continue;
    }
    const own = (l.glAccounts ?? []).filter((a) => ACCT.test(a));
    const accts = own.length ? own : ACCT.test(String(l.mask ?? "").trim()) ? [String(l.mask).trim()] : [];
    if (accts.length === 1 && accts[0] === account) { total += l.total; hit = true; }
  }
  return hit ? r0(total) : null;
}

/** The Insurance line's bucket ("Property" / "Liability") in the draft. */
export function draftInsuranceBucket(sections: SectionLite[] | undefined, bucket: string): number | null {
  for (const s of sections ?? []) for (const l of s.lines ?? []) {
    if (!/insurance/i.test(l.label)) continue;
    const b = (l.subLines ?? []).find((x) => x.account.toLowerCase() === bucket.toLowerCase());
    if (b && b.total > 0) return r0(b.total);
  }
  return null;
}

/** CHECK 1 — the tenant's estimate worked out a second way. */
export function recomputeTenant(e: EstimateRow, sections?: SectionLite[], reconYear?: number | null): ReviewItem[] {
  const ryText = reconYear != null ? String(reconYear) : "last";
  const out: ReviewItem[] = [];
  const m = e.method;
  const w = (p: EstimatePart) => e.why.find((x) => x.part === p);
  // A charge held flat at today's billing is checked on the figure the budget
  // came to — the hold is a rule, not an engine error.
  const nx = (p: EstimatePart) => w(p)?.held ?? e.next[p];
  // Only a category the engine estimated is compared: not one set by hand,
  // not one collected at reconciliation only.
  const comparable = (p: EstimatePart) => { const x = w(p); return !!x && !x.overridden && x.annual == null && (x.months ?? 0) > 0; };
  const compare = (p: EstimatePart, expectYear: number, how: string) => {
    if (!comparable(p)) return;
    const expect = expectYear / 12;
    const got = nx(p);
    if (Math.abs(expect - got) > RECOMPUTE_TOLERANCE) {
      out.push({ kind: "recompute", severity: "error",
        text: `${NAME[p]}: estimate is ${usd(got)}/mo, but ${how} = ${usd(expectYear)}/yr = ${usdC(expect)}/mo (off ${usd(got - expect)}/mo).` });
    }
  };

  if (m?.kind === "retail" && m.basis) {
    const b = m.basis;
    // CAM, line by line: Σ billed lines × PRS + admin % × PRS × (pool less
    // the admin-excluded lines). The draft's own figure for each line is read
    // independently and must agree with the line the engine used.
    if (b.cam?.lines?.length) {
      const c = b.cam;
      const billed = c.lines!.filter((l) => l.billed);
      for (const l of billed) {
        if (l.from === "account" || l.from === "snow-avg") {
          const masks = String(l.glAccount ?? "").split(",").map((s) => s.trim()).filter(Boolean);
          if (masks.length && masks.every((a) => ACCT.test(a))) {
            const vals = masks.map((a) => draftAccountBudget(sections, a));
            if (vals.every((v) => v != null)) {
              const draft = vals.reduce((a, v) => a! + v!, 0)!;
              const used = l.fullBudget ?? l.budget;
              if (Math.abs(draft - used) > 1) out.push({ kind: "line-budget", severity: "error",
                text: `${l.label} (${masks.join(", ")}): the estimate used ${usd(used)}, but the budget carries ${usd(draft)}.` });
            }
          }
        }
        if (l.from === "liability") {
          const draft = draftInsuranceBucket(sections, "Liability");
          if (draft != null && Math.abs(draft - l.budget) > 1) out.push({ kind: "line-budget", severity: "error",
            text: `${l.label}: the estimate used ${usd(l.budget)}, but the Insurance line's Liability bucket is ${usd(draft)}.` });
        }
      }
      const pool = billed.reduce((a, l) => a + l.budget, 0);
      if (!c.capped && Math.abs(pool - c.expense) > 1) out.push({ kind: "recompute", severity: "error",
        text: `CAM pool: the lines the tenant is billed add to ${usd(pool)}, but the estimate used ${usd(c.expense)}.` });
      const usedPool = c.capped ? c.expense : pool;
      const adminBase = Math.max(0, usedPool - billed.filter((l) => l.adminExcluded).reduce((a, l) => a + l.budget, 0));
      const year = usedPool * c.prs / 100 + (c.adminPct / 100) * (c.prs / 100) * adminBase;
      compare("cam", year, `${usd(usedPool)} pool × ${pct(c.prs)}${c.adminPct ? ` + ${c.adminPct}% admin on ${usd(adminBase)}` : ""}`);
    }
    // INSURANCE off the budget's Property (or Liability) bucket × the share.
    if (b.ins && b.ins.actual != null) {
      const prop = draftInsuranceBucket(sections, "Property"), liab = draftInsuranceBucket(sections, "Liability");
      if ((prop != null || liab != null) && ![prop, liab].some((v) => v != null && Math.abs(v - b.ins!.expense) <= 1)) {
        out.push({ kind: "line-budget", severity: "error",
          text: `Insurance: the estimate used a ${usd(b.ins.expense)} pool, but the budget's Insurance buckets are ${[prop != null ? `Property ${usd(prop)}` : "", liab != null ? `Liability ${usd(liab)}` : ""].filter(Boolean).join(" / ")}.` });
      }
      compare("ins", b.ins.expense * b.ins.prs / 100, `${usd(b.ins.expense)} × ${pct(b.ins.prs)}`);
    }
    // TAXES: the pool × the share, less any discount the lease takes.
    if (b.ret && !b.ret.flat && b.ret.prs > 0) {
      const year = b.ret.expense * b.ret.prs / 100 * (1 - (b.ret.discountPct || 0) / 100);
      // The estimate is the recon's own RET due × the pool change. Where THAT
      // due was not pool × share (a lease term the recon applied), the
      // estimate follows the recon — a thing to check, not an engine error.
      const rc = m.reconCalc;
      const fromRecon = rc && rc.retPool > 0 ? (m.recon.ret / (rc.occ || 1)) * (b.ret.expense / rc.retPool) : null;
      const x = w("ret");
      if (fromRecon != null && comparable("ret") && x && Math.abs(year / 12 - nx("ret")) > RECOMPUTE_TOLERANCE && Math.abs(fromRecon / 12 - nx("ret")) <= RECOMPUTE_TOLERANCE) {
        out.push({ kind: "recon-ret", severity: "review",
          text: `Real Estate Taxes: the ${ryText} recon billed ${usd(m.recon.ret)}, not its pool × share (${usd(rc.retPool)} × ${pct(b.ret.prs)} = ${usd(rc.retPool * b.ret.prs / 100)}); the estimate follows the recon. Check the ${ryText} recon.` });
      } else {
        compare("ret", year, `${usd(b.ret.expense)} × ${pct(b.ret.prs)}${b.ret.discountPct ? ` − ${b.ret.discountPct}% discount` : ""}`);
      }
    }
    // SQUARE FEET: the reconciliation's against the rent roll's.
    const sf = b.cam?.sf ?? b.ins?.sf ?? b.ret?.sf;
    // A small difference is common (owner: lease areas and the roll differ;
    // the workbooks the recons were keyed from note them) — a NOTICE naming
    // both, never a problem. A tenant re-based on its lease (leaseArea.ts)
    // reads the lease's area here, so it does not appear.
    if (sf && e.sqft && Math.abs(sf - e.sqft) > 1) out.push({ kind: "sqft", severity: "review",
      text: `Square feet: the ${ryText} reconciliation uses ${sf.toLocaleString("en-US")} SF, the rent roll ${e.sqft.toLocaleString("en-US")} SF — the estimate follows the reconciliation's.` });
  }

  if (m?.kind === "office" && m.check) {
    const k = m.check;
    const share = (m.proRataPct || 0) / 100;
    if (k.baseUnknown) {
      for (const p of ["cam", "ret"] as const) if (comparable(p) && Math.abs(nx(p)) > RECOMPUTE_TOLERANCE)
        out.push({ kind: "recompute", severity: "error", text: `${NAME[p]}: base year ${m.baseYear} is after the last reconciliation, so nothing should be estimated — but it is ${usd(nx(p))}/mo.` });
    } else {
      const lines = m.lines ?? [];
      if (lines.length) {
        // Recomputed from each line's budget and base — not the engine's "over".
        const isIns = (l: { label: string }) => !!m.insSeparate && /insurance/i.test(l.label);
        if (m.insSeparate) {
          const ins = lines.filter(isIns).reduce((a, l) => a + Math.max(0, l.budget - (m.noBaseStop ? 0 : l.base)), 0);
          compare("ins", ins * share, `${usd(ins)} over base × ${pct(m.proRataPct)}`);
        }
        const inc = m.insSeparate ? lines.filter((l) => !isIns(l)).reduce((a, l) => a + Math.max(0, l.budget - (m.noBaseStop ? 0 : l.base)), 0) : m.noBaseStop || k.aggregate
          ? Math.max(0, lines.reduce((a, l) => a + l.budget, 0) - (m.noBaseStop ? 0 : k.opexBaseTotal))
          : lines.reduce((a, l) => a + Math.max(0, l.budget - l.base), 0);
        compare("cam", inc * share, `${usd(inc)} over base × ${pct(m.proRataPct)}`);
      }
      if (k.ret) compare("ret", Math.max(0, k.ret.budget - k.ret.base) * share, `(${usd(k.ret.budget)} − ${usd(k.ret.base)} base) × ${pct(m.proRataPct)}`);
    }
  }

  // HELD at today's billing: the estimate must BE today's billing.
  if (m?.kind === "new" && m.assumption === "held" && e.now && !e.overridden) {
    for (const p of PARTS) {
      if (Math.abs(e.next[p] - e.now[p]) > RECOMPUTE_TOLERANCE) out.push({ kind: "recompute", severity: "error",
        text: `${NAME[p]}: held at today's billing of ${usd(e.now[p])}/mo, but the estimate is ${usd(e.next[p])}/mo.` });
    }
  }
  return out;
}

/** A tenant's FAILED CHECKS only — where the estimate does not follow the
 *  budget it was built from (a bug, never a budget question). */
export function tenantReview(e: EstimateRow, _ry: number | null, sections?: SectionLite[]): TenantReview {
  const all = recomputeTenant(e, sections, _ry);
  const items = all.filter((i) => i.severity === "error");
  const notes = all.filter((i) => i.kind === "sqft").map((i) => i.text);
  return { key: e.unitRef.toUpperCase(), unitRef: e.unitRef, tenant: e.tenant, items, fp: fingerprint(e, items), ...(notes.length ? { notes } : {}) };
}

/** What a sign-off is made against: the tenant's figures and the items. A
 *  change to either reopens it. */
export function fingerprint(e: Pick<EstimateRow, "next">, items: ReviewItem[]): string {
  const s = `${r0(e.next.cam)}|${r0(e.next.ins)}|${r0(e.next.ret)}|${items.map((i) => `${i.kind}:${i.text}`).join("§")}`;
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export type TiePart = {
  part: EstimatePart;
  /** The budget's recovery line(s) for the category, a year. */
  budget: number;
  /** Σ each tenant's monthly estimate × the months it is billed. */
  imported: number;
  /** Lease-ups and vacancies — budgeted, never imported. */
  leaseUps: number;
  /** Collected at reconciliation, booked in May, never billed monthly. */
  atRecon: number;
  /** Each estimate rounded to $5, × its months, against the exact figure. */
  rounding: number;
  /** Estimates held at today's billing above what the budget came to —
   *  billed, and credited back at reconciliation. */
  heldFlat?: number;
  /** What none of those explains. */
  unexplained: number;
  ties: boolean;
  /** Where the gap is (owner, 12/17/26: "i need to know"): each tenant whose
   *  share of the recovery line differs from what its estimate bills, and any
   *  part of the line no tenant's revenue row explains. */
  causes?: string[];
};
export type EstimateTie = { parts: TiePart[]; ties: boolean; fp: string };

/** CHECK 3 — the estimates against the budget's recovery lines. */
export function estimateTie(rows: EstimateRow[], revenue: RevenueLite[], sections: SectionLite[] | undefined, kind: "retail" | "office" | undefined): EstimateTie {
  const lineOf = (p: EstimatePart) => (p === "ins" ? "other" : p);
  const parts: TiePart[] = [];
  for (const p of PARTS) {
    // Office recovers insurance inside CAM — no line of its own to tie to.
    // Unless a tenant is billed it on its own (`insSeparate`).
    if (p === "ins" && kind !== "retail" && !revenue.some((r) => sum(r.ins) > 0.5)) continue;
    let budget = 0, lines = 0;
    for (const s of sections ?? []) {
      if (s.role !== "revenue" && s.role !== "reimbursement") continue;
      for (const l of s.lines) if (basisForLine(l.label, l.mask ?? "") === lineOf(p)) { budget += l.total; lines++; }
    }
    const shown = rows.filter((e) => !speculative(e));
    let imported = 0, rounding = 0, atRecon = 0, specs = 0, held = 0;
    for (const e of shown) {
      const x = e.why.find((q) => q.part === p);
      if (!x) continue;
      if (x.annual != null) { atRecon += x.year ?? x.annual; continue; }
      const months = x.months ?? 0;
      const base = x.held ?? e.next[p];
      imported += base * months;
      rounding += (x.year ?? 0) - base * months;
      if (x.held != null) held += (e.next[p] - x.held) * months;
    }
    for (const e of rows.filter(speculative)) specs += e.why.find((q) => q.part === p)?.year ?? 0;
    // Suites with no tenant (a lease-up of a vacancy) are not estimate rows.
    const named = new Set(rows.map((e) => e.unitRef.toUpperCase()));
    for (const r of revenue) if (!r.tenant && !r.recoveryOnly && !named.has(r.unitRef.toUpperCase())) specs += sum(r[p]);
    if (!lines && Math.abs(imported) < 1 && Math.abs(specs) < 1 && Math.abs(atRecon) < 1) continue;
    const unexplained = budget - imported - specs - atRecon - rounding;
    const causes: string[] = [];
    if (Math.abs(unexplained) > TIE_TOLERANCE) {
      // Tenant by tenant: what the line carries for the suite vs what its
      // estimate bills (monthly × months + collected at reconciliation).
      const byUnit = new Map<string, { tenant: string; total: number }>();
      for (const r of revenue) {
        const k = r.unitRef.toUpperCase(), v = byUnit.get(k);
        byUnit.set(k, { tenant: v?.tenant || r.tenant, total: (v?.total ?? 0) + sum(r[p]) });
      }
      let rowsTotal = 0;
      for (const v of byUnit.values()) rowsTotal += v.total;
      const diffs: { who: string; line: number; est: number }[] = [];
      for (const e of shown) {
        const x = e.why.find((q) => q.part === p);
        const est = !x ? 0 : x.annual != null ? (x.year ?? x.annual) : (x.year ?? (x.held ?? e.next[p]) * (x.months ?? 0));
        const line = byUnit.get(e.unitRef.toUpperCase())?.total ?? 0;
        byUnit.delete(e.unitRef.toUpperCase());
        if (Math.abs(line - est) > TIE_TOLERANCE) diffs.push({ who: `${e.tenant || e.unitRef} (${e.unitRef})`, line, est });
      }
      for (const e of rows.filter(speculative)) byUnit.delete(e.unitRef.toUpperCase());
      for (const [unit, v] of byUnit) if (v.tenant && Math.abs(v.total) > TIE_TOLERANCE) diffs.push({ who: `${v.tenant} (${unit}) — no estimate row`, line: v.total, est: 0 });
      diffs.sort((a, b) => Math.abs(b.line - b.est) - Math.abs(a.line - a.est));
      for (const d of diffs.slice(0, 5)) causes.push(`${d.who}: the budget carries ${usd(d.line)}, the estimate bills ${usd(d.est)} (${d.line > d.est ? "" : "−"}${usd(Math.abs(d.line - d.est))})`);
      const offLine = budget - rowsTotal;
      if (Math.abs(offLine) > TIE_TOLERANCE) causes.push(`${usd(offLine)} of the ${NAME[p]} recovery line comes from no tenant — typed on the line in the budget, not from the tenants' recoveries`);
    }
    parts.push({ part: p, budget: r0(budget), imported: r0(imported), leaseUps: r0(specs), atRecon: r0(atRecon), rounding: r0(rounding), ...(Math.abs(held) >= 1 ? { heldFlat: r0(held) } : {}),
      unexplained: r0(unexplained), ties: Math.abs(unexplained) <= TIE_TOLERANCE, ...(causes.length ? { causes } : {}) });
  }
  const fp = parts.map((x) => `${x.part}:${x.budget}:${x.imported}:${x.unexplained}`).join("|");
  return { parts, ties: parts.every((x) => x.ties), fp };
}

/** The tie-out in words, one line per category. */
export function tieText(t: TiePart): string {
  const bits = [`estimates ${usd(t.imported)}`];
  if (t.leaseUps) bits.push(`lease-ups ${usd(t.leaseUps)}`);
  if (t.atRecon) bits.push(`collected at reconciliation ${usd(t.atRecon)}`);
  if (t.rounding) bits.push(`rounding to $5 ${usd(t.rounding)}`);
  const head0 = `${NAME[t.part]}: budget ${usd(t.budget)} = ${bits.join(" + ")}`;
  const head = t.heldFlat ? `${head0}; plus ${usd(t.heldFlat)} held at today's estimates (credited at reconciliation)` : head0;
  return t.ties ? `${head}${Math.abs(t.unexplained) >= 1 ? ` (${usd(t.unexplained)} from splitting the line)` : ""} — ties.` : `${head} + ${usd(t.unexplained)} NOT EXPLAINED — doesn't tie.`;
}

/** CHECK 4 — THE ESTIMATE AGAINST THE BUDGET, LINE BY LINE AND CATEGORY BY
 *  CATEGORY (owner, 12/22/26: "its not good that problems are still turning up
 *  when weve audited and gone through all these so many times"). Check 1 re-runs
 *  the estimate's own math, so an estimate built on the WRONG INPUT passed it:
 *  office insurance on last year's premium instead of the budget's, parking lot
 *  sweeping on no tenant's bill, insurance folded into CAM for a tenant billed it
 *  separately. This one reads the budget's own lines. */
export function inputIssues(rows: EstimateRow[], sections: SectionLite[] | undefined, kind: "retail" | "office" | undefined): string[] {
  const out: string[] = [];
  const shown = rows.filter((e) => !speculative(e));
  if (kind === "office" && sections?.length) {
    const seen = new Map<string, { label: string; budget: number; grossedUp: boolean }>();
    for (const e of shown) if (e.method?.kind === "office") for (const l of e.method.lines ?? []) {
      if (!seen.has(l.account)) seen.set(l.account, { label: l.label, budget: l.budget, grossedUp: !!l.grossedUp });
    }
    const schedule = [...seen.keys()];
    // The budget's dollars behind each estimate line, added up from its own lines
    // — so a line that takes only PART of its accounts is caught, not just one
    // that takes none.
    const lineOf = new Map(schedule.flatMap((a) => scheduleAccounts(a, schedule).map((x) => [x, a] as const)));
    const added = new Map<string, { total: number; from: string[]; split: boolean }>();
    if (schedule.length) for (const s of sections) {
      if (s.role !== "reimbursable-expense") continue;
      for (const l of s.lines) {
        // Electric is billed back on its own line, and RET has its own estimate.
        if (Math.abs(l.total) < 100 || /electric|real\s*estate\s*tax/i.test(l.label)) continue;
        const subs = (l.subLines ?? []).filter((x) => ACCT.test(x.account));
        const own = (l.glAccounts ?? []).filter((a) => ACCT.test(a));
        const accts = subs.length ? subs.map((x) => x.account) : own.length ? own : String(l.mask ?? "").split(",").map((x) => x.trim()).filter((a) => ACCT.test(a));
        if (!accts.length) continue;
        const hits = [...new Set(accts.map((a) => lineOf.get(a)).filter((a): a is string => !!a))];
        if (!hits.length) { out.push(`${l.label}: ${usd(l.total)} in the budget is on no tenant's estimate.`); continue; }
        for (const h of hits) {
          const at = added.get(h) ?? { total: 0, from: [], split: false };
          // One line over two estimate lines, with no accounts to split it by, is
          // not compared — never guessed.
          at.total += subs.length ? subs.filter((x) => lineOf.get(x.account) === h).reduce((n, x) => n + x.total, 0) : l.total;
          at.split = at.split || (hits.length > 1 && !subs.length);
          at.from.push(l.label);
          added.set(h, at);
        }
      }
    }
    for (const [acct, at] of added) {
      const e = seen.get(acct)!;
      // Grossed up to 95%, or snow carried at a share of its budget: a different
      // figure on purpose.
      if (at.split || e.grossedUp || /snow|condo/i.test(e.label)) continue;
      if (Math.abs(e.budget - at.total) > Math.max(100, 0.02 * Math.abs(at.total))) out.push(`${at.from.join(" + ")}: the estimates use ${usd(e.budget)}, not the budget's ${usd(at.total)}.`);
    }
  }
  // A charge billed today that the estimate drops while the tenant still pays.
  for (const e of shown) {
    if (!e.now || !(e.next.total > 0)) continue;
    for (const p of PARTS) {
      const w = e.why.find((x) => x.part === p);
      if (e.now[p] >= 1 && e.next[p] < 1 && !w?.overridden && w?.annual == null) out.push(`${e.tenant || e.unitRef}: ${NAME[p]} is billed ${usd(e.now[p])}/mo today and $0 in the estimate.`);
    }
  }
  return out;
}

/** The whole review for a property: any tenant whose check failed, the
 *  estimates against the budget's own lines (`inputs`), the tie-out, and `fp`
 *  — every estimate shown, so a sign-off covers them all. */
export type EstimateReview = {
  tenants: TenantReview[]; tie: EstimateTie; fp?: string; inputs?: string[];
  /** Unit refs of the tenants NOT IN YET (`starts`) — on the roll, budgeted
   *  only from later in the year, so off the estimates. */
  notIn?: string[];
  /** Their names, in the same order: a unit alone cannot say who left it. */
  notInNames?: string[];
};
export type NotIn = Pick<EstimateReview, "notIn" | "notInNames">;

/** The tenants not in yet. A vacant suite's assumed lease-up is not one: no one
 *  was ever signed off there, so a signed figure on its unit is a tenant who
 *  LEFT, and must say so. */
export function notInOf(rows: EstimateRow[]): NotIn {
  const xs = rows.filter((e) => e.starts != null && !vacantSuite(e));
  return xs.length ? { notIn: xs.map((e) => e.unitRef), notInNames: xs.map((e) => e.tenant) } : {};
}
/** Is this signed or locked tenant one of them? By unit AND name — a tenant
 *  replaced by one not in yet has left. A figure kept with no name (the
 *  12/22/26 sign-offs) goes by its unit. */
export function isNotIn(n: NotIn | null | undefined, t: { unitRef: string; tenant?: string }): boolean {
  const i = (n?.notIn ?? []).findIndex((u) => u.toUpperCase() === t.unitRef.toUpperCase());
  if (i < 0) return false;
  const name = n!.notInNames?.[i];
  return !t.tenant || !name || t.tenant === name || sameTenant(t.tenant, name);
}

export function estimateReview(rows: EstimateRow[], revenue: RevenueLite[], sections: SectionLite[] | undefined, ry: number | null, kind: "retail" | "office" | undefined): EstimateReview {
  const shown = rows.filter((e) => !speculative(e));
  const tenants = shown.map((e) => tenantReview(e, ry, sections)).filter((t) => t.items.length || t.notes?.length);
  const tie = estimateTie(rows, revenue, sections, kind);
  const fp = hash([...shown].sort((x, y) => x.unitRef.localeCompare(y.unitRef))
    .map((e) => `${e.unitRef}:${r0(e.next.cam)}:${r0(e.next.ins)}:${r0(e.next.ret)}`).join("|") + "#" + tie.fp);
  const inputs = inputIssues(rows, sections, kind);
  return { tenants, tie, fp, ...(inputs.length ? { inputs } : {}), ...notInOf(rows) };
}

/** What is actually wrong, one specific line each — empty on a normal
 *  property. */
export function propertyIssues(review: EstimateReview): string[] {
  const out: string[] = [];
  for (const t of review.tenants) for (const i of t.items) out.push(`${t.tenant || t.unitRef}: ${i.text}`);
  out.push(...(review.inputs ?? []));
  return out;
}

/** Where the estimates and the recovery lines differ — a NOTICE, never a
 *  problem (owner, 12/17/26: "indicate thats the cause of the variance as a
 *  notice but its not a problem"). */
export function propertyNotes(review: EstimateReview): string[] {
  const out: string[] = [];
  for (const t of review.tenants) for (const n of t.notes ?? []) out.push(`${t.tenant || t.unitRef}: ${n}`);
  for (const p of review.tie.parts) if (!p.ties) {
    const why = p.causes?.length ? ` ${p.causes.join(" · ")}.` : "";
    out.push(`${NAME[p.part]} estimates are ${usd(Math.abs(p.unexplained))} a year ${p.unexplained > 0 ? "short of" : "over"} the ${NAME[p.part]} recovery line.${why}`);
  }
  return out;
}

export type Signoff = { fp: string; by: string; at: string; note?: string; figures?: SignedFigure[] };
export type Signoffs = Record<string, Signoff>;
/** The key the property's one sign-off is kept under. */
export const PROPERTY_KEY = "__property__";

export type Gate = {
  /** The sign-off that stands on these figures, if any. */
  signoff: Signoff | null;
  /** Signed off, but a tenant's estimate has moved since. */
  stale: Signoff | null;
  /** Whose, from what to what (`signedFigures.ts`). */
  moved: MovedTenant[];
  issues: string[];
  /** The tie-out's differences, with their cause — said, not a problem. */
  notes: string[];
  blocked: boolean;
};
/** `figures` are the estimates shown now: a sign-off stands until one of them
 *  has really moved from what was signed, never because the budget's total did,
 *  nor because a tenant not in yet came off the estimates (`notIn`).
 *  A known problem holds the import whatever was signed. */
export function gateOf(review: EstimateReview, signoffs: Signoffs | null | undefined, figures?: SignedFigure[]): Gate {
  const s = (signoffs ?? {})[PROPERTY_KEY] ?? null;
  const same = !!s && !!review.fp && s.fp === review.fp;
  const signed = s && !same && figures ? signedFiguresOf(s)?.filter((f) => !isNotIn(review, f)) ?? null : null;
  const moved = signed ? movedSince(signed, figures!) : [];
  const ok = same || (!!signed && moved.length === 0);
  const issues = propertyIssues(review);
  return { signoff: ok ? s : null, stale: s && !ok ? s : null, moved, issues, notes: propertyNotes(review), blocked: !ok || issues.length > 0 };
}

/** Why the import is held, in one line. */
export function gateText(g: Gate): string {
  if (!g.blocked) return "";
  if (g.issues.length) return `${g.issues.length} problem${g.issues.length === 1 ? "" : "s"} to look at`;
  if (!g.stale) return "not signed off yet";
  const n = g.moved.length;
  return n ? `${n} estimate${n === 1 ? "" : "s"} changed since the sign-off` : "the budget changed since it was signed off";
}

function hash(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}
