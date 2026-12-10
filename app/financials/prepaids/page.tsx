"use client";
// PREPAIDS — each property's real estate tax and insurance bills, each spread
// over the months it covers; the GL's amortization tied to that schedule; and
// the Skyline import that books it (the remaining months of every bill, plus a
// true-up of anything booked off schedule). Bills paid into 1910 / 1920 are
// recorded on their own from the GL; a person checks each one. Randy's page.

import React, { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { CircleCheck, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { HoverCard } from "@/app/components/HoverCard";
import { PageHeader } from "@/app/components/PageHeader";
import { HeaderSelect } from "@/app/components/HeaderSelect";
import LoadingState from "@/app/components/LoadingState";
import { StatusBanner } from "@/app/components/StatusBanner";
import { StatPill } from "@/app/components/Pill";
import { MetaLine } from "@/app/components/LastImported";
import { DownloadMenu } from "@/app/components/DownloadMenu";
import { Calendar } from "@/app/components/Calendar";
import { th, td, thL, tdL } from "@/app/components/tableStyles";
import type { PrepaidProperty, PrepaidView, ScheduledBill, KindView } from "@/lib/financials/prepaids/load";
import type { PrepaidKind } from "@/lib/financials/prepaids/schedule";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const KIND_NAME: Record<PrepaidKind, string> = { ret: "Real Estate Taxes", ins: "Insurance" };
const money = (n: number) => (Math.abs(n) < 0.5 ? "—" : n < 0 ? `(${Math.round(-n).toLocaleString()})` : Math.round(n).toLocaleString());
const dollars = (n: number) => `${n < 0 ? "-" : ""}$${Math.round(Math.abs(n)).toLocaleString()}`;
const shortDate = (iso: string) => { const [y, m, d] = iso.split("-"); return `${Number(m)}/${Number(d)}/${y.slice(2)}`; };
const STATUS: Record<PrepaidProperty["status"], { word: string; color: string }> = {
  "on-schedule": { word: "On schedule", color: "var(--c-067647)" },
  "true-up": { word: "True-up due", color: "var(--c-b54708)" },
  "to-record": { word: "Bill to record", color: "var(--c-b54708)" },
  "to-check": { word: "Bills to check", color: "var(--c-b54708)" },
  "not-scheduled": { word: "No bills recorded", color: "var(--muted)" },
};

type Draft = Partial<ScheduledBill> & { kind: PrepaidKind };

export default function PrepaidsPage() {
  const now = new Date().getFullYear();
  const [year, setYear] = useState(now);
  const [data, setData] = useState<(PrepaidView & { remaining?: number }) | null>(null);
  const [staleBefore, setStaleBefore] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [edit, setEdit] = useState<{ key: string; name: string; bill: Draft } | null>(null);

  // Each property's view is kept on the server and rebuilt on its GL import;
  // a read builds only what is missing (or stale, after Refresh) in steps,
  // and the page asks again until nothing is left.
  const load = useCallback(() => {
    setError("");
    const q = `/api/financials/prepaids?year=${year}${staleBefore ? `&staleBefore=${encodeURIComponent(staleBefore)}` : ""}`;
    fetch(q)
      .then((r) => (r.ok ? r.json() : r.json().then((j) => Promise.reject(new Error(j.error ?? `Couldn't load (${r.status})`)))))
      .then((j) => { setData(j); if (!j.remaining) setStaleBefore(null); })
      .catch((e) => setError(String(e.message ?? e)));
  }, [year, staleBefore]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setData(null); }, [year]);
  useEffect(() => {
    if (!data?.remaining) return;
    const t = setTimeout(load, 500);
    return () => clearTimeout(t);
  }, [data, load]);

  const post = async (body: Record<string, unknown>) => {
    setBusy(String(body.action)); setError("");
    try {
      const r = await fetch("/api/financials/prepaids", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ year, ...body }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? `Couldn't save (${r.status})`);
      setData(j);
      return true;
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); return false; }
    finally { setBusy(""); }
  };

  const exportImport = async (part: "schedule" | "trueups") => {
    setBusy(`export-${part}`); setError("");
    try {
      const r = await fetch("/api/financials/prepaids", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "export", year, part }) });
      if (!r.ok) { const j = await r.json().catch(() => ({})); throw new Error(j.error ?? `Couldn't build the import (${r.status})`); }
      const blob = await r.blob();
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `Prepaid ${part === "trueups" ? "True-ups" : "Amortization Schedule"} ${year}.xlsx`;
      a.click();
      URL.revokeObjectURL(a.href);
      load();
    } catch (e) { setError(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(""); }
  };

  const t = data?.totals;
  return (
    <main style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <PageHeader
        title="Prepaids"
        info={<>
          <p style={{ margin: 0 }}>Every real estate tax and insurance bill, spread over the months it covers — county, township and Philadelphia bills over the calendar year, school bills July–June, insurance from the November 1 renewal.</p>
          <p style={{ margin: "8px 0 0" }}>A bill paid into Prepaid (1910 / 1920) is recorded here on its own when the GL is imported, and each month ticks itself off when the GL&apos;s amortization matches the schedule — a month that doesn&apos;t is flagged with both figures. <b>Skyline Import</b> gives two files, each ONE for every property: the <b>Amortization Schedule</b> (every new bill&apos;s months still to come — run when bills come in) and the <b>True-ups</b> (posted months the GL booked off schedule). It replaces the monthly recurring entry — end that entry in Skyline once the first import is posted.</p>
        </>}
        pickers={<HeaderSelect value={String(year)} onChange={(v) => setYear(Number(v))} displayLabel={String(year)} ariaLabel="Year">
          {[now + 1, now, now - 1].map((y) => <option key={y} value={y}>{y}</option>)}
        </HeaderSelect>}
        actions={<><button type="button" className="btn icon-tip" data-tip="Re-read every GL" aria-label="Refresh" disabled={!!staleBefore || !data}
          onClick={() => setStaleBefore(new Date().toISOString())}><RefreshCw size={16} strokeWidth={1.75} /></button>
          <DownloadMenu label="Skyline Import" disabled={!!busy || !data} items={[
            { label: "Amortization Schedule", description: "New bills' months still to come — run when bills come in", onClick: () => exportImport("schedule") },
            { label: "True-ups", description: "Posted months the GL booked off schedule", onClick: () => exportImport("trueups") },
          ]} /></>}
        meta={data ? <MetaLine label="Read from the GL" at={data.computedAt}>{data.remaining ? ` · reading ${data.remaining} more propert${data.remaining === 1 ? "y" : "ies"}…` : ""}</MetaLine> : null}
      />
      {error && <StatusBanner tone="danger" title="Something went wrong">{error}</StatusBanner>}
      {!data && !error && <LoadingState status="Reading every property's prepaids…" />}
      {t && (
        <div className="pills">
          <StatPill label="Months Amortized" value={`${monthsTally(data!.properties).tied}`} sub={`of ${monthsTally(data!.properties).judged} posted months tie`} />
          <StatPill label="Months Off" value={monthsTally(data!.properties).off} sub={monthsTally(data!.properties).off ? "GL differs from the schedule" : "every month ties"} />
          <StatPill label="True-ups Due" value={t.trueUps} sub={t.trueUps ? `${dollars(t.trueUpTotal)} in all` : "booked on schedule"} />
          <StatPill label="On Schedule" value={t.onSchedule} sub={`of ${data!.properties.length} properties`} />
          <StatPill label="No Bills Recorded" value={t.notScheduled} sub="amortizing with no bill on file" />
        </div>
      )}
      {data && data.properties.map((p) => (
        <PropertyCard key={p.key} p={p} year={year} busy={busy}
          onEdit={(bill) => setEdit({ key: p.key, name: p.name, bill })}
          onDelete={(bill) => post({ action: "delete", key: p.key, id: bill.id })} />
      ))}
      {edit && <BillModal draft={edit} busy={busy === "save"} onClose={() => setEdit(null)}
        onSave={async (bill) => { if (await post({ action: "save", key: edit.key, bill })) setEdit(null); }} />}
    </main>
  );
}

