"use client";

// Insurance Program — what is in force, in one place (owner, 12/14/26: "make
// sure all current insurance info is somewhere in the portal"). Every line of
// the Howden program with its carrier, policy number, limit and premium; the
// property deductibles and sublimits and the GL limits a lender or tenant
// asks for; the policies outside the program (flood, auto); each property's
// share of the premium (the same `INSURANCE_PREMIUMS` the budgets read); the
// lenders who need evidence of it; what is still open; and where the binders
// and certificates are filed. Data: `lib/insurance/program.ts`.

import Link from "next/link";
import { ChevronRight, CircleCheck, TriangleAlert } from "lucide-react";
import { PageHeader } from "@/app/components/PageHeader";
import { MetaLine } from "@/app/components/LastImported";
import { StatPill } from "@/app/components/Pill";
import { StatusBanner } from "@/app/components/StatusBanner";
import { FilePath } from "@/app/components/FilePath";
import { propertyLabel } from "@/app/components/HeaderSelect";
import { th, td, thL, tdL } from "@/app/components/tableStyles";
import { programInForce, programPremium, PROGRAMS } from "@/lib/insurance/program";
import { INSURANCE_PREMIUMS } from "@/lib/financials/budgets/insuranceRenewal";
import { PROPERTIES } from "@/lib/expenses/coding";

const NAMES: Record<string, string> = Object.fromEntries(PROPERTIES.map((p) => [p.id, p.name]));
const cell = (n: number | null | undefined) =>
  n == null || Math.round(n) === 0 ? "—" : n < 0 ? `(${Math.round(-n).toLocaleString("en-US")})` : Math.round(n).toLocaleString("en-US");
const money = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
const totalRow: React.CSSProperties = { fontWeight: 800, borderTop: "2px solid var(--border)" };
const cardTitle: React.CSSProperties = { fontSize: 17, fontWeight: 800, margin: "0 0 10px" };

