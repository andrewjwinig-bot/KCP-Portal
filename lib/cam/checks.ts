// CAM CHECKS — one status per building (owner, 12/17/26: "fold the CAM checks
// into one view … clean and simple … abbreviated but still specific"). It reads
// what the Methodology Review and the Pool Tracker already work out and says,
// per building, the ONE thing that is left: Ready, Needs a Look (with the
// specific line), or Waiting (on what). Pure — the route supplies both.

import type { PoolBuilding } from "./poolTracker";

export type CheckState = "ready" | "look" | "waiting";

/** The review's facts this view needs (a ReviewBuildingWithMarks carries them). */
export type ReviewIn = {
  code: string;
  name: string;
  kind: "office" | "retail";
  fingerprint: string;
  tenants: { unitRef: string; name: string; todo: string[] }[];
  marks: { ticks: Record<string, unknown>; signoff: { by: string; at: string; fp: string } | null };
};

export type CheckPart = { state: CheckState; text: string; detail: string[] };

export type BuildingCheck = {
  code: string;
  name: string;
  kind: "office" | "retail";
  terms: CheckPart;
  expenses: CheckPart;
  state: CheckState;
  /** The one thing to do next, a few words. */
  next: string;
};

const M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const titleCase = (s: string) => s.replace(/\b([a-z])/g, (c) => c.toUpperCase());

export function termsPart(r: ReviewIn | undefined): CheckPart {
  if (!r) return { state: "waiting", text: "No rent roll yet", detail: [] };
  const so = r.marks.signoff;
  const open = r.tenants.filter((t) => t.todo.length);
  const detail = open.slice(0, 3).map((t) => `${t.unitRef} ${t.name}: ${t.todo[0]}`);
  if (open.length > 3) detail.push(`+ ${open.length - 3} more`);
  if (so && so.fp === r.fingerprint) return { state: "ready", text: `Signed off by ${titleCase(so.by)}`, detail: [] };
  if (open.length) return { state: "look", text: `${plural(open.length, "tenant")} to settle`, detail };
  if (so) return { state: "look", text: "Changed since sign-off", detail: [] };
  const ticked = r.tenants.filter((t) => r.marks.ticks[t.unitRef]).length;
  return { state: "waiting", text: ticked ? `${ticked} of ${r.tenants.length} checked` : "Not reviewed", detail: [] };
}

export function expensesPart(p: PoolBuilding | undefined): CheckPart {
  if (!p || p.status === "no-gl") return { state: "waiting", text: "No GL yet", detail: [] };
  const failed = p.checks.filter((c) => !c.ok).map((c) => `${c.what}: ${c.detail}`);
  const errors = p.issues.filter((i) => i.tier === "fix").map((i) => `${i.line}${i.month ? ` (${i.month})` : ""}: ${i.why}`);
  const all = [...failed, ...errors];
  if (p.status === "check" && all.length) {
    const detail = all.slice(0, 3);
    if (all.length > 3) detail.push(`+ ${all.length - 3} more`);
    return { state: "look", text: `${plural(all.length, "item")} to fix`, detail };
  }
  return { state: "ready", text: `On track through ${M[p.through - 1] ?? "—"}`, detail: [] };
}

export function combineCheck(code: string, name: string, kind: "office" | "retail", r: ReviewIn | undefined, p: PoolBuilding | undefined): BuildingCheck {
  const terms = termsPart(r);
  const expenses = expensesPart(p);
  const state: CheckState = terms.state === "look" || expenses.state === "look" ? "look"
    : terms.state === "ready" && expenses.state === "ready" ? "ready" : "waiting";
  const next = terms.state === "look" ? "Settle the terms"
    : expenses.state === "look" ? "Fix the expenses"
    : terms.state === "waiting" ? (terms.text === "No rent roll yet" ? "Import the rent roll" : "Review the terms")
    : expenses.state === "waiting" ? "Import the GL"
    : "Nothing";
  return { code, name, kind, terms, expenses, state, next };
}

/** Every building either side knows, review order first (office, then centres). */
export function combineChecks(reviews: ReviewIn[], pools: PoolBuilding[]): BuildingCheck[] {
  const poolBy = new Map(pools.map((p) => [p.code, p]));
  const seen = new Set<string>();
  const out: BuildingCheck[] = [];
  for (const r of reviews) { seen.add(r.code); out.push(combineCheck(r.code, r.name, r.kind, r, poolBy.get(r.code))); }
  for (const p of pools) if (!seen.has(p.code)) out.push(combineCheck(p.code, p.name, p.kind, undefined, p));
  return out;
}