function PropertyCard({ p, year, busy, onEdit, onDelete }: {
  p: PrepaidProperty; year: number; busy: string;
  onEdit: (b: Draft) => void; onDelete: (b: ScheduledBill) => void;
}) {
  const s = STATUS[p.status];
  const [removing, setRemoving] = useState<string | null>(null);
  const kinds = (["ret", "ins"] as PrepaidKind[]).filter((k) => p.kinds[k] || p.bills.some((b) => b.kind === k) || p.expected.some((e) => e.kind === k));
  return (
    <div className="card" style={{ overflowX: "auto" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 700 }}><code>{p.key}</code> · {p.name}</div>
          <div className="muted" style={{ fontSize: "var(--fs-14)", marginTop: 2 }}>
            <span style={{ color: s.color, fontWeight: 600 }}>{s.word}</span>
            {p.through ? ` · GL through ${MONTHS[p.through - 1]} ${year}` : ` · no ${year} GL yet`}
            {!p.hasDetail && p.through ? " · monthly totals only, payments read from the net" : ""}
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" className="btn sm" onClick={() => onEdit({ kind: "ret" })}><Plus size={16} strokeWidth={1.75} /> Add Bill</button>

        </div>
      </div>
      {kinds.map((kind) => {
        const bills = p.bills.filter((b) => b.kind === kind);
        const k = p.kinds[kind];
        const expected = p.expected.filter((e) => e.kind === kind);
        return (
          <div key={kind} style={{ marginTop: 14 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 860 }}>
              <thead><tr>
                <th style={thL}>{KIND_NAME[kind]}</th><th style={thL}>Paid</th><th style={th}>Amount</th>
                <th style={thL}>Covers</th><th style={th}>Monthly</th><th style={th}>{year}</th><th style={th}>Left</th>
                <th style={thL}>Expense</th><th style={th}></th>
              </tr></thead>
              <tbody>
                {bills.map((b) => (
                  <tr key={b.id} className="task-row">
                    <td style={tdL}>
                      <div style={{ fontWeight: 600 }}>{b.description}</div>
                      {b.paymentId && <div className="muted" style={{ fontSize: "var(--fs-13)" }}>From the GL{b.note ? ` · ${b.note}` : ""}</div>}
                      {b.exportedThrough && <div className="muted" style={{ fontSize: "var(--fs-13)" }}>Sent to Skyline through {MONTHS[Number(b.exportedThrough.slice(5)) - 1]} {b.exportedThrough.slice(2, 4)}</div>}
                    </td>
                    <td style={tdL}>{shortDate(b.paidOn)}</td>
                    <td style={td}>{money(b.amount)}</td>
                    <td style={tdL}>{b.coverage}</td>
                    <td style={td}>{money(b.monthly)}</td>
                    <td style={td}>{money(b.inYear)}</td>
                    <td style={td}>{money(b.remaining)}</td>
                    <td style={tdL}><code>{b.expenseAccount}</code></td>
                    <td style={{ ...td, whiteSpace: "nowrap" }}>
                      <button type="button" className="btn sm" aria-label="Edit" onClick={() => onEdit(b)}><Pencil size={16} strokeWidth={1.75} /></button>{" "}
                      {removing === b.id
                        ? <><button type="button" className="btn sm" onClick={() => { setRemoving(null); onDelete(b); }} style={{ color: "var(--c-b42318)" }}>Remove</button>{" "}
                            <button type="button" className="btn sm" onClick={() => setRemoving(null)}>Keep</button></>
                        : <button type="button" className="btn sm" aria-label="Remove" onClick={() => setRemoving(b.id)}><Trash2 size={16} strokeWidth={1.75} /></button>}
                    </td>
                  </tr>
                ))}
                {expected.map((e, i) => (
                  <tr key={`exp-${i}`} className="task-row">
                    <td style={{ ...tdL, color: "var(--muted)" }}>{e.label}</td>
                    <td style={{ ...tdL, color: "var(--muted)" }}>Due {MONTHS[e.dueMonth - 1]}</td>
                    <td style={{ ...td, color: "var(--muted)" }}>~{money(e.amount)}</td>
                    <td colSpan={6} style={{ ...tdL, color: e.escrow ? "var(--muted)" : "var(--c-b54708)" }}>
                      {e.escrow ? "Paid by Liberty from escrow — record it once the escrow payment is booked" : "Not seen in the GL yet"}
                    </td>
                  </tr>
                ))}
                {!bills.length && !expected.length && (
                  <tr><td colSpan={9} style={{ ...tdL, color: "var(--muted)" }}>No bills recorded — the GL amortizes {KIND_NAME[kind].toLowerCase()} here with nothing to schedule it against.</td></tr>
                )}
              </tbody>
            </table>
            {k && k.hasBills && <MonthStrip k={k} year={year} />}
            {k && k.hasBills && <TieOut k={k} year={year} />}
          </div>
        );
      })}
    </div>
  );
}

