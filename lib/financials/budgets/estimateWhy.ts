// WHY A TENANT'S ESTIMATE MOVED, IN WORDS A TENANT CAN BE TOLD (owner, 12/2026:
// "make it as simple and easy to understand and relay to a tenant who is going
// to want to know why their estimates are going up … if there are notes in the
// expense lines driving the change make that clear in the note too"). Up to
// two expenses moving the bill, each with the budget line's own NOTE where one
// was left ("Parking Lot Maintenance is up 180% — new parking lot expansion"),
// else the engine's one-line reason. Pure.

import { lineSnowShare, snowShareText } from "./snowAverage";
import { expenseDrivers } from "./estimateBreakdown";
import { capexByLabelAny } from "@/lib/cam/retail/capex";
import type { EstimateRow } from "./estimatesByTenant";

type NoteSub = { account: string; label?: string; total?: number; months?: number[]; items?: NoteSub[] };
type NoteLine = { label: string; glAccounts?: string[]; mask?: string; subLines?: NoteSub[] };
type NoteSection = { name: string; lines: NoteLine[] };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const usd0 = (n: number) => `$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const trim = (t: string) => t.replace(/[.\s]+$/, "");
/** A one-off this large is named in the why even with no note on it. */
export const LARGE_ONE_OFF = 2_500;

/** "$25,000 Big Projects in Jul" — a bucket / item row with its size and the
 *  months it lands in. */
function rowLabel(r: NoteSub): string {
  const name = r.label ?? r.account.split("/").pop()!;
  const months = (r.months ?? []).map((v, i) => (Math.abs(v) >= 0.5 ? MON[i] : null)).filter(Boolean) as string[];
  const when = months.length && months.length <= 3 ? ` in ${months.join(", ")}` : "";
  return r.total && Math.abs(r.total) >= 0.5 ? `${usd0(r.total)} ${name}${when}` : name;
}

/** What a line's own rows say (owner, 12/2026: "it would just be nice to see
 *  specifically why not just the line item" — the "new parking lot expansion"
 *  note sat on Parking Lot Maintenance's Big Projects row, and the why never
 *  read it): a note left on a bucket, item or account row, named with its
 *  size and month; else a Big Project large enough to be the story ($2,500+). */
function rowsDetail(key: string, l: NoteLine, notes: Record<string, { text: string }>): string | null {
  const parts: string[] = [];
  const visit = (r: NoteSub, path: string) => {
    const t = notes[`${key}#${path}`]?.text?.trim();
    if (t) parts.push(`${rowLabel(r)}: ${trim(t)}`);
    for (const it of r.items ?? []) visit(it, `${r.account}/${it.account.split("/").pop()}`);
  };
  for (const r of l.subLines ?? []) visit(r, r.account);
  if (parts.length) return parts.join("; ");
  const big = (l.subLines ?? []).filter((r) => /big\s*project/i.test(r.label ?? r.account) && Math.abs(r.total ?? 0) >= LARGE_ONE_OFF);
  for (const b of big) {
    const items = (b.items ?? []).filter((i) => Math.abs(i.total ?? 0) >= LARGE_ONE_OFF);
    parts.push(...(items.length ? items.map(rowLabel) : [rowLabel(b)]));
  }
  return parts.length ? `includes ${parts.join("; ")}` : null;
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
    const own = [ownNote ? trim(ownNote) : null, rowsDetail(key, l, ns)].filter(Boolean).join("; ") || null;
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
      return (glAccount && byAcct.get(glAccount)) || byLabel.get(norm(label)) || null;
    },
  };
}

/** A tenant whose CURRENT estimate was set in error, keyed unit ref → the
 *  year of that estimate. Said first, so the jump from it is read as a
 *  correction, not an increase (owner, 12/2026). Wawa at Brookwood: the 2026
 *  estimate workbook's CAM EST BILLING row pointed at Wawa's 2025 recon
 *  BALANCE DUE ($771 RET, $1,394 INS) instead of its full-year share ($11,775,
 *  $3,206), so 2026 billed $64 and $116 a month against the $917 RET billed in 2025. */
export const ESTIMATE_ERROR_NOTES: Record<string, { year: number; text: string }> = {
  "2300-1883": {
    year: 2026,
    text: "The 2026 RET and INS estimates were set too low in error ($64 and $116 a month — the 2025 reconciliation balance, not the full year's share; 2025 billed $917 a month for RET). The new estimate returns to the full share, and the 2026 reconciliation will bill the difference.",
  },
};

