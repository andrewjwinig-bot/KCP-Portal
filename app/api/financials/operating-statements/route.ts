import { scheduledAmortization } from "@/lib/financials/prepaids/scheduled";
import { applyPrepaidCheck, missingBills } from "@/lib/financials/operating-statements/prepaidCheck";
import { billsFor } from "@/lib/financials/operating-statements/billCalendarLoad";
import { NextResponse } from "next/server";
import { get as getBlob, del as delBlob } from "@vercel/blob";
import { isGlUploadUrl } from "@/lib/financials/operating-statements/glUpload";
import * as XLSX from "xlsx";
import { allSheetRows } from "@/lib/excel/sheetRows";
import { parseGeneralLedgerMonthly, parseGeneralLedgerByYear, summaryForPeriod, reconcileGl, isDetailedGl, type GlReconciliation } from "@/lib/financials/operating-statements/glParser";
import { splitPall, headerCode, activityCodes, paidForCodes, placeSections, sectionAsFile, balancesThrough, type PallSplit } from "@/lib/financials/operating-statements/pallSplit";
import { loadMappings } from "@/lib/financials/operating-statements/mappingStore";
import { resolveKeyIn } from "@/lib/financials/operating-statements/resolveKey";
import { computeStatement } from "@/lib/financials/operating-statements/compute";
import { monthlyStatements, getMapping, resolveStatementKey } from "@/lib/financials/operating-statements/mappingStore";
import { resolvePropertyBudget, makeBudgetLookup } from "@/lib/financials/operating-statements/budgetCrosswalk";
import { saveGl, getGl, versionsFor, listFullGls, mergeAccountNames, getNotesBundle, dropStaleAiNotes, saveNote, saveTransactions, getDismissedFlags, type StoredGl } from "@/lib/financials/operating-statements/statementStore";
import { assembleGls, closedThrough, postedThrough, reconcileGlFiles, lastPlMonth } from "@/lib/financials/operating-statements/glAssemble";
import { detectPostingFormat, parsePostingReport } from "@/lib/financials/operating-statements/postingReport";
import { savePostingDelta, type PostingDelta } from "@/lib/financials/operating-statements/postingDeltaStore";
import crypto from "node:crypto";
import { cashAtStartOfMonth } from "@/lib/financials/operating-statements/cash";
import { lineMonthly, lineOwnedAccounts } from "@/lib/financials/operating-statements/lineSeries";
import { trendFlags } from "@/lib/financials/operating-statements/trends";
import { seasonalTrendFlags, FLAG_MIN_DOLLARS, negativeFeeReason } from "@/lib/financials/operating-statements/flagRules";
import { loadCodingFindings } from "@/lib/financials/operating-statements/codingChecksLoad";
import { findingsForPeriod } from "@/lib/financials/operating-statements/codingChecks";
import { basisForLine, checkBasisForLine } from "@/lib/financials/operating-statements/rentCheck";
import { loadRentCheckContext, runRentCheck, billingFlagReason } from "@/lib/financials/operating-statements/rentCheckRun";
import { collectNotPosted } from "@/lib/financials/operating-statements/notPosted";
import { stageNotPosted } from "@/lib/financials/operating-statements/notPostedEmail";
import { markMissingDebt } from "@/lib/financials/operating-statements/debtFlag";
import { PROPERTY_DEFS, ALLOC_PCT } from "@/lib/properties/data";
import { FUND_BUILDINGS } from "@/lib/financials/cash-analysis/funds";
import { buildFullYearPayload, combineGls, type FullYearPayload } from "@/lib/financials/operating-statements/fullYear";
import { logAudit, auditIp } from "@/lib/audit";
import { savePendingGl, getPendingGl } from "@/lib/allocated-invoicer/pendingGlStore";
import { prepareAllocation, prepareAllocationFromGl, autoSendAllocation } from "@/lib/allocated-invoicer/autoProcess";
import { autoSendQuarterly } from "@/lib/cam/retail/quarterlySend";
import { autoRecordPrepaids } from "@/lib/financials/prepaids/load";
import { QUARTERLY_BILLINGS } from "@/lib/cam/retail/quarterly";
import { glFromPosting } from "@/lib/allocated-invoicer/postingIntake";
import { markTaskComplete } from "@/lib/tracker/completionStore";
import { expectedPostedThrough, outstandingGlUploads } from "@/lib/financials/operating-statements/outstanding";
import { recordImport } from "@/lib/tracker/importEvents";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const revalidate = 0;
// A 2000 G&A import now also builds and emails the allocated invoices.
export const maxDuration = 300;

/** Allocation (-9301/-9302/-9303) accounts it takes to read a GL as the G&A ledger. */
const ALLOC_LEDGER_MIN_ACCOUNTS = 10;

function propertyName(key: string, fallback: string): string {
  return PROPERTY_DEFS.find((p) => p.id === key)?.name ?? fallback;
}

// The 12-month + full-year-total payload (FullYearPayload), its builder
// (buildFullYearPayload), and the fund-consolidation helper (combineGls) live
// in ./fullYear so the Excel/PDF download computes the exact same grid.

