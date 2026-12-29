// WHAT A TENANT'S MONTHLY ESTIMATE IS MADE OF, IN DOLLARS (owner, 12/28/26:
// "click on a tenants estimates and see the $ breakdown by cam expense to show
// tenants. like of the $65 CAM estimate, snow is $X of that"). Every expense's
// part of the figure BILLED, so each category adds to its estimate to the cent:
// the tenant's share of each line, the admin fee, and whatever stands between
// that and the bill — the $5 rounding, a charge kept at today's amount, one set
// by hand — as its own row, never spread over the expenses.
//
// It is shown TO tenants, so it carries the tenant's own dollars and nothing
// else: no building cost, no share %, no comparison (owner: a line-by-line
// budget is "effectively giving away our budget"). Read off the estimate's own
// working (`breakdownRows`, `officeParts`), so it cannot disagree with it.
// Pure and client-safe. Pinned by `estimateSplit.test.ts`.

import { breakdownRows } from "./estimateBreakdown";
import type { EstimateRow } from "./estimatesByTenant";
import type { EstimatePart } from "./estimateOverrides";
import { methodBasis } from "./methodBasis";
import { officeParts, SNOW_DIRECT_TENANT } from "./officeWhy";

export type SplitKind = "admin" | "rounding" | "held" | "set" | "other" | "moved";
export type SplitLine = { label: string; monthly: number; kind?: SplitKind };
export type SplitPart = {
  part: EstimatePart;
  /** Billed a month — what the lines add to. */
  monthly: number;
  lines: SplitLine[];
  /** Not billed monthly: the year, settled at reconciliation or by quarter. */
  year?: number;
  /** One sentence on what the lines are a share of. */
  basis?: string;
};
export type EstimateSplit = {
  parts: SplitPart[];
  total: number;
  quarterly?: boolean;
  /** Expenses this lease bills on their own, outside the estimate. */
  notes?: string[];
};

export const SPLIT_NAME: Record<EstimatePart, string> = { cam: "Common Area Maintenance", ins: "Insurance", ret: "Real Estate Taxes" };
const PARTS = ["cam", "ins", "ret"] as const;
const cents = (n: number) => Math.round(n * 100) / 100;
/** A computed estimate is billed in whole $5s, so it sits within $2.50 of its lines. */
const ROUNDING = 2.75;

const clean = (s: string) => s.replace(/ \*$/, "").replace(/\s*\(95%\)$/, "").replace(/\bMaint\.(?=\s|$)/, "Maintenance").replace(/^Administrative fee ([\d.]+)%$/, "Administrative Fee ($1%)");

/** One category's expenses, a month, before anything between them and the bill. */
function expenseLines(e: EstimateRow, p: EstimatePart): SplitLine[] {
  const m = e.method;
  const b = methodBasis(m)?.[p];
  // A stop on the TOTAL: every line's rise counts, and the falls come off.
  if (m?.kind === "office" && p === "cam" && !m.noBaseStop && m.check?.aggregate && m.lines?.length) {
    const share = m.proRataPct / 1200;
    const over = m.lines.map((l) => ({ label: clean(l.label), monthly: (l.budget - l.base) * share }));
    const below = over.filter((l) => l.monthly < 0).reduce((a, l) => a + l.monthly, 0);
    if ((officeParts(m).aggregate ?? 0) <= 0) return [];
    return [...over.filter((l) => l.monthly > 0), ...(below < 0 ? [{ label: "Expenses below your base year", monthly: below }] : [])];
  }
  // A mixed centre (7010) grows its reconciled CAM as one pool: the snow is
  // named, and the rest is split the way the reconciled lines it grew from are.
  if (p === "cam" && b?.snow && b.reconLines?.length) {
    const share = b.prs / 100, snow = b.snow.budget * share;
    const rest = b.share - snow, of = b.reconLines.reduce((a, l) => a + l.actual, 0);
    return [
      { label: "Snow Removal", monthly: snow / 12 },
      ...b.reconLines.map((l) => ({ label: clean(l.label), monthly: (rest * l.actual) / of / 12 })),
      ...(b.admin ? [{ label: `Administrative Fee (${b.adminPct}%)`, monthly: b.admin / 12, kind: "admin" as const }] : []),
    ];
  }
  // Read as a FULL year, then ÷ 12: a tenant there part of the year is billed
  // the same monthly amounts, for fewer months.
  const year = e.why.map((w) => ({ ...w, held: undefined, months: 12, ...(w.year != null && w.months ? { year: (w.year * 12) / w.months } : {}) }));
  return breakdownRows(m, year)
    .filter((r) => r.part === p && !r.struck && !/:(check|prior|recon-adj|cap)$/.test(r.key))
    .map((r) => ({ label: clean(r.label), monthly: r.annual / 12, ...(r.key.endsWith(":admin") ? { kind: "admin" as const } : {}) }));
}

