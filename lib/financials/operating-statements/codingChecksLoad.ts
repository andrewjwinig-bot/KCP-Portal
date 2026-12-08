// Loads what `codingChecks` reads — the statement's lines (owned accounts,
// same-year budget by month, YTD actual) and two years of GL transactions —
// and KEEPS the result, keyed by the GL uploads and figures it was run on, so
// opening a statement does not re-read every transaction each time. A new GL
// import (or a budget change) changes the fingerprint and it runs again.

import "server-only";
import crypto from "node:crypto";
import { getJSON, storeJSON } from "@/lib/storage";
import { assembledTransactions, listFullGls, getDismissedFlags, type StoredGl } from "./statementStore";
import { lineMonthly, lineOwnedAccounts } from "./lineSeries";
import { claimMapping } from "./mask";
import { codingChecks, type CodingFinding, type CodingLine } from "./codingChecks";
import { payrollFindings, isoPayDate, type PropertyPayroll } from "./payrollPosting";
import { payrollInvoiceNumber } from "@/lib/payroll/invoiceNumber";
import { listJSON } from "@/lib/storage";
import { FUND_BUILDINGS } from "@/lib/financials/cash-analysis/funds";
import type { ResolvedBudget } from "./budgetCrosswalk";
import type { SectionRole } from "./types";
import { glKeysFor } from "@/lib/financials/cash-analysis/funds";

const PREFIX = "financials-coding-checks";
/** Bump when the rules change, so kept results are re-run. */
const RULES_VERSION = 4;

type Mapping = { sections: { name: string; role: SectionRole; lines: { label: string; mask: string }[] }[] };

export function codingLines(
  mapping: Mapping,
  stored: StoredGl,
  storedPY: StoredGl | null,
  budget: ResolvedBudget | null,
  period: number,
): CodingLine[] {
  const masks = mapping.sections.map((s) => s.lines.map((l) => l.mask));
  const budgetAccts = budget ? [...new Set(budget.lines.map((l) => l.glAccount))] : [];
  const budgetClaims = budget ? claimMapping(masks, budgetAccts) : null;
  const out: CodingLine[] = [];
  mapping.sections.forEach((sec, si) => sec.lines.forEach((l, li) => {
    const owned = lineOwnedAccounts(mapping, stored.monthly, sec.name, l.label);
    const ownedPY = storedPY ? lineOwnedAccounts(mapping, storedPY.monthly, sec.name, l.label) : new Set<string>();
    let budgetMonths: number[] | null = null;
    if (budget && budgetClaims) {
      const mine = new Set(budgetClaims[si][li]);
      budgetMonths = new Array(12).fill(0);
      for (const b of budget.lines) {
        if (!mine.has(b.glAccount)) continue;
        for (let m = 0; m < 12; m++) budgetMonths[m] += b.months[m] ?? 0;
      }
    }
    out.push({
      key: `${sec.name}::${l.label}`, section: sec.name, label: l.label, role: sec.role, mask: l.mask,
      accounts: [...new Set([...owned, ...ownedPY])],
      budgetMonths,
      ytdActual: lineMonthly(stored.monthly, l.mask, 1, period, owned).reduce((a, n) => a + n, 0),
    });
  }));
  return out;
}

/** The Payroll Invoicer's saved payrolls, as this property's invoices for the
 *  year — one per pay date (a payroll saved twice keeps its newest save). */
