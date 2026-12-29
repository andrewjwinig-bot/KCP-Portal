"use client";
import { X } from "lucide-react";

// THE RAISE PLAN — the year's raises tested against a POOL, before any of them
// touches the budget. Each raise is a % or $ of salary, or a one-time bonus;
// the plan re-runs the budget's own math (`raisePlanImpact` — the same FICA /
// Medicare / FUTA caps, 401(k) match, allocation % and fund basis) and shows:
//
//   • what the raises add in PAY dollars;
//   • the fully loaded cost (pay + taxes + 401(k));
//   • the NET cost after tenant recoveries — Maintenance Salaries (6030-8502)
//     are recoverable, so part of a maintenance raise comes back through CAM
//     (each building's budgeted recovery rate, `payrollContext.ts`);
//   • where it lands, building by building, against each one's budgeted NOI
//     and cash flow after debt service.
//
// The plan is SAVED with the payroll budget (so it can be worked over days)
// but is never in the budget's figures: a raise reaches the budget only when
// it is Applied, which sets the salary and moves it to Raises Set — every raise
// from last year to this one (`raiseRecord`), which never empties. A bonus is
// what-if only — the budget carries salaries.

import { useEffect, useMemo, useState } from "react";
import { StatPill, Pill, TONE_NEUTRAL } from "@/app/components/Pill";
import { th, thL, td, tdL } from "@/app/components/tableStyles";
import { HoverCard } from "@/app/components/HoverCard";
import { PROPERTY_DEFS } from "@/lib/properties/data";
import {
  ALLOC_COLUMNS, DEFAULT_POOL, GROUP_GL, raisePlanImpact, raiseRecord,
  type AppliedRaise, type PayrollBudgetDoc, type PriorSalaries, type RaisePlan, type RaiseTest, type RaiseImpactRow,
} from "@/lib/financials/budgets/payrollBudget";
import type { BuildingContext } from "@/lib/financials/budgets/payrollContext";

const money0 = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");
const signed = (n: number) => (Math.abs(n) < 0.5 ? "–" : `${n > 0 ? "+" : "−"}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`);
const UP = "var(--c-b45309)";
const NAME = new Map(PROPERTY_DEFS.map((p) => [p.id, p.name]));
const appliedOn = (a: AppliedRaise) => `${a.at ? new Date(a.at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "Applied"}${a.by ? ` · ${a.by.charAt(0).toUpperCase()}${a.by.slice(1).toLowerCase()}` : ""}`;
const KIND_LABEL: Record<RaiseTest["kind"], string> = { pct: "Raise %", dollar: "Raise $", bonus: "Bonus $" };
const band: React.CSSProperties = { background: "var(--tint-brand-bg, rgba(11,74,125,0.07))", fontWeight: 800 };
const topRule: React.CSSProperties = { borderTop: "2px solid var(--border)" };

/** A number box that commits on blur / Enter — typing "3." never fights the parse. */
function Amount({ value, onSave, width = 90, ariaLabel, money }: { value: number; onSave: (v: number) => void; width?: number; ariaLabel: string; money?: boolean }) {
  // A dollar figure reads as the page's other dollars ($40,000); a percent as typed.
  const show = (n: number) => (money ? money0(n) : String(n));
  const [v, setV] = useState(show(value));
  useEffect(() => setV(show(value)), [value, money]);
  const commit = () => { const n = Number(v.replace(/[\s$,%]/g, "")); if (Number.isFinite(n) && n !== value) onSave(n); else setV(show(value)); };
  return <input value={v} inputMode="decimal" aria-label={ariaLabel} style={{ width, textAlign: "right" }}
    onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === "Enter") (e.currentTarget as HTMLInputElement).blur(); }} />;
}