// GET — without params: the picker payload (every mapped property/fund + which
// have uploads + the years available). With ?key&year[&period][&version]:
// the computed statement for that selection.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const key = url.searchParams.get("key");
  const year = Number(url.searchParams.get("year"));

  const [mappings, fulls] = await Promise.all([monthlyStatements(), listFullGls()]);
  const yearsByKey = new Map<string, Set<number>>();
  const byKeyYear = new Map<string, Map<number, StoredGl[]>>();
  for (const g of fulls) {
    if (!yearsByKey.has(g.key)) yearsByKey.set(g.key, new Set());
    yearsByKey.get(g.key)!.add(g.year);
    let ym = byKeyYear.get(g.key);
    if (!ym) byKeyYear.set(g.key, (ym = new Map()));
    const arr = ym.get(g.year);
    if (arr) arr.push(g); else ym.set(g.year, [g]);
  }
  // Latest imported period per property — the last ACTUAL month (assembled
  // across uploads), so a full-year GL range doesn't read as "December".
  const latestByKey = new Map<string, { year: number; period: number }>();
  for (const [k, ym] of byKeyYear) {
    const latestYear = Math.max(...ym.keys());
    const files = ym.get(latestYear)!;
    const asm = assembleGls(files);
    // POSTED through, not last ACTIVE — a dormant property is current, not
    // behind — and never a month that had not ended when it was imported.
    if (asm) latestByKey.set(k, { year: latestYear, period: closedThrough(asm, latestYear, files) });
  }
  const available = mappings.map((m) => ({
    key: m.key,
    propertyCode: m.propertyCode,
    entityName: m.entityName,
    name: propertyName(m.key, m.entityName),
    years: [...(yearsByKey.get(m.key) ?? [])].sort((a, b) => b - a),
    latest: latestByKey.get(m.key) ?? null,
  }));

  // Coverage matrix — per property, per year, how many months are imported
  // (0 = none). Powers the "what still needs uploading" grid for backfills.
  const coverageByKey = new Map<string, Record<number, number>>();
  for (const [k, ym] of byKeyYear) {
    const rec: Record<number, number> = {};
    // "How many months are IMPORTED" — the range, not the last active month.
    // A quiet month is still an imported one, and reading activity here made a
    // dormant property's backfill grid look permanently half-empty.
    for (const [yr, arr] of ym) { const asm = assembleGls(arr); if (asm) rec[yr] = postedThrough(asm); }
    coverageByKey.set(k, rec);
  }
  const coverage = mappings.map((m) => {
    const fundParts = FUND_BUILDINGS[m.key];
    let years = coverageByKey.get(m.key) ?? {};
    if (fundParts) {
      // A fund has no GL of its own — a year is covered only to the MIN period
      // across its member buildings (all members needed for a full consolidation).
      const rec: Record<number, number> = {};
      const allYears = new Set<number>();
      for (const mem of fundParts) for (const y of Object.keys(coverageByKey.get(mem) ?? {})) allYears.add(Number(y));
      for (const y of allYears) rec[y] = Math.min(...fundParts.map((mem) => (coverageByKey.get(mem) ?? {})[y] ?? 0));
      years = rec;
    }
    return { key: m.key, propertyCode: m.propertyCode, name: propertyName(m.key, m.entityName), isFund: !!fundParts, years };
  });

  if (!key || !year) return NextResponse.json({ available, coverage });

  const mapping = await getMapping(key);
  if (!mapping) return NextResponse.json({ available, error: "No mapping for that property" }, { status: 404 });

  const versionId = url.searchParams.get("version");
  // Default view merges every uploaded month (cumulative or month-by-month);
  // picking a specific version shows just that upload. Reuse `fulls` (already
  // loaded) for the merge — current year and the prior year for YoY signals.
  // A fund key rolls up its member buildings + the shell into one consolidated
  // GL (the shell holds only swept cash; the buildings hold the P&L + debt).
  const fundParts = FUND_BUILDINGS[key];
  const assembleFor = (k: string, yr: number) => assembleGls(fulls.filter((g) => g.key === k && g.year === yr));
  const consolidateFund = (yr: number): StoredGl | null => {
    return combineGls([key, ...fundParts!].map((k) => assembleFor(k, yr)));
  };
  const stored = versionId ? await getGl(versionId) : (fundParts ? consolidateFund(year) : assembleFor(key, year));
  const storedPY = versionId ? null : (fundParts ? consolidateFund(year - 1) : assembleFor(key, year - 1));
  const versions = await versionsFor(key, year);
  if (!stored) {
    return NextResponse.json({ available, versions, statement: null, message: "No GL uploaded for this property/year yet." });
  }

  // The last month with any INCOME or EXPENSE posted (owner, 12/2026: "if the
  // full columns for the month are $0 … dont even allow me to view that"). A
  // balance-sheet entry dated ahead (an accrual on 12/31) makes the file read
  // "through December" with every statement line $0 — the picker and the
  // default month stop at the last month the statement has anything to show.
  const lastStatementMonth = lastPlMonth(stored.monthly, stored.maxPeriodInFile) || stored.maxPeriodInFile;
  const requested = Number(url.searchParams.get("period")) || lastStatementMonth;
  const period = Math.min(Math.max(1, requested), lastStatementMonth);
  const gl = summaryForPeriod(stored.monthly, period);

  // Starting Cash — OPENING balance of the Cash-Operating account (0110-0000)
  // for the selected month: the year's opening + net activity of every prior
  // month, so a multi-month GL shows the true running balance for each month
  // (Mar-open, Apr-open, …) rather than one static year-end figure. Shared with
  // the Cash Sheet so the two always agree. Null for uploads with no captured
  // opening balance (older files). Balance-sheet account → not on the P&L.
  const operatingCash = cashAtStartOfMonth(stored, period);

  // Budget columns: line up to the portal budget via the same masks. Falls back
  // to the nearest available budget year (so a 2025 sample shows the 2026
  // budget); the page labels the year used.
  // For a fund key, resolve the budget across its member buildings (the same
  // set the GL consolidates) so a fund statement gets a consolidated budget
  // instead of "no budget" — the budget is stored per member building, not
  // under the fund code.
  const budgetCodes = fundParts ? [key, ...fundParts, mapping.propertyCode] : mapping.propertyCode;
  const budget = await resolvePropertyBudget(budgetCodes, year);
  // Only compare against a SAME-YEAR budget. A different year's budget (the
  // nearest-year fallback) is misleading on a statement — comparing, say, 2024
  // actuals to the 2026 plan — so when the only budget is another year we hide
  // the Budget/Variance columns instead. Import that year's budget to compare.
  const sameYearBudget = budget && !budget.fallback ? budget : null;
  const budgetHidden = !!(budget && budget.fallback);
  const budgetLookup = sameYearBudget ? makeBudgetLookup(sameYearBudget, period) : undefined;
  const noteBundle = await getNotesBundle(key, year, period);
  const { notes, sources: rawSources, meta: noteMeta, verdicts } = noteBundle;
  // Lines that are KNOWN ERRORS (To Fix): a tenant billed off the rent roll,
  // or auto-explain concluded a correction is needed. A not-posted obligation
  // is decided on the page (it depends on the ⚠ for the month in view).
  const fixLines: string[] = [];
  // Every existing note gets a source. A note with no recorded source can only
  // be an AI note — manual saves always stamp "user" — so default missing to
  // "ai". Keeps the ✨ on auto-explained notes across refreshes (incl. notes
  // written before sources were tracked), and self-corrects: a manual edit
  // flips it to "user" and drops the sparkle.
  const statement = computeStatement({
    mapping,
    propertyName: propertyName(key, mapping.entityName),
    year,
    period,
    gl,
    budgetLookup,
  });
  // Insurance / RET: read the prepaid (1910 / 1920) before a $0 month is
  // called not posted — amortized elsewhere is a "?", not amortized or a
  // prepaid in credit a "!" (prepaidCheck.ts).
  const prepaidFindings = applyPrepaidCheck(statement, stored, period, await scheduledAmortization(key, year).catch(() => null));
  // A bill due by this month with no payment (the bill calendar) — a "!" on
  // the line it belongs to.
  const missedBills: Record<string, string[]> = {};
  if (!fundParts && !versionId) {
    for (const b of missingBills(statement, stored, period, billsFor(key, mapping.propertyCode, year), Math.max(1, stored.coverageStartMonth ?? 1))) {
      (missedBills[b.lineKey] ??= []).push(b.finding.text);
    }
  }
  // An AI note written when the line read differently (a month posted in two
  // passes) is gone; the next auto-explain writes it fresh.
  {
    const actual = new Map<string, number>();
    for (const sec of statement.sections) for (const l of sec.lines) actual.set(`${sec.name}::${l.label}`, l.periodActual);
    dropStaleAiNotes(noteBundle, (lk) => actual.get(lk));
  }
  const noteSources: Record<string, "user" | "ai"> = {};
  for (const lk of Object.keys(notes)) noteSources[lk] = rawSources[lk] ?? "ai";
  // "Looks off this month" markers — a "?" on lines whose amount jumps vs recent
  // months or swings vs the same month last year. (Cheap: amount + YoY only; the
  // richer transaction-count checks run inside auto-explain.) Lines the user has
  // investigated + dismissed are suppressed.
  const dismissed = new Set(await getDismissedFlags(key, year, period));
  // A BILLED line can also be off in a way no trend check can see: the GL
  // agrees with last month and with last year, and a tenant is simply not
  // being charged what their lease says. That is a rent-roll question, so it
  // is asked here — the SAME `runRentCheck` the drill-down table calls, so the
  // "?" and the table cannot disagree. Loaded once for the whole statement and
  // only used by the handful of lines that have a rent-roll column at all.
  // No rent roll imported → no context → the check simply doesn't run.
  const billingReasons: Record<string, string> = {};
  const billedLines = statement.sections.flatMap((sec) =>
    // Only what tenants are BILLED — revenue and reimbursement lines. The
      // expense side carries the same names ("Real Estate Taxes" under
      // Reimbursable Expenses) and has no tenant charges, so checked against
      // the rent roll every suite read "not billed" (Spectrum Control 4080-401,
      // billed $2,330 a month in Skyline, 12/2026).
      (sec.role === "revenue" || sec.role === "reimbursement" ? sec.lines : []).map((l) => ({ sec, l, basis: checkBasisForLine(l.label, l.mask, key) }))
  ).filter((x) => !!x.basis && !dismissed.has(`${x.sec.name}::${x.l.label}`));
  if (billedLines.length) {
    try {
      const ctx = await loadRentCheckContext(key, year, versionId);
      if (ctx) {
        for (const { sec, l, basis } of billedLines) {
          const sign = sec.role === "revenue" || sec.role === "reimbursement" ? -1 : 1;
          const res = runRentCheck(ctx, { property: statement.propertyCode ?? null, year, period, scope: "month", mask: l.mask, sign, basis: basis!, judge: true });
          const reason = billingFlagReason(res, basis!, FLAG_MIN_DOLLARS);
          if (reason) billingReasons[`${sec.name}::${l.label}`] = reason;
        }
      }
    } catch { /* the check is an extra; it must never fail the statement */ }
  }
  // CODING CHECKS (codingChecks.ts) — read off the GL detail: a vendor billing
  // its usual amount to a different line than it always has, a line budgeted
  // every month with nothing posted all year (and where its charges went), and
  // a repair invoice big enough that it is probably capital. Kept per GL
  // upload, so this only reads the transactions after an import.
  const codingByLine: Record<string, { reasons: string[]; fix: boolean }> = {};
  if (!versionId) {
    const findings = await loadCodingFindings({ key, year, period, mapping, stored, storedPY, budget: sameYearBudget });
    for (const f of findingsForPeriod(findings, period)) {
      const c = (codingByLine[f.lineKey] ??= { reasons: [], fix: false });
      if (!c.reasons.includes(f.reason)) c.reasons.push(f.reason);
      if (f.tier === "fix") c.fix = true;
    }
  }
  for (const sec of statement.sections) {
    const sign = sec.role === "revenue" || sec.role === "reimbursement" ? -1 : 1;
    for (const l of sec.lines) {
      if (dismissed.has(`${sec.name}::${l.label}`)) continue;
      const amounts = lineMonthly(stored.monthly, l.mask, sign, period, lineOwnedAccounts(mapping, stored.monthly, sec.name, l.label));
      const pyAmounts = storedPY ? lineMonthly(storedPY.monthly, l.mask, sign, 12, lineOwnedAccounts(mapping, storedPY.monthly, sec.name, l.label)) : [];
      const pySame = pyAmounts.length >= period ? pyAmounts[period - 1] : null;
      const base = trendFlags(amounts, [], amounts[period - 1] ?? null, pySame);
      // Seasonal / lumpy adjustment (snow, RET, capital) — shared with the Review.
      // The variance is the last word: a line on budget is not worth a "?",
      // however much it moved against its own recent months or last year.
      // `amounts` is this line's month-by-month history at THIS property — it
      // is what decides whether an ambiguous line (landscaping: a contract at
      // some properties, a call-someone line at others) is held to the tight
      // floor or the loose one.
      const flags = seasonalTrendFlags(sec.role, l, period, l.periodActual, base, l.periodVariance, amounts, pySame);
      // A billing mismatch stands on its own — it is evidence, not a trend
      // signal, so it is NOT put through the seasonal/variance filter above.
      // A line can sit exactly on budget and still have a tenant who was never
      // charged, which is precisely the case those filters are built to ignore.
      const billing = billingReasons[`${sec.name}::${l.label}`];
      // A management fee month below zero (negativeFeeReason).
      const negative = negativeFeeReason(sec.role, l, l.periodActual);
      const coding = codingByLine[`${sec.name}::${l.label}`];
      const pf = prepaidFindings[`${sec.name}::${l.label}`];
      const prepaidReason = pf && pf.kind !== "not-amortized" ? pf.text : null;
      const billsMissed = missedBills[`${sec.name}::${l.label}`] ?? [];
      const all = [...(billing ? [billing] : []), ...billsMissed, ...(prepaidReason ? [prepaidReason] : []), ...(coding?.reasons ?? []), ...(negative ? [negative] : []), ...flags];
      if (all.length) l.flags = all;
      if (all.length && (billing || billsMissed.length || pf?.kind === "negative" || coding?.fix || verdicts[`${sec.name}::${l.label}`] === "fix")) fixLines.push(`${sec.name}::${l.label}`);
    }
  }

  // Full-Year view — 12 monthly columns + a full-year total, all from the SAME
  // engine as the single-month statement. Each month's column is that month's
  // `periodActual`; the Full-Year total/budget/variance are the year's figures
  // through December. This ties out to the Reprojections "Full-Year Actuals"
  // for a closed year BY CONSTRUCTION: both share the line masks, the roleSign,
  // and the consolidated GL — reproject.actual[i] === this month's periodActual,
  // and the Full-Year total === Σ of the 12 months === reproject.reprojTotal.
  let fullYear: FullYearPayload | null = null;
  if (url.searchParams.get("fullYear") === "1") {
    fullYear = buildFullYearPayload(
      mapping,
      propertyName(key, mapping.entityName),
      year,
      stored.monthly,
      sameYearBudget ? makeBudgetLookup(sameYearBudget, 12) : undefined,
    );
  }

  // Label the unmapped (non-operating) accounts with their GL account name,
  // falling back to names captured on any other property's GL (codes are shared).
  const acctNames = mergeAccountNames(fulls);
  statement.unmappedAccounts = statement.unmappedAccounts.map((u) => ({
    ...u,
    name: stored.names?.[u.account] ?? acctNames[u.account] ?? null,
  }));

  // Debt check — this property carries a loan (scheduled P&I from the Debt
  // Tracker) but $0 debt service posted this month means the charge is missing.
  // The Debt Tracker schedules P&I on this property this month, but nothing is
  // posted to the debt-service line — flag each debt line's $0 so the statement
  // shows the debt as unposted rather than a complete $0. Shared with the
  // Excel/PDF export loader so both flag it identically.
  const debtCheckRaw = await markMissingDebt(statement, key, mapping.propertyCode, year, period, undefined, (sec, label) => dismissed.has(`${sec}::${label}`));
  // A DISMISSED LINE IS DONE — its not-posted warning included. The page resets
  // its own dismissed set on every load (this response is already filtered),
  // so a warning left on a dismissed line came back on every reload and
  // disagreed with Flags to Investigate, which honours the dismissal.
  let debtStillMissing = false;
  for (const sec of statement.sections) {
    for (const l of sec.lines) {
      if (!l.expectedMissing) continue;
      if (dismissed.has(`${sec.name}::${l.label}`)) l.expectedMissing = null;
      else if (sec.role === "debt-service") debtStillMissing = true;
    }
  }
  const debtCheck = { ...debtCheckRaw, missing: debtCheckRaw.missing && debtStillMissing };

  // Allocated G&A — this property's slice of the 2000 G&A pool (accounts ending
  // -9301/-9302/-9303) for the period, by the 9303 basis (ALLOC_PCT). It's a
  // MEMO, not folded into the GL-based totals: the cost posts to this property's
  // own GL only once the allocation invoice is processed, so folding it in would
  // double-count. Surfaced so the coming overhead is visible on the statement.
  const allocPct = ALLOC_PCT[mapping.propertyCode]?.["9303"] ?? 0;
  let allocatedGA: { pct: number; periodShare: number; ytdShare: number; poolPeriod: number; poolYtd: number } | null = null;
  if (allocPct > 0) {
    const gl2000 = assembleGls(fulls.filter((g) => g.propertyCode === "2000" && g.year === year));
    if (gl2000) {
      let poolPeriod = 0, poolYtd = 0;
      for (const [acct, nets] of Object.entries(gl2000.monthly)) {
        if (!/-(9301|9302|9303)$/.test(acct)) continue;
        poolPeriod += nets[period - 1] ?? 0;
        for (let i = 0; i < period; i++) poolYtd += nets[i] ?? 0;
      }
      if (Math.abs(poolPeriod) > 0.5 || Math.abs(poolYtd) > 0.5) {
        allocatedGA = { pct: allocPct, periodShare: poolPeriod * allocPct, ytdShare: poolYtd * allocPct, poolPeriod, poolYtd };
      }
    }
  }

  // Does the loaded GL reconcile with itself — the stored monthly nets against
  // the ending balances the file reports? It was computed on UPLOAD and then
  // only visible on the cross-property Review, so the page you actually work
  // in all month never said whether its own numbers hang together.
  //
  // Judged PER UPLOADED FILE (`reconcileGlFiles`), never on the stitched
  // composite — see that function for why the composite reads false alarms.
  // A picked version is one file already; a fund is its members' files.
  const glTieOut = (() => {
    // Per BUILDING: "a newer upload replaced this one" only makes sense
    // between files of the same building — across a fund's members it would
    // skip every member but the most recently uploaded.
    const keys = versionId ? [null] : [key, ...(fundParts ?? [])];
    const r = keys.map((k) => reconcileGlFiles(k == null ? [stored] : fulls.filter((g) => g.key === k && g.year === year)))
      .reduce((a, x) => ({ checked: a.checked + x.checked, reconciled: a.reconciled + x.reconciled, mismatches: [...a.mismatches, ...x.mismatches], trialBalanceNet: a.trialBalanceNet + x.trialBalanceNet }),
        { checked: 0, reconciled: 0, mismatches: [] as GlReconciliation["mismatches"], trialBalanceNet: 0 });
    return r.checked > 0 ? { checked: r.checked, reconciled: r.reconciled, mismatches: r.mismatches.length } : null;
  })();

  return NextResponse.json({
    glTieOut,
    debtCheck,
    allocatedGA,
    available,
    versions,
    selectedVersion: stored.id,
    maxPeriodInFile: lastStatementMonth,
    uploadedAt: stored.uploadedAt,
    uploadedBy: stored.uploadedBy ?? null,
    budgetYear: budget?.budgetYear ?? null,
    budgetFallback: budget?.fallback ?? false,
    budgetHidden,
    notes,
    noteSources,
    noteMeta,
    fixLines,
    operatingCash,
    statement,
    fullYear,
  });
}

