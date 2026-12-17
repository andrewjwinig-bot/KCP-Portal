// The Data Health checks, read from the portal's own stores. Each check runs
// on its own; one that throws reads "unknown" with the reason (never "ok").
import "server-only";
import { type HealthCheck, type HealthStatus, daysSince, freshness, ageWords, failedCheck, monthName, sortChecks } from "./health";
import { outstandingGlUploads } from "@/lib/financials/operating-statements/outstanding";
import { listFullGls } from "@/lib/financials/operating-statements/statementStore";
import { monthlyStatements } from "@/lib/financials/operating-statements/mappingStore";
import { reconcileGlFiles } from "@/lib/financials/operating-statements/glAssemble";
import { loadManagementFees } from "@/lib/financials/management-fees/compute";
import { loadUnsent } from "@/lib/invoicing/unsentLoad";
import { loadBalances, todayET } from "@/lib/financials/bank-balances/store";
import { allRuns } from "@/lib/statements/store";
import { allAgingSnapshots } from "@/lib/statements/agingStore";
import { quarterlyObligations } from "@/lib/cam/retail/quarterlySend";
import { listBankTransfers } from "@/lib/bankTransfers/storage";
import { openAdvances } from "@/lib/bankTransfers/advances";
import { getReviewSweep, REVIEW_RULES_VERSION } from "@/lib/financials/operating-statements/flagStore";
import { JOBS } from "@/lib/jobs/schedule";
import { getJobRuns } from "@/lib/jobs/runStore";
import { judgeJob } from "@/lib/jobs/watch";
import { loadStatement } from "@/lib/financials/operating-statements/loadStatement";
import { loadReprojection } from "@/lib/financials/reprojections/load";
import { backtestAllOffice } from "@/lib/cam/office/backtestLoad";
import { loadPoolTracker } from "@/lib/cam/poolTrackerLoad";
import { CLOSED_RECON_THROUGH } from "@/lib/cam/reconYears";
import { disagreements, inPool, occupancyDisagreement, reprojYtd } from "./consistency";
import { resolveCurrentRentroll } from "@/lib/rentroll/current";
import { spacesFromRoll, type RollPropertyForSpace } from "@/lib/interplex/spaces";
import { testFitGaps } from "@/lib/testfits";
import { BUSINESS_PARK_CODES, SHOPPING_CENTER_CODES, occupancyOf } from "@/lib/properties/portfolioGroups";
import { buildMonthlyReport } from "@/lib/reports/monthly";
import { getKeptEstimates } from "@/lib/financials/budgets/keptEstimates";
import { propertyIssues, propertyNotes } from "@/lib/financials/budgets/estimateReview";

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

async function run(id: string, title: string, href: string, fn: () => Promise<Omit<HealthCheck, "id" | "title" | "href">>): Promise<HealthCheck> {
  try { return { id, title, href, ...(await fn()) }; } catch (e) { return failedCheck(id, title, href, e); }
}

