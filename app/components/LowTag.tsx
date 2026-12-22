"use client";

// "LOW" under a tenant's current estimate: they are billed less than the year is
// costing, so part of next year's change is only catching up (owner, 12/22/26).
import { HoverCard } from "./HoverCard";
import { Pill, TONE_AMBER } from "./Pill";

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;

export function LowTag({ low, tenant, year }: { low?: { cost: number; billed: number } | null; tenant: string; year: number }) {
  if (!low) return null;
  return (
    <div style={{ marginTop: 3 }}>
      <HoverCard title={`${tenant} · ${year} a month`}
        rows={[{ label: "Billed", value: usd(low.billed) }, { label: "Actual cost (reproj., no snow)", value: usd(low.cost) }]}
        footer={{ label: "Billed low by", value: usd(low.cost - low.billed) }}>
        <Pill tone={TONE_AMBER}>LOW</Pill>
      </HoverCard>
    </div>
  );
}
