// ESCROW BILLED, READ FROM THE GL (owner, 12/2026: "Escrow billed should be
// pulled … don't you have everything you need?").
//
// Every CAM / RET / insurance estimate Skyline bills posts to the property's
// reimbursement accounts (4910 / 4920 / 4930) with the tenant's suite in the
// charge — the same evidence the operating statement's rent check reads every
// month. So a tenant's escrow billed for the year is the sum of those charges
// on their suite, LESS the prior year's year-end true-ups (YEC / RER / YEI,
// posted 4/30 — last year's reconciliation, not this year's escrow).
//
// Pure: the loader (`escrowGlLoad.ts`) hands in the transactions, the masks
// (read off the property's own statement mapping) and an identifier.

export type EscrowCategory = "cam" | "ins" | "ret";
export const ESCROW_CATEGORIES: EscrowCategory[] = ["cam", "ins", "ret"];

export type EscrowTx = {
  month: number;
  date: string | null;
  description: string;
  ref: string;
  vendor?: string;
  amount: number;
};

export type EscrowAmounts = Record<EscrowCategory, number>;
const zero = (): EscrowAmounts => ({ cam: 0, ins: 0, ret: 0 });

/** A recon true-up, not an estimate billed: kept out of escrow. Same wording
 *  the rent check skips. */
export const YEAR_END_TRUE_UP = /year[\s-]*end|reconcil|\b(?:YEC|RER|YEI)\b|true[\s-]*up/i;

/** The months of the year a roster tenant's suite was theirs. A charge on the
 *  suite outside it belongs to the tenant before or after them. */
export type LeaseWindow = { fromMonth: number; toMonth: number };

/** "M/D/YYYY" or ISO → the month it falls in for `year`, clamped: a date
 *  before the year is January, after it December. Null = no date. */
export function monthInYear(d: string | null | undefined, year: number, end: boolean): number | null {
  if (!d) return null;
  const s = String(d).trim();
  let y: number, m: number;
  const us = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (us) { y = Number(us[3]); m = Number(us[1]); }
  else if (iso) { y = Number(iso[1]); m = Number(iso[2]); }
  else return null;
  if (y < year) return end ? 0 : 1;
  if (y > year) return end ? 12 : 13;
  return m;
}

export function leaseWindow(from: string | null | undefined, to: string | null | undefined, year: number): LeaseWindow {
  return { fromMonth: monthInYear(from, year, false) ?? 1, toMonth: monthInYear(to, year, true) ?? 12 };
}

export type EscrowGlResult = {
  byUnit: Record<string, EscrowAmounts>;
  /** Charges on a roster suite in months the tenant wasn't there. */
  outside: Record<string, EscrowAmounts>;
  /** Charges that name no suite — reported, never guessed onto a tenant. */
  unplaced: { amounts: EscrowAmounts; lines: { account: string; month: number; description: string; amount: number }[] };
  /** Year-end true-ups left out. */
  trueUps: EscrowAmounts;
  /** Bills sent straight to a tenant for something their lease keeps out of
   *  CAM (snow — snowDirect.ts), by suite. Never escrow: crediting one against
   *  the reconciliation would hand the money back. */
  direct: Record<string, number>;
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Sum each roster suite's escrow by category.
 * @param byAccount  the year's GL transactions by account
 * @param categoryOf the account → category (null = not an escrow account)
 * @param unitOf     the suite a charge is on (canonical ref), or null
 * @param windows    each roster suite's lease months this year
 * @param isDirect   true for a bill that is not an estimate (direct snow)
 */
export function escrowFromTransactions(
  byAccount: Record<string, EscrowTx[]>,
  categoryOf: (account: string) => EscrowCategory | null,
  unitOf: (account: string, t: EscrowTx) => string | null,
  windows: Record<string, LeaseWindow>,
  isDirect: (unit: string, t: EscrowTx) => boolean = () => false,
): EscrowGlResult {
  const byUnit: Record<string, EscrowAmounts> = {};
  const outside: Record<string, EscrowAmounts> = {};
  const unplaced = { amounts: zero(), lines: [] as EscrowGlResult["unplaced"]["lines"] };
  const trueUps = zero();
  const direct: Record<string, number> = {};
  for (const unit of Object.keys(windows)) byUnit[unit] = zero();

  for (const [account, txs] of Object.entries(byAccount)) {
    const cat = categoryOf(account);
    if (!cat) continue;
    for (const t of txs) {
      // Revenue posts as a credit: a billed estimate is a negative GL amount.
      const amount = -(Number(t.amount) || 0);
      if (!amount) continue;
      if (YEAR_END_TRUE_UP.test(`${t.description ?? ""} ${t.ref ?? ""}`)) { trueUps[cat] += amount; continue; }
      const unit = unitOf(account, t);
      if (!unit) {
        unplaced.amounts[cat] += amount;
        unplaced.lines.push({ account, month: t.month, description: t.description, amount: r2(amount) });
        continue;
      }
      if (isDirect(unit, t)) { direct[unit] = r2((direct[unit] ?? 0) + amount); continue; }
      const w = windows[unit];
      if (!w) continue; // a suite not on this recon (vacant all year, another pot)
      if (t.month < w.fromMonth || t.month > w.toMonth) {
        (outside[unit] ??= zero())[cat] += amount;
        continue;
      }
      byUnit[unit][cat] += amount;
    }
  }
  const round = (a: EscrowAmounts) => { for (const c of ESCROW_CATEGORIES) a[c] = r2(a[c]); return a; };
  Object.values(byUnit).forEach(round);
  Object.values(outside).forEach(round);
  round(unplaced.amounts);
  round(trueUps);
  return { byUnit, outside, unplaced, trueUps, direct };
}

/** Within a dollar per category — the keyed figures are whole dollars. */
export const ESCROW_TIE_TOL = 1;

export type EscrowCompareRow = {
  unitRef: string;
  name: string;
  keyed: EscrowAmounts;
  gl: EscrowAmounts;
  diff: EscrowAmounts;
  ties: boolean;
  /** Billed on the suite outside the tenant's months (another tenant's). */
  outside?: EscrowAmounts;
};

/** Office tenants pay insurance inside operating expenses: fold INS into CAM
 *  on both sides so a charge coded 4930 still counts toward their op ex. */
export function compareEscrow(
  rows: { unitRef: string; name: string; keyed: EscrowAmounts }[],
  gl: EscrowGlResult,
  opts: { foldInsIntoCam?: boolean } = {},
): EscrowCompareRow[] {
  return rows.map((r) => {
    const g = { ...(gl.byUnit[r.unitRef] ?? zero()) };
    const k = { ...r.keyed };
    if (opts.foldInsIntoCam) { g.cam = r2(g.cam + g.ins); g.ins = 0; k.cam = r2(k.cam + k.ins); k.ins = 0; }
    const diff = zero();
    for (const c of ESCROW_CATEGORIES) diff[c] = r2(k[c] - g[c]);
    const ties = ESCROW_CATEGORIES.every((c) => Math.abs(diff[c]) <= ESCROW_TIE_TOL);
    const outside = gl.outside[r.unitRef];
    return { unitRef: r.unitRef, name: r.name, keyed: k, gl: g, diff, ties, ...(outside ? { outside } : {}) };
  });
}