export async function loadDataHealth(now = new Date()): Promise<{ checks: HealthCheck[]; generatedAt: string }> {
  const year = Number(todayET(now).slice(0, 4));
  const OS = "/financials/operating-statements";

  const checks = await Promise.all([
    // 1. Every statement's GL in through the month it is due.
    run("gl-due", "General Ledgers in", OS, async () => {
      const { expected, behind } = await outstandingGlUploads(now);
      return {
        status: behind.length ? "bad" : "ok",
        summary: behind.length
          ? `${behind.length} ${plural(behind.length, "property", "properties")} behind — ${monthName(expected.period)} ${expected.year} is due`
          : `Every statement is posted through ${monthName(expected.period)} ${expected.year}`,
        todo: behind.length ? "Import the PALL General Ledger for the month due" : undefined,
        items: behind.map((b) => ({ label: `${b.propertyCode} · ${b.name}`, detail: b.latest ? `through ${monthName(b.latest.period)} ${b.latest.year}` : "nothing imported" })),
      };
    }),

    // 2. Each property's GL agrees with its own ending balances.
    run("gl-ties", "GLs tie to their balances", OS, async () => {
      const [mappings, fulls] = await Promise.all([monthlyStatements(), listFullGls()]);
      const items: HealthCheck["items"] = [];
      let checked = 0;
      for (const m of mappings) {
        const files = fulls.filter((g) => g.key === m.key && g.year === year);
        if (!files.length) continue;
        const r = reconcileGlFiles(files);
        if (!r.checked) continue;
        checked++;
        if (r.mismatches.length) {
          const worst = [...r.mismatches].sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))[0];
          items.push({
            label: `${m.propertyCode} · ${m.entityName}`,
            detail: `${r.mismatches.length} ${plural(r.mismatches.length, "account")} off — largest ${worst.account}${worst.name ? ` ${worst.name}` : ""} by ${money(worst.diff)}`,
            href: `${OS}?key=${encodeURIComponent(m.key)}`,
          });
        }
      }
      return {
        status: (!checked ? "unknown" : items.length ? "bad" : "ok") as HealthStatus,
        summary: !checked ? `No ${year} GL with ending balances to check` : items.length ? `${items.length} of ${checked} don't tie` : `All ${checked} tie`,
        todo: items.length ? "Re-import that property's GL; if it still doesn't tie, the file is missing activity" : undefined,
        items,
      };
    }),

    // 3. Management fees: the buildings' 6610 = 2010's 4510, month by month.
    run("mgmt-fees", "Management fees tie (6610 = 4510)", "/financials/management-fees", async () => {
      const ic = (await loadManagementFees(year)).intercompany;
      if (!ic) return { status: "unknown" as HealthStatus, summary: "2010's GL is not in for this year", items: [] };
      const off = ic.months.filter((m) => m.status === "off" || m.status === "not-posted");
      return {
        status: (ic.missingGl.length ? "warn" : off.length ? "bad" : "ok") as HealthStatus,
        summary: ic.missingGl.length
          ? `Can't judge — no GL for ${ic.missingGl.join(", ")}`
          : off.length
            ? `${off.length} ${plural(off.length, "month")} off through ${monthName(ic.through)} — ${money(ic.varianceYtd)} YTD`
            : `Ties every month through ${monthName(ic.through)}`,
        todo: off.length ? "Adjust 2010's management fee entry (4510) to the buildings' 6610 — the report gives the entry" : undefined,
        items: off.map((m) => ({
          label: monthName(m.month),
          detail: m.status === "not-posted"
            ? `2010 booked nothing — buildings ${money(m.buildingsFee)}`
            : `2010 ${money(m.likRevenue)} vs buildings ${money(m.buildingsFee)} (${m.variance < 0 ? "short" : "over"} ${money(m.variance)})`,
        })),
      };
    }),

    // The automated CAM recon method re-run on the last closed year, beside
    // the reconciliation as SENT (lib/cam/office/backtest.ts).
    run("cam-backtest", "Automated CAM recon reproduces the sent year", "/cam-recon/backtest", async () => {
      const bs = await backtestAllOffice(CLOSED_RECON_THROUGH);
      const judged = bs.filter((b) => b.gl === "ok");
      const off = judged.filter((b) => !b.ties);
      if (!judged.length) return { status: "unknown" as HealthStatus, summary: `No office building has a full ${CLOSED_RECON_THROUGH} GL in the portal to test against`, items: [] };
      return {
        status: (off.length ? "warn" : "ok") as HealthStatus,
        summary: off.length
          ? `${off.length} of ${judged.length} office buildings differ from the ${CLOSED_RECON_THROUGH} statements as sent`
          : `All ${judged.length} office buildings with a full GL reproduce ${CLOSED_RECON_THROUGH} to $5`,
        todo: off.length ? "Open the back-test: each difference names its line, escrow or gross-up" : undefined,
        items: off.map((b) => {
          const t = b.tenants.filter((x) => Math.abs(x.diff) > 5);
          const l = b.lines.filter((x) => Math.abs(x.diff) > 5);
          return { label: `${b.code} · ${b.name}`, detail: `${t.length} tenants, ${l.length} expense lines off`, href: "/cam-recon/backtest" };
        }),
      };
    }),

    // Each reconciled building's recoverable pool, checked all year: its
    // journal-entry lines against their schedules, known errors on its lines.
    run("cam-pool", "CAM pools on track", "/cam-recon/pool", async () => {
      const bs = await loadPoolTracker(year);
      const check = bs.filter((b) => b.status === "check");
      const watch = bs.filter((b) => b.status === "watch");
      return {
        status: (check.length ? "bad" : watch.length ? "warn" : bs.length ? "ok" : "unknown") as HealthStatus,
        summary: check.length || watch.length
          ? [check.length ? `${check.length} to check` : "", watch.length ? `${watch.length} running over budget` : ""].filter(Boolean).join(" · ")
          : `All ${bs.length} reconciled buildings on track`,
        todo: check.length ? "Open the Pool Tracker: each building names the line, schedule or flag" : undefined,
        items: [...check, ...watch].map((b) => ({
          label: `${b.code} · ${b.name}`,
          detail: b.status === "check"
            ? [...b.checks.filter((c) => !c.ok).map((c) => `${c.what}: ${c.detail}`), ...b.issues.filter((i) => i.tier === "fix").slice(0, 2).map((i) => `${i.line}: ${i.why}`)].join(" · ")
            : `Pool ${b.pool.pct != null ? `+${(b.pool.pct * 100).toFixed(1)}%` : ""} over the budget the estimates were built on`,
          href: "/cam-recon/pool",
        })),
      };
    }),

    // 4. Processed batches that never reached AvidXchange.
    run("avid", "Invoices reached AvidXchange", "/invoices", async () => {
      const { unsent } = await loadUnsent(now);
      return {
        status: unsent.length ? "bad" : "ok",
        summary: unsent.length ? `${unsent.length} ${plural(unsent.length, "batch", "batches")} processed and not sent` : "Every processed batch was sent",
        todo: unsent.length ? "Open the invoicer and send it" : undefined,
        items: unsent.map((u) => ({
          label: `${u.label} · ${u.period}`,
          detail: `processed ${u.days} ${plural(u.days, "day")} ago${u.by ? ` by ${u.by}` : ""}`,
          href: u.source === "allocated" ? "/allocated-invoicer" : u.source === "credit-card" ? "/expenses" : "/",
        })),
      };
    }),

    // 5. Weekly bank balances.
    run("bank", "Bank balances current", "/financials/cash-analysis", async () => {
      const doc = await loadBalances();
      const newest = Object.values(doc.accounts).map((a) => a.importedAt).sort().pop() ?? null;
      const d = daysSince(newest, now);
      const status = freshness(d, 8, 15);
      return { status, summary: `Bank balances ${ageWords(d)}`, todo: status !== "ok" ? "Import this week's bank balances" : undefined, items: [] };
    }),

    // 6. The month's Laser Statement.
    run("laser", "Laser Statement current", "/tenant-statements", async () => {
      const newest = (await allRuns()).map((r) => r.updatedAt).sort().pop() ?? null;
      const d = daysSince(newest, now);
      const status = freshness(d, 35, 50);
      return { status, summary: `Laser Statement ${ageWords(d)}`, todo: status !== "ok" ? "Import this month's Laser Statement" : undefined, items: [] };
    }),

    // 7. The Credit Balance Report.
    run("aging", "Credit Balance Report current", "/tenant-statements/credits", async () => {
      const newest = (await allAgingSnapshots()).map((s) => s.importedAt).sort().pop() ?? null;
      const d = daysSince(newest, now);
      const status = freshness(d, 35, 50);
      return { status, summary: `Credit Balance Report ${ageWords(d)}`, todo: status !== "ok" ? "Import the Credit Balance Report" : undefined, items: [] };
    }),

    // 8. Wawa's quarterly CAM.
    run("quarterly", "Quarterly CAM sent", "/cam-recon", async () => {
      const due = (await quarterlyObligations(now)).filter((q) => q.overdue);
      return {
        status: due.length ? "bad" : "ok",
        summary: due.length ? `${due.length} ${plural(due.length, "quarter")} past due` : "Every closed quarter has gone out",
        todo: due.length ? "Send it from the quarterly billing on CAM Reconciliation" : undefined,
        items: due.map((q) => ({ label: `${q.name} · Q${q.quarter} ${q.year}`, detail: `due ${q.due} — ${q.reason}`, href: q.href })),
      };
    }),

    // 9. The kept Flags to Investigate sweep is on the current rules and the
    //    newest GL — the downloads, Randy's card and the checklist read it.
    run("flags-fresh", "Flags list on current data", "/financials/operating-statements/review", async () => {
      const kept = (await getReviewSweep(year, { anyRules: true, allowStale: true })) as (Awaited<ReturnType<typeof getReviewSweep>> & { rulesVersion?: number }) | null;
      if (!kept) return { status: "warn" as HealthStatus, summary: `No ${year} review kept yet`, todo: "Open Flags to Investigate to run one", items: [] };
      const oldRules = kept.rulesVersion !== REVIEW_RULES_VERSION;
      const off = oldRules || kept.stale;
      return {
        status: (off ? "warn" : "ok") as HealthStatus,
        summary: oldRules ? "Kept review predates the current flag rules" : kept.stale ? "Kept review predates the newest GL import" : "Kept review is on the current rules and the newest GL",
        todo: off ? "Open Flags to Investigate — it re-runs the review" : undefined,
        items: [],
      };
    }),

    // 10. Advances that should have come back.
    run("advances", "Advances repaid", "/bank-transfers", async () => {
      const open = openAdvances((await listBankTransfers()).transfers, todayET(now)).filter((a) => a.overdue);
      return {
        status: open.length ? "bad" : "ok",
        summary: open.length
          ? `${open.length} ${plural(open.length, "advance")} out over a week — ${money(open.reduce((s, a) => s + a.outstanding, 0))}`
          : "No advance is overdue",
        todo: open.length ? "Transfer it back, or mark it repaid on Bank Transfers" : undefined,
        items: open.map((a) => ({ label: `${a.fromLabel} to ${a.toLabel}`, detail: `${money(a.outstanding)} out ${a.daysOut} days${a.by ? ` · ${a.by}` : ""}` })),
      };
    }),

    // 11. The scheduled jobs ran, and finished. A job that didn't fire, failed,
    // or was cut off at its time limit is a portal problem to fix.
    run("jobs", "Scheduled jobs ran", "/data-health", async () => {
      const runs = await getJobRuns();
      const verdicts = JOBS.map((j) => judgeJob(j, runs[j.id], now));
      const off = verdicts.filter((v) => v.state === "missed" || v.state === "failed" || v.state === "cut-off" || v.state === "slow");
      const pending = verdicts.filter((v) => v.state === "pending").length;
      return {
        status: (off.some((v) => v.state === "failed" || v.state === "cut-off") ? "bad" : off.length ? "warn" : "ok") as HealthStatus,
        summary: off.length
          ? `${off.length} of ${JOBS.length} ${plural(off.length, "job")} didn't run cleanly or ran near the time limit`
          : pending ? `Recording — ${JOBS.length - pending} of ${JOBS.length} jobs seen so far` : `All ${JOBS.length} ran on schedule`,
        todo: off.length ? "Read the job's Vercel logs and fix the cause" : undefined,
        items: off.map((v) => ({ label: v.job.label, detail: v.text })),
      };
    }),

    // 12. Same number, every page: the statement's year-to-date vs the
    // Reprojections page's actual months. Both read the same GL, so any
    // difference is a calculation bug in one of them.
    run("same-noi", "Statement = Reprojections", OS, async () => {
      const mappings = await monthlyStatements();
      const results = await inPool(mappings, 4, async (m) => {
        try {
          const [st, rp] = await Promise.all([loadStatement(m.key, year), loadReprojection(m.key, year)]);
          if (!st || !rp) return null;
          const period = st.meta.period;
          const R = rp.reprojection.rollups, S = st.statement.rollups;
          const off = disagreements([
            { label: "Revenue", a: S.totalRevenues.ytdActual, b: reprojYtd(R.totalRevenues.actual, period) },
            { label: "Op Ex", a: S.totalOperatingExpenses.ytdActual, b: reprojYtd(R.totalOperatingExpenses.actual, period) },
            { label: "NOI", a: S.netOperatingIncome.ytdActual, b: reprojYtd(R.netOperatingIncome.actual, period) },
          ]);
          return { m, period, off, checked: true };
        } catch (e) {
          return { m, period: 0, off: [], checked: false, error: e instanceof Error ? e.message : String(e) };
        }
      });
      const done = results.filter((r) => r?.checked);
      const bad = done.filter((r) => r!.off.length);
      const failed = results.filter((r) => r && !r.checked);
      return {
        status: (bad.length ? "bad" : failed.length ? "warn" : done.length ? "ok" : "unknown") as HealthStatus,
        summary: bad.length ? `${bad.length} of ${done.length} disagree` : `All ${done.length} agree${failed.length ? ` · ${failed.length} couldn't be read` : ""}`,
        todo: bad.length ? "Trace the figure (trace-a-number skill) and fix whichever page computes it wrong" : undefined,
        items: [
          ...bad.map((r) => ({
            label: `${r!.m.propertyCode} · ${r!.m.entityName}`,
            detail: `YTD ${monthName(r!.period)}: ${r!.off.map((d) => `${d.label} ${money(d.a)} vs ${money(d.b)}`).join(" · ")}`,
            href: `${OS}?key=${encodeURIComponent(r!.m.key)}`,
          })),
          ...failed.map((r) => ({ label: `${r!.m.propertyCode} · ${r!.m.entityName}`, detail: `Couldn't load: ${(r as { error?: string }).error ?? ""}` })),
        ],
      };
    }),

    // 13. Occupancy: the rent-roll parser's totals (the dashboard's Portfolio
    // Occupancy card) vs the units by the occupancy rule (the Monthly Review,
    // the rent roll page) — and the Review's group totals vs the card's.
    run("testfits", "Vacant offices have test-fits", "/rentroll", async () => {
      const roll = await resolveCurrentRentroll();
      if (!roll) return { status: "unknown" as HealthStatus, summary: "No rent roll imported", items: [] };
      const g = testFitGaps(spacesFromRoll((roll.properties ?? []) as RollPropertyForSpace[]).map((s) => s.unit));
      const items: HealthCheck["items"] = [
        ...g.missing.map((u) => ({ label: u, detail: "Vacant, no test-fit yet — the monthly test-fit routine builds it", href: `/units/${u}` })),
        ...g.awaiting.map((u) => ({ label: u, detail: "Waiting on a clean floor plan (only a scan on file)", href: `/units/${u}` })),
      ];
      return {
        status: (g.missing.length ? "warn" : "ok") as HealthStatus,
        summary: g.missing.length
          ? `${g.missing.length} vacant suite${g.missing.length === 1 ? "" : "s"} without test-fits`
          : `${g.done.length} of ${g.done.length + g.awaiting.length} vacant suites have test-fits${g.awaiting.length ? ` · ${g.awaiting.length} waiting on a clean plan` : ""}`,
        todo: g.missing.length ? "Run the build-testfit skill (the monthly routine does, on the 4th)." : undefined,
        items,
      };
    }),
    run("same-occupancy", "Occupancy agrees across pages", "/rentroll", async () => {
      const roll = await resolveCurrentRentroll();
      if (!roll) return { status: "unknown" as HealthStatus, summary: "No rent roll imported", items: [] };
      const items: HealthCheck["items"] = [];
      for (const p of roll.properties ?? []) {
        const d = occupancyDisagreement(p, occupancyOf);
        if (d) items.push({ label: p.propertyCode, detail: `Parsed totals off the units by ${Math.round(d.total).toLocaleString()} SF total, ${Math.round(d.occupied).toLocaleString()} SF occupied` });
      }
      const et = todayET(now);
      const report = await buildMonthlyReport(Number(et.slice(0, 4)), Number(et.slice(5, 7)), now);
      for (const [key, codes] of [["bp", BUSINESS_PARK_CODES], ["sc", SHOPPING_CENTER_CODES]] as const) {
        const g = report.groups.find((x) => x.key === key);
        const ps = (roll.properties ?? []).filter((p) => codes.has(p.propertyCode.toUpperCase()));
        const total = ps.reduce((s, p) => s + (p.totalSqft ?? 0), 0), occ = ps.reduce((s, p) => s + (p.occupiedSqft ?? 0), 0);
        const cardPct = total ? (occ / total) * 100 : 0;
        if (g && Math.abs(g.occPct - cardPct) >= 0.05) {
          items.push({ label: g.label, detail: `Monthly Review ${g.occPct.toFixed(1)}% vs Portfolio Occupancy card ${cardPct.toFixed(1)}%${report.rentRollMonth ? ` (Review reads the ${report.rentRollMonth} roll)` : ""}` });
        }
      }
      return {
        status: (items.length ? "bad" : "ok") as HealthStatus,
        summary: items.length ? `${items.length} ${plural(items.length, "difference")}` : "Card, Monthly Review and rent roll agree",
        todo: items.length ? "Find which page counts the space differently and make it read the one rule" : undefined,
        items,
      };
    }),

    // 14. The tenants' CAM / RET estimates add up to the budget's recovery
    // lines (the review kept with each property's estimates).
    run("estimates-tie", "CAM estimates tie to the budget", "/cam-recon/estimates", async () => {
      const budgetYear = year + 1;
      const kept = Object.values(await getKeptEstimates(budgetYear));
      const items: HealthCheck["items"] = [];
      for (const p of kept) {
        if (p.locked || !p.review) continue;
        const issues = [...propertyIssues(p.review), ...propertyNotes(p.review)];
        if (issues.length) items.push({ label: `${p.code} · ${p.name}`, detail: issues.slice(0, 3).join(" · ") + (issues.length > 3 ? ` · +${issues.length - 3} more` : "") });
      }
      return {
        status: (!kept.length ? "unknown" : items.length ? "warn" : "ok") as HealthStatus,
        summary: !kept.length ? `No ${budgetYear} estimates kept yet` : items.length ? `${items.length} of ${kept.length} don't follow their budget` : `All ${kept.length} follow their budget`,
        todo: items.length ? "Open CAM / RET Estimates; if the budget is right, the estimate math is the bug" : undefined,
        items,
      };
    }),
  ]);

  return { checks: sortChecks(checks), generatedAt: now.toISOString() };
}
