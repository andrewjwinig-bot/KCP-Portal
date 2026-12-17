"use client";

// THE ESTIMATES' ONE SIGN-OFF (owner, 12/2026: "a quick gut check and sign
// off … the budgets are made"). The estimates follow the budget, so this is a
// look over the table and one sign-off per property — nothing about the
// budget is re-asked. Only a KNOWN problem is said, one specific line each
// (`propertyIssues`: an estimate that does not follow its own budget, or
// estimates that do not add up to the recovery line). A budget change after
// the sign-off reopens it. The Skyline import waits for it.

import { StatusBanner } from "@/app/components/StatusBanner";
import { type Gate } from "@/lib/financials/budgets/estimateReview";

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

export function EstimateReviewPanel({ year, gate, canSign, busy, error, onSign, onClear }: {
  year: number; gate: Gate; canSign: boolean; busy: boolean; error: string | null;
  onSign: () => void; onClear: () => void;
}) {
  const s = gate.signoff;
  const problems = gate.issues.length;
  const title = s ? `Signed off by ${s.by} · ${when(s.at)}`
    : problems ? `${problems} problem${problems === 1 ? "" : "s"} to look at`
    : gate.stale ? "The budget changed since it was signed off"
    : "Ready for sign-off";
  // Not signed off yet is a step, not a warning (owner: "misleading to have
  // this read like an error message") — neutral until something is wrong.
  const tone = s ? "success" : problems ? "danger" : gate.stale ? "warning" : "info";
  return (
    <div style={{ margin: "0 16px 10px" }}>
      <StatusBanner compact tone={tone} title={title}
        actions={canSign ? (s
          ? <button type="button" className="btn sm" disabled={busy} onClick={onClear}>Reopen</button>
          : <button type="button" className="btn sm primary" disabled={busy} onClick={onSign}>Looks good — sign off</button>) : undefined}>
        {problems
          ? <div style={{ display: "grid", gap: 2 }}>{gate.issues.map((x, i) => <div key={i}>{x}</div>)}</div>
          : s ? "The Skyline import is ready." : `Estimates follow the ${year} budget. Sign off to release the Skyline import.`}
      </StatusBanner>
      {gate.notes?.length ? (
        <div style={{ marginTop: 8 }}>
          <StatusBanner compact tone="info" title="Why the estimates differ from the budget's recovery line">
            <div style={{ display: "grid", gap: 2 }}>{gate.notes.map((x, i) => <div key={i}>{x}</div>)}</div>
          </StatusBanner>
        </div>
      ) : null}
      {error && <div style={{ color: "var(--c-b42318)", fontSize: "var(--fs-13)", marginTop: 6 }}>{error}</div>}
    </div>
  );
}
