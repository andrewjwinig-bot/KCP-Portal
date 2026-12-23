// WHAT A LASER STATEMENT IMPORT CHANGED — AND WHAT LOOKS WRONG IN IT (owner,
// 12/2026: "do the same for the laser statement import … this is just to help
// catch potential errors and duplicates").
//
// Every tenant in the file is checked, and the checks lead:
//   • DUPLICATE — the same kind of charge for the same amount billed twice in
//     one month (rent keyed twice), or the same suite printed twice in the file.
//   • DOESN'T TIE — the lines don't add to the balance Skyline printed.
//   • OVER THE ROLL — this month's rent / CAM / RET / INS / U&O charges come to
//     more than the rent roll's monthly figures for the suite. Only OVER: the
//     report lists open items, so a charge already paid has dropped off and
//     "under" means nothing.
//   • OFF THE ROLL — billed this month on a suite the rent roll shows vacant or
//     leased to someone else (a former occupant, `-FO`, is never this).
// Then what moved: each tenant against their statement on file just before —
// this month's earlier import if there was one, else the latest month before —
// balance before → now, the lines that came on and the lines that went (paid,
// or reversed), and tenants of a property the file covers whole who dropped off
// it (paid in full). Only tenants in the file (and those it cleared) are
// listed; a tenant with nothing changed and nothing wrong is not.
//
// Pure — no storage, no I/O.

import { sameTenant } from "@/lib/leasing/confirmedMoveouts";
import type { ChargeCategory, StatementCharge, StatementRun, TenantStatement } from "./types";

export type StatementIssueKind = "duplicate" | "untied" | "over-roll" | "off-roll";
export type StatementIssue = { kind: StatementIssueKind; text: string };

export type StatementLine = { date: string | null; description: string; amount: number };

export type TenantChangeKind = "new" | "changed" | "cleared" | "same";

export type TenantStatementChange = {
  unitRef: string;
  propertyCode: string;
  tenant: string;
  kind: TenantChangeKind;
  /** Balance on the statement compared with — null when none was on file. */
  before: number | null;
  after: number;
  /** The period the "before" came from. */
  comparedWith: string | null;
  added: StatementLine[];
  removed: StatementLine[];
  issues: StatementIssue[];
};

export type StatementChanges = {
  at: string;
  by: string | null;
  period: string;
  files: string[];
  /** Tenants in the file(s). */
  checked: number;
  tenants: TenantStatementChange[];
};

type RollUnit = {
  unitRef: string; occupantName: string; isVacant?: boolean; amenity?: unknown;
  baseRent?: number; opexMonth?: number; reTaxMonth?: number; otherMonth?: number;
};
type Roll = { properties?: { propertyCode: string; units?: RollUnit[] }[] } | null | undefined;

const r2 = (n: number) => Math.round(n * 100) / 100;
const usd = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const usd0 = (n: number) => `${n < 0 ? "−" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;
const md = (iso: string | null) => {
  if (!iso) return "undated";
  const [y, m, d] = iso.split("-").map(Number);
  return `${m}/${d}/${String(y).slice(2)}`;
};
const monthName = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
};
const isFormer = (s: TenantStatement) => /-FO$/i.test(s.unitRef) || /-FO$/i.test(s.skylineUnitRef ?? "");
const lineKey = (c: StatementCharge) => `${c.dateISO ?? ""}|${c.description.trim().toLowerCase()}|${c.amount.toFixed(2)}`;
const lineOf = (c: StatementCharge): StatementLine => ({ date: c.dateISO, description: c.description, amount: c.amount });

/** Charges the rent roll bills every month. */
const ROLL_CATEGORIES: ReadonlySet<ChargeCategory> = new Set(["rent", "cam", "insurance", "ret", "uando"]);
/** Over the roll by at least this much, and 10%, before it is said. */
const OVER_ROLL_MIN = 100;
const OVER_ROLL_SHARE = 0.1;
const CATEGORY_WORD: Record<ChargeCategory, string> = {
  rent: "Rent", cam: "CAM", insurance: "Insurance", ret: "RE tax", uando: "U&O", utilities: "Utilities", credit: "Credit", other: "Other",
};

/** The same kind of charge for the same amount twice in one month. */
export function duplicateCharges(st: TenantStatement): StatementIssue[] {
  const groups = new Map<string, StatementCharge[]>();
  for (const c of st.charges) {
    if (!c.dateISO || c.amount <= 0 || c.category === "credit") continue;
    const k = `${c.dateISO.slice(0, 7)}|${c.category}|${c.amount.toFixed(2)}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(c);
  }
  const out: StatementIssue[] = [];
  for (const [k, cs] of groups) {
    if (cs.length < 2) continue;
    const ym = k.slice(0, 7);
    const names = [...new Set(cs.map((c) => c.description.trim()))];
    out.push({
      kind: "duplicate",
      text: `${names.join(" / ")} ${usd(cs[0].amount)} billed ${cs.length}× in ${monthName(ym)} (${cs.map((c) => md(c.dateISO)).join(", ")}) — possible duplicate`,
    });
  }
  return out;
}

