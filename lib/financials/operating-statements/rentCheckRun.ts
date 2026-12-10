// Running the rent-roll check — the shared path, so the "?" on a statement
// line and the table inside the modal cannot disagree about whether a suite
// ties. Both call `runRentCheck`; the route that serves the modal is a thin
// wrapper over it.

/** Properties kept on the CASH basis: revenue posts when paid, so the
 *  billing check never judges them. 8200 Trust #4 (owner, 12/9/26). */
export const CASH_BASIS_PROPERTIES: ReadonlySet<string> = new Set(["8200"]);
import { isQuarterlyCharge } from "@/lib/cam/retail/quarterly";
import { getGl, getTransactions, assembledTransactions } from "./statementStore";
import { accountMatchesMask } from "./mask";
import { directoryFromRoll, canonicalUnitRef, type TenantDirectory } from "./tenants";
import { identifyTx } from "./txUnits";
import { rentCheck, basisForLine, BASIS_LABEL, type RentCheckUnit, type RentCheckBasis, type RentCheckResult, type RentCheckStatus } from "./rentCheck";
import { getJSON, listJSON } from "@/lib/storage";
import { rollAsOf } from "@/lib/rentroll/current";
import { snapshotMonthKey } from "@/lib/rentroll/snapshot";
import type { RentRollData } from "@/lib/rentroll/parseRentRollExcel";

/**
 * WHICH ROLL, AND FROM WHERE.
 *
 * The rent roll HISTORY, not the stored "current" pointer. The pointer is a
 * copy that is only rewritten when someone opens the Rent Roll page, so after
 * a re-import (or a parser fix) it can carry figures the Rent Roll page no
 * longer shows. 1100's August: the Rent Roll page read Ferry Good Treats at
 * $2,000, the pointer still had $0, and the statement called the correctly
 * billed $2,000 "UNEXPECTED". Reading the snapshots the page itself composes
 * from makes the two impossible to disagree.
 *
 * And the roll AS OF THE STATEMENT'S MONTH (`rollAsOf`): an August statement
 * is checked against the August roll, so importing September's cannot move
 * August's expectation.
 */
export type RentCheckShared = {
  snapshots: RentRollData[];
  /** Per month key — the roll and its tenant directory, built once. */
  byMonth: Map<string, { rentroll: RentRollData; dir: TenantDirectory; checkable: Set<string> } | null>;
};

/**
 * A ROLL CAN ONLY JUDGE A MONTH IT IS CLOSE TO (12/9/26 audit). `rollAsOf`
 * answers a month BEFORE any snapshot with the EARLIEST roll, so a January
 * statement was checked against an October roll: every escalation since read
 * as "short", every tenant gone since as "unexpected". A property is checked
 * in a month only when a roll carrying it is dated that month or the month
 * before — and a January only by a roll of that year, since the year's new
 * CAM / RET estimates start in January.
 */
export function checkableProperties(snapshots: RentRollData[], monthKey: string): Set<string> {
  const [y, m] = monthKey.split("-").map(Number);
  const prior = m === 1 ? null : `${y}-${String(m - 1).padStart(2, "0")}`;
  const ok = new Set<string>();
  for (const s of snapshots) {
    const k = snapshotMonthKey(s as any);
    if (k !== monthKey && k !== prior) continue;
    for (const p of s.properties ?? []) ok.add(String(p.propertyCode).toUpperCase());
  }
  return ok;
}

/** A recon true-up, not a monthly charge: the rent roll has no column for it. */
export const YEAR_END_ADJUSTMENT = /year[\s-]*end|reconcil|\b(?:YEC|RER|YEI)\b|true[\s-]*up/i;

/** Loaded once per request and handed to every line, rather than per line. */
export type RentCheckContext = {
  shared: RentCheckShared;
  byAccount: Record<string, { month: number; amount: number; date: string | null; description: string; ref: string }[]>;
};

/**
 * The parts that are the same for every property. Split out because the
 * cross-property Review asks this question of thirteen properties in one
 * pass, and re-reading the history for each of them is thirteen times the
 * work for one answer. Null when there is no rent roll — the check simply
 * doesn't run.
 */
export async function loadRentCheckShared(): Promise<RentCheckShared | null> {
  let snapshots = ((await listJSON("rentroll-history")) ?? []) as RentRollData[];
  snapshots = snapshots.filter((s) => s && Array.isArray(s.properties));
  if (!snapshots.length) {
    // Before any history existed the pointer was the only copy.
    const legacy = (await getJSON("rentroll", "current")) as RentRollData | null;
    if (!legacy) return null;
    snapshots = [legacy];
  }
  return { snapshots, byMonth: new Map() };
}

/** The roll (and directory) a statement month is checked against. */
export function rollForMonth(shared: RentCheckShared, year: number, period: number) {
  const key = `${year}-${String(period).padStart(2, "0")}`;
  if (!shared.byMonth.has(key)) {
    const rentroll = rollAsOf(shared.snapshots, key);
    shared.byMonth.set(key, rentroll ? { rentroll, dir: directoryFromRoll(rentroll), checkable: checkableProperties(shared.snapshots, key) } : null);
  }
  return shared.byMonth.get(key)!;
}

