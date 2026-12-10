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
  ]);

  return { checks: sortChecks(checks), generatedAt: now.toISOString() };
}