/** The suite's line on the roll, and whether the roll covers its property. */
function rollLine(roll: Roll, st: TenantStatement): { covered: boolean; unit: RollUnit | null } {
  const p = (roll?.properties ?? []).find((x) => String(x.propertyCode).toUpperCase() === st.propertyCode.toUpperCase());
  if (!p) return { covered: false, unit: null };
  const ref = st.unitRef.toUpperCase();
  return { covered: true, unit: (p.units ?? []).find((u) => String(u.unitRef).toUpperCase() === ref) ?? null };
}
const occupied = (u: RollUnit) => !u.isVacant && !u.amenity && !!u.occupantName && !/^vacant\b/i.test(u.occupantName.trim());

/** Checks against the rent roll as of the statement month. */
export function rollIssues(st: TenantStatement, period: string, roll: Roll): StatementIssue[] {
  if (isFormer(st)) return [];
  const billed = st.charges.filter((c) => c.amount > 0 && c.dateISO?.startsWith(period) && ROLL_CATEGORIES.has(c.category) && !c.reconYear);
  const total = r2(billed.reduce((a, c) => a + c.amount, 0));
  if (total <= 0) return [];
  const { covered, unit } = rollLine(roll, st);
  if (!covered) return [];
  const when = monthName(period);
  if (!unit) return [{ kind: "off-roll", text: `Billed ${usd0(total)} in ${when}, but the suite is not on the rent roll` }];
  if (!occupied(unit)) return [{ kind: "off-roll", text: `Billed ${usd0(total)} in ${when}, but the rent roll shows the suite vacant` }];
  if (!sameTenant(unit.occupantName, st.tenantName)) {
    return [{ kind: "off-roll", text: `Billed ${usd0(total)} in ${when}, but the rent roll shows ${unit.occupantName} in the suite` }];
  }
  const monthly = r2((unit.baseRent || 0) + (unit.opexMonth || 0) + (unit.reTaxMonth || 0) + (unit.otherMonth || 0));
  const over = r2(total - monthly);
  if (over >= OVER_ROLL_MIN && over >= monthly * OVER_ROLL_SHARE) {
    const by = [...new Set(billed.map((c) => CATEGORY_WORD[c.category]))].join(", ");
    return [{ kind: "over-roll", text: `${when} charges ${usd0(total)} (${by}) vs ${usd0(monthly)}/mo on the rent roll — ${usd0(over)} more` }];
  }
  return [];
}

/** Lines on `now` that were not on `was`, and the reverse — as a multiset, so a
 *  charge that now appears twice shows once as new. */
function lineDiff(was: StatementCharge[], now: StatementCharge[]): { added: StatementLine[]; removed: StatementLine[] } {
  const left = new Map<string, StatementCharge[]>();
  for (const c of was) (left.get(lineKey(c)) ?? left.set(lineKey(c), []).get(lineKey(c))!).push(c);
  const added: StatementLine[] = [];
  for (const c of now) {
    const bucket = left.get(lineKey(c));
    if (bucket?.length) bucket.pop();
    else added.push(lineOf(c));
  }
  const removed = [...left.values()].flat().map(lineOf);
  return { added, removed };
}

/** Compare an upload with the statements on file just before it. `runs` is the
 *  store as it stood BEFORE the import (any order). */
