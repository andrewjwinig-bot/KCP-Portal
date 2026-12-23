// WHY A TENANT'S ESTIMATE MOVED, IN WORDS A TENANT CAN BE TOLD (owner, 12/2026:
// "make it as simple and easy to understand and relay to a tenant who is going
// to want to know why their estimates are going up … if there are notes in the
// expense lines driving the change make that clear in the note too"). Up to
// two expenses moving the bill, each with the budget line's own NOTE where one
// was left ("Parking Lot Maintenance is up 180% — new parking lot expansion"),
// else the engine's one-line reason. Pure.

import { lineSnowShare, snowShareText } from "./snowAverage";
import { breakdownRows, expenseDrivers, thisYearCost, thisYearGap, type ThisYearCost } from "./estimateBreakdown";
import { capexByLabelAny } from "@/lib/cam/retail/capex";
import type { EstimateRow } from "./estimatesByTenant";
import type { EstimatePart } from "./estimateOverrides";
import { methodBasis } from "@/lib/financials/budgets/methodBasis";
import { officeWhy, officeTenantWhy, officeNotedLines } from "./officeWhy";

type NoteSub = { account: string; label?: string; total?: number; months?: number[]; items?: NoteSub[] };
type NoteLine = { label: string; glAccounts?: string[]; mask?: string; subLines?: NoteSub[]; reassessment?: string };
type NoteSection = { name: string; lines: NoteLine[] };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const usd0 = (n: number) => `$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const trim = (t: string) => t.replace(/[.\s]+$/, "");
/** What a line's own rows say (owner, 12/2026: "it would just be nice to see
 *  specifically why not just the line item" — the "new parking lot expansion"
 *  note sat on Parking Lot Maintenance's Big Projects row, and the why never
 *  read it): a note left on a bucket, item or account row, with its size —
 *  never the bucket's name or its months, and nothing when no one wrote one. */
function rowsDetail(key: string, l: NoteLine, notes: Record<string, { text: string }>): string | null {
  const parts: string[] = [];
  const visit = (r: NoteSub, path: string) => {
    const t = notes[`${key}#${path}`]?.text?.trim();
    // Tight (owner, 12/2026): "$25,000 for new parking lot expansion" — the
    // row's size and its note; the bucket and month add nothing to it.
    if (t) parts.push(r.total && Math.abs(r.total) >= 0.5 ? `${usd0(r.total)} for ${trim(t)}` : trim(t));
    for (const it of r.items ?? []) visit(it, `${r.account}/${it.account.split("/").pop()}`);
  };
  for (const r of l.subLines ?? []) visit(r, r.account);
  // Only what someone WROTE (owner, 12/2026: "not show comments like that" —
  // an automatic "includes $6,000 Big Projects in Apr, Sep" read as a
  // comment nobody left).
  return parts.length ? parts.join("; ") : null;
}

/** The budget line notes, findable by a recon line's GL account or name. A
 *  line's own note leads; its rows' notes (or a large one-off) follow. */
export function budgetNoteIndex(sections: NoteSection[] | undefined, notes: Record<string, { text: string }> | undefined) {
  const byAcct = new Map<string, string>(), byLabel = new Map<string, string>();
  if (!sections) return { find: () => null as string | null };
  const ns = notes ?? {};
  for (const s of sections) for (const l of s.lines) {
    const key = `${s.name}::${l.label}`;
    const ownNote = ns[key]?.text?.trim();
    const own = [ownNote ? trim(ownNote) : null, l.reassessment ?? null, rowsDetail(key, l, ns)].filter(Boolean).join("; ") || null;
    for (const sub of l.subLines ?? []) {
      const t = ns[`${key}#${sub.account}`]?.text ?? own;
      if (t && /^\d{4}-\d{4}$/.test(sub.account)) byAcct.set(sub.account, t);
    }
    if (!own) continue;
    for (const a of l.glAccounts ?? []) if (!byAcct.has(a)) byAcct.set(a, own);
    if (/^\d{4}-\d{4}$/.test(l.mask ?? "")) byAcct.set(l.mask!, own);
    byLabel.set(norm(l.label), own);
  }
  return {
    find(label: string, glAccount?: string): string | null {
      const t = (glAccount && byAcct.get(glAccount)) || byLabel.get(norm(label)) || null;
      // A note typed as a list, one item to a line, reads as one sentence.
      return t ? t.trim().replace(/\s*\n+\s*/g, ", ").replace(/ {2,}/g, " ") : null;
    },
  };
}

