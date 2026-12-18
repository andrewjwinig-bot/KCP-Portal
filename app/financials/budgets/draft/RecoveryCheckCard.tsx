"use client";

// THE RECOVERY CHECK, every property in the book on one screen (the "All …"
// tab). Per property: what tenants are budgeted to recover against the
// recoverable pool they recover it from — CAM + INS together, RET alone
// (`recoveryCheck.ts`). The budget year's ratio ONLY — the recon year's sat
// beside it and the owner removed it ("we need 2027 recovery ratio here, not
// past years"). Above the ceiling is flagged for review — nothing is scaled
// back. Click a property's tab to see its tenants.

import { useState } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { HoverCard } from "@/app/components/HoverCard";
import { InfoPopover } from "@/app/components/InfoPopover";
import { SectionHead } from "./SectionHead";
import { th, td, thL, tdL } from "@/app/components/tableStyles";
import type { BudgetDraft } from "@/lib/financials/budgets/draft";
import type { GroupCheck } from "@/lib/financials/budgets/recoveryCheck";

const money0 = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");
const pct = (r: number | null | undefined) => (r == null ? "–" : `${(r * 100).toFixed(1)}%`);

export function RecoveryCheckCard({ checks, year }: { checks: NonNullable<BudgetDraft["recoveryChecks"]>; year: number }) {
  // Collapsed by default, like the page's other review sections (owner, 12/17/26).
  const [open, setOpen] = useState(false);
  if (!checks.length) return null;
  const over = checks.filter((p) => p.checks.some((c) => c.over)).length;
  const cells = (c?: GroupCheck) => {
    if (!c || !(c.pool > 0)) return <><td style={td}>–</td><td style={td}>–</td><td style={td}>–</td></>;
    const color = c.over ? "var(--c-b45309)" : undefined;
    return (
      <>
        <td style={td}>{money0(c.recovered)}</td>
        <td style={td}>{money0(c.pool)}</td>
        <td style={{ ...td, fontWeight: 800, color }}>
          <HoverCard title={`${c.label} · Recovery Ratio`} width={320} rows={[
            { label: `${year} recoveries`, value: money0(c.recovered) },
            { label: `${year} budget pool`, value: money0(c.pool) },
            { label: "Review above", value: money0(c.ceiling) },
            ...(c.over ? [{ label: "Above it by", value: money0(c.recovered - c.ceiling), color: "var(--c-b45309)" }] : []),
          ]}>
            <span>{pct(c.ratio)}</span>
          </HoverCard>
        </td>
      </>
    );
  };
  return (
    <>
    <SectionHead title="Recovery Check" open={open} onToggle={() => setOpen((o) => !o)}
      info={<InfoPopover label="About the check">
        Each property&apos;s {year} recoveries ÷ the recoverable pool they come from. Admin fees take a fully leased NNN property past 100%,
        so only a ratio above 115% is flagged — nothing is adjusted.
      </InfoPopover>}
      status={over > 0
        ? <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--c-b54708)", fontSize: "var(--fs-14)", fontWeight: 600 }}><TriangleAlert size={16} strokeWidth={1.75} aria-hidden />{over} to review</span>
        : <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--c-067647)", fontSize: "var(--fs-14)", fontWeight: 600 }}><CircleCheck size={16} strokeWidth={1.75} aria-hidden />All within range</span>} />
    {open && <div className="card" style={{ padding: 0 }}>
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thL} />
              <th style={{ ...th, textAlign: "center" }} colSpan={3}>CAM + INS</th>
              <th style={{ ...th, textAlign: "center" }} colSpan={3}>RET</th>
            </tr>
            <tr>
              <th style={thL}>Property</th>
              <th style={th}>Recovered</th><th style={th}>Pool</th><th style={th}>{year} Ratio</th>
              <th style={th}>Recovered</th><th style={th}>Pool</th><th style={th}>{year} Ratio</th>
            </tr>
          </thead>
          <tbody>
            {checks.map((p) => (
              <tr key={p.code}>
                <td style={tdL}><code style={{ fontSize: "var(--fs-12)", fontWeight: 700, color: "var(--brand)" }}>{p.code}</code> <span style={{ fontWeight: 600 }}>{p.name}</span></td>
                {cells(p.checks.find((c) => c.group === "camIns"))}
                {cells(p.checks.find((c) => c.group === "ret"))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>}
    </>
  );
}