// PATCH — save (or clear) a line note. Keyed by property/year/PERIOD + line key.
export async function PATCH(req: Request) {
  try {
    const body = await req.json();
    const { key, year, period, lineKey, note, editedBy } = body ?? {};
    if (!key || !year || !period || !lineKey) {
      return NextResponse.json({ error: "key, year, period and lineKey are required" }, { status: 400 });
    }
    await saveNote(String(key), Number(year), Number(period), String(lineKey), typeof note === "string" ? note : "", "user", typeof editedBy === "string" ? editedBy : undefined);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Failed to save note" }, { status: 500 });
  }
}

/** Import one Skyline Posting Report (single-property A/P or multi-property GL):
 *  parse it, resolve each property to its mapping key, and store a per-property
 *  interim delta. Reports which months are new vs already covered by a full GL
 *  (the full GL wins). Idempotent by content id. */
async function importPostingReport(
  rows: (string | number | null)[][],
  file: File,
  form: FormData,
  req: Request,
): Promise<NextResponse> {
  const parsed = parsePostingReport(rows);
  if (!parsed.year) {
    return NextResponse.json({ error: "Could not read a reporting year from the posting report." }, { status: 400 });
  }
  const uploadedByRaw = form.get("uploadedBy");
  const uploadedBy = typeof uploadedByRaw === "string" ? uploadedByRaw : undefined;
  const ts = new Date().toISOString();
  const year = parsed.year;
  const fulls = await listFullGls();

  const applied: { property: string; key: string; newMonths: number[]; heldMonths: number[] }[] = [];
  const skipped: { property: string; reason: string }[] = [];

  for (const prop of parsed.properties) {
    const key = await resolveStatementKey(prop.property);
    if (!key) { skipped.push({ property: prop.property, reason: "no statement mapping" }); continue; }

    // Which months a full GL already has ACTUALS for (it wins) — the last posted
    // month, not the report range end, so an early YTD export doesn't hide these.
    const base = assembleGls(fulls.filter((g) => g.key === key && g.year === year));
    const covered = base?.maxPeriodInFile ?? 0;
    const newMonths = prop.months.filter((m) => m > covered);
    const heldMonths = prop.months.filter((m) => m <= covered);

    const id = crypto.createHash("sha1")
      .update(JSON.stringify({ key, year, postThru: parsed.postThru, monthly: prop.monthly }))
      .digest("hex").slice(0, 16);
    const rec: PostingDelta = {
      id: `pd-${key}-${year}-${id}`,
      key, year, importedAt: ts, importedBy: uploadedBy,
      postThru: parsed.postThru, sourceName: file.name,
      monthly: prop.monthly, transactions: prop.transactions, months: prop.months,
    };
    await savePostingDelta(rec);
    applied.push({ property: prop.property, key, newMonths, heldMonths });
  }

  // If the report touched property 2000's allocated accounts, stage them
  // straight into the Allocated Expense Invoicer — so a supplemental A/P report
  // flows into pending allocated invoices without re-exporting the full GL. The
  // recognized-amount ledger reconciles it against the eventual full 2000 GL, so
  // nothing double-bills or is skipped.
  let allocated: Awaited<ReturnType<typeof prepareAllocationFromGl>> | null = null;
  try {
    const p2000 = parsed.properties.find((p) => p.property.toUpperCase() === "2000");
    if (p2000) {
      const gl = glFromPosting(p2000, mergeAccountNames(fulls));
      if (gl) allocated = await prepareAllocationFromGl(gl, uploadedBy);
    }
  } catch { /* best-effort — the posting deltas are already saved */ }

  // A posting report that fills a quarter's last month triggers the quarterly CAM too.
  for (const a of applied) {
    if (Object.values(QUARTERLY_BILLINGS).some((d) => d.parentProperty === a.key)) {
      try { await autoSendQuarterly(a.key, uploadedBy); } catch { /* the cron retries */ }
    }
  }

  await logAudit({ event: "gl.posting-report", user: uploadedBy ?? "import", ip: auditIp(req), detail: `${file.name} · ${applied.length} properties · ${year}` });

  return NextResponse.json({
    ok: true,
    postingReport: true,
    format: parsed.format,
    balanced: parsed.balanced,
    year,
    postThru: parsed.postThru,
    applied,
    skipped,
    allocated,
    propertyCount: applied.length,
  });
}

