"use client";

// Escrow vs GL — each tenant's escrow on the reconciliation beside what the
// GL billed their suite (lib/cam/escrowCheck.ts). For 2025 it is the proof
// before the GL is trusted; from 2026 the recon's escrow IS the GL's, so a
// difference is a figure someone typed over it.

import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { StatusBanner } from "@/app/components/StatusBanner";
import { HoverCard } from "@/app/components/HoverCard";
import { th, thL, td, tdL } from "@/app/components/tableStyles";
import type { EscrowCheck } from "@/lib/cam/escrowCheck";
import type { EscrowCompareRow } from "@/lib/cam/escrowGl";

const MONTHS = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function cell(n: number): string {
  const r = Math.round(n);
  if (!r) return "—";
  const s = Math.abs(r).toLocaleString("en-US");
  return r < 0 ? `(${s})` : s;
}
const dollars = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

type Combined = {
  checks: EscrowCheck[];
  rows: (EscrowCompareRow & { property: string })[];
};

export function EscrowGlCheck({ properties, year }: { properties: string[]; year: number }) {
  const [data, setData] = useState<Combined | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const key = properties.join(",");

  useEffect(() => {
    let alive = true;
    setData(null); setError(null);
    Promise.all(properties.map((p) =>
      fetch(`/api/cam-recon/escrow-gl?property=${encodeURIComponent(p)}&year=${year}`).then(async (r) => (r.ok ? (await r.json()) as EscrowCheck : null)),
    ))
      .then((all) => {
        if (!alive) return;
        const checks = all.filter((c): c is EscrowCheck => !!c);
        setData({ checks, rows: checks.flatMap((c) => c.rows.map((r) => ({ ...r, property: c.property }))) });
      })
      .catch(() => alive && setError("Couldn't read the GL escrow"));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, year]);

  if (error) return <StatusBanner tone="danger" compact title="Escrow vs GL">{error}</StatusBanner>;
  if (!data || !data.checks.length) return null;

  const first = data.checks[0];
  const office = data.checks.every((c) => c.kind === "office");
  const statuses = new Set(data.checks.map((c) => c.status));
  const gl = first.statementKey;
  const usesGl = data.checks.some((c) => c.usesGl);

  if (statuses.has("cash-basis")) return <StatusBanner tone="info" compact title="Escrow vs GL">{gl} is kept on the cash basis — its GL shows what was paid, not billed, so escrow stays as keyed.</StatusBanner>;
  if (statuses.has("no-gl")) return <StatusBanner tone="info" compact title={`No ${year} GL on file for ${gl}`}>Escrow is the keyed figures. Import the {year} General Ledger to check them.</StatusBanner>;
  if (statuses.has("no-detail")) return <StatusBanner tone="warning" compact title={`The ${year} GL has totals only`}>It was imported as monthly totals, so there are no charges by suite. Re-import the {year} General Ledger without "monthly totals only" to check escrow.</StatusBanner>;

  const differ = data.rows.filter((r) => !r.ties);
  const through = Math.min(...data.checks.map((c) => c.through));
  const partial = statuses.has("partial");
  const unplaced = data.checks.reduce((s, c) => s + (c.unplaced ? c.unplaced.amounts.cam + c.unplaced.amounts.ins + c.unplaced.amounts.ret : 0), 0);
  const unplacedLines = data.checks.flatMap((c) => c.unplaced?.lines ?? []);
  const trueUps = data.checks.reduce((s, c) => s + (c.trueUps ? c.trueUps.cam + c.trueUps.ins + c.trueUps.ret : 0), 0);
  const net = differ.reduce((s, r) => s + r.diff.cam + r.diff.ins + r.diff.ret, 0);

  const title = partial
    ? `GL runs through ${MONTHS[through]} — escrow checked through then`
    : differ.length
      ? `${differ.length} of ${data.rows.length} tenants' escrow ${usesGl ? "typed over the GL" : "differs from the GL"}`
      : `Escrow ties to the GL for all ${data.rows.length} tenants`;
  const tone = partial ? "info" : differ.length ? "warning" : "success";
  const basis = usesGl
    ? "The reconciliation's escrow comes from the GL — a difference is a figure typed on this page."
    : `Keyed escrow (the ${year} workbook) against what the GL billed each suite, less the 4/30 true-ups.`;

  const shown = showAll ? data.rows : differ;
  const cols: { key: "cam" | "ins" | "ret"; label: string }[] = office
    ? [{ key: "cam", label: "Op Ex" }, { key: "ret", label: "RET" }]
    : [{ key: "cam", label: "CAM" }, { key: "ins", label: "INS" }, { key: "ret", label: "RET" }];

  return (
    <div className="card" style={{ display: "grid", gap: 10 }}>
      <StatusBanner
        tone={tone}
        compact
        title={title}
        actions={data.rows.length > 0 && (
          <button type="button" className="btn sm" onClick={() => setOpen((o) => !o)}>
            {open ? <ChevronDown size={16} strokeWidth={1.75} /> : <ChevronRight size={16} strokeWidth={1.75} />}
            {open ? "Hide" : differ.length ? "Show the differences" : "Show tenants"}
          </button>
        )}
      >
        {basis}
        {differ.length > 0 && !partial && <> Net {net < 0 ? "under" : "over"} the GL by {dollars(net)}.</>}
        {unplaced !== 0 && (
          <> <HoverCard
            title="Charges naming no suite"
            rows={unplacedLines.slice(0, 8).map((l) => ({ label: `${MONTHS[l.month] ?? ""} ${l.account}`, value: cell(l.amount) }))}
            footer={unplacedLines.length > 8 ? { label: `+ ${unplacedLines.length - 8} more`, value: "" } : undefined}
          ><span style={{ textDecoration: "underline dotted", cursor: "help" }}>{dollars(unplaced)} of charges name no suite</span></HoverCard> and are left off.</>
        )}
        {trueUps !== 0 && <> {dollars(trueUps)} of year-end true-ups left out.</>}
      </StatusBanner>

      {open && (
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={thL}>Tenant</th>
                {cols.map((c) => <th key={c.key} style={th}>{c.label} Keyed</th>)}
                {cols.map((c) => <th key={`g${c.key}`} style={th}>{c.label} GL</th>)}
                <th style={th}>Difference</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => {
                const d = r.diff.cam + r.diff.ins + r.diff.ret;
                return (
                  <tr key={`${r.property}-${r.unitRef}`} className="task-row">
                    <td style={tdL}>
                      <div style={{ fontWeight: 600 }}>{r.name}</div>
                      <Link href={`/units/${encodeURIComponent(r.unitRef)}`} style={{ textDecoration: "none" }}><code style={{ fontSize: "var(--fs-12)" }}>{r.unitRef}</code></Link>
                      {r.outside && (
                        <div className="muted" style={{ fontSize: "var(--fs-12)" }}>
                          {dollars(r.outside.cam + r.outside.ins + r.outside.ret)} billed on the suite outside their months — left off
                        </div>
                      )}
                    </td>
                    {cols.map((c) => <td key={c.key} style={td}>{cell(r.keyed[c.key])}</td>)}
                    {cols.map((c) => <td key={`g${c.key}`} style={td}>{cell(r.gl[c.key])}</td>)}
                    <td style={{ ...td, fontWeight: 700, color: r.ties ? undefined : "var(--c-b54708)" }}>{r.ties ? "Ties" : cell(d)}</td>
                  </tr>
                );
              })}
              {!shown.length && <tr><td colSpan={cols.length * 2 + 2} style={{ ...tdL, color: "var(--muted)" }}>Every tenant ties.</td></tr>}
            </tbody>
          </table>
          {differ.length < data.rows.length && (
            <button type="button" className="btn sm" style={{ marginTop: 8 }} onClick={() => setShowAll((s) => !s)}>
              {showAll ? "Show only the differences" : `Show all ${data.rows.length} tenants`}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