/** A tenant whose CURRENT estimate was set in error, keyed unit ref → the
 *  year of that estimate and the parts that were wrong. Said first, so the
 *  jump from it is read as a correction, not an increase (owner, 12/2026).
 *  Wawa at Brookwood: the 2026 estimate workbook's CAM EST BILLING row pointed
 *  at Wawa's 2025 recon BALANCE DUE instead of its full-year share, so 2026
 *  billed $64 RET and $116 INS a month. The sentence is built from the row's
 *  own figures (`errorNoteText`) — today, the recon year's actual and the new
 *  estimate, part by part — so it can never disagree with the table beside it
 *  (owner: "make the comments more specific and detailed … thats like 600%"). */
export const ESTIMATE_ERROR_NOTES: Record<string, { year: number; parts: EstimatePart[]; cause: string }> = {
  "2300-1883": {
    year: 2026,
    parts: ["ret", "ins"],
    cause: "were set in error at the balance due on the 2025 reconciliation, not your full share of the year's costs",
  },
};

const PART_NAME: Record<EstimatePart, string> = { cam: "common area maintenance", ins: "insurance", ret: "real estate taxes" };

/** The correction note, in the tenant's own figures. */
export function errorNoteText(e: EstimateRow, ry: number, err: { year: number; parts: EstimatePart[]; cause: string }): string {
  const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
  const rows = err.parts.map((p) => ({ p, w: e.why.find((x) => x.part === p) })).filter((r) => r.w);
  if (!rows.length) return "";
  const list = (f: (w: NonNullable<(typeof rows)[number]["w"]>) => string) => {
    const bits = rows.map((r) => `${f(r.w!)} for ${PART_NAME[r.p]}`);
    return bits.length > 1 ? `${bits.slice(0, -1).join(", ")} and ${bits[bits.length - 1]}` : bits[0];
  };
  const out = [
    `Your ${err.year} monthly estimates of ${list((w) => usd(w.now))} ${err.cause}.`,
  ];
  if (rows.every((r) => r.w!.recon != null)) {
    out.push(`Your actual ${ry} share, per the ${ry} reconciliation, came to ${list((w) => `${usd(w.recon!)} a month`)}.`);
  }
  out.push(`The ${err.year + 1} estimates of ${list((w) => `${usd(w.next)} a month`)} are your full share of the ${err.year + 1} budget.`);
  out.push(`Because ${err.year} was billed at the lower amounts, the ${err.year} reconciliation will bill the difference between what was billed and your actual ${err.year} share.`);
  return out.join(" ");
}

/** " (CAM 17.34% · RET 17.34% · 10% admin)" — the shares a lease estimate used. */
function leaseShares(m: { camPrs?: number; insPrs?: number; retPrs?: number; adminFeePct?: number }): string {
  const p = (n?: number) => (n != null && n > 0 ? `${Number(n.toFixed(2))}%` : null);
  const parts = [p(m.camPrs) && `CAM ${p(m.camPrs)}`, p(m.insPrs) && `INS ${p(m.insPrs)}`, p(m.retPrs) && `RET ${p(m.retPrs)}`,
    m.adminFeePct ? `${m.adminFeePct}% admin` : null].filter(Boolean);
  return parts.length ? ` (${parts.join(" · ")})` : "";
}

/** A tenant on no reconciliation (owner, 12/2026: "can you just say new
 *  tenant … like simple … for all the new tenants … just say new"). Whether
 *  its lease began after the recon year or before it, it reads "New", and the
 *  why says only how its estimate is made. `staff` is for the card and the
 *  window; `tenant` is the neutral line the tenant's PDF may carry. */