/** A month ties when the GL booked the schedule's figure to the dollar. */
const TIE = 1;
type MonthState = "tied" | "off" | "open";
const monthState = (k: KindView, i: number): MonthState =>
  i >= k.through ? "open" : Math.abs((k.booked[i] ?? 0) - (k.scheduled[i] ?? 0)) < TIE ? "tied" : "off";

function monthsTally(props: PrepaidProperty[]) {
  let tied = 0, off = 0;
  for (const p of props) for (const k of Object.values(p.kinds)) {
    if (!k?.hasBills) continue;
    for (let i = 0; i < k.through; i++) {
      if (Math.abs(k.scheduled[i] ?? 0) < TIE && Math.abs(k.booked[i] ?? 0) < TIE) continue;
      if (monthState(k, i) === "tied") tied++; else off++;
    }
  }
  return { tied, off, judged: tied + off };
}

/** The schedule month by month: a posted month the GL booked to the dollar
 *  is ticked; one it booked differently shows the GL's figure, in amber, with
 *  both on hover; a month still to come shows what it will carry. */
function MonthStrip({ k, year }: { k: KindView; year: number }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(12, minmax(0, 1fr))", gap: 4, marginTop: 10 }}>
      {MONTHS.map((m, i) => {
        const st = monthState(k, i);
        const sched = k.scheduled[i] ?? 0, booked = k.booked[i] ?? 0;
        const empty = Math.abs(sched) < TIE && Math.abs(booked) < TIE;
        const cell = (
          <div style={{ border: "1px solid var(--hairline)", borderRadius: 8, padding: "6px 6px", textAlign: "center", fontSize: "var(--fs-13)" }}>
            <div className="muted" style={{ fontSize: "var(--fs-12)" }}>{m}</div>
            <div style={{ fontWeight: 600, color: st === "off" && !empty ? "var(--c-b54708)" : st === "open" ? "var(--muted)" : undefined, display: "flex", alignItems: "center", justifyContent: "center", gap: 3 }}>
              {st === "tied" && !empty && <CircleCheck size={16} strokeWidth={1.75} style={{ color: "var(--c-067647)" }} />}
              {empty ? "—" : money(st === "open" ? sched : booked)}
            </div>
          </div>
        );
        if (st !== "off" || empty) return <div key={m}>{cell}</div>;
        return (
          <HoverCard key={m} title={`${m} ${year}`} rows={[
            { label: "Schedule", value: dollars(sched) },
            { label: "GL booked", value: dollars(booked), color: "var(--c-b54708)" },
          ]} footer={{ label: "Difference", value: dollars(booked - sched) }}>{cell}</HoverCard>
        );
      })}
    </div>
  );
}

