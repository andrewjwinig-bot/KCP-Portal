// What a LOCKED property's tenant is budgeted at now, against what was
// imported to Skyline — client-safe, so the CAM / RET Estimates page can mark a
// tenant whose budget has moved since the lock (keptEstimates.ts records it).

import type { KeptProperty, KeptTenant } from "./keptEstimates";

export const tenantKey = (t: Pick<KeptTenant, "unitRef" | "tenant">) => `${t.unitRef}|${t.tenant}`;

/** The budget's monthly total now, when it is $1 or more off what was imported. */
export function liveDrift(p: KeptProperty, t: KeptTenant): number | null {
  const now = p.locked ? p.live?.next?.[tenantKey(t)] : undefined;
  return now != null && Math.abs(now - t.next.total) >= 1 ? now : null;
}