export function reconStanding(e: EstimateRow, ry: number | null): { kind: "new"; label: string; staff: string; tenant: string } | null {
  const m = e.method;
  // A new office lease priced from its lease terms (Salem, CIMPLIFI).
  if (ry != null && m?.kind === "office" && m.newLease && !e.recon) {
    return { kind: "new", label: "New",
      staff: `New tenant — ${m.proRataPct}% over its ${m.baseYear} base per lease`,
      tenant: `Your ${ry + 2} estimate is your ${m.proRataPct}% share of the increase over your ${m.baseYear} base year, per your lease.` };
  }
  if (ry == null || m?.kind !== "new" || e.recon) return null;
  const how = m.assumption === "gross" ? "gross lease, no recoveries"
    : m.assumption === "base-year" ? `${ry + 2} is its base year, nothing recovered until ${ry + 3}`
    : m.assumption === "held" ? "held at what it is billed today"
    : m.assumption === "lease" ? (leaseShares(m) ? `${leaseShares(m).trim().replace(/^\(|\)$/g, "")} per lease` : `lease share of the ${ry + 2} budget`)
    : `pro-rata share by SF of the ${ry + 2} budget`;
  // What the tenant's PDF may say — matched to how it is ACTUALLY estimated.
  const tenantHow = m.assumption === "gross" ? "As a gross lease, you carry no CAM, insurance or tax estimate"
    : m.assumption === "base-year" ? `${ry + 2} is your base year, so no increase over it is estimated`
    : m.assumption === "held" ? `Your ${ry + 2} estimate stays at what you are billed today`
    : m.assumption === "lease" ? `Your ${ry + 2} estimate is your lease share of the ${ry + 2} budget`
    : `Your ${ry + 2} estimate is your pro-rata share of the ${ry + 2} budget`;
  // Short form (owner: "New tenant — CAM 17.34% · RET 17.34% · 10% admin per lease").
  return { kind: "new", label: "New", staff: `New tenant — ${how}`, tenant: `${tenantHow}.` };
}

/** When most of the move from today's bill is the gap between today's
 *  estimate and what the recon year ACTUALLY cost, say so first (owner,
 *  12/2026: Dunkin read "+$318 a month" beside "Real Estate Taxes (+$58/mo)",
 *  which explains a fifth of it — "it feels off sync"). Only when that gap is
 *  $25+ a month, moves the same way as the change, and is at least half of
 *  it; the expense lines then say the rest. The tenant's PDF gets it without
 *  figures. */
