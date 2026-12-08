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
//  2. THE EXCEPTIONS (`tenantReview`) — what a person must look at before the
//     import: a tenant not on the recon, an estimate
//     set by hand, a tenant going to $0, a line estimated from the recon year
//     because no budget line matched, a share the lease stipulates, a cap.
//     Each is SIGNED OFF (`estimateSignoffStore.ts`) against a fingerprint of
//     the figures it was signed on, so a later budget change reopens it.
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
import { reconStanding, speculative } from "./estimateWhy";

export type ReviewSeverity = "error" | "review";
export type ReviewItem = { kind: string; severity: ReviewSeverity; text: string };
/** The short name of each kind, for the row's label ("To review: Set by
 *  hand · Lease share") — the item's own text says the detail. */
export const REVIEW_LABEL: Record<string, string> = {
  recompute: "Doesn't recompute", "line-budget": "Budget mismatch", sqft: "SF mismatch",
  "recon-ret": "Recon RET", "not-on-recon": "Not on recon", "new-tenant": "New tenant",
  "set-by-hand": "Set by hand", "to-zero": "Going to $0", "ratio-line": "No budget line",
  stipulated: "Lease share", capped: "CAM cap",
};

/** The row's label: the kinds, named, once each. The recon standing (new /
 *  not on recon) already prints on its own line above it, so it is left out
 *  here unless it is the only thing. */
export function reviewLabel(items: ReviewItem[]): string {
  const kinds = [...new Set(items.map((i) => i.kind))];
  const own = kinds.filter((k) => k !== "not-on-recon" && k !== "new-tenant");
  const names = (own.length ? own : kinds).map((k) => REVIEW_LABEL[k] ?? k);
  return names.join(" · ");
}

