"use client";

// THE ESTIMATES' ONE SIGN-OFF (owner, 12/2026: "a quick gut check and sign
// off … the budgets are made"). The estimates follow the budget, so this is a
// look over the table and one sign-off per property — nothing about the
// budget is re-asked. Only a KNOWN problem is said, one specific line each
// (`propertyIssues`: an estimate that does not follow its own budget, or
// estimates that do not add up to the recovery line). It stands until a
// tenant's own estimate moves, and then says whose, old figure to new
// (`signedFigures.ts`). The Skyline import waits for it. Signing off LOCKS the
// estimates (`estimateLock.ts`) until someone unlocks them.

import { CircleCheck, Lock, TriangleAlert } from "lucide-react";
import { StatusBanner } from "@/app/components/StatusBanner";
import { titleName } from "@/app/components/LastImported";
import { movedText } from "@/lib/financials/budgets/signedFigures";
import { type Gate } from "@/lib/financials/budgets/estimateReview";
import { UnlockButton } from "./UnlockButton";
import type { EstimateLock } from "@/lib/financials/budgets/estimateLock";

const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** The sign-off IN THE SECTION HEADING (owner, 12/17/26: "move the sign off
 *  above to tighten it up"): a status in words with its icon, and the one
 *  button. What needs a look (problems, notes) stays in the card below. */
export function EstimateSignoff({ gate, lock, canSign, busy, error, onSign, onClear }: {
  gate: Gate; lock?: EstimateLock | null; canSign: boolean; busy: boolean; error: string | null;
  onSign: () => void; onClear: () => void;
}) {
  const s = lock ?? gate.signoff;
  const problems = lock ? 0 : gate.issues.length;
  const n = gate.moved.length;
  const [Icon, color, text] = problems ? [TriangleAlert, "var(--c-b42318)", `${problems} problem${problems === 1 ? "" : "s"} to look at`]
    : lock ? [Lock, "var(--c-067647)", `Locked · signed off by ${titleName(lock.by)} · ${when(lock.at)}`]
    : s ? [CircleCheck, "var(--c-067647)", `Signed off by ${titleName(s.by)} · ${when(s.at)}`]
    : gate.stale ? [TriangleAlert, "var(--c-b54708)", n ? `${n} estimate${n === 1 ? "" : "s"} changed since sign-off` : "Budget changed since sign-off"]
    : [null, "var(--muted)", "Not signed off"];
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color, fontSize: "var(--fs-14)", fontWeight: 600 }}>
        {Icon && <Icon size={16} strokeWidth={1.75} aria-hidden />}{text}
      </span>
      {canSign && (lock ? <UnlockButton busy={busy} onUnlock={onClear} />
        : s ? <button type="button" className="btn sm" disabled={busy} onClick={onClear}>Reopen</button>
        : <button type="button" className="btn sm primary" disabled={busy || problems > 0} onClick={onSign}>Looks good — sign off</button>)}
      {error && <span style={{ color: "var(--c-b42318)", fontSize: "var(--fs-13)" }}>{error}</span>}
    </span>
  );
}

/** Inside the card: only what needs a look — the problems, then the notes on
 *  why the estimates differ from the recovery line. Nothing when all is well. */
export function EstimateReviewPanel({ gate }: { gate: Gate }) {
  const problems = gate.issues.length;
  if (!problems && !gate.notes?.length && !gate.moved.length) return null;
  return (
    <div style={{ margin: "0 16px 10px", display: "grid", gap: 8 }}>
      {problems > 0 && (
        <StatusBanner compact tone="danger" title={`${problems} problem${problems === 1 ? "" : "s"} to look at`}>
          <div style={{ display: "grid", gap: 2 }}>{gate.issues.map((x, i) => <div key={i}>{x}</div>)}</div>
        </StatusBanner>
      )}
      {gate.stale && gate.moved.length > 0 && (
        <StatusBanner compact tone="warning" title={`Changed since ${titleName(gate.stale.by)} signed off ${when(gate.stale.at)}`}>
          <div style={{ display: "grid", gap: 2 }}>{gate.moved.map((m) => <div key={m.unitRef}>{movedText(m)} a month</div>)}</div>
        </StatusBanner>
      )}
      {gate.notes?.length ? (
        <StatusBanner compact tone="info" title="Why the estimates differ from the budget's recovery line">
          <div style={{ display: "grid", gap: 2 }}>{gate.notes.map((x, i) => <div key={i}>{x}</div>)}</div>
        </StatusBanner>
      ) : null}
    </div>
  );
}
