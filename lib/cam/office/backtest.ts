// THE BACK-TEST (owner, 12/17/26: "make sure were really doing it all right
// … easier faster and more accurate than ever before"). A closed year re-run
// the AUTOMATED way — expenses off the GL, the 95% gross-up off the year's
// occupancy, escrow off the GL, the tenants off the year's rent rolls — beside
// the reconciliation as it was SENT (the workbook), tenant by tenant, every
// difference with its cause. A building that ties proves the method; one that
// doesn't says exactly where the method or the workbook went its own way.
// Pure: the loader (backtestLoad.ts) supplies both reconciliations.

import type { BuildingReconResult, OfficeExpensePool } from "./types";

export type BacktestLine = { account: string; label: string; workbook: number; gl: number; diff: number };
export type BacktestTenant = {
  unitRef: string;
  name: string;
  /** Balance due (CAM + RET, after escrow) as sent, and the automated way. */
  workbook: number;
  auto: number;
  diff: number;
  /** In words, largest first: what moved it. */
  causes: string[];
};
export type BacktestBuilding = {
  code: string;
  name: string;
  year: number;
  /** "ok" — a full year of GL; else why the comparison is partial or impossible. */
  gl: "ok" | "partial" | "no-gl";
  glThrough: number;
  escrow: "ok" | "partial" | "no-gl" | "no-detail" | "cash-basis";
  lines: BacktestLine[];
  factor: { workbook: number | null; auto: number | null; avgOccupancy: number | null; months: number };
  roster: { missing: { unitRef: string; name: string }[]; extra: { unitRef: string; name: string }[]; rollMonths: number };
  tenants: BacktestTenant[];
  /** Every tenant within $5 and every line within $5 — the method reproduces the year. */
  ties: boolean;
};

const TOL = 5;
const r0 = (n: number) => Math.round(n);
const usd = (n: number) => "$" + Math.abs(r0(n)).toLocaleString("en-US");
const signed = (n: number) => (n >= 0 ? "+" : "-") + usd(n);

/** The workbook's gross-up factor for a year: a "-95" line over its raw line. */
export function workbookFactor(pool: OfficeExpensePool, year: number): number | null {
  const y = String(year);
  for (const l of pool.opexLines) {
    if (!l.grossUpAccount) continue;
    const raw = pool.values[l.glAccount]?.[y], gu = pool.values[l.grossUpAccount]?.[y];
    if (raw && gu) return Math.round((gu / raw) * 1000) / 1000;
  }
  return null;
}

/** Each schedule line: the workbook's year beside the GL's. */
export function compareLines(pool: OfficeExpensePool, year: number, glByAccount: Record<string, number>): BacktestLine[] {
  const y = String(year);
  const rows = [...pool.opexLines.map((l) => ({ account: l.glAccount, label: l.label })), { account: pool.retAccount, label: pool.retLabel || "Real Estate Taxes" }];
  return rows.map((r) => {
    const workbook = r0(pool.values[r.account]?.[y] ?? 0), gl = r0(glByAccount[r.account] ?? 0);
    return { ...r, workbook, gl, diff: gl - workbook };
  });
}

const balanceOf = (t: BuildingReconResult["tenants"][number]) => t.opexBalance + t.retBalance;

/** Tenant by tenant: the sent balance beside the automated one, and why. */
export function compareTenants(sent: BuildingReconResult, auto: BuildingReconResult): BacktestTenant[] {
  const out: BacktestTenant[] = [];
  for (const w of sent.tenants) {
    const a = auto.tenants.find((x) => x.unitRef === w.unitRef);
    if (!a) continue;
    const diff = r0(balanceOf(a) - balanceOf(w));
    const causes: { at: number; text: string }[] = [];
    const esc = (a.opexEscrow + a.retEscrow) - (w.opexEscrow + w.retEscrow);
    if (Math.abs(esc) >= TOL) causes.push({ at: Math.abs(esc), text: `Escrow billed ${usd(w.opexEscrow + w.retEscrow)} sent, ${usd(a.opexEscrow + a.retEscrow)} on the GL` });
    const opex = a.opexAmountDue - w.opexAmountDue;
    if (Math.abs(opex) >= TOL) causes.push({ at: Math.abs(opex), text: `CAM due ${signed(opex)} (expenses or gross-up)` });
    const ret = a.retAmountDue - w.retAmountDue;
    if (Math.abs(ret) >= TOL) causes.push({ at: Math.abs(ret), text: `RET due ${signed(ret)}` });
    out.push({ unitRef: w.unitRef, name: w.name, workbook: r0(balanceOf(w)), auto: r0(balanceOf(a)), diff, causes: causes.sort((x, y) => y.at - x.at).map((c) => c.text) });
  }
  return out.sort((x, y) => Math.abs(y.diff) - Math.abs(x.diff));
}

export function ties(b: Pick<BacktestBuilding, "lines" | "tenants" | "gl">): boolean {
  return b.gl === "ok" && b.lines.every((l) => Math.abs(l.diff) <= TOL) && b.tenants.every((t) => Math.abs(t.diff) <= TOL);
}