function TieOut({ k, year }: { k: KindView; year: number }) {
  if (!k.through) return null;
  const sched = k.scheduled.slice(0, k.through).reduce((s, n) => s + n, 0);
  const booked = k.booked.slice(0, k.through).reduce((s, n) => s + n, 0);
  const off = Math.abs(k.trueUp) >= 100;
  return (
    <div style={{ padding: "10px 2px 0", fontSize: "var(--fs-14)", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
      {off ? null : <CircleCheck size={16} strokeWidth={1.75} style={{ color: "var(--c-067647)" }} />}
      <span>Through {MONTHS[k.through - 1]} {year}: booked {dollars(booked)} · schedule {dollars(sched)}</span>
      {k.pendingTrueUp
        ? <span className="muted">· true-up of {dollars(k.pendingTrueUp.amount)} sent {shortDate(k.pendingTrueUp.at.slice(0, 10))}, waiting on the next GL</span>
        : off
          ? <span style={{ color: "var(--c-b54708)", fontWeight: 600 }}>· true-up {dollars(k.trueUp)} ({k.trueUp > 0 ? "under-booked" : "over-booked"}) — in the True-ups import</span>
          : <span style={{ color: "var(--c-067647)" }}>· ties</span>}
      {k.glBalance != null && <span className="muted">· {k.prepaidAccount} balance {dollars(k.glBalance)}</span>}
    </div>
  );
}

function BillModal({ draft, busy, onClose, onSave }: {
  draft: { key: string; name: string; bill: Draft }; busy: boolean; onClose: () => void; onSave: (b: Draft) => void;
}) {
  const [b, setB] = useState<Draft>({ months: 12, ...draft.bill });
  const set = (patch: Partial<Draft>) => setB((x) => ({ ...x, ...patch }));
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  const [cy, cm] = (b.coverFrom ?? "").split("-");
  const field: React.CSSProperties = { display: "grid", gap: 4, fontSize: "var(--fs-13)", fontWeight: 600, color: "var(--muted)" };
  const body = (
    <div className="modalOverlay" onClick={onClose} style={{ zIndex: 100, overflow: "auto" }}>
      <div className="modal" onClick={(e) => e.stopPropagation()} style={{ padding: 22, maxWidth: 620 }}>
        <div className="modalHeader">
          <div>
            <div style={{ fontSize: 24, fontWeight: 800 }}>{draft.bill.id ? "Edit Bill" : "Add Bill"}</div>
            <div className="muted" style={{ fontSize: "var(--fs-14)", marginTop: 2 }}>{draft.key} · {draft.name}</div>
          </div>
          <button type="button" className="btn sm" onClick={onClose} aria-label="Close"><X size={16} strokeWidth={1.75} /></button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12, marginTop: 12 }}>
          <label style={field}>Type
            <select value={b.kind} onChange={(e) => set({ kind: e.target.value as PrepaidKind })}>
              <option value="ret">Real Estate Taxes</option><option value="ins">Insurance</option>
            </select>
          </label>
          <label style={field}>Bill
            <input value={b.description ?? ""} onChange={(e) => set({ description: e.target.value })} placeholder="Bensalem School District" />
          </label>
          <label style={field}>Amount paid
            <input inputMode="decimal" value={b.amount ?? ""} onChange={(e) => set({ amount: Number(e.target.value.replace(/[$,]/g, "")) || undefined })} />
          </label>
          <div style={field}>Paid on
            <Calendar variant="card" value={b.paidOn ?? ""} onChange={(v: string) => set({ paidOn: v })} />
          </div>
          <label style={field}>Covers from
            <div style={{ display: "flex", gap: 8 }}>
              <select value={cm ?? ""} onChange={(e) => set({ coverFrom: `${cy || new Date().getFullYear()}-${e.target.value}` })}>
                <option value="">Auto</option>
                {MONTHS.map((m, i) => <option key={m} value={String(i + 1).padStart(2, "0")}>{m}</option>)}
              </select>
              <select value={cy ?? ""} onChange={(e) => set({ coverFrom: `${e.target.value}-${cm || "01"}` })}>
                <option value="">—</option>
                {[-1, 0, 1].map((d) => { const y = new Date().getFullYear() + d; return <option key={y} value={y}>{y}</option>; })}
              </select>
            </div>
          </label>
          <label style={field}>Months covered
            <input inputMode="numeric" value={b.months ?? ""} onChange={(e) => set({ months: Number(e.target.value) || undefined })} />
          </label>
          <label style={field}>Expense account
            <input value={b.expenseAccount ?? ""} onChange={(e) => set({ expenseAccount: e.target.value })} placeholder={b.kind === "ins" ? "6510-8502" : "6410-8502"} />
          </label>
          <label style={field}>Prepaid account
            <input value={b.prepaidAccount ?? ""} onChange={(e) => set({ prepaidAccount: e.target.value })} placeholder={b.kind === "ins" ? "1910-0000" : "1920-0000"} />
          </label>
        </div>
        <div className="muted" style={{ fontSize: "var(--fs-13)", marginTop: 10 }}>
          Left on Auto, the months follow the bill: school July–June, county / township / city the calendar year, insurance from November 1.
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 16 }}>
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn primary" disabled={busy || !b.amount || !b.paidOn} onClick={() => onSave(b)}>{busy ? "Saving…" : "Save Bill"}</button>
        </div>
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(body, document.body) : null;
}
