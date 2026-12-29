// Runs the back-test (backtest.ts) for every office building's closed year.
// The SENT reconciliation is the recon as loaded (the workbook's pool, escrow
// and roster); the AUTOMATED one keeps the same tenants and terms (so a gap is
// the data, not the methodology) and swaps in the GL's expenses, the gross-up
// off the year's occupancy and the GL's escrow. The tenant list the rolls would
// have built is compared on its own.

import "server-only";
import { listJSON } from "@/lib/storage";
import { snapshotMonthKey } from "@/lib/rentroll/snapshot";
import { assembledGl } from "@/lib/financials/operating-statements/statementStore";
import { glAnnualForSpec } from "../retail/loadResult";
import { loadEscrowFromGl } from "../escrowGlLoad";
import { tenantsForYear } from "../draftYear";
import { sameTenant } from "@/lib/leasing/confirmedMoveouts";
import { reconcileBuilding } from "./compute";
import { OFFICE_RECON_FIXTURES } from "./registry";
import { officeReconInputs } from "./loadResult";
import { monthlyOccupancy } from "./glYearLoad";
import { grossUpFactor, poolWithGlYear, scheduleAccounts } from "./glYear";
import { compareLines, compareTenants, ties, workbookFactor, type BacktestBuilding } from "./backtest";

export async function backtestOffice(code: string, year: number): Promise<BacktestBuilding | null> {
  const fx = OFFICE_RECON_FIXTURES[code];
  if (!fx?.byYear[year]) return null;
  const inputs = await officeReconInputs(code, year);
  if (!inputs) return null;
  const sent = reconcileBuilding(inputs.pool, inputs.tenants, year);

  const gl = await assembledGl(code, year).catch(() => null);
  let through = 0;
  if (gl) for (const nets of Object.values(gl.monthly) as number[][]) nets.forEach((n, i) => { if (n) through = Math.max(through, i + 1); });
  const glByAccount: Record<string, number> = {};
  if (gl) {
    const schedule = inputs.pool.opexLines.map((l) => l.glAccount);
    for (const l of inputs.pool.opexLines) glByAccount[l.glAccount] = glAnnualForSpec(gl, scheduleAccounts(l.glAccount, schedule).join(",")) ?? 0;
    glByAccount[inputs.pool.retAccount] = glAnnualForSpec(gl, inputs.pool.retAccount) ?? 0;
  }
  const occ = await monthlyOccupancy(code, year).catch(() => [] as number[]);
  const avg = occ.length ? occ.reduce((a, b) => a + b, 0) / occ.length : null;
  const factor = grossUpFactor(code, occ);

  const roster = inputs.reconYear.roster.filter((u) => !u.isVacant && !inputs.reconYear.excludedUnits?.[u.unitRef]);
  const esc = await loadEscrowFromGl(code, year, roster.map((u) => ({ unitRef: u.unitRef, name: u.occupantName, from: u.leaseFrom, to: u.movedOut ?? null }))).catch(() => null);

  // The automated year: same tenants and terms; the GL's expenses and escrow.
  const autoPool = gl ? poolWithGlYear(inputs.pool, { year, byAccount: glByAccount, through, factor, avgOccupancy: avg }, { replace: true }) : inputs.pool;
  const autoTenants = inputs.tenants.map((t) => {
    const g = esc?.status === "ok" ? esc.result?.byUnit[t.unitRef] : undefined;
    return g ? { ...t, opexEscrow: Math.round(g.cam + g.ins), retEscrow: Math.round(g.ret) } : t;
  });
  const auto = reconcileBuilding(autoPool, autoTenants, year);

  // The tenants the year's rolls would have given, against the sent roster.
  const snaps = (await listJSON("rentroll-history", { fresh: true }).catch(() => [])) as { reportTo?: string; uploadedAt?: string; properties?: never[] }[];
  const rollMonths = new Set(snaps.map((s) => snapshotMonthKey(s)).filter((k) => k.startsWith(`${year}-`))).size;
  const fromRolls = rollMonths ? tenantsForYear(snaps, [code], year) : [];
  const missing = rollMonths ? roster.filter((u) => !fromRolls.some((t) => t.unitRef === u.unitRef && sameTenant(t.name, u.occupantName))).map((u) => ({ unitRef: u.unitRef, name: u.occupantName })) : [];
  const extra = fromRolls.filter((t) => !roster.some((u) => u.unitRef === t.unitRef && sameTenant(t.name, u.occupantName)) && !inputs.reconYear.excludedUnits?.[t.unitRef]).map((t) => ({ unitRef: t.unitRef, name: t.name }));

  const b: BacktestBuilding = {
    code, name: fx.name, year,
    gl: !gl ? "no-gl" : through >= 12 ? "ok" : "partial",
    glThrough: through,
    escrow: (esc?.status ?? "no-gl") as BacktestBuilding["escrow"],
    lines: gl ? compareLines(inputs.pool, year, glByAccount) : [],
    factor: { workbook: workbookFactor(inputs.pool, year), auto: factor, avgOccupancy: avg != null ? Math.round(avg * 10000) / 10000 : null, months: occ.length },
    roster: { missing, extra, rollMonths },
    tenants: gl ? compareTenants(sent, auto) : [],
    ties: false,
  };
  b.ties = ties(b);
  return b;
}

/** Every office building, the closed year. */
export async function backtestAllOffice(year: number): Promise<BacktestBuilding[]> {
  const out: BacktestBuilding[] = [];
  for (const code of Object.keys(OFFICE_RECON_FIXTURES)) {
    const b = await backtestOffice(code, year).catch(() => null);
    if (b) out.push(b);
  }
  return out;
}