// POST — multipart upload of one property's Skyline GL export. Parses, stores a
// new version, and returns its metadata. One file per property; versions kept.
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    let file = form.get("file");
    // A file too big for the request (a year-to-date PALL, ~17 MB) was put in
    // Blob by the browser first; read it from there, then remove it.
    const blobUrl = form.get("blobUrl");
    if (!(file instanceof File) && isGlUploadUrl(blobUrl)) {
      const r = await getBlob(blobUrl, { access: "private", useCache: false }).catch(() => null);
      if (!r || r.statusCode !== 200 || !r.stream) {
        return NextResponse.json({ error: "Couldn't read the uploaded file back from storage — try the import again." }, { status: 502 });
      }
      const bytes = Buffer.from(await new Response(r.stream).arrayBuffer());
      await delBlob(blobUrl).catch(() => {});
      const nameRaw = form.get("fileName");
      file = new File([bytes], typeof nameRaw === "string" && nameRaw ? nameRaw : "General Ledger.xls");
    }
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "Missing file" }, { status: 400 });
    }
    const buf = Buffer.from(await file.arrayBuffer());
    const wb = XLSX.read(buf, { type: "buffer" });
    // EVERY sheet, in order: an .xls sheet stops at 65,536 rows, so a long
    // export (an 11-month PALL) runs on onto Sheet2, Sheet3… — reading the
    // first alone dropped every property after Building 7 (12/3/26).
    // Each from A1 (allSheetRows): a continuation sheet with an empty column A
    // came back shifted one column left and its properties went unplaced.
    const rows = allSheetRows<string | number | null>(wb, { raw: true, defval: null });

    // A Skyline "Posting Report" is an interim journal feed between full GL
    // uploads — parse it and store per-property deltas rather than a full GL.
    if (detectPostingFormat(rows)) {
      return await importPostingReport(rows, file, form, req);
    }

    // A Detailed GL run for MANY properties at once (Skyline's PALL list):
    // split it, place each section by evidence, import each as its own file.
    if (isDetailedGl(rows)) {
      const split = splitPall(rows);
      if (split.sections.length > 1) {
        return NextResponse.json(await importPall(split, file.name, form, req));
      }
    }

    const one = await importGlRows(rows, buf, file.name, form, req, { allowFallbackKey: true });
    return NextResponse.json(one.body, { status: one.status });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Failed to parse GL" },
      { status: 500 }
    );
  }
}

