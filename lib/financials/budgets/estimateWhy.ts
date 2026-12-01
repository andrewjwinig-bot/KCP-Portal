// WHY A TENANT'S ESTIMATE MOVED, IN WORDS A TENANT CAN BE TOLD (owner, 12/2026:
// "make it as simple and easy to understand and relay to a tenant who is going
// to want to know why their estimates are going up … if there are notes in the
// expense lines driving the change make that clear in the note too"). Up to
// two expenses moving the bill, each with the budget line's own NOTE where one
// was left ("Parking Lot Maintenance is up 180% — new parking lot expansion"),
// else the engine's one-line reason. Pure.

import { expenseDrivers } from "./estimateBreakdown";
import { capexByLabelAny } from "@/lib/cam/retail/capex";
import type { EstimateRow } from "./estimatesByTenant";

type NoteLine = { label: string; glAccounts?: string[]; mask?: string; subLines?: { account: string }[] };
type NoteSection = { name: string; lines: NoteLine[] };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The budget line notes, findable by a recon line's GL account or name. */
export function budgetNoteIndex(sections: NoteSection[] | undefined, notes: Record<string, { text: string }> | undefined) {
  const byAcct = new Map<string, string>(), byLabel = new Map<string, string>();
  if (!sections || !notes) return { find: () => null as string | null };
  for (const s of sections) for (const l of s.lines) {
    const key = `${s.name}::${l.label}`;
    const own = notes[key]?.text;
    for (const sub of l.subLines ?? []) {
      const t = notes[`${key}#${sub.account}`]?.text ?? own;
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
 *  $3,206), so 2026 billed $64 and $116 a month against 2025's $917 RET. */
export const ESTIMATE_ERROR_NOTES: Record<string, { year: number; text: string }> = {
  "2300-1883": {
    year: 2026,
    text: "The 2026 RET and INS estimates were set too low in error ($64 and $116 a month — the 2025 reconciliation balance, not the full year's share; 2025 was $917 a month for RET). The new estimate returns to the full share, and the 2026 reconciliation will bill the difference.",
  },
};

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
    const name = d.part === "ins" ? "Insurance" : d.part === "ret" ? "Real estate taxes" : d.label;
    const note = notes?.find(d.part === "cam" ? d.label : name, acctOf(d.label))
      ?? (d.part !== "cam" ? notes?.find(d.part === "ins" ? "Insurance" : "Real Estate Taxes") : null);
    const tail = note ? ` — ${note.replace(/[.\s]+$/, "")}` : "";
    if (d.newCapex) {
      const c = capexByLabelAny(d.label);
      const what = c?.project ? ` for the ${c.project.replace(/, completed .*/i, "").toLowerCase()}${c.projectYear ? ` (${c.projectYear})` : ""}` : "";
      const term = c?.firstYear && c?.lastYear ? `, billed ${c.firstYear}–${c.lastYear}` : "";
      if (c?.recoveredSince || c?.billedBefore?.length) {
        const since = c.recoveredSince ?? c.billedBefore![0].year;
        const through = c.lastYear ? ` through ${c.lastYear}` : "";
        return `${name} is ${usd(d.monthly)} a month — your share of the capital cost${what}, billed since ${since}${through}. It was billed at year-end inside Parking Lot Maintenance and is now in your monthly estimate${tail}.`;
      }
      return `${name} adds ${usd(d.monthly)} a month — your share of the capital cost${what}, newly amortized into CAM${term}${tail}.`;
    }
    if (d.notInToday) return `${name} adds ${usd(d.monthly)} a month — it was left out of this year's estimate${tail}.`;
    const what = d.poolPct != null && Math.abs(d.poolPct) >= 1 ? `${name} is ${d.poolPct > 0 ? "up" : "down"} ${Math.abs(d.poolPct).toFixed(0)}%`
      : `${name} ${d.monthly > 0 ? "costs more" : "costs less"}`;
    return `${what} (${d.monthly > 0 ? "+" : "−"}${usd(d.monthly)} a month)${tail}.`;
  });
  // No "this year's estimate was below what <recon year> cost" line: the
  // recon year's actual sits in its own column beside it (owner).
  void ry;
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
