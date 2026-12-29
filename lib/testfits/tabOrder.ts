// The order a suite's layout tabs read in (owner, 12/2026: "allow me to drag
// the different versions like browser tabs to reorder them"). Kept per suite
// on the server (testfit-tab-order/<unit>), so everyone sees the same order.
// Pure: a key in the saved order goes where it was dragged; a key the order
// does not know (a layout made since) keeps its usual place after them.

export const MAX_ORDER = 64;

/** The saved order, cleaned: layout keys only, each once. */
export function cleanOrder(raw: unknown): string[] | null {
  if (!Array.isArray(raw)) return null;
  const out: string[] = [];
  for (const k of raw) {
    const s = String(k ?? "").trim();
    if (!/^[A-Za-z0-9_-]{1,40}$/.test(s) || out.includes(s)) continue;
    out.push(s);
    if (out.length >= MAX_ORDER) break;
  }
  return out;
}

/** The tabs in the saved order; any the order does not name after them, as they were. */
export function orderTabs<T extends { key: string }>(items: T[], order: string[] | null | undefined): T[] {
  if (!order?.length) return items;
  const at = new Map(order.map((k, i) => [k, i]));
  const known = items.filter((t) => at.has(t.key)).sort((a, b) => at.get(a.key)! - at.get(b.key)!);
  return [...known, ...items.filter((t) => !at.has(t.key))];
}

/** Move `from` to sit before (or after) `to`. */
export function moveKey(keys: string[], from: string, to: string, after = false): string[] {
  if (from === to || !keys.includes(from) || !keys.includes(to)) return keys;
  const rest = keys.filter((k) => k !== from);
  const i = rest.indexOf(to) + (after ? 1 : 0);
  return [...rest.slice(0, i), from, ...rest.slice(i)];
}