/** Import ONE property's GL rows — a single-property file, or one section of a
 *  multi-property (PALL) export laid out as its own file (`sectionAsFile`). */
async function importGlRows(
  rows: (string | number | null)[][], buf: Buffer, fileName: string, form: FormData, req: Request,
  opts: { allowFallbackKey: boolean },
): Promise<{ status: number; body: Record<string, unknown> }> {
  // Split into one GlMonthly PER YEAR the file covers — a Multi-Year GL
  // spanning several years imports each year on its own; a single-year file
  // yields a one-element array (unchanged behaviour). The range's END year is
  // the primary (used for header/key resolution + the month-close hooks).
  const parsedYears = parseGeneralLedgerByYear(rows);
  const primary = parsedYears[parsedYears.length - 1];
  // The GL header's Property/Company code is authoritative; fall back to the
  // viewing selection only if the header had none.
  const keyRaw = opts.allowFallbackKey ? form.get("key") : null;
  const rawCode = primary.propertyCode || (typeof keyRaw === "string" && keyRaw.trim() ? keyRaw.trim() : null);
  if (!rawCode) {
    return { status: 400, body: { error: "Could not determine the property — the GL header had no Property/Company code." } };
  }
  if (!primary.year) {
    return { status: 400, body: { error: "Could not read the reporting year from the GL header." } };
  }
  // Resolve the GL's property code to the canonical mapping key (handles fund
  // ledgers whose header code differs, e.g. FJVIII → PJV3, PIIICO → CONDO).
  const key = await resolveStatementKey(rawCode);
  if (!key) {
    return { status: 400, body: { error: `No statement mapping exists for property ${rawCode}.` } };
  }

  const uploadedByRaw = form.get("uploadedBy");
  const uploadedBy = typeof uploadedByRaw === "string" ? uploadedByRaw : undefined;
  // "Monthly totals only" — skip storing the (storage-heavy) transaction
  // detail. The monthly nets that power every statement/comparison are still
  // saved; only the per-line drill-down is unavailable for this import.
  const leanRaw = form.get("lean");
  const lean = leanRaw === "1" || leanRaw === "true";
  const ts = new Date().toISOString();

  // Store each year separately + reconcile each; aggregate the tie-out.
  const savedYears: { year: number; maxPeriodInFile: number; accounts: number; reconciliation: { checked: number; reconciled: number; mismatchCount: number; mismatches: GlReconciliation["mismatches"] } }[] = [];
  let aggChecked = 0, aggReconciled = 0;
  const aggMismatches: GlReconciliation["mismatches"] = [];
  for (const py of parsedYears) {
    if (!py.year) continue;
    const rec = reconcileGl(py);
    aggChecked += rec.checked; aggReconciled += rec.reconciled; aggMismatches.push(...rec.mismatches);
    const id = `gl-${key}-${py.year}-${Date.now()}`;
    await saveGl({
      id, key, propertyCode: py.propertyCode, year: py.year, uploadedAt: ts, uploadedBy,
      fileName: fileName, maxPeriodInFile: py.maxPeriodInFile,
      monthly: py.monthly, beginning: py.beginning, ytdTotal: py.ytdTotal, names: py.names,
      transactionsStored: !lean,
    });
    if (!lean) await saveTransactions(id, py.transactions);
    savedYears.push({ year: py.year, maxPeriodInFile: py.maxPeriodInFile, accounts: Object.keys(py.monthly).length, reconciliation: { checked: rec.checked, reconciled: rec.reconciled, mismatchCount: rec.mismatches.length, mismatches: rec.mismatches.slice(0, 8) } });
  }
  const recon = { checked: aggChecked, reconciled: aggReconciled, mismatchCount: aggMismatches.length, mismatches: aggMismatches.slice(0, 8) };
  await logAudit({ event: "gl.upload", user: uploadedBy ?? key, ip: auditIp(req), detail: `${key} ${savedYears.map((s) => s.year).join(",")} · ${fileName}` });

  // Exporting a month's Detailed GL from Skyline is only possible AFTER posting
  // + closing that period, so a complete import is proof the month's Skyline
  // work is done: Post PM & AP, Close Prior Month, and Operating Statements
  // all cross off together (idempotent).
  //
  // COMPLETE, NOT FIRST. This used to fire on the first file that reached the
  // expected period, so importing 1 property of 37 crossed off all three —
  // and the owner's actual sequence is "post PM & AP, THEN import all the
  // GLs", which leaves the task reading done with a morning's work still to
  // do. The month is done when every mapped property is posted through the
  // expected period, which `outstandingGlUploads` already answers for the
  // dashboard and the weekly digest. Read AFTER the save so this upload
  // counts toward it.
  let tasksCompleted: string[] = [];
  let glBehind: number | null = null;
  try {
    const now = new Date();
    const expected = expectedPostedThrough(now);
    if (primary.year === expected.year && primary.maxPeriodInFile === expected.period) {
      const { behind } = await outstandingGlUploads(now, { posting: true });
      glBehind = behind.length;
      if (behind.length === 0) {
        tasksCompleted = ["m-post", "m-close"];
        for (const taskId of tasksCompleted) {
          await markTaskComplete(now.getFullYear(), now.getMonth(), taskId, { at: now.toISOString(), source: "gl-upload" });
        }
      }
    }
  } catch { /* best-effort — the statement upload still succeeds */ }

  // Mark the GL import reminder satisfied (2000 is one of the GLs it counts —
  // it's the G&A entity) for the weekly digest / dashboard.
  const importedBy = typeof uploadedByRaw === "string" ? uploadedByRaw : null;
  try { await recordImport("imp-gl", { at: ts, by: importedBy }); } catch { /* best-effort */ }

  // The G&A ledger is the only one carrying the 9301/9302/9303 allocation
  // accounts, so detect it by content too — not just a literal "2000" code
  // (the header company code can differ). This is what the Allocated Expense
  // Invoicer runs on, so a match hands the file off to it.
  // A FEW such accounts are a property's mis-coding, not the G&A ledger: 4500
  // carries two -9301 lines, and reading that as 2000 staged an October
  // allocation from Gray's Ferry's books over the real one. The G&A ledger
  // carries dozens (2000: 37 in October 2026).
  const hasAllocAccounts = Object.keys(primary.monthly).filter((a) => /-(9301|9302|9303)$/.test(a)).length >= ALLOC_LEDGER_MIN_ACCOUNTS;
  const isGandA = rawCode === "2000" || primary.propertyCode === "2000" || key === "2000" || hasAllocAccounts;
  let allocated: Awaited<ReturnType<typeof prepareAllocation>> | null = null;
  if (isGandA) {
    try {
      await savePendingGl({
        fileBase64: buf.toString("base64"),
        fileName: fileName,
        propertyCode: primary.propertyCode || "2000",
        year: primary.year,
        month: primary.maxPeriodInFile,
        uploadedAt: ts,
        uploadedBy: typeof uploadedByRaw === "string" ? uploadedByRaw : null,
      });
    } catch { /* best-effort — the statement upload still succeeds */ }
    // Prepare the allocated invoices (allocate + carryover + per-building
    // summary, staged), then SEND them to AvidXchange straight away — no
    // review step (owner). `autoSendAllocation` holds a split that doesn't
    // tie to the GL, and the daily cron retries a send that fails here.
    try { allocated = await prepareAllocation(buf, importedBy); } catch { /* best-effort */ }
    if (allocated?.ok && allocated.staged && allocated.statementMonth) {
      try {
        const auto = await autoSendAllocation(allocated.statementMonth, importedBy);
        allocated = { ...allocated, autoSent: auto.sent, autoHeld: auto.held };
      } catch { /* best-effort — the cron retries */ }
    }
  } else if (key === "2010") {
    // 2010's Office Rental feeds the Shared Leasing & Maintenance Office line
    // of the Allocated Expenses (`sharedOffice.ts`). Re-run the allocation on
    // the 2000 G&A GL already imported: a month still to send picks it up, and
    // a month already sent gets it as a late-charge true-up — never twice.
    try {
      const stash = await getPendingGl();
      if (stash?.fileBase64 && Number(stash.year) === primary.year) {
        allocated = await prepareAllocation(Buffer.from(stash.fileBase64, "base64"), importedBy);
        if (allocated?.ok && allocated.staged && allocated.statementMonth) {
          const auto = await autoSendAllocation(allocated.statementMonth, importedBy);
          allocated = { ...allocated, autoSent: auto.sent, autoHeld: auto.held };
        } else allocated = null;
      }
    } catch { /* best-effort — the next 2000 import catches it up */ }
  }

  // A quarter-billed tenant's quarterly CAM (Wawa @ 9510) sends itself once
  // its parent property's GL reaches the quarter's last month (owner: "similarly
  // to allocated expenses that should trigger this"); a jump is held and Drew
  // told. The daily cron retries. Best-effort — the import still succeeds.
  let quarterlyCam: Awaited<ReturnType<typeof autoSendQuarterly>> | null = null;
  if (Object.values(QUARTERLY_BILLINGS).some((d) => d.parentProperty === key)) {
    try { quarterlyCam = await autoSendQuarterly(key, importedBy); } catch { /* the cron retries */ }
  }

  // A bill paid into Prepaid Insurance / R.E. Taxes records itself and its
  // schedule (owner: "auto-run once the bills … come in"). Best-effort.
  try { await autoRecordPrepaids(key, key, primary.year, importedBy ?? "import"); } catch { /* the page records it on its next read */ }

  // On-import "things to check": scan THIS property's just-imported latest
  // month for budgeted/scheduled lines still reading $0, so the importer sees
  // right away whether the statement is complete. Best-effort.
  let notPosted: { count: number; items: { line: string; section: string; type: string; expected: number }[] } | null = null;
  try {
    const np = await collectNotPosted(primary.year, key);
    notPosted = { count: np.items.length, items: np.items.slice(0, 8).map((i) => ({ line: i.line, section: i.section, type: i.type, expected: i.expected })) };
    // STAGE the not-posted lines for the import's ONE digest email (owner:
    // "roll this up into one email instead of one per property"). The page
    // sends it once every file has landed; a daily cron sends what a closed
    // tab left behind. Deduped by content, best-effort.
    try { await stageNotPosted(np, { key, propertyName: propertyName(key, key), year: primary.year, importedBy }); } catch { /* best-effort */ }
  } catch { /* best-effort — the import still succeeds */ }

  return { status: 200, body: {
    ok: true,
    key,
    year: primary.year,
    maxPeriodInFile: primary.maxPeriodInFile,
    accounts: Object.keys(primary.monthly).length,
    allocatedGlReady: isGandA,
    quarterlyCam,
    // Auto-processed allocated-invoicer result (2000 G&A GL only).
    allocated,
    tasksCompleted,
    glBehind,
    // Import health: aggregate tie-out across every year stored.
    reconciliation: recon,
    // What still isn't posted on this property's latest statement.
    notPosted,
    // Every calendar year imported from this file (a Multi-Year GL yields
    // several); single-year files return one.
    years: savedYears.map((s) => s.year).sort((a, b) => a - b),
    perYear: savedYears,
  } };
}