/** A why sentence marks each expense name as **Name** so the page can draw
 *  it bold; this strips the marks for plain text. */
export function whyPlain(s: string): string {
  return s.replace(/\*\*([^*]+)\*\*/g, "$1");
}

/** The explanation, as short sentences. */
export function plainWhy(e: EstimateRow, ry: number | null, notes?: ReturnType<typeof budgetNoteIndex>): string[] {
  const err = ESTIMATE_ERROR_NOTES[e.unitRef];
  const lead = err && ry != null && err.year === ry + 1 ? [err.text] : [];
  return [...lead, ...whyOf(e, ry, notes)];
}

function whyOf(e: EstimateRow, ry: number | null, notes?: ReturnType<typeof budgetNoteIndex>): string[] {
  const m = e.method;
  if (e.overridden) return [e.overrideNote ? `Set by hand: ${e.overrideNote}` : "Set by hand."];
  if (!e.now || e.now.total < 0.5 || e.next.total < 0.5 || Math.abs(e.change) < 1) return [e.reason];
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
  const drivers = [...lead, ...others];
  if (!drivers.length) return [e.reason];
  const acctOf = (label: string) => (m?.kind === "retail" ? m.basis?.cam?.lines?.find((l) => l.label === label)?.glAccount : undefined);
  const usd = (n: number) => `$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
  const out = drivers.map((d) => {
    const name = d.part === "ins" ? "Insurance" : d.part === "ret" ? "Real Estate Taxes" : d.label;
    const note = notes?.find(d.part === "cam" ? d.label : name, acctOf(d.label))
      ?? (d.part !== "cam" ? notes?.find(d.part === "ins" ? "Insurance" : "Real Estate Taxes") : null);
    const tail = note ? ` — ${note.replace(/[.\s]+$/, "")}` : "";
    const yy = (y: number) => `'${String(y).slice(-2)}`;
    const mo = (n: number, sign = true) => `${sign ? (n > 0 ? "+" : "−") : ""}${usd(n)}/mo`;
    if (d.newCapex) {
      const c = capexByLabelAny(d.label);
      if (c?.recoveredSince || c?.billedBefore?.length) {
        const through = c.lastYear ? ` — billed through ${yy(c.lastYear)}` : "";
        return `**${name}** (${mo(d.monthly, false)})${through}; was in Parking Lot Maint. at year-end, now monthly${tail}.`;
      }
      const term = c?.firstYear && c?.lastYear ? `, billed ${yy(c.firstYear)}–${yy(c.lastYear)}` : "";
      return `**${name}** (${mo(d.monthly)}) — new capital amortization${term}${tail}.`;
    }
    // Snow is now IN, budgeted at the trailing 3-year average — said every
    // time, so it never has to be explained tenant by tenant (owner, 12/2026:
    // "just help spread the message so we dont need to redo it every time a
    // tenant asks").
    if (d.notInToday) {
      const line = m?.kind === "retail" ? m.basis?.cam?.lines?.find((l) => l.label === d.label) : undefined;
      const avg = line?.from === "snow-avg";
      const eased = line?.fullBudget != null;
      // Eased in (`snowEstimateShare`): "now included at half the 3-year
      // average" — or "at half its budget" where snow is not on the average.
      const how = eased
        ? `; now included at ${avg ? snowShareText(lineSnowShare(line!)) : snowShareText(lineSnowShare(line!)).replace("the 3-year average", "its budget")}`
        : avg ? "; now included at the 3-year average" : "";
      return `**${name}** (${mo(d.monthly)}) — left out of ${ry != null ? `${yy(ry + 1)} ` : "this year's "}estimate${how}${tail}.`;
    }
    // Dollars only, every line alike (owner: "either show all 'up XX%' or
    // none") — the dollars are what the tenant pays; a line's own % move is
    // in the breakdown.
    const what = `**${name}**`;
    return `${what} (${mo(d.monthly)})${tail}.`;
  });
  // No "this year's estimate was below what <recon year> cost" line: the
  // recon year's actual sits in its own column beside it (owner).
  return out;
}

/** A vacant suite or an assumed lease-up — no tenant is billed an estimate
 *  for it, so it stays off the estimates and the Skyline import (owner: "there
 *  are none on vacant suites … theyre speculative and we really care about
 *  the current tenants charges"). */
export function speculative(e: Pick<EstimateRow, "method" | "tenant" | "assumed" | "now">): boolean {
  if (e.method?.kind === "leaseup") return true;
  if (!e.tenant?.trim() || /^vacant\b/i.test(e.tenant)) return true;
  return !!e.assumed && !e.now;
}