export type TenantReview = { key: string; unitRef: string; tenant: string; fp: string; items: ReviewItem[] };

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
  // Only a category the engine estimated is compared: not one set by hand,
  // not one collected at reconciliation only.
  const comparable = (p: EstimatePart) => { const x = w(p); return !!x && !x.overridden && x.annual == null && (x.months ?? 0) > 0; };
  const compare = (p: EstimatePart, expectYear: number, how: string) => {
    if (!comparable(p)) return;
    const expect = expectYear / 12;
    const got = e.next[p];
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
      if (fromRecon != null && comparable("ret") && x && Math.abs(year / 12 - e.next.ret) > RECOMPUTE_TOLERANCE && Math.abs(fromRecon / 12 - e.next.ret) <= RECOMPUTE_TOLERANCE) {
        out.push({ kind: "recon-ret", severity: "review",
          text: `Real Estate Taxes: the ${ryText} recon billed ${usd(m.recon.ret)}, not its pool × share (${usd(rc.retPool)} × ${pct(b.ret.prs)} = ${usd(rc.retPool * b.ret.prs / 100)}); the estimate follows the recon. Check the ${ryText} recon.` });
      } else {
        compare("ret", year, `${usd(b.ret.expense)} × ${pct(b.ret.prs)}${b.ret.discountPct ? ` − ${b.ret.discountPct}% discount` : ""}`);
      }
    }
    // SQUARE FEET: the reconciliation's against the rent roll's.
    const sf = b.cam?.sf ?? b.ins?.sf ?? b.ret?.sf;
    if (sf && e.sqft && Math.abs(sf - e.sqft) > 1) out.push({ kind: "sqft", severity: "error",
      text: `Square feet: the reconciliation uses ${sf.toLocaleString("en-US")} SF, the rent roll ${e.sqft.toLocaleString("en-US")} SF.` });
  }

  if (m?.kind === "office" && m.check) {
    const k = m.check;
    const share = (m.proRataPct || 0) / 100;
    if (k.baseUnknown) {
      for (const p of ["cam", "ret"] as const) if (comparable(p) && Math.abs(e.next[p]) > RECOMPUTE_TOLERANCE)
        out.push({ kind: "recompute", severity: "error", text: `${NAME[p]}: base year ${m.baseYear} is after the last reconciliation, so nothing should be estimated — but it is ${usd(e.next[p])}/mo.` });
    } else {
      const lines = m.lines ?? [];
      if (lines.length) {
        // Recomputed from each line's budget and base — not the engine's "over".
        const inc = m.noBaseStop || k.aggregate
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

/** CHECK 2's list — everything about one tenant a person must look at. */
export function tenantReview(e: EstimateRow, ry: number | null, sections?: SectionLite[]): TenantReview {
  const items: ReviewItem[] = [...recomputeTenant(e, sections, ry)];
  const m = e.method;
  // A big jump (15% & $100+) is NOT a review item (owner, 12/2026: "thats
  // like going to happen" — snow alone moves most centres). The ▲ filter on
  // the card still finds them; the review is for exceptions to check.
  const st = e.overridden ? null : reconStanding(e, ry);
  if (st) items.push({ kind: st.kind === "missing" ? "not-on-recon" : "new-tenant", severity: "review", text: st.staff });
  if (e.overridden) items.push({ kind: "set-by-hand", severity: "review",
    text: `Set by hand${e.overrideNote ? `: ${e.overrideNote}` : " (no reason given)"} — calculated ${usd(e.why.reduce((a, x) => a + (x.computed ?? x.next), 0))}/mo, set at ${usd(e.next.total)}/mo.` });
  if ((e.now?.total ?? 0) >= 0.5 && e.next.total < 0.5) items.push({ kind: "to-zero", severity: "review",
    text: `Billed ${usd(e.now!.total)}/mo today, $0 in ${ry != null ? ry + 2 : "the budget year"}: ${e.reason}` });
  if (m?.kind === "retail" && m.basis) {
    const ratio = (m.basis.cam?.lines ?? []).filter((l) => l.billed && l.from === "ratio");
    for (const l of ratio) items.push({ kind: "ratio-line", severity: "review",
      text: `${l.label}: no ${ry != null ? ry + 2 : "budget-year"} budget line matched it, so it is the ${ry ?? "recon"} actual (${usd(l.actual)}) × the pool change = ${usd(l.budget)}.` });
    for (const p of PARTS) {
      const b = m.basis[p];
      if (!b || b.flat || !(b.gla > 0) || !(b.sf > 0)) continue;
      const bySf = (b.sf / b.gla) * 100;
      if (Math.abs(bySf - b.prs) >= 0.01) items.push({ kind: "stipulated", severity: "review",
        text: `${NAME[p]} share ${pct(b.prs)} is set by the lease; by square feet it would be ${pct(bySf)} (${b.sf.toLocaleString("en-US")} ÷ ${b.gla.toLocaleString("en-US")} SF).` });
    }
    if (m.basis.cam?.capped) items.push({ kind: "capped", severity: "review",
      text: `CAM cap applied${m.capPct != null ? ` (${m.capPct}% a year)` : ""} — the pool is held at ${usd(m.basis.cam.expense)}.` });
    if (m.basis.ins && m.basis.ins.actual == null && (m.basis.ins.year ?? 0) > 0) items.push({ kind: "ratio-line", severity: "review",
      text: `Insurance: no Property / Liability bucket on the budget, so it is the ${ry ?? "recon"} amount × the pool change.` });
  }
  return { key: e.unitRef.toUpperCase(), unitRef: e.unitRef, tenant: e.tenant, items, fp: fingerprint(e, items) };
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
  /** What none of those explains. */
  unexplained: number;
  ties: boolean;
};
export type EstimateTie = { parts: TiePart[]; ties: boolean; fp: string };

/** CHECK 3 — the estimates against the budget's recovery lines. */
export function estimateTie(rows: EstimateRow[], revenue: RevenueLite[], sections: SectionLite[] | undefined, kind: "retail" | "office" | undefined): EstimateTie {
  const lineOf = (p: EstimatePart) => (p === "ins" ? "other" : p);
  const parts: TiePart[] = [];
  for (const p of PARTS) {
    // Office recovers insurance inside CAM — no line of its own to tie to.
    if (p === "ins" && kind !== "retail") continue;
    let budget = 0, lines = 0;
    for (const s of sections ?? []) {
      if (s.role !== "revenue" && s.role !== "reimbursement") continue;
      for (const l of s.lines) if (basisForLine(l.label, l.mask ?? "") === lineOf(p)) { budget += l.total; lines++; }
    }
    const shown = rows.filter((e) => !speculative(e));
    let imported = 0, rounding = 0, atRecon = 0, specs = 0;
    for (const e of shown) {
      const x = e.why.find((q) => q.part === p);
      if (!x) continue;
      if (x.annual != null) { atRecon += x.year ?? x.annual; continue; }
      const months = x.months ?? 0;
      imported += e.next[p] * months;
      rounding += (x.year ?? 0) - e.next[p] * months;
    }
    for (const e of rows.filter(speculative)) specs += e.why.find((q) => q.part === p)?.year ?? 0;
    // Suites with no tenant (a lease-up of a vacancy) are not estimate rows.
    const named = new Set(rows.map((e) => e.unitRef.toUpperCase()));
    for (const r of revenue) if (!r.tenant && !r.recoveryOnly && !named.has(r.unitRef.toUpperCase())) specs += sum(r[p]);
    if (!lines && Math.abs(imported) < 1 && Math.abs(specs) < 1 && Math.abs(atRecon) < 1) continue;
    const unexplained = budget - imported - specs - atRecon - rounding;
    parts.push({ part: p, budget: r0(budget), imported: r0(imported), leaseUps: r0(specs), atRecon: r0(atRecon), rounding: r0(rounding),
      unexplained: r0(unexplained), ties: Math.abs(unexplained) <= TIE_TOLERANCE });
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
  const head = `${NAME[t.part]}: budget ${usd(t.budget)} = ${bits.join(" + ")}`;
  return t.ties ? `${head}${Math.abs(t.unexplained) >= 1 ? ` (${usd(t.unexplained)} from splitting the line)` : ""} — ties.` : `${head} + ${usd(t.unexplained)} NOT EXPLAINED — doesn't tie.`;
}

/** The whole review for a property. */
export type EstimateReview = { tenants: TenantReview[]; tie: EstimateTie };
export function estimateReview(rows: EstimateRow[], revenue: RevenueLite[], sections: SectionLite[] | undefined, ry: number | null, kind: "retail" | "office" | undefined): EstimateReview {
  const tenants = rows.filter((e) => !speculative(e)).map((e) => tenantReview(e, ry, sections)).filter((t) => t.items.length);
  return { tenants, tie: estimateTie(rows, revenue, sections, kind) };
}

export type Signoff = { fp: string; by: string; at: string; note?: string };
export type Signoffs = Record<string, Signoff>;
/** The key the tie-out is signed under (accepting a gap, with a reason). */
export const TIE_KEY = "__tie__";

export type Gate = {
  /** Tenants with something not yet signed off (or signed on other figures). */
  open: TenantReview[];
  /** Tenants signed off on the current figures. */
  signed: TenantReview[];
  /** The tie-out fails and no one has accepted the gap on these figures. */
  tieOpen: boolean;
  blocked: boolean;
  errors: number;
};
export function gateOf(review: EstimateReview, signoffs: Signoffs | null | undefined): Gate {
  const s = signoffs ?? {};
  const isSigned = (key: string, fp: string) => s[key]?.fp === fp;
  const open = review.tenants.filter((t) => !isSigned(t.key, t.fp));
  const signed = review.tenants.filter((t) => isSigned(t.key, t.fp));
  const tieOpen = !review.tie.ties && !isSigned(TIE_KEY, review.tie.fp);
  return { open, signed, tieOpen, blocked: open.length > 0 || tieOpen, errors: open.reduce((a, t) => a + t.items.filter((i) => i.severity === "error").length, 0) };
}

/** Why the import is blocked, in one line. */
export function gateText(g: Gate): string {
  const bits: string[] = [];
  if (g.open.length) bits.push(`${g.open.length} tenant${g.open.length === 1 ? "" : "s"} to sign off${g.errors ? ` (${g.errors} failed check${g.errors === 1 ? "" : "s"})` : ""}`);
  if (g.tieOpen) bits.push("estimates don't tie to the budget's recovery lines");
  return bits.join(" · ");
}
