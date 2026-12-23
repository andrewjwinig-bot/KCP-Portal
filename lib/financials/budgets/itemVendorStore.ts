// WHICH VENDOR IS WHICH ITEM, LEARNED ACROSS THE BUILDINGS (owner, 12/21/26:
// "most of them share the same vendors … so you should be able to find
// them"). Each draft records the budget items its GL vendors matched BY NAME
// (the item "Window Cleaning" → LWC Services, "Rug Rental" → Cintas); every
// other building of the same group then matches its same-named item to that
// vendor when its own name match finds nothing. One document per property, so
// drafts built at once never overwrite each other's matches.

import "server-only";
import { listJSON, storeJSON } from "@/lib/storage";

const PREFIX = "budget-item-vendors";

type Doc = { group: string; code: string; at: string; items: Record<string, string> };

/** Every building's matches in the group, item → vendor key (most buildings win). */
export async function learnedItemVendors(group: string): Promise<Record<string, string>> {
  const docs = ((await listJSON(PREFIX).catch(() => [])) as Doc[]).filter((d) => d?.group === group && d.items);
  const votes = new Map<string, Map<string, number>>();
  for (const d of docs) for (const [item, vendor] of Object.entries(d.items)) {
    const m = votes.get(item) ?? new Map<string, number>();
    m.set(vendor, (m.get(vendor) ?? 0) + 1);
    votes.set(item, m);
  }
  const out: Record<string, string> = {};
  for (const [item, m] of votes) out[item] = [...m].sort((a, b) => b[1] - a[1])[0][0];
  return out;
}

/** Keep this building's name matches (replacing its earlier ones). */
export async function recordItemVendors(group: string, code: string, items: Record<string, string>): Promise<void> {
  if (!Object.keys(items).length) return;
  await storeJSON(PREFIX, `${group}-${code}`, { group, code, at: new Date().toISOString(), items } satisfies Doc);
}