export function catchUpNote(e: EstimateRow, ry: number | null, opts?: { tenant?: boolean }): string | null {
  const c = catchUpOf(e, ry);
  if (c == null || ry == null) return null;
  const usd = (n: number) => `$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
  const dir = c.gap > 0 ? "below" : "above";
  // The new estimate is the tenant's share of the BUDGET YEAR's lines (owner:
  // "wouldnt the 2027 estimate be built in 2027 budgets???" — yes). The recon
  // year's actual is only the yardstick: today's estimate was set too low (or
  // high) against what that year really cost.
  if (opts?.tenant) {
    // The tenant hears it only when it is most of the change, without figures.
    if (Math.abs(c.gap) < 25 || Math.sign(c.gap) !== Math.sign(e.change) || Math.abs(c.gap) < Math.abs(e.change) / 2) return null;
    return `Your ${ry + 1} estimate was ${dir} your actual ${ry} costs, so most of the change in ${ry + 2} brings the estimate in line with actual costs.`;
  }
  // Staff: ONE signed component of the change, so the bullets add up to it
  // (owner, 12/2026: "be clear and specific"). A line the ${ry + 1} estimate
  // left out entirely (snow) is stated whole on its own bullet, so its share
  // of the gap is taken out here — it used to be counted in both.
  if (Math.abs(c.gap) < 5) return null;
  const sign = c.gap > 0 ? "+" : "−";
  return `**Catch-up** (${sign}${usd(c.gap)}/mo) — ${c.exNew ? `apart from ${c.exNew}, ` : ""}the ${ry + 1} estimate is ${usd(c.gap)} a month ${dir} what ${ry} actually cost; it was set too ${c.gap > 0 ? "low" : "high"}.`;
}

/** Today's estimate against the recon year's actual, less the part of that gap
 *  belonging to a line today's estimate left out entirely (its bullet states
 *  it whole). Null with no recon or nothing billed today. */
function catchUpOf(e: EstimateRow, ry: number | null): { gap: number; exNew: string | null } | null {
  if (ry == null || e.overridden || !e.recon || !e.now || e.now.total < 0.5) return null;
  const whole = expenseDrivers(e.method, e.why).filter((d) => d.notInToday && d.catchUp);
  const gap = e.recon.total - e.now.total - whole.reduce((a, d) => a + (d.catchUp ?? 0), 0);
  return { gap, exNew: whole.length ? whole.map((d) => d.label.replace(/^Snow Removal\b/i, "Snow").toLowerCase()).join(" and ") : null };
}

/** A why sentence marks each expense name as **Name** so the page can draw
 *  it bold; this strips the marks for plain text. */
export function whyPlain(s: string): string {
  return s.replace(/\*\*([^*]+)\*\*/g, "$1");
}

/** The explanation, as short sentences. */
export function plainWhy(e: EstimateRow, ry: number | null, notes?: ReturnType<typeof budgetNoteIndex>, opts?: { tenant?: boolean }): string[] {
  const err = ESTIMATE_ERROR_NOTES[e.unitRef];
  const note = err && ry != null && err.year === ry + 1 ? errorNoteText(e, ry, err) : "";
  // A tenant on no reconciliation leads with WHY there is no actual — new
  // since, or missing from it. The staff sentence carries the check; the
  // tenant's PDF only ever says the neutral "new" line.
  const standing = e.overridden ? null : reconStanding(e, ry);
  const stand = standing ? (opts?.tenant ? standing.tenant : standing.staff) : undefined;
  // A charge held flat at today's billing says so first (owner, 12/17/26).
  const heldParts = e.overridden ? [] : e.why.filter((w) => w.held != null);
  const short: Record<EstimatePart, string> = { cam: "CAM", ins: "INS", ret: "RET" };
  // CAM and a separately billed insurance are held TOGETHER, so they read as one
  // figure — "INS held at $350; budget $675" alone looks under-billed.
  const together = e.method?.kind === "office" && !!e.method.insSeparate ? heldParts.filter((w) => w.part !== "ret") : [];
  const heldGroups = [...(together.length ? [together] : []), ...heldParts.filter((w) => !together.includes(w)).map((w) => [w])];
  const total = (g: typeof heldParts, f: (w: (typeof heldParts)[number]) => number) => Math.round(g.reduce((n, w) => n + f(w), 0)).toLocaleString("en-US");
  const held = !heldParts.length ? null : opts?.tenant
    ? `Your ${heldParts.map((w) => PART_NAME[w.part]).join(" and ")} estimate${heldParts.length > 1 ? "s stay" : " stays"} at the current monthly amount.`
    // "Held at '26 CAM ($120/mo; budget $110/mo)" (owner, 12/17/26).
    : `Held at ${ry != null ? `'${String(ry + 1).slice(-2)}` : "today's"} ${heldGroups.map((g) => `${g.map((w) => short[w.part]).join(" + ")} ($${total(g, (w) => w.next)}/mo; budget $${total(g, (w) => w.held!)}/mo)`).join(", ")}`;
  const lead = [...(note ? [note] : []), ...(held ? [held] : []), ...(stand ? [stand] : [])];
  const body = whyOf(e, ry, notes);
  // The one-line reason for such a tenant only repeats the standing sentence.
  // A charge held flat needs no list of what rose under it — the net came out
  // lower, so the increases explain nothing that is billed (owner, 12/17/26).
  // Only that part's expense lines go; the base-year reset and any other part
  // that does rise stay.
  const heldSet = new Set(heldParts.map((w) => w.part));
  const partOfLine = (w: string): EstimatePart | null => {
    const t = whyPlain(w);
    if (!/\/mo\b/.test(t)) return null;
    if (/^(RET|Real Estate Taxes)\b/.test(t)) return "ret";
    if (/^(INS|Insurance)\b/.test(t)) return e.method?.kind === "office" && !e.method.insSeparate ? "cam" : "ins";
    return "cam";
  };
  const notHeld = (w: string) => { const part = partOfLine(w); return !(part && heldSet.has(part)); };
  const rest = body.lines.filter((w) => !(standing && w === e.reason)).filter(notHeld);
  if (opts?.tenant) {
    // An office tenant pays over its base year: the PDF says how, and which
    // expenses — never a catch-up to the recon year.
    if (e.method?.kind === "office" && !e.overridden && ry != null) {
      const o = officeTenantWhy(e.method, ry + 2);
      return [...lead, ...(o ? [o] : []), ...officeNotedLines(e.method, ry + 2, notes).filter(notHeld)];
    }
    const gap = note || standing ? null : catchUpNote(e, ry, opts);
    return [...lead, ...(gap ? [gap] : []), ...rest];
  }
  // STAFF: only the named lines — no Catch-up and no "all other lines"
  // remainder (owner, 12/2026: catch-up lines "arent specific to what the
  // change is and i can compare to 2025 right there … that will clean it up
  // more too"). The window's 2025 / 2026 / 2027 tiles show the gap itself.
  // An estimate billed below cost is the LOW tag on the column, not a line here
  // — unless nothing else explains the change.
  const said = [...lead, ...rest, ...highEstimateLine(e, ry), ...(body.shown != null ? atReconLines(e, ry, notes) : [])];
  return said.length || ry == null || !lowEstimate(e) ? said : [`'${String(ry + 1).slice(-2)} billed below cost.`];
}