/**
 * A multi-property Detailed GL (PALL). Each section is placed by evidence
 * (`placeSections` — opening balances against the portal's own month-end
 * balances, its charges' codes, the one printed header) and imported through
 * `importGlRows` exactly as a one-property file. Sections it cannot place, and
 * monthly statements the file did not carry, are reported — never guessed.
 */
async function importPall(split: PallSplit, fileName: string, form: FormData, req: Request) {
  const mappings = await loadMappings();
  const resolve = (code: string) => resolveKeyIn(mappings, code);
  const parsed = split.sections.map((s) => parseGeneralLedgerMonthly([...split.preamble, ...s.rows]));
  const year = parsed.find((p) => p.year)?.year ?? null;
  const range = parsed[0];
  // The month BEFORE the file starts — what each section's openings are.
  const startMonth = (() => {
    for (const r of split.preamble) for (const v of r) {
      const m = typeof v === "string" ? v.match(/(\d{1,2})\/\d{1,2}\/(\d{4})\s+To\s+/i) : null;
      if (m) return Number(m[1]);
    }
    return 1;
  })();

  // What the portal holds for every statement, through that month.
  const all = await listFullGls();
  const candidates = Object.keys(mappings).map((key) => {
    const gl = year ? assembleGls(all.filter((g) => g.key === key && g.year === year)) : null;
    // Months the portal holds that the file also covers — what the monthly
    // activity can be compared on (a reclass moves a few of them, not most).
    const months: number[] = [];
    if (gl) for (let m = Math.max(startMonth, gl.coverageStartMonth ?? 1); m <= Math.min(12, gl.maxPeriodInFile || 0); m++) months.push(m);
    return {
      key,
      balances: gl && (gl.beginning || startMonth > 1) ? balancesThrough(gl, startMonth - 1) : null,
      monthly: gl?.monthly ?? null,
      months,
    };
  });
  const placements = placeSections(
    split.sections.map((s, i) => ({ index: s.index, opening: parsed[i].beginning, activity: activityCodes(s.rows), monthly: parsed[i].monthly, paidFor: paidForCodes(s.rows) })),
    candidates, resolve, headerCode(split.preamble), FUND_BUILDINGS,
  );

  const imported: Record<string, unknown>[] = [];
  const failed: { index: number; key: string; error: string }[] = [];
  const unplaced: { index: number; accounts: number; cash: number | null; note: string }[] = [];
  // 2010 before 2000: 2010's Office Rental feeds the 2000 allocation's Shared
  // Leasing & Maintenance Office, so it must be on file when 2000 sends.
  const rank = (k: string | null) => (k === "2010" ? 0 : k === "2000" ? 2 : 1);
  for (const p of [...placements].sort((a, b) => rank(a.key) - rank(b.key))) {
    const sec = split.sections[p.index];
    if (!p.key) {
      const g = parsed[p.index];
      const cash = g.ytdTotal["0110-0000"] ?? g.beginning["0110-0000"] ?? null;
      unplaced.push({ index: p.index, accounts: sec.accounts, cash, note: p.note });
      continue;
    }
    const m = mappings[p.key];
    const rows = sectionAsFile(split.preamble, sec, m?.propertyCode ?? p.key, m?.entityName ?? p.key) as (string | number | null)[][];
    const ws = XLSX.utils.aoa_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
    const buf = Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
    try {
      const one = await importGlRows(rows, buf, `${fileName} · ${p.key}`, form, req, { allowFallbackKey: false });
      if (one.status === 200) imported.push({ ...one.body, placedBy: p.how, placedNote: p.note, section: p.index });
      else failed.push({ index: p.index, key: p.key, error: String(one.body.error ?? "Import failed") });
    } catch (e) {
      failed.push({ index: p.index, key: p.key, error: e instanceof Error ? e.message : "Import failed" });
    }
  }

  // In the logs too, so "why didn't X read?" can be answered after the fact.
  console.log(`[gl/pall] ${fileName}: ${imported.length} imported · ${unplaced.map((u) => `section ${u.index + 1} unplaced (${u.note})`).join("; ") || "none unplaced"}${failed.length ? ` · failed: ${failed.map((f) => `${f.key} (${f.error})`).join("; ")}` : ""}`);
  const got = new Set(imported.map((r) => String(r.key)));
  const notInFile = (await monthlyStatements()).filter((m) => !got.has(m.key)).map((m) => ({ key: m.key, name: propertyName(m.key, m.entityName) }));
  await logAudit({ event: "gl.upload-pall", user: String(form.get("uploadedBy") ?? "") || null, ip: auditIp(req),
    detail: `${fileName} · ${split.sections.length} sections · ${imported.length} imported · ${unplaced.length} unplaced · ${failed.length} failed` });
  return {
    ok: true, pall: true, year, maxPeriodInFile: range?.maxPeriodInFile ?? null,
    sections: split.sections.length, imported, unplaced, failed, notInFile,
  };
}