/** Null when there is no rent roll — the check simply doesn't run. */
export async function loadRentCheckContext(
  key: string,
  year: number,
  versionId?: string | null,
  shared?: RentCheckShared | null,
): Promise<RentCheckContext | null> {
  const base = shared ?? (await loadRentCheckShared());
  if (!base) return null;
  const byAccount = versionId
    ? await (async () => { const v = await getGl(versionId); return v ? getTransactions(v.id) : {}; })()
    : await assembledTransactions(key, year);
  return { shared: base, byAccount } as RentCheckContext;
}

export function runRentCheck(ctx: RentCheckContext, opts: {
  property: string | null;
  year: number;
  period: number;
  scope: "month" | "ytd";
  mask: string;
  sign: 1 | -1;
  basis: RentCheckBasis;
  /** Raising a flag: only months a roll is close to (`checkableProperties`). */
  judge?: boolean;
}): RentCheckResult & { properties: string[]; leasedNext?: string[] } {
  const { property, year, period, scope, mask, sign, basis } = opts;
  const { byAccount } = ctx;
  const resolved = rollForMonth(ctx.shared, year, period);
  if (!resolved) return { ...rentCheck({ year, period, scope, units: [], billedByUnit: {}, basis }), properties: [] };
  const { rentroll, dir, checkable } = resolved;

  // Bill the window, suite by suite. A charge that resolves to no suite is
  // totalled separately — dropping it would make the billed column short and
  // read as a collection problem it isn't.
  const billedByUnit: Record<string, number> = {};
  let unplacedBilled = 0;
  for (const account of Object.keys(byAccount)) {
    if (!accountMatchesMask(mask, account)) continue;
    for (const t of byAccount[account]) {
      if (scope === "month" ? t.month !== period : t.month > period) continue;
      if (YEAR_END_ADJUSTMENT.test(`${t.description ?? ""} ${t.ref ?? ""}`)) continue;
      const amount = t.amount * sign;
      const id = identifyTx(dir, account, t);
      // Only a suite the ACCOUNT or the charge text names is evidence; a
      // name-matched payer is a convenience and must not drive a variance.
      if (id.unit && id.via !== "payer") {
        const ref = canonicalUnitRef(id.unit);
        billedByUnit[ref] = (billedByUnit[ref] ?? 0) + amount;
      } else unplacedBilled += amount;
    }
  }

  // Which properties this line covers: the ones its own charges landed in,
  // plus the statement's property when the rent roll carries it (so a suite
  // that was never billed at all still appears — the finding that matters).
  const codes = new Set<string>();
  for (const ref of Object.keys(billedByUnit)) codes.add(ref.split("-")[0]);
  if (property) {
    const p = property.toUpperCase();
    if (rentroll.properties.some((rp) => rp.propertyCode.toUpperCase() === p)) codes.add(p);
  }

  const units: RentCheckUnit[] = [];
  for (const p of rentroll.properties) {
    if (!codes.has(p.propertyCode.toUpperCase())) continue;
    // A month the roll is not close to is not judged — only for the "!"
    // (scope "month"); the drill-down table still lists the suites.
    if (opts.judge && !checkable.has(p.propertyCode.toUpperCase())) continue;
    // A CASH-BASIS property books revenue only when it is PAID, so its GL can
    // never be read against the rent roll's billing (owner, 12/9/26: 8200 —
    // "revenue will not be recognized until paid").
    if (opts.judge && CASH_BASIS_PROPERTIES.has(p.propertyCode.toUpperCase())) continue;
    for (const u of p.units) {
      // In-house amenity space (training room, conference centre) is occupied
      // for SF accounting but is not a rent-paying tenant.
      if (u.amenity) continue;
      units.push({
        unitRef: canonicalUnitRef(u.unitRef),
        tenant: u.isVacant ? null : (u.occupantName || "").trim() || null,
        isVacant: u.isVacant,
        sqft: u.sqft || null,
        baseRent: u.baseRent || 0,
        opexMonth: u.opexMonth || 0,
        reTaxMonth: u.reTaxMonth || 0,
        otherMonth: u.otherMonth || 0,
        leaseFrom: u.leaseFrom,
        leaseTo: u.leaseTo,
      });
    }
  }

  // A NEW LEASE BILLED BEFORE THE ROLL CAUGHT UP (Marie, 12/2026: 9510-428
  // Boostin' Bowls was billed from July but first appears on the August roll).
  // A suite billed this month that the NEXT month's roll shows occupied is a
  // lease starting, not money on a vacant suite — never flagged.
  const leasedNext: string[] = [];
  if (opts.judge) {
    const next = period === 12 ? rollForMonth(ctx.shared, year + 1, 1) : rollForMonth(ctx.shared, year, period + 1);
    if (next && next.rentroll !== rentroll) {
      const occupied = new Set<string>();
      for (const p of next.rentroll.properties) for (const u of p.units) {
        if (!u.isVacant && (u.occupantName || "").trim()) occupied.add(canonicalUnitRef(u.unitRef));
      }
      for (const ref of Object.keys(billedByUnit)) if (occupied.has(ref)) leasedNext.push(ref);
    }
  }

  return { ...rentCheck({ year, period, scope, units, billedByUnit, unplacedBilled, basis }), properties: [...codes].sort(), leasedNext };
}