/** What this year is costing beside what is billed, whole dollars — on the
 *  hover of every current estimate (`thisYearCost`). */
export function currentCost(e: EstimateRow): ThisYearCost | null {
  if (!e.now || e.now.total < 0.5) return null;
  const c = thisYearCost(e.method, e.why);
  return c ? { ...c, cost: Math.round(c.cost), billed: Math.round(c.billed) } : null;
}

/** This year's bill is BELOW what this year is costing (owner, 12/22/26: "a
 *  simpler thing just to say something like LOW under the 26 column"): $50+ a
 *  month and 10%+ of the bill. Drawn as a tag under the amount, the figures on
 *  its hover — not a sentence in the Why. Retail snow, a new capital project
 *  and a charge settled at reconciliation are left out of both sides. */
export const LOW_MIN_DOLLARS = 50;
export const LOW_MIN_SHARE = 0.1;
export function lowEstimate(e: EstimateRow): ThisYearCost | null {
  const c = e.next.total < 0.5 ? null : currentCost(e);
  return c && isLow(c) ? c : null;
}
export const isLow = (c: ThisYearCost) => c.cost - c.billed >= LOW_MIN_DOLLARS && c.cost - c.billed >= c.billed * LOW_MIN_SHARE;

/** The other way — most of a DECREASE is that this year was billed above cost
 *  — stays a line in the Why (rare: a falling estimate is normally held). */
function highEstimateLine(e: EstimateRow, ry: number | null): string[] {
  if (ry == null || e.overridden || !e.now || e.now.total < 0.5 || e.next.total < 0.5) return [];
  if (e.portion || e.unitRef.startsWith("7010")) return [];
  const g = thisYearGap(e.method, e.why);
  if (!g || g.gap >= 0 || e.change >= 0 || Math.abs(g.gap) < 25 || Math.abs(g.gap) < Math.abs(e.change) / 2) return [];
  const yy = `'${String(ry + 1).slice(-2)}`;
  const held = e.why.some((w) => w.held != null) ? `${e.why.filter((w) => w.held == null && w.annual == null && w.now > 0).map((w) => w.part.toUpperCase()).join(" + ")} ` : "";
  return [`**${yy} ${held}estimate set high** (−${usd0(g.gap)}/mo) — ${yy} is costing ${usd0(g.cost)}/mo, billed ${usd0(g.billed)}.`];
}

/** A charge settled at reconciliation is not in the monthly change, so it is
 *  said on its own, by the YEAR: "RET settled at recon — $8,314/yr vs $7,074
 *  in '25; reassessed for 2027 …". Staff only. */