export function RaisePlanCard({ doc, context, prior, onPlan, onApply, onUndo }: {
  doc: PayrollBudgetDoc;
  context: Record<string, BuildingContext>;
  /** Last year's salaries — what the raises are measured from. */
  prior: PriorSalaries | null;
  onPlan: (plan: RaisePlan) => void;
  /** Apply raise `index`: set the employee's salary and take it off the plan. */
  onApply: (index: number, employeeId: string, salary: number) => void;
  /** Undo applied raise `index`: the salary goes back and the raise returns to the plan. */
  onUndo: (index: number) => void;
}) {
  const plan: RaisePlan = doc.raisePlan ?? { pool: DEFAULT_POOL, raises: [] };
  const record = useMemo(() => raiseRecord(doc, prior), [doc, prior]);
  const hasRecord = record.rows.length > 0;
  const fromYear = prior?.year ?? doc.year - 1;
  const setPay = record.rows.reduce((s, r) => s + r.change, 0);
  const setBefore = record.rows.reduce((s, r) => s + r.before, 0);
  const setCost = record.rows.reduce((s, r) => s + r.cost, 0);
  const [open, setOpen] = useState(plan.raises.length > 0 || hasRecord);
  const setRaise = (i: number, patch: Partial<RaiseTest>) => onPlan({ ...plan, raises: plan.raises.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const addRaise = () => {
    const free = doc.employees.find((e) => !plan.raises.some((r) => r.employeeId === e.id)) ?? doc.employees[0];
    if (free) onPlan({ ...plan, raises: [...plan.raises, { employeeId: free.id, kind: "pct", amount: 3 }] });
    setOpen(true);
  };

  const impact = useMemo(() => raisePlanImpact(doc, plan.raises), [doc, plan.raises]);
  const ctx = (code: string | null) => (code ? context[code.toUpperCase()] ?? null : null);
  /** What the building really bears: the change less what tenants reimburse. */
  const net = (r: RaiseImpactRow) => r.delta - r.deltaMaintenance * (ctx(r.code)?.recoveryRate ?? 0);
  const recovered = impact.rows.reduce((s, r) => s + (r.delta - net(r)), 0);
  // Most salaries recover nothing (only Maintenance Salaries 6030-8502 do), so
  // "net of recoveries" is shown only when some of the plan actually comes back.
  const recoverable = recovered >= 0.5;

  const pay = impact.employees.reduce((s, e) => s + e.pay, 0);
  const cost = impact.employees.reduce((s, e) => s + e.cost, 0);

  const groups = useMemo(() => ["Shopping Centers", "NI LLC", "JV III", "Misc"]
    .map((g) => ({ g, rows: impact.rows.filter((r) => r.group === g).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)) }))
    .filter((x) => x.rows.length), [impact]);
  const label = (r: RaiseImpactRow) => (r.group === "Misc" ? r.label : NAME.get(r.code ?? "") ?? r.label);
  const ctxYears = [...new Set(Object.values(context).map((c) => c.year))].sort();

  /** A cost as a % of a budget figure; "–" where the figure is missing or not positive. */
  const impactCell = (c: number, base: number | null, what: string, title: string) => {
    if (base == null || !(base > 0)) return <td style={{ ...td, color: "var(--muted)" }}>–</td>;
    const p = (-c / base) * 100;
    return (
      <td style={{ ...td, color: UP }}>
        <HoverCard title={title} rows={[
          { label: `Budgeted ${what}`, value: money0(base) },
          { label: "With the raises", value: money0(base - c) },
        ]} footer={{ label: "Change", value: Math.abs(p) < 0.005 ? "0.00%" : `${p.toFixed(2)}%`, color: UP }}>{Math.abs(p) < 0.005 ? "0.00%" : `${p.toFixed(2)}%`}</HoverCard>
      </td>
    );
  };
  const sumCtx = (rows: RaiseImpactRow[], k: "noi" | "cashFlowAfterDebt") => {
    const withIt = rows.filter((r) => ctx(r.code)?.[k] != null);
    return withIt.length ? { base: withIt.reduce((s, r) => s + (ctx(r.code)![k] as number), 0), cost: withIt.reduce((s, r) => s + net(r), 0) } : null;
  };

  if (!open) {
    return (
      <div className="card" style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", flexWrap: "wrap" }}>
        <span style={{ fontWeight: 800, fontSize: 15 }}>Raise Plan</span>
        <span className="muted small" style={{ flex: 1 }}>Test the year&rsquo;s raises — what they really cost after tenant recoveries, and where it lands. Nothing reaches the budget until you apply it.</span>
        {hasRecord && <span className="muted small">{record.rows.length} set · {signed(setPay)}</span>}
        <button type="button" className="btn sm" onClick={plan.raises.length || hasRecord ? () => setOpen(true) : addRaise}>{plan.raises.length ? `Open · ${plan.raises.length} raise${plan.raises.length === 1 ? "" : "s"} ▸` : hasRecord ? "Open" : "+ Plan a raise"}</button>
      </div>
    );
  }

  return (
    <div className="card" style={{ padding: 0 }}>
      <div style={{ padding: "12px 14px", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontWeight: 800, fontSize: 15 }}>Raise Plan</span>
        {plan.raises.length > 0 && <Pill tone={TONE_NEUTRAL}>{plan.raises.length} not in the budget until applied</Pill>}
        <span style={{ flex: 1 }} />
        <button type="button" className="btn sm" onClick={() => setOpen(false)}>Close</button>
      </div>

      <div className="pills" style={{ padding: "0 14px 12px" }}>
        {hasRecord && <StatPill label="Raises Set" value={signed(setPay)} sub={`${record.rows.length} employee${record.rows.length === 1 ? "" : "s"} · ${signed(setCost)}/yr with taxes & 401(k)`} />}
        {plan.raises.length > 0 && <>
        <StatPill label="Planned Raises" value={money0(pay)} sub={`${plan.raises.length} raise${plan.raises.length === 1 ? "" : "s"}`} />
        <StatPill label="Cost / yr" value={money0(cost)} sub={`incl. ${money0(cost - pay)} taxes & 401(k)`} total={!recoverable} />
        {recoverable && <StatPill label="Net of recoveries" value={money0(cost - recovered)} sub={`${money0(recovered)} back from tenants`} total />}
        </>}
      </div>

      {/* The raises */}
      <div style={{ overflowX: "auto" }}>
        {plan.raises.length > 0 && <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr>
            <th style={thL}>Employee</th><th style={thL}>Raise</th><th style={th}>Amount</th>
            <th style={th}>Equals</th><th style={th}>Salary now</th><th style={th}>New salary</th>
            <th style={th}>Cost / yr</th><th style={th} />
          </tr></thead>
          <tbody>
            {plan.raises.map((t, i) => {
              const emp = doc.employees.find((e) => e.id === t.employeeId);
              // Several raises to one person stack in the plan; each row shows its OWN effect.
              const own = emp ? raisePlanImpact(doc, [t]) : null;
              const oe = own?.employees[0];
              const ownNet = own ? own.rows.reduce((s, r) => s + net(r), 0) : 0;
              const alloc = emp ? ALLOC_COLUMNS.filter((c) => (emp.alloc?.[c.key] || 0) > 0).map((c) => ({ label: c.label, value: `${emp.alloc[c.key]}%` })) : [];
              return (
                <tr key={i}>
                  <td style={tdL}>
                    <select value={t.employeeId} aria-label="Employee" onChange={(ev) => setRaise(i, { employeeId: ev.target.value })}>
                      {doc.employees.map((x) => <option key={x.id} value={x.id}>{x.name || "(unnamed)"}</option>)}
                    </select>
                    {emp && alloc.length > 0 && (
                      <HoverCard title={`${emp.name} · allocation`} rows={alloc}
                        footer={{ label: emp.group === "maintenance" ? `Maint. Salaries ${GROUP_GL.maintenance} · recoverable` : `Salaries & Wages ${GROUP_GL.office}`, value: "" }}>
                        <span className="muted small" style={{ marginLeft: 8, cursor: "default" }}>{emp.group === "maintenance" ? "REC" : "ⓘ"}</span>
                      </HoverCard>
                    )}
                  </td>
                  <td style={tdL}>
                    <select value={t.kind} aria-label="Raise type" onChange={(ev) => setRaise(i, { kind: ev.target.value as RaiseTest["kind"] })}>
                      {(Object.keys(KIND_LABEL) as RaiseTest["kind"][]).map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                    </select>
                  </td>
                  <td style={td}><Amount value={t.amount} ariaLabel={KIND_LABEL[t.kind]} width={95} money={t.kind !== "pct"} onSave={(v) => setRaise(i, { amount: v })} /></td>
                  {/* The raise in the OTHER unit: a $ raise as a % of salary, a % raise in dollars. */}
                  <td style={{ ...td, color: "var(--muted)" }}>{!oe || !emp?.salary ? "–" : t.kind === "pct" ? money0(oe.pay) : `${((oe.pay / emp.salary) * 100).toFixed(1)}%`}</td>
                  <td style={td}>{emp ? money0(emp.salary) : "–"}</td>
                  <td style={td}>{oe && t.kind !== "bonus" ? money0(oe.after.salary) : <span className="muted">bonus</span>}</td>
                  <td style={{ ...td, fontWeight: 700 }}>
                    {oe ? (
                      <HoverCard title={`${emp?.name ?? ""} · cost / yr`} rows={[
                        { label: t.kind === "bonus" ? "Bonus" : "Raise", value: money0(oe.pay) },
                        { label: "Taxes & 401(k)", value: money0(oe.cost - oe.pay) },
                        ...(oe.cost - ownNet >= 0.5 ? [{ label: "Back from tenants", value: `−${money0(oe.cost - ownNet)}`, color: "var(--c-15803d)" }] : []),
                      ]} footer={{ label: oe.cost - ownNet >= 0.5 ? "Net of recoveries" : "Cost / yr", value: money0(ownNet) }}>{money0(ownNet)}</HoverCard>
                    ) : "–"}
                  </td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>
                    {oe && t.kind !== "bonus" && (
                      <button type="button" className="btn sm" title="Set the salary in the budget and record the raise"
                        onClick={() => { if (window.confirm(`Set ${emp!.name}'s ${doc.year} salary to ${money0(oe.after.salary)}?`)) onApply(i, t.employeeId, oe.after.salary); }}>Apply</button>
                    )}{" "}
                    <button type="button" className="btn sm" aria-label="Remove raise" onClick={() => onPlan({ ...plan, raises: plan.raises.filter((_, j) => j !== i) })}><X size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /></button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>}
        <div style={{ padding: "8px 14px" }}>
          <button type="button" className="btn sm" onClick={addRaise}>+ Add raise</button>
        </div>
      </div>

      {/* The record: EVERY raise from last year to this one, read off the two
          years' salaries, so a raise set stays here however it was set (owner). */}
      {hasRecord && (
        <div style={{ overflowX: "auto", borderTop: "1px solid var(--border)" }}>
          <div style={{ padding: "10px 14px 4px", fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" }}>
            Raises Set · {fromYear} to {doc.year}
          </div>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead><tr>
              <th style={thL}>Employee</th><th style={th}>{fromYear} Salary</th><th style={th}>{doc.year} Salary</th>
              <th style={th}>Raise</th><th style={th}>%</th><th style={th}>Cost / yr</th><th style={thL}>Set</th><th style={th} />
            </tr></thead>
            <tbody>
              {record.rows.map((r) => {
                const last = r.applied[r.applied.length - 1];
                return (
                  <tr key={`${r.employeeId}-${last?.index ?? "typed"}`}>
                    <td style={{ ...tdL, fontWeight: 600 }}>{r.name}</td>
                    <td style={td}>{money0(r.before)}</td>
                    <td style={{ ...td, fontWeight: 700 }}>{money0(r.after)}</td>
                    <td style={td}>{signed(r.change)}</td>
                    <td style={td}>{r.before > 0 ? `${((r.change / r.before) * 100).toFixed(1)}%` : "–"}</td>
                    <td style={td}>{signed(r.cost)}</td>
                    <td style={{ ...tdL, color: "var(--muted)" }}>
                      {last ? (
                        <HoverCard title={`${r.name} · raises applied`} rows={r.applied.map((a) => ({ label: `${appliedOn(a)} · ${a.kind === "pct" ? `${a.amount}%` : money0(a.amount)}`, value: `${money0(a.salaryBefore)} to ${money0(a.salaryAfter)}` }))}>{appliedOn(last)}</HoverCard>
                      ) : "Salary typed"}
                    </td>
                    <td style={td}>
                      {last && doc.employees.some((e) => e.id === r.employeeId) && (
                        <button type="button" className="btn sm" title="Put the salary back and return the raise to the plan"
                          onClick={() => { if (window.confirm(`Undo ${r.name}'s raise? Their ${doc.year} salary goes back to ${money0(last.salaryBefore)}.`)) onUndo(last.index); }}>Undo</button>
                      )}
                    </td>
                  </tr>
                );
              })}
              <tr style={{ fontWeight: 800 }}>
                <td style={{ ...tdL, ...topRule }}>Total</td>
                <td style={{ ...td, ...topRule }}>{money0(setBefore)}</td>
                <td style={{ ...td, ...topRule }}>{money0(setBefore + setPay)}</td>
                <td style={{ ...td, ...topRule }}>{signed(setPay)}</td>
                <td style={{ ...td, ...topRule }}>{setBefore > 0 ? `${((setPay / setBefore) * 100).toFixed(1)}%` : "–"}</td>
                <td style={{ ...td, ...topRule }}>{signed(setCost)}</td>
                <td style={{ ...tdL, ...topRule }} /><td style={{ ...td, ...topRule }} />
              </tr>
            </tbody>
          </table>
          {(record.unchanged.length > 0 || record.added.length > 0) && (
            <div className="muted small" style={{ padding: "8px 14px" }}>
              {record.unchanged.length > 0 && <div>No raise: {record.unchanged.join(" · ")}</div>}
              {record.added.length > 0 && <div>New in {doc.year}: {record.added.join(" · ")}</div>}
            </div>
          )}
        </div>
      )}

      {/* Where it lands */}
      {impact.rows.length > 0 && (
        <div style={{ overflowX: "auto", borderTop: "1px solid var(--border)" }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <th style={thL} colSpan={recoverable ? 4 : 3} />
                <th style={{ ...th, textAlign: "center" }} colSpan={2}>Impact on</th>
                <th style={th} />
              </tr>
              <tr>
                <th style={thL}>Where it lands</th><th style={th}>Change / yr</th><th style={th}>Change / mo</th>
                {recoverable && <th style={th}>Net of recoveries</th>}<th style={th}>NOI</th><th style={th}>Cash flow</th><th style={th}>Allocation</th>
              </tr>
            </thead>
            <tbody>
              {groups.map(({ g, rows }) => {
                const sub = rows.reduce((s, r) => s + r.delta, 0);
                const subNet = rows.reduce((s, r) => s + net(r), 0);
                const n = g === "Misc" ? null : sumCtx(rows, "noi");
                const c = g === "Misc" ? null : sumCtx(rows, "cashFlowAfterDebt");
                return [
                  <tr key={g} style={band}>
                    <td style={tdL}>{g === "Misc" ? "Other entities" : g}</td>
                    <td style={{ ...td, color: UP }}>{signed(sub)}</td>
                    <td style={{ ...td, color: UP }}>{signed(sub / 12)}</td>
                    {recoverable && <td style={{ ...td, color: UP }}>{signed(subNet)}</td>}
                    {n ? impactCell(n.cost, n.base, "NOI", `${g} NOI`) : <td style={td} />}
                    {c ? impactCell(c.cost, c.base, "cash flow after debt", `${g} cash flow after debt service`) : <td style={td} />}
                    <td style={td}>{cost ? `${((sub / cost) * 100).toFixed(1)}%` : "–"}</td>
                  </tr>,
                  ...rows.map((r) => {
                    const k = ctx(r.code);
                    const back = r.delta - net(r);
                    return (
                      <tr key={`${g}-${r.label}`}>
                        <td style={tdL}>
                          {r.code && <code style={{ fontSize: "var(--fs-12)", fontWeight: 700, color: "var(--brand)", marginRight: 6 }}>{r.code}</code>}
                          {label(r)}
                        </td>
                        <td style={{ ...td, color: UP, fontWeight: 700 }}>{signed(r.delta)}</td>
                        <td style={{ ...td, color: UP }}>{signed(r.delta / 12)}</td>
                        {recoverable && (
                          <td style={{ ...td, color: UP }}>
                            {back >= 0.5 ? (
                              <HoverCard title={`${label(r)} · recoveries`} rows={[
                                { label: "Change", value: signed(r.delta) },
                                { label: `Maint. Salaries ${GROUP_GL.maintenance}`, value: signed(r.deltaMaintenance) },
                                { label: "Budgeted recovery rate", value: `${((k?.recoveryRate ?? 0) * 100).toFixed(0)}%` },
                                { label: "Back from tenants", value: money0(back), color: "var(--c-15803d)" },
                              ]} footer={{ label: "Net cost", value: signed(net(r)), color: UP }}>{signed(net(r))}</HoverCard>
                            ) : signed(net(r))}
                          </td>
                        )}
                        {impactCell(net(r), k?.noi ?? null, "NOI", `${label(r)} NOI`)}
                        {impactCell(net(r), k?.cashFlowAfterDebt ?? null, "cash flow after debt", `${label(r)} cash flow after debt service`)}
                        <td style={{ ...td, color: "var(--muted)" }}>{cost ? `${((r.delta / cost) * 100).toFixed(1)}%` : "–"}</td>
                      </tr>
                    );
                  }),
                ];
              })}
              <tr style={{ fontWeight: 800 }}>
                <td style={{ ...tdL, ...topRule }}>Total</td>
                <td style={{ ...td, ...topRule, color: UP }}>{signed(cost)}</td>
                <td style={{ ...td, ...topRule, color: UP }}>{signed(cost / 12)}</td>
                {recoverable && <td style={{ ...td, ...topRule, color: UP }}>{signed(cost - recovered)}</td>}
                <td style={{ ...td, ...topRule }} /><td style={{ ...td, ...topRule }} />
                <td style={{ ...td, ...topRule }}>100%</td>
              </tr>
            </tbody>
          </table>
          <div className="muted small" style={{ padding: "8px 14px" }}>
            Impact is the cost ÷ each building&rsquo;s {ctxYears.length ? ctxYears.join(" / ") : doc.year} budgeted NOI and cash flow after debt service
            {ctxYears.length && !ctxYears.includes(doc.year) ? ` (no ${doc.year} budget published yet)` : ""}; a fund band is over its buildings combined.
            Recoveries apply only to Maintenance Salaries ({GROUP_GL.maintenance}), at each building&rsquo;s budgeted recovery rate — close for a NNN centre, rough for an office building on base-year stops.
          </div>
        </div>
      )}
    </div>
  );
}
