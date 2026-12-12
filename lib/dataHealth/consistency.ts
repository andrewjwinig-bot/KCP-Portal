// Same number, every page: pure comparisons behind Data Health's consistency
// checks. Each pair is two INDEPENDENT computations of one figure — the
// statement vs Reprojections, the rent-roll parser's totals vs the occupancy
// rule — so a difference is a bug in one of them, not a data problem.

/** Two figures agree within this many dollars (rounding). */
export const DOLLAR_TOLERANCE = 1;
/** Two SF totals agree within this many SF. */
export const SF_TOLERANCE = 1;

const sum = (xs: number[]) => xs.reduce((s, x) => s + (Number.isFinite(x) ? x : 0), 0);

/** The reprojection's actual months through `period`, summed. */
export function reprojYtd(actual: number[], period: number): number {
  return sum(actual.slice(0, Math.max(0, period)));
}

export type FigurePair = { label: string; a: number; b: number; diff: number };

/** The figures in `pairs` that disagree beyond the tolerance. */
export function disagreements(pairs: { label: string; a: number; b: number }[], tolerance = DOLLAR_TOLERANCE): FigurePair[] {
  return pairs.map((p) => ({ ...p, diff: p.a - p.b })).filter((p) => Math.abs(p.diff) > tolerance);
}

type Unit = { sqft?: number | null; isVacant?: boolean; amenity?: unknown };
type RollProperty = { propertyCode: string; totalSqft?: number; occupiedSqft?: number; units?: Unit[] };

/** A property whose parsed totals (what the dashboard's Portfolio Occupancy
 *  card reads) disagree with its units by the occupancy rule (what the Monthly
 *  Review and the rent roll page read). */
export function occupancyDisagreement(p: RollProperty, rule: (u: Unit[]) => { total: number; occupied: number }): { total: number; occupied: number } | null {
  if (p.totalSqft == null || p.occupiedSqft == null) return null;
  const o = rule(p.units ?? []);
  const dt = p.totalSqft - o.total, doc = p.occupiedSqft - o.occupied;
  return Math.abs(dt) > SF_TOLERANCE || Math.abs(doc) > SF_TOLERANCE ? { total: dt, occupied: doc } : null;
}

/** Run `fn` over `items`, `n` at a time. */
export async function inPool<T, R>(items: T[], n: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}