function atReconLines(e: EstimateRow, ry: number | null, notes?: ReturnType<typeof budgetNoteIndex>): string[] {
  if (e.quarterly) return [];
  return e.why.filter((w) => w.annual).map((w) => {
    const last = breakdownRows(e.method, e.why).filter((r) => r.part === w.part && !r.struck && (r.annual || r.last));
    const was = ry != null && last.length && last.every((r) => r.last != null) ? ` vs ${usd0(last.reduce((a, r) => a + r.last!, 0))} in '${String(ry + 1).slice(-2)}` : "";
    const note = w.part === "cam" ? null : notes?.find(w.part === "ins" ? "Insurance" : "Real Estate Taxes");
    return `**${w.part.toUpperCase()}** settled at recon — ${usd0(w.annual!)}/yr${was}${note ? `; ${trim(note)}` : ""}.`;
  });
}

/** The expense bullets, and (when lines are named) the monthly dollars they
 *  account for — null when the engine's one-line reason stands in. */
function whyOf(e: EstimateRow, ry: number | null, notes?: ReturnType<typeof budgetNoteIndex>): { lines: string[]; shown: number | null; whole: number } {
  const m = e.method;
  const only = (s: string) => ({ lines: [s], shown: null, whole: 0 });
  if (e.overridden) return only(e.overrideNote ? `Set by hand: ${e.overrideNote}` : "Set by hand.");
  // A tenant on no reconciliation was not there in the recon year, so no line
  // is measured "vs '25" (owner, 12/2026: "dont compare to 2025 for new leases
  // … they obviously werent even there at the time") — the "New tenant —
  // <shares> per lease" line is the whole why.
  if (reconStanding(e, ry)) return { lines: [], shown: null, whole: 0 };
  // An OFFICE tenant: the lines over its own base year, biggest first — not a
  // comparison with the recon year (owner, 12/2026). Unless it is budgeted
  // nothing for a reason that has nothing to do with its base (no rent).
  if (m?.kind === "office" && ry != null) {
    const lines = officeWhy(m, ry + 2, notes);
    const stopsForRent = e.next.total < 0.5 && lines.some((l) => /\/mo[ );]/.test(l));
    if (lines.length && !stopsForRent) return { lines, shown: null, whole: 0 };
  }
  if (!e.now || e.now.total < 0.5 || e.next.total < 0.5 || Math.abs(e.change) < 1) return only(e.reason);
  const all = expenseDrivers(m, e.why).filter((d) => Math.abs(d.monthly) >= 5);
  // Snow is named whenever it is NEW — it is the expense being added this
  // year (the 2026 centre estimates left it out), so it leads, with dollars.
  const snow = all.find((d) => d.notInToday);
  // A capital project billed for the first time is NEW too, and named with
  // what it is (owner, 12/2026: Brookwood's Cap Ex Amortization is "a big
  // chunk of the cam estimate increases").
  const capex = all.filter((d) => d.newCapex);
  const lead = [...(snow ? [snow] : []), ...capex];
  const others = all.filter((d) => !lead.includes(d) && Math.sign(d.monthly) === Math.sign(e.change)).slice(0, Math.max(1, 3 - lead.length));
  // Biggest dollar impact first (owner, 12/2026: "sorted by biggest $ impact
  // to smallest") — snow and a new capital project are always IN the few,
  // but take their place by size.
  const drivers = [...lead, ...others].sort((a, b) => Math.abs(b.monthly) - Math.abs(a.monthly));
  if (!drivers.length) return thisYearGap(m, e.why) ? { lines: [], shown: 0, whole: 0 } : only(e.reason);
  const acctOf = (label: string) => methodBasis(m)?.cam?.lines?.find((l) => l.label === label)?.glAccount;
  const usd = (n: number) => `$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
  const out = drivers.map((d) => {
    const name = d.part === "ins" ? "Insurance" : d.part === "ret" ? "Real Estate Taxes" : d.label;
    const note = notes?.find(d.part === "cam" ? d.label : name, acctOf(d.label))
      ?? (d.part !== "cam" ? notes?.find(d.part === "ins" ? "Insurance" : "Real Estate Taxes") : null);
    const tail = note ? ` — ${note.replace(/[.\s]+$/, "")}` : "";
    const yy = (y: number) => `'${String(y).slice(-2)}`;
    const mo = (n: number, sign = true) => `${sign ? (n > 0 ? "+" : "−") : ""}${usd(n)}/mo`;
    // A line today's estimate does not carry at all is its WHOLE share;
    // every other line is its change against the recon year's actual.
    const whole = (n: number) => `${mo(n)}, full share`;
    if (d.newCapex) {
      const c = capexByLabelAny(d.label);
      // Only a project billed inside another line before (Brookwood's, inside
      // Parking Lot Maintenance) says so — not every capex with history.
      if (c?.recoveredSince) {
        const through = c.lastYear ? ` — billed through ${yy(c.lastYear)}` : "";
        return `**${name}** (${whole(d.monthly)})${through}; was at year-end, now monthly${tail}.`;
      }
      const term = c?.firstYear && c?.lastYear ? `, billed ${yy(c.firstYear)}–${yy(c.lastYear)}` : "";
      return `**${name}** (${whole(d.monthly)}) — new capital amortization${term}${tail}.`;
    }
    // Snow is now IN, budgeted at the trailing 3-year average — said every
    // time, so it never has to be explained tenant by tenant (owner, 12/2026:
    // "just help spread the message so we dont need to redo it every time a
    // tenant asks").
    if (d.notInToday) {
      // A line-by-line tenant's snow line, or a mixed centre's pool snow (7010).
      const pooled = m?.kind === "retail" ? m.basis?.cam?.snow : undefined;
      const line = methodBasis(m)?.cam?.lines?.find((l) => l.label === d.label)
        ?? (pooled ? { from: pooled.avg ? "snow-avg" : "account", budget: pooled.budget, ...(pooled.full > pooled.budget + 0.5 ? { fullBudget: pooled.full } : {}) } : undefined);
      const avg = line?.from === "snow-avg";
      const eased = line?.fullBudget != null;
      // Tight (owner, 12/2026: "if you can just tighten this too"): "new in
      // '27, half the 3-yr avg" — the +$ in brackets is already its whole share.
      const share = line ? snowShareText(lineSnowShare(line)).replace("the 3-year average", "the 3-yr avg") : "";
      const how = eased ? `, ${avg ? share : share.replace("the 3-yr avg", "its budget")}` : avg ? ", 3-yr avg" : "";
      // "Snow" for short (owner, 12/2026); the tenant's PDF reads it back as
      // "Snow Removal" (`tenantWhy`).
      return `**${name.replace(/^Snow Removal\b/i, "Snow")}** (${mo(d.monthly)}) — new in ${ry != null ? yy(ry + 2) : "the budget year"}${how}${tail}.`;
    }
    // Dollars only, every line alike (owner: "either show all 'up XX%' or
    // none") — the dollars are what the tenant pays; a line's own % move is
    // in the breakdown.
    // Short (owner, 12/2026: "you can just say RET", "INS too", "Maint."); the tenant's
    // PDF reads them back in full (`tenantWhy`).
    const what = `**${d.part === "ret" ? "RET" : d.part === "ins" ? "INS" : name.replace(/\bMaintenance\b/, "Maint.")}**`;
    return `${what} (${mo(d.monthly)} vs ${ry != null ? yy(ry + 1) : "this year"})${tail}.`;
  });
  return { lines: out, shown: drivers.reduce((a, d) => a + d.monthly, 0), whole: lead.length };
}

/** No tenant in the suite: vacant, or an assumed lease-up of it. */
export const vacantSuite = (e: Pick<EstimateRow, "method" | "tenant">): boolean =>
  e.method?.kind === "leaseup" || !e.tenant?.trim() || /^vacant\b/i.test(e.tenant);

/** Nobody to bill on January 1 — a vacant suite, an assumed lease-up, or a
 *  tenant NOT IN YET (`starts`: billed nothing today and budgeted only from
 *  later in the year, whether the lease is assumed or signed). Off the
 *  estimates, their totals and every Skyline import (owner: "there are none on
 *  vacant suites … theyre speculative and we really care about the current
 *  tenants charges"). `starts` is what catches a tenant the rent roll already
 *  names: it bills them $0, so `now` is zeros, not null. Never judged on
 *  `now.total` alone — a tenant settled at reconciliation (USPS, 4500-3005) is
 *  billed $0 today too, and stays. */
export function speculative(e: Pick<EstimateRow, "method" | "tenant" | "assumed" | "now" | "starts">): boolean {
  if (vacantSuite(e) || e.starts != null) return true;
  return !!e.assumed && !e.now;
}