export default function InsuranceProgramPage() {
  const program = programInForce() ?? PROGRAMS[Math.max(...Object.keys(PROGRAMS).map(Number))];
  const premium = programPremium(program);
  const byProperty = Object.entries(INSURANCE_PREMIUMS[program.policyYear] ?? {})
    .map(([code, p]) => ({ code, ...p, total: p.gl + p.excess + p.property + p.terrorism }))
    .sort((a, b) => b.total - a.total);
  const sum = (k: "gl" | "excess" | "property" | "terrorism" | "total") => byProperty.reduce((s, r) => s + r[k], 0);
  const openLenders = program.lenders.filter((l) => l.status === "open").length;

  return (
    <main style={{ display: "flex", flexDirection: "column", gap: 14, maxWidth: 1400, width: "100%" }}>
      <PageHeader
        title="Insurance Program"
        info={<>The policies in force — carrier, policy number, limit and premium for every line of the Howden
          program, the property deductibles and sublimits, the policies outside it (flood, auto), each property&rsquo;s
          share of the premium, the lenders who need certificates and what is still open. The binders, certificates,
          invoices and applications are filed on the share drive.</>}
        actions={<Link href="/insurance" className="btn">Schedule of Values</Link>}
        meta={<MetaLine>
          Policy year {program.period} · {program.namedInsured} · {program.broker} · {program.bound}
        </MetaLine>}
      />

      <div className="pills">
        <StatPill label="Program premium" value={money(premium)} sub={`${program.policies.length} lines · before taxes and fees`} />
        <StatPill label="Property limit" value="$230.7M" sub="per occurrence · Sompo" />
        <StatPill label="Liability" value="$26M" sub="$1M GL + $15M + $10M excess" />
        <StatPill label="Open items" value={program.open.length} sub={`${openLenders} lender certificates to confirm`}
          accent={program.open.length ? "var(--c-b54708)" : undefined} />
      </div>

      {program.open.length > 0 && (
        <div className="card" style={{ display: "grid", gap: 8 }}>
          <h2 style={cardTitle}>Open Items</h2>
          {program.open.map((o) => (
            <StatusBanner key={o.title} tone="warning" compact title={o.title}>{o.detail}</StatusBanner>
          ))}
        </div>
      )}

      <div className="card" style={{ overflowX: "auto" }}>
        <h2 style={cardTitle}>Policies — {program.period}</h2>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thL}>Line</th><th style={thL}>Carrier</th><th style={thL}>Policy #</th>
              <th style={thL}>Limit</th><th style={thL}>Deductible</th><th style={th}>Premium</th><th style={th}>Comm.</th>
            </tr>
          </thead>
          <tbody>
            {program.policies.map((p) => (
              <tr key={p.policyNo} className="task-row">
                <td style={{ ...tdL, fontWeight: 600, whiteSpace: "normal" }}>
                  {p.line}
                  {(p.insured || p.note) && <div className="muted" style={{ fontSize: "var(--fs-13)", fontWeight: 400 }}>{[p.insured, p.note].filter(Boolean).join(" · ")}</div>}
                </td>
                <td style={{ ...tdL, whiteSpace: "normal" }}>
                  {p.carrier}
                  {(p.group || p.via) && <div className="muted" style={{ fontSize: "var(--fs-13)" }}>{[p.group, p.via && `via ${p.via}`].filter(Boolean).join(" · ")}</div>}
                </td>
                <td style={tdL}><code>{p.policyNo}</code></td>
                <td style={{ ...tdL, whiteSpace: "normal" }}>{p.limit}</td>
                <td style={tdL}>{p.deductible ?? "—"}</td>
                <td style={td}>{cell(p.premium)}</td>
                <td style={td}>{p.commissionPct}%</td>
              </tr>
            ))}
            <tr style={totalRow}>
              <td style={{ ...tdL, fontWeight: 800 }} colSpan={5}>Total</td>
              <td style={{ ...td, fontWeight: 800 }}>{money(premium)}</td>
              <td style={{ ...td, fontWeight: 800 }}>{money(program.commission)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 380px), 1fr))", gap: 14 }}>
        <div className="card">
          <h2 style={cardTitle}>Property — Deductibles</h2>
          <TermTable rows={program.property.deductibles} />
        </div>
        <div className="card">
          <h2 style={cardTitle}>Property — Limits</h2>
          <TermTable rows={program.property.sublimits} />
        </div>
        <div className="card">
          <h2 style={cardTitle}>General Liability — Limits</h2>
          <TermTable rows={program.liability} />
        </div>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <h2 style={cardTitle}>Outside the Program</h2>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thL}>Coverage</th><th style={thL}>Carrier</th><th style={thL}>Policy #</th>
              <th style={thL}>Covers</th><th style={thL}>Term</th><th style={th}>Premium</th><th style={thL}>Status</th>
            </tr>
          </thead>
          <tbody>
            {program.other.map((o) => (
              <tr key={`${o.line}-${o.covers}`} className="task-row">
                <td style={{ ...tdL, fontWeight: 600, whiteSpace: "normal" }}>
                  {o.line}
                  {o.note && <div className="muted" style={{ fontSize: "var(--fs-13)", fontWeight: 400 }}>{o.note}</div>}
                </td>
                <td style={tdL}>{o.carrier}</td>
                <td style={tdL}>{o.policyNo ? <code>{o.policyNo}</code> : "—"}</td>
                <td style={{ ...tdL, whiteSpace: "normal" }}>{o.covers}</td>
                <td style={tdL}>{o.period}</td>
                <td style={td}>{cell(o.premium)}</td>
                <td style={tdL}><Status done={o.status === "in-force"} doneWord="In force" openWord="Not yet paid" /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <h2 style={cardTitle}>Lenders &amp; Certificates</h2>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thL}>Lender</th><th style={thL}>Property</th><th style={thL}>Loan</th>
              <th style={thL}>Status</th><th style={thL}>Contact</th>
            </tr>
          </thead>
          <tbody>
            {program.lenders.map((l) => (
              <tr key={`${l.lender}-${l.property}`} className="task-row">
                <td style={{ ...tdL, fontWeight: 600 }}>{l.lender}</td>
                <td style={{ ...tdL, whiteSpace: "normal" }}>
                  {l.property}
                  <div className="muted" style={{ fontSize: "var(--fs-13)" }}>{l.detail}</div>
                </td>
                <td style={tdL}>{l.loan ? <code>{l.loan}</code> : "—"}</td>
                <td style={tdL}><Status done={l.status === "done"} doneWord="Certificates sent" openWord="To confirm" /></td>
                <td style={{ ...tdL, whiteSpace: "normal" }}>{l.contact ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="card" style={{ overflowX: "auto" }}>
        <h2 style={cardTitle}>Premium by Property — {program.period}</h2>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thL}>Property</th><th style={th}>GL</th><th style={th}>Excess</th><th style={th}>Property</th>
              <th style={th}>Terrorism</th><th style={th}>Total</th><th style={th}>Prior Year</th><th style={th}>Change</th>
            </tr>
          </thead>
          <tbody>
            {byProperty.map((r) => (
              <tr key={r.code} className="task-row">
                <td style={tdL}>{propertyLabel(r.code, NAMES[r.code])}</td>
                <td style={td}>{cell(r.gl)}</td>
                <td style={td}>{cell(r.excess)}</td>
                <td style={td}>{cell(r.property)}</td>
                <td style={td}>{cell(r.terrorism)}</td>
                <td style={{ ...td, fontWeight: 700 }}>{cell(r.total)}</td>
                <td style={td}>{cell(r.prior)}</td>
                <td style={td}>{r.prior ? cell(r.total - r.prior) : "—"}</td>
              </tr>
            ))}
            <tr style={totalRow}>
              <td style={{ ...tdL, fontWeight: 800 }}>Total</td>
              <td style={{ ...td, fontWeight: 800 }}>{money(sum("gl"))}</td>
              <td style={{ ...td, fontWeight: 800 }}>{money(sum("excess"))}</td>
              <td style={{ ...td, fontWeight: 800 }}>{money(sum("property"))}</td>
              <td style={{ ...td, fontWeight: 800 }}>{money(sum("terrorism"))}</td>
              <td style={{ ...td, fontWeight: 800 }}>{money(sum("total"))}</td>
              <td style={td} />
              <td style={td} />
            </tr>
          </tbody>
        </table>
        <p className="muted" style={{ fontSize: "var(--fs-13)", margin: "10px 0 0" }}>
          The property and casualty premium as the broker&rsquo;s allocation bills it (26-27 LIK Management Allocation) —
          the same figures the budgets use. The financial lines, workers&rsquo; comp and the condo policy are invoiced to LIK
          and The Korman Co. separately.
        </p>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))", gap: 14 }}>
        <div className="card">
          <h2 style={cardTitle}>Broker — {program.broker}</h2>
          {program.brokerContacts.map((c) => (
            <div key={c.name} className="task-row" style={{ padding: "11px 2px", borderBottom: "1px solid var(--hairline)" }}>
              <div style={{ fontWeight: 600 }}>{c.name}</div>
              <div className="muted" style={{ fontSize: "var(--fs-13)" }}>
                {[c.role, c.phone].filter(Boolean).join(" · ")}
                {c.email && <> · <a href={`mailto:${c.email}`} className="text-link">{c.email}</a></>}
              </div>
            </div>
          ))}
        </div>
        <div className="card" style={{ display: "grid", gap: 10, alignContent: "start" }}>
          <h2 style={{ ...cardTitle, margin: 0 }}>Documents</h2>
          <div className="muted" style={{ fontSize: "var(--fs-14)" }}>
            Binders &amp; Policies, Certificates &amp; Lender Notices, Property Invoices and Applications.
          </div>
          <FilePath path={program.folder} />
          <a href={program.folderUrl} target="_blank" rel="noreferrer" className="text-link"
            style={{ display: "inline-flex", alignItems: "center", gap: 2, fontWeight: 600 }}>
            Open in SharePoint <ChevronRight size={16} strokeWidth={1.75} />
          </a>
        </div>
      </div>
    </main>
  );
}

function TermTable({ rows }: { rows: [string, string][] }) {
  return (
    <table style={{ width: "100%", borderCollapse: "collapse" }}>
      <tbody>
        {rows.map(([k, v]) => (
          <tr key={k} className="task-row">
            <td style={{ ...tdL, whiteSpace: "normal" }}>{k}</td>
            <td style={{ ...td, fontWeight: 600 }}>{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Status({ done, doneWord, openWord }: { done: boolean; doneWord: string; openWord: string }) {
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontWeight: 600,
      color: done ? "var(--c-067647)" : "var(--c-b54708)" }}>
      {done ? <CircleCheck size={16} strokeWidth={1.75} /> : <TriangleAlert size={16} strokeWidth={1.75} />}
      {done ? doneWord : openWord}
    </span>
  );
}
