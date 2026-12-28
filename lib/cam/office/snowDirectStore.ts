// Which tenants are billed for snow directly, off the list Nancy keeps on the
// Leasing page. Its own file because the escrow read needs it as well as the
// reconciliation that calls the escrow read.

import "server-only";
import { createMapStore } from "@/lib/collectionStore";
import { lockedOrLive } from "../methodologyLock";
import type { SnowDirect } from "./snowDirect";

const store = createMapStore<SnowDirect>({ prefix: "snow-base-exclusions" });

export async function loadSnowExclusions(): Promise<Record<string, SnowDirect>> {
  try {
    const out: Record<string, SnowDirect> = {};
    for (const [u, ex] of Object.entries(await store.all())) {
      if (ex && Number.isFinite(ex.effectiveMonth) && Number.isFinite(ex.effectiveYear)) {
        out[u] = { effectiveMonth: ex.effectiveMonth, effectiveYear: ex.effectiveYear };
      }
    }
    return out;
  } catch { return {}; }
}

/** The list a recon year is run on: a closed year's is frozen as it was sent. */
export function snowExclusionsFor(year: number): Promise<Record<string, SnowDirect>> {
  return lockedOrLive("office-snow", year, () => loadSnowExclusions());
}
