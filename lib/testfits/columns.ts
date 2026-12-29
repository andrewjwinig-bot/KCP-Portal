// BUILDING COLUMNS (owner, 12/2026: "be sure to include the supports as well
// since those are structural and shouldnt really be moved easily if at all").
// Each suite's structural columns, read off its architect's drawing (the
// filled squares on the column grid and along the outside walls) into plan
// metres — the same frame the suite's walls are in. Every shipped layout
// carries them, and every SAVED layout is served with them (the API's
// walledPlan), so a column can never go missing from a plan the way a wall
// cannot. The planner locks them for everyone but Drew (app.js /*KQcolLock*/).
import COLUMNS from "./columns.json";

export type Column = { type: string; x: number; z: number; r: number };
export const SUITE_COLUMNS = COLUMNS as Record<string, Column[]>;

type Item = { id?: string; type: string; [k: string]: unknown };
type Plan = { scenarios?: Array<{ items?: Record<string, Item[]> }> } & Record<string, unknown>;

/** The plan with its columns replaced by the suite's own (none known: as it was). */
export function withSuiteColumns<T extends Record<string, unknown>>(unit: string, plan: T): T {
  const cols = SUITE_COLUMNS[unit];
  const p = plan as unknown as Plan;
  if (!cols?.length || !Array.isArray(p.scenarios)) return plan;
  const scenarios = p.scenarios.map((sc) => {
    if (!sc?.items) return sc;
    const items: Record<string, Item[]> = {};
    for (const [floor, list] of Object.entries(sc.items)) {
      const kept = (list ?? []).filter((i) => !/^fix-column/.test(i.type));
      items[floor] = [...kept, ...cols.map((c, k) => ({ id: `col-${unit}-${k}`, ...c }))];
    }
    return { ...sc, items };
  });
  return { ...(plan as object), scenarios } as unknown as T;
}
