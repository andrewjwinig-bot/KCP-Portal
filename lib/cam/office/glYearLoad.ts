// Reads an office building's recon year off the GL (glYear.ts): the year's
// GL, each schedule account's total, and the average occupancy off that
// year's rent rolls (each month as its own roll, a pending close-out vacant).

import "server-only";
import { assembledGl } from "@/lib/financials/operating-statements/statementStore";
import { glAnnualForSpec } from "../retail/loadResult";
import { listJSON } from "@/lib/storage";
import { rollAsOf } from "@/lib/rentroll/current";
import { snapshotMonthKey } from "@/lib/rentroll/snapshot";
import { markPendingCloseOuts } from "@/lib/rentroll/pendingCloseOuts";
import { occupancyOf } from "@/lib/properties/portfolioGroups";
import { grossUpFactor, needsGlYear, poolWithGlYear, scheduleAccounts, type GlYearSource } from "./glYear";
import { isSnowAccount } from "./snowDirect";
import type { OfficeExpensePool } from "./types";

/** First year read from the GL (2025 and earlier are the workbooks'). */
export const OFFICE_GL_FROM_YEAR = 2026;

/** Each month's occupancy (0–1) for a property in a year, off its rolls. */
export async function monthlyOccupancy(code: string, year: number): Promise<number[]> {
  const snaps = (await listJSON("rentroll-history", { fresh: true }).catch(() => [])) as { reportTo?: string; uploadedAt?: string; properties?: { propertyCode: string; units?: never[] }[] }[];
  const months = snaps.map((s) => snapshotMonthKey(s)).filter((k) => k.startsWith(`${year}-`)).sort();
  if (!months.length) return [];
  const through = Number(months[months.length - 1].slice(5));
  const out: number[] = [];
  for (let m = 1; m <= through; m++) {
    const roll = rollAsOf(snaps, `${year}-${String(m).padStart(2, "0")}`);
    const prop = roll?.properties?.find((p) => String(p.propertyCode).toUpperCase() === code.toUpperCase());
    if (!prop) continue;
    const [marked] = markPendingCloseOuts([prop], new Date(Date.UTC(year, m, 0)));
    const o = occupancyOf((marked.units ?? []) as never[]);
    if (o.total > 0) out.push(o.occupied / o.total);
  }
  return out;
}

/** The pool with a GL year filled in, and what it was read from — null when
 *  the year is keyed, before OFFICE_GL_FROM_YEAR, or no GL is imported. */
export async function officeGlYear(code: string, pool: OfficeExpensePool, year: number): Promise<{ pool: OfficeExpensePool; source: GlYearSource } | null> {
  if (year < OFFICE_GL_FROM_YEAR || !needsGlYear(pool, year)) return null;
  const gl = await assembledGl(code, year).catch(() => null);
  if (!gl) return null;
  const byAccount: Record<string, number> = {};
  const schedule = pool.opexLines.map((l) => l.glAccount);
  for (const l of pool.opexLines) { const v = glAnnualForSpec(gl, scheduleAccounts(l.glAccount, schedule).join(",")); if (v != null) byAccount[l.glAccount] = v; }
  const ret = glAnnualForSpec(gl, pool.retAccount);
  if (ret != null) byAccount[pool.retAccount] = ret;
  let through = 0;
  for (const nets of Object.values(gl.monthly) as number[][]) nets.forEach((n, i) => { if (n) through = Math.max(through, i + 1); });
  const snowLine = pool.opexLines.find((l) => isSnowAccount(l.glAccount, l.label));
  const snowMonths = snowLine ? (gl.monthly as Record<string, number[]>)[snowLine.glAccount] : undefined;
  const occ = await monthlyOccupancy(code, year);
  const avg = occ.length ? occ.reduce((a, b) => a + b, 0) / occ.length : null;
  const source: GlYearSource = { year, byAccount, through, factor: grossUpFactor(code, occ), avgOccupancy: avg != null ? Math.round(avg * 10000) / 10000 : null, ...(snowMonths ? { snowMonths } : {}) };
  return { pool: poolWithGlYear(pool, source), source };
}
