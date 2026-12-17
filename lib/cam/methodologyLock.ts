// A CLOSED reconciliation year reads the methodology it was SENT on.
//
// The unit page's CAM settings (share, admin fee, exclusions, caps, gross-up,
// the base-year stop), the base-year resets and the snow exclusions are ONE
// live setting shared by every year. Once the 2026 recons are being prepared,
// a correction made for 2026 would otherwise quietly re-run every closed year
// and change a statement a tenant already has. So a year up to
// CLOSED_RECON_THROUGH reads a frozen copy: taken the first time that year is
// read after this shipped, kept, and never rewritten. Year-keyed recon-page
// figures (escrow, FINALs, per-year overrides) were already per year and are
// untouched.

import "server-only";
import { getJSON, storeJSON } from "@/lib/storage";

/** The last reconciliation year that has gone out to tenants. Move it forward
 *  once a year's statements are sent (2026 → after the 2026 recons go out). */
export const CLOSED_RECON_THROUGH = 2025;

const PREFIX = "cam-methodology-locks";

type Lock<T> = { lockedAt: string; year: number; data: T };

export function isClosedReconYear(year: number): boolean {
  return Number.isFinite(year) && year <= CLOSED_RECON_THROUGH;
}

/** The frozen copy of `key` for a closed year (taken from `live` the first
 *  time); the live value for an open year. A failed read of the lock THROWS —
 *  never falls back to live settings for a year already sent. */
export async function lockedOrLive<T>(key: string, year: number, live: () => Promise<T>): Promise<T> {
  if (!isClosedReconYear(year)) return live();
  const id = `${key}-${year}`;
  const existing = (await getJSON(PREFIX, id, { retryOnMiss: true })) as Lock<T> | null;
  if (existing && "data" in existing) return existing.data;
  const data = await live();
  await storeJSON(PREFIX, id, { lockedAt: new Date().toISOString(), year, data } as Lock<T> as object);
  return data;
}

/** When a closed year's methodology was frozen (null before its first read). */
export async function lockedAt(key: string, year: number): Promise<string | null> {
  const l = (await getJSON(PREFIX, `${key}-${year}`).catch(() => null)) as Lock<unknown> | null;
  return l?.lockedAt ?? null;
}