async function propertyPayrolls(code: string, year: number): Promise<PropertyPayroll[]> {
  type Inv = { propertyCode?: string; propertyKey?: string; invoiceNumber?: string; total?: number; lines?: { accCode: string; amount: number }[] };
  const periods = (await listJSON("periods")) as { payDate?: string | null; savedAt?: string; invoices?: Inv[] }[];
  const byDate = new Map<string, { savedAt: string; p: PropertyPayroll }>();
  for (const per of periods) {
    const iso = isoPayDate(per.payDate);
    if (!iso || !iso.startsWith(`${year}-`)) continue;
    const inv = (per.invoices ?? []).find((i) => String(i.propertyCode ?? i.propertyKey ?? "") === code);
    if (!inv || !(Number(inv.total) >= 1)) continue;
    const savedAt = per.savedAt ?? "";
    const prev = byDate.get(iso);
    if (prev && prev.savedAt >= savedAt) continue;
    byDate.set(iso, { savedAt, p: {
      payDate: iso,
      invoiceNumber: inv.invoiceNumber || payrollInvoiceNumber(inv, per.payDate),
      total: Number(inv.total),
      lines: (inv.lines ?? []).map((l) => ({ accCode: String(l.accCode), amount: Number(l.amount) || 0 })),
    } });
  }
  return [...byDate.values()].map((v) => v.p);
}

/**
 * A DISMISSAL TEACHES (owner: "i dont want to waste his time"). Dismissing a
 * finding on its line and month rules out its PATTERN — the same vendor moved
 * the same way, the same new fee — so it is not flagged again in a later
 * month. Read off the statement's own dismissals; nothing new to click.
 */
async function withoutDismissed(key: string, year: number, findings: CodingFinding[]): Promise<CodingFinding[]> {
  const months = [...new Set(findings.map((f) => f.month))];
  const dismissed = new Map<number, Set<string>>();
  await Promise.all(months.map(async (M) => {
    dismissed.set(M, new Set(await getDismissedFlags(key, year, M).catch(() => [] as string[])));
  }));
  const ruledOut = new Set(findings.filter((f) => dismissed.get(f.month)?.has(f.lineKey)).map((f) => f.sig));
  return findings.filter((f) => !ruledOut.has(f.sig));
}

/** The checks for a statement key + year, through `period` — every month's
 *  moved / capitalize findings and the period's unposted ones. Never throws:
 *  a check that cannot run returns nothing. */
export async function loadCodingFindings(opts: {
  key: string; year: number; period: number;
  mapping: Mapping; stored: StoredGl; storedPY: StoredGl | null;
  budget: ResolvedBudget | null;
}): Promise<CodingFinding[]> {
  const { key, year, period, mapping, stored, storedPY, budget } = opts;
  try {
    const lines = codingLines(mapping, stored, storedPY, budget, period);
    const keys = new Set(glKeysFor(key));
    const gls = (await listFullGls()).filter((g) => keys.has(g.key) && (g.year === year || g.year === year - 1));
    if (!gls.some((g) => g.year === year && g.transactionsStored !== false)) return [];
    const payrolls = FUND_BUILDINGS[key] ? [] : await propertyPayrolls(key, year).catch(() => []);
    const fp = crypto.createHash("sha1").update(JSON.stringify({
      v: RULES_VERSION, period,
      gls: gls.map((g) => `${g.id}@${g.uploadedAt}`).sort(),
      lines: lines.map((l) => [l.key, Math.round(l.ytdActual), (l.budgetMonths ?? []).map(Math.round)]),
      payrolls: payrolls.map((p) => `${p.invoiceNumber}:${Math.round(p.total)}`),
    })).digest("hex");
    const id = `${key}-${year}-${period}`;
    const kept = (await getJSON(PREFIX, id).catch(() => null)) as { fp: string; findings: CodingFinding[] } | null;
    if (kept?.fp === fp && kept.findings.every((f) => f.sig)) return withoutDismissed(key, year, kept.findings);
    const [cy, py] = await Promise.all([
      assembledTransactions(key, year),
      gls.some((g) => g.year === year - 1) ? assembledTransactions(key, year - 1).catch(() => null) : Promise.resolve(null),
    ]);
    const findings = [...codingChecks({ period, lines, cy, py }), ...payrollFindings({ year, period, lines, cy, payrolls })];
    await storeJSON(PREFIX, id, { fp, findings, at: new Date().toISOString() }).catch(() => {});
    return withoutDismissed(key, year, findings);
  } catch {
    return [];
  }
}