// ── The "?" ─────────────────────────────────────────────────────────────────

/**
 * The statuses that are a real BILLING problem.
 *
 * `partial` (a lease starting or ending mid-window, so the real charge is
 * prorated) and `approximate` are expectations we already say we cannot make
 * exactly — flagging them would put a "?" on every new lease. `idle` is
 * nothing due and nothing billed, which is the quiet correct case.
 */
// Billed MORE than the rent roll is not an error on its own (owner, 12/2026:
// "some tenants overpay … we keep track of the credits") — only a suite billed
// short, not at all, or one the roll does not carry.
// A tenant billed SHORT or not at all is NOTED in the line's drill-down, not
// flagged (owner, 12/9/26: "definitely note like differences but not sure we
// need to call it out as a flag … since we take care of that elsewhere" —
// Receivables and Open Credits). Only money posted to a suite the roll shows
// VACANT or does not carry is a flag ("the unexpected in vacancy is a good
// call out").
const MISMATCH: ReadonlySet<RentCheckStatus> = new Set<RentCheckStatus>(["unexpected"]);


const dollars = (v: number) => `$${Math.round(Math.abs(v)).toLocaleString("en-US")}`;

/**
 * Name the suites that do not tie, or null when every one of them does.
 *
 * WHEN THEY ALL TIE THERE IS NOTHING TO SAY — that is the whole point of the
 * check, and a "?" on a line that reconciles perfectly is the noise every rule
 * in `flagRules` exists to avoid.
 *
 * The floor is the house floor (`FLAG_MIN_DOLLARS`) applied to the TOTAL of
 * the untied amounts, not to each one: a single suite $4,667 short clears it,
 * and so does a rate change that left nine suites $60 short each, which is the
 * more interesting of the two and would never clear a per-suite test.
 */
/**
 * A RECOVERY BILLED OFF THE TENANTS' ESTIMATES IS A KNOWN ERROR AT A LOWER BAR
 * (owner: "if the sum of recoveries doesnt match the tenant estimates that would
 * be a ! … we would need to look into that"). CAM / RET / insurance estimates
 * are fixed monthly charges, so the GL should tie to the rent roll's columns to
 * the dollar; $100 of untied estimates across the line is worth looking into,
 * where base rent keeps the general floor.
 */
export const RECOVERY_BILLING_MIN_DOLLARS = 100;

export function billingFlagReason(
  res: RentCheckResult & { leasedNext?: string[] },
  basis: RentCheckBasis,
  minDollars: number,
  maxNamed = 4,
): string | null {
  // A tenant billed by the QUARTER off its own quarterly CAM rec (Wawa at
  // 9510) is not on the rent roll's monthly columns — its quarter posts as one
  // charge the month after, as the rec says. Not a billing error (owner).
  // Only a suite with NO tenant on the roll (vacant, or not carried) is
  // flagged — a charge the roll does not price on an OCCUPIED suite (Petroski
  // renting 7010-210 storage at $750 since 2/2026, owner) is a difference the
  // drill-down notes, not a flag.
  const leasedNext = new Set(res.leasedNext ?? []);
  const off = res.rows.filter((r) => MISMATCH.has(r.status) && !r.tenant && !isQuarterlyCharge(r.unitRef, r.tenant) && !leasedNext.has(r.unitRef));
  if (!off.length) return null;
  const total = off.reduce((s, r) => s + Math.abs(r.variance), 0);
  const floor = basis === "base" ? minDollars : Math.min(minDollars, RECOVERY_BILLING_MIN_DOLLARS);
  if (total < floor) return null;
  const worst = [...off].sort((a, b) => Math.abs(b.variance) - Math.abs(a.variance));
  const named = worst.slice(0, maxNamed)
    .map((r) => `${r.tenant ? `${r.tenant} · ${r.unitRef}` : `${r.unitRef} (vacant)`} ${dollars(r.variance)}`);
  const rest = worst.length - named.length;
  const who = named.join(", ") + (rest > 0 ? `, and ${rest} more` : "");
  const column = BASIS_LABEL[basis].replace(/^Rent roll(\s·\s)?/, "") || "base rent";
  return `Billed on ${off.length === 1 ? "a suite" : `${off.length} suites`} the rent roll shows vacant or doesn't carry (${column}): ${who}`;
}

export { basisForLine };
