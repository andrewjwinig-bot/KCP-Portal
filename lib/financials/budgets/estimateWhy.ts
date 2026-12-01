// WHY A TENANT'S ESTIMATE MOVED, IN WORDS A TENANT CAN BE TOLD (owner, 12/2026:
// "make it as simple and easy to understand and relay to a tenant who is going
// to want to know why their estimates are going up … if there are notes in the
// expense lines driving the change make that clear in the note too"). Up to
// two expenses moving the bill, each with the budget line's own NOTE where one
// was left ("Parking Lot Maintenance is up 180% — new parking lot expansion"),
// else the engine's one-line reason. Pure.

import { expenseDrivers } from "./estimateBreakdown";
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

/** The explanation, as short sentences. */
export function plainWhy(e: EstimateRow, ry: number | null, notes?: ReturnType<typeof budgetNoteIndex>): string[] {
  const m = e.method;
  if (e.overridden) return [e.overrideNote ? `Set by hand: ${e.overrideNote}` : "Set by hand."];
  if (!e.now || e.now.total < 0.5 || e.next.total < 0.5 || Math.abs(e.change) < 1) return [e.reason];
  const drivers = expenseDrivers(m, e.why).filter((d) => Math.sign(d.monthly) === Math.sign(e.change) && Math.abs(d.monthly) >= 5).slice(0, 2);
  if (!drivers.length) return [e.reason];
  const acctOf = (label: string) => (m?.kind === "retail" ? m.basis?.cam?.lines?.find((l) => l.label === label)?.glAccount : undefined);
  const out = drivers.map((d) => {
    const name = d.part === "ins" ? "Insurance" : d.part === "ret" ? "Real estate taxes" : d.label;
    const note = notes?.find(d.part === "cam" ? d.label : name, acctOf(d.label))
      ?? (d.part !== "cam" ? notes?.find(d.part === "ins" ? "Insurance" : "Real Estate Taxes") : null);
    const what = d.notInToday ? `${name} wasn't in this year's estimate`
      : d.poolPct != null && Math.abs(d.poolPct) >= 1 ? `${name} is ${d.poolPct > 0 ? "up" : "down"} ${Math.abs(d.poolPct).toFixed(0)}%`
      : `${name} ${d.monthly > 0 ? "costs more" : "costs less"}`;
    return `${what}${note ? ` — ${note.replace(/[.\s]+$/, "")}` : ""}.`;
  });
  // Most of the rest: today's estimate sat below what the last year cost.
  const explained = drivers.reduce((a, d) => a + d.monthly, 0);
  if (ry != null && e.recon && e.change > 0 && e.recon.total - e.now.total >= Math.max(10, 0.25 * e.change) && Math.abs(e.change - explained) >= 10) {
    out.push(`This year's estimate was also below what ${ry} actually cost.`);
  }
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