function basisOf(e: EstimateRow, p: EstimatePart): string | undefined {
  const m = e.method;
  if (m?.kind !== "office") return undefined;
  return m.noBaseStop ? "Your share of each expense" : `Your share of each expense above your ${m.baseYear} base year`;
}

/** The estimate split. Null when nothing is billed or settled for the tenant. */
export function estimateSplitOf(e: EstimateRow): EstimateSplit | null {
  const parts: SplitPart[] = [];
  for (const p of PARTS) {
    const w = e.why.find((x) => x.part === p);
    const monthly = e.next[p];
    const year = e.annual?.[p];
    if (!w || (Math.abs(monthly) < 0.5 && !year)) continue;
    if (Math.abs(monthly) < 0.5) { parts.push({ part: p, monthly: 0, lines: [], year }); continue; }
    const all = expenseLines(e, p).map((l) => ({ ...l, monthly: cents(l.monthly) })).filter((l) => Math.abs(l.monthly) >= 0.01);
    const lines = [...all.filter((l) => l.kind !== "admin" && l.monthly > 0).sort((a, b) => b.monthly - a.monthly), ...all.filter((l) => l.monthly < 0), ...all.filter((l) => l.kind === "admin" && l.monthly > 0)];
    parts.push({ part: p, monthly, lines: withRest(lines, monthly, w.overridden ? "set" : w.held != null ? "held" : null), basis: basisOf(e, p) });
  }
  if (!parts.length) return null;
  const direct = e.method?.kind === "office" && !!e.method.snowOut;
  return { parts, total: parts.reduce((a, p) => a + p.monthly, 0), ...(e.quarterly ? { quarterly: true } : {}), ...(direct ? { notes: [SNOW_DIRECT_TENANT] } : {}) };
}

const REST_LABEL: Record<Exclude<SplitKind, "admin">, string> = {
  rounding: "Rounding to the nearest $5", held: "Kept at your current monthly amount", set: "Adjustment", other: "Other", moved: "Not in the budget now",
};
/** The lines, and one last row for what is billed beyond (or below) them. */
function withRest(lines: SplitLine[], billed: number, why: "set" | "held" | "moved" | null): SplitLine[] {
  const rest = cents(billed - lines.reduce((a, l) => a + l.monthly, 0));
  if (Math.abs(rest) < 0.01) return lines;
  const kind = why ?? (Math.abs(rest) <= ROUNDING ? "rounding" : "other");
  return [...lines, { label: REST_LABEL[kind], monthly: rest, kind }];
}

type Figures = { cam: number; ins: number; ret: number };
/** Is the split the breakdown of exactly these figures? */
export const splitMatches = (s: EstimateSplit | null | undefined, next: Figures): boolean =>
  !!s && PARTS.every((p) => Math.abs((s.parts.find((x) => x.part === p)?.monthly ?? 0) - next[p]) < 0.5);
/** The budget has moved off the billed (locked) figure since it was split. */
export const splitMoved = (s: EstimateSplit | null | undefined) => !!s?.parts.some((p) => p.lines.some((l) => l.kind === "moved"));

/** The rows to draw for a category: its expenses, or none where it is one
 *  expense (taxes, insurance) — the category's own row already says it. */
export const splitDetail = (p: SplitPart): SplitLine[] =>
  p.lines.filter((l) => l.kind !== "rounding").length <= 1 && !p.lines.some((l) => l.kind === "held" || l.kind === "moved") ? [] : p.lines;

/** The split laid over the LOCKED figures. Where the budget has moved since,
 *  its lines stay as they are and the difference is its own row, so a locked
 *  bill is never shown as made of figures it was not. */
export function fitSplit(s: EstimateSplit | null | undefined, next: Figures): EstimateSplit | null {
  if (!s || splitMatches(s, next)) return s ?? null;
  const parts = PARTS.flatMap((p): SplitPart[] => {
    const x = s.parts.find((y) => y.part === p), monthly = next[p];
    if (Math.abs(monthly) < 0.5) return x?.year != null ? [x] : [];
    if (x && Math.abs(x.monthly - monthly) < 0.5) return [x];
    const own = (x?.lines ?? []).filter((l) => !l.kind || l.kind === "admin");
    return [{ part: p, monthly, lines: withRest(own, monthly, "moved"), ...(x?.basis ? { basis: x.basis } : {}) }];
  });
  return { ...s, parts, total: parts.reduce((a, p) => a + p.monthly, 0) };
}
