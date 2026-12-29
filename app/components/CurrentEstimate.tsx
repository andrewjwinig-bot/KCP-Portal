"use client";

// A tenant's CURRENT monthly estimate, on the budget's CAM Estimates card and
// the CAM / RET Estimates page. Every one hovers what is billed beside what the
// year is actually costing (owner, 12/22/26: "even if its not off by a lot or at
// all still good to know"); LOW under it where the bill is well below cost.
import { HoverCard } from "./HoverCard";
import { Pill, TONE_AMBER } from "./Pill";

const usd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
type Cost = { cost: number; billed: number; snowIn?: boolean };

export function CurrentEstimate({ tenant, year, text, rows, actual, low }: {
  tenant: string; year: number; text: string;
  /** CAM / INS / RET as billed. */
  rows: { label: string; value: string }[];
  actual?: Cost | null; low?: boolean;
}) {
  const short = actual ? Math.round(actual.cost - actual.billed) : 0;
  return (
    <HoverCard title={`${tenant} \u00b7 ${year} a month`}
      rows={[...rows, ...(actual ? [
        { label: "Billed", value: usd(actual.billed) },
        { label: `Actual cost (reproj.${actual.snowIn ? "" : ", no snow"})`, value: usd(actual.cost) },
      ] : [])]}
      footer={actual ? Math.abs(short) < 1 ? { label: "Billed at cost", value: "$0" }
        : { label: short > 0 ? "Billed low by" : "Billed high by", value: usd(Math.abs(short)) } : undefined}>
      <span>{text}{low && <span style={{ display: "block", marginTop: 3 }}><Pill tone={TONE_AMBER}>LOW</Pill></span>}</span>
    </HoverCard>
  );
}