export function diffStatements(opts: {
  incoming: TenantStatement[];
  runs: StatementRun[];
  period: string;
  /** Properties the upload covers whole — their absent tenants were cleared. */
  wholeProperties: string[];
  roll?: Roll;
  meta: { at: string; by: string | null; file: string };
}): StatementChanges {
  const { incoming, period, roll, meta } = opts;
  const earlierFirst = [...opts.runs].filter((r) => r.period <= period).sort((a, b) => b.period.localeCompare(a.period));
  const same = earlierFirst.find((r) => r.period === period);
  const priorFor = (unitRef: string): { st: TenantStatement; period: string } | null => {
    for (const r of earlierFirst) {
      const st = r.statements.find((s) => s.unitRef === unitRef);
      if (st) return { st, period: r.period };
    }
    return null;
  };

  const seen = new Map<string, number>();
  for (const s of incoming) seen.set(s.unitRef, (seen.get(s.unitRef) ?? 0) + 1);

  const tenants: TenantStatementChange[] = [];
  const done = new Set<string>();
  for (const st of incoming) {
    if (done.has(st.unitRef)) continue;
    done.add(st.unitRef);
    const issues: StatementIssue[] = [];
    if ((seen.get(st.unitRef) ?? 0) > 1) issues.push({ kind: "duplicate", text: `Printed ${seen.get(st.unitRef)}× in the file — only the last copy is kept` });
    issues.push(...duplicateCharges(st));
    if (!st.tiesOut) issues.push({ kind: "untied", text: `The lines add to ${usd(st.chargeTotal)}; Skyline printed ${usd(st.reportedBalance)}` });
    issues.push(...rollIssues(st, period, roll));

    const prior = priorFor(st.unitRef);
    const after = r2(st.chargeTotal);
    if (!prior) {
      tenants.push({ unitRef: st.unitRef, propertyCode: st.propertyCode, tenant: st.tenantName, kind: "new", before: null, after, comparedWith: null,
        added: st.charges.map(lineOf), removed: [], issues });
      continue;
    }
    const { added, removed } = lineDiff(prior.st.charges, st.charges);
    const before = r2(prior.st.chargeTotal);
    const moved = added.length > 0 || removed.length > 0 || Math.abs(after - before) >= 0.005;
    if (!moved && !issues.length) continue;
    tenants.push({ unitRef: st.unitRef, propertyCode: st.propertyCode, tenant: st.tenantName, kind: moved ? "changed" : "same",
      before, after, comparedWith: prior.period, added, removed, issues });
  }

  // Paid in full: a tenant of a property the file covers whole, on this month
  // before, with a balance, and not on the file.
  const whole = new Set(opts.wholeProperties.map((c) => c.toUpperCase()));
  for (const was of same?.statements ?? []) {
    if (done.has(was.unitRef) || !whole.has(was.propertyCode.toUpperCase()) || isFormer(was)) continue;
    if (was.noOpenItems && was.chargeTotal === 0) continue;
    tenants.push({ unitRef: was.unitRef, propertyCode: was.propertyCode, tenant: was.tenantName, kind: "cleared",
      before: r2(was.chargeTotal), after: 0, comparedWith: period, added: [], removed: was.charges.map(lineOf), issues: [] });
  }

  return { at: meta.at, by: meta.by, period, files: [meta.file], checked: done.size, tenants: sortTenants(tenants) };
}

function sortTenants(ts: TenantStatementChange[]): TenantStatementChange[] {
  return [...ts].sort((a, b) =>
    (b.issues.length ? 1 : 0) - (a.issues.length ? 1 : 0)
    || a.propertyCode.localeCompare(b.propertyCode)
    || a.unitRef.localeCompare(b.unitRef, undefined, { numeric: true }));
}

/** Fold a later file of the same import into the changes kept so far — several
 *  building PDFs are one import. A later entry for a tenant replaces theirs. */
export function combineStatementChanges(a: StatementChanges | null | undefined, b: StatementChanges): StatementChanges {
  if (!a || a.period !== b.period) return b;
  const by = new Map(a.tenants.map((t) => [t.unitRef, t]));
  for (const t of b.tenants) by.set(t.unitRef, t);
  return {
    at: b.at, by: b.by, period: b.period,
    files: [...a.files, ...b.files.filter((f) => !a.files.includes(f))],
    checked: a.checked + b.checked,
    tenants: sortTenants([...by.values()]),
  };
}

/** One import is the files that land within this long of each other, by the same person. */
export const SAME_IMPORT_MS = 15 * 60 * 1000;
export function sameImport(a: StatementChanges | null | undefined, b: StatementChanges): boolean {
  return !!a && a.period === b.period && (a.by ?? "") === (b.by ?? "")
    && Math.abs(Date.parse(b.at) - Date.parse(a.at)) <= SAME_IMPORT_MS;
}
