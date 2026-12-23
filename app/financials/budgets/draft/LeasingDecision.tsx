"use client";

// A leasing decision, made from the Revenue by tenant table. Every suite that
// needs a call — a lease expiring or held over, a vacancy — carries a pill on
// its row: amber DECIDE until someone decides, then the decision itself
// ("RENEW $24.00/SF", "HOLD", "LEASE-UP JUN") in the owner's colour. The pill
// opens a small window with the inputs; figures save LIVE (~0.7s after typing
// stops) and the row's months re-project behind the window.
//
// The rules are the projection's (leaseRevenue.ts): a renewal's rent starts the
// day after the term, a vacate is paid through it, a hold keeps today's rent,
// a lease-up starts in its month. A HOLD is still a deal for a new term, so it
// takes a term, TI and a commission; only its rent is fixed at today's.

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Pill, TONE_AMBER, contributorTone } from "@/app/components/Pill";
import type { LeaseAssumption } from "@/lib/financials/budgets/leasingAssumptions";
import { internalCommission, termYearsMonths } from "@/lib/commissions";
import { reviewGroupOf } from "@/lib/financials/budgets/reviewGroups";

/** Korman Homes (residential) is leased by the MONTH (owner: "dont base it on
 *  rent sf yr just do rent per month … no ti, no lc"): its calls key rent in
 *  $/mo and carry no TI or outside LC. Read off the unit's property code. */
export function leasedPerMonth(unitRef: string): boolean {
  return reviewGroupOf(String(unitRef ?? "").split("-")[0]) === "KH";
}
const moneyMo = (n: number) => `$${Math.round(n).toLocaleString("en-US")}/mo`;

export type SavePayload = { unitRef: string; kind: string | null; monthlyRent?: number; rentPsf?: number; tiPsf?: number; lcPct?: number; startMonth?: number; endMonth?: number; termYears?: number };

/** What a save comes back with: the decision as stored (null = cleared), or null when it failed. */
export type SaveResult = { assumption: LeaseAssumption | null } | null;

/** One suite needing a call. */
export type LeasingCall = {
  unitRef: string;
  /** "contracted" — a lease in place all year: no call is owed, but its rent
   *  can be BACKED OUT (a tenant who will not pay). */
  mode: "inplace" | "vacant" | "contracted";
  title: string;
  sqft: number;
  currentRent: number;
  leaseTo: string | null;
  assumption?: LeaseAssumption;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const money0 = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");
const round2 = (n: number) => Math.round(n * 100) / 100;
const secLabel: React.CSSProperties = { fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" };

// No separate "Hold": a tenant staying is a RENEWAL, and the rent box starts at
// today's $/SF — so a flat renewal is no typing, and holds today's rent to the
// dollar. A decision saved as "hold" before this reads (and projects) the same.
const INPLACE_CHOICES = [
  { value: "renew", label: "Renew — rent starts at today's $/SF" },
  { value: "vacate", label: "Vacate — leaves at term end" },
  { value: "stop", label: "Back out the rent — a month or longer" },
  { value: "rent", label: "Set the rent — type the monthly figure" },
];
const CONTRACTED_CHOICES = [
  { value: "keep", label: "Keeps paying — lease in place" },
  { value: "rent", label: "Set the rent — type the monthly figure" },
  { value: "stop", label: "Back out the rent — a month or longer" },
];
const VACANT_CHOICES = [
  { value: "none", label: "Leave vacant" },
  { value: "leaseup", label: "Lease up" },
];

export function parseMDY(s: string | null): Date | null {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})/.exec(s ?? "");
  if (!m) return null;
  const y = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
  return new Date(y, Number(m[1]) - 1, Number(m[2]));
}
const fmtDate = (d: Date) => `${d.getMonth() + 1}/${d.getDate()}/${String(d.getFullYear()).slice(-2)}`;
const mmyy = (d: Date) => `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getFullYear()).slice(-2)}`;

/** What the decision does to the budget year, in words. */
function effectText(kind: string, end: Date | null, year: number, month: number, through = 12): string {
  switch (kind) {
    case "": return "Today's rent until decided";
    case "hold": return "Today's rent";
    case "none": return "Vacant all year";
    case "keep": return "Rent as the lease schedules it";
    case "stop": return through >= 12 ? `No rent — or recoveries — from ${MONTHS[month - 1]} ${year}`
      : through === month ? `No rent — or recoveries — in ${MONTHS[month - 1]} ${year}`
      : `No rent — or recoveries — ${MONTHS[month - 1]}–${MONTHS[through - 1]} ${year}`;
    case "rent": return month > 1 ? `The rent keyed, from ${MONTHS[month - 1]} ${year}` : `The rent keyed, all of ${year}`;
    case "leaseup": return `Rent from ${MONTHS[month - 1]} ${year}`;
    case "renew": {
      if (!end) return "New rent all year";
      const start = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);
      return start.getFullYear() < year ? "New rent all year" : start.getFullYear() > year ? `No change in ${year}` : `New rent from ${fmtDate(start)}`;
    }
    case "vacate": {
      if (!end || end.getFullYear() < year) return `No rent in ${year}`;
      if (end.getFullYear() > year) return "Paid all year";
      return `Paid through ${fmtDate(end)}`;
    }
    default: return "";
  }
}

/** A decision in words — "Renew $15.00/SF", "Lease-up Nov · $15.00/SF".
 *  Read in the table's hovers; nothing on the row spells it out any more. */
export function decisionLabel(call: LeasingCall): string | null {
  const a = call.assumption;
  if (!a) return null;
  if (call.mode === "vacant" && a.kind === "hold") return "Leave vacant";
  if (a.kind === "stop") {
    const from = a.startMonth ?? 1, to = a.endMonth ?? 12;
    return to >= 12 ? `Backed out from ${MONTHS[from - 1]}` : to === from ? `Backed out ${MONTHS[from - 1]} only` : `Backed out ${MONTHS[from - 1]}–${MONTHS[to - 1]}`;
  }
  if (a.kind === "rent") {
    const mo = a.monthlyRent ?? (a.rentPsf != null && call.sqft > 0 ? (a.rentPsf * call.sqft) / 12 : null);
    return `Rent set${mo != null ? ` ${moneyMo(mo)}` : ""}${(a.startMonth ?? 1) > 1 ? ` from ${MONTHS[(a.startMonth ?? 1) - 1]}` : ""}`;
  }
  if (leasedPerMonth(call.unitRef)) {
    const mo = a.monthlyRent ?? (a.rentPsf != null && call.sqft > 0 ? (a.rentPsf * call.sqft) / 12 : null);
    const at = mo ?? (call.currentRent || null);
    switch (a.kind) {
      case "hold":
      case "renew": return at != null ? `Renew ${moneyMo(at)}` : "Renew";
      case "vacate": return "Vacate";
      case "leaseup": return `Lease-up ${MONTHS[(a.startMonth ?? 1) - 1]}${mo != null ? ` · ${moneyMo(mo)}` : ""}`;
      default: return null;
    }
  }
  const psf = a.rentPsf ?? (a.monthlyRent != null && call.sqft > 0 ? round2((a.monthlyRent * 12) / call.sqft) : null);
  // A renewal with no rent keyed — or an old "hold" — renews at today's rent.
  const today = call.sqft > 0 && call.currentRent ? round2((call.currentRent * 12) / call.sqft) : null;
  const renewAt = psf ?? today;
  switch (a.kind) {
    case "hold":
    case "renew": return renewAt != null ? `Renew $${renewAt.toFixed(2)}/SF` : "Renew";
    case "vacate": return "Vacate";
    case "leaseup": return `Lease-up ${MONTHS[(a.startMonth ?? 1) - 1]}${psf != null ? ` · $${psf.toFixed(2)}/SF` : ""}`;
    default: return null;
  }
}

/** The row's pill — DECIDE, or the decision. The window it opens is owned by
 *  the table (so a save that re-projects, or filters the row away, never
 *  closes it mid-edit). */
export function DecisionPill({ call, owner, onOpen, updating }: {
  /** Saved, and the budget behind it still rebuilding. */
  updating?: boolean;
  call: LeasingCall;
  owner: { id: string; label: string; group?: string };
  onOpen: () => void;
}) {
  const label = decisionLabel(call);
  if (updating) return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(); }} className="muted"
      style={{ border: "none", background: "none", padding: 0, cursor: "pointer", fontSize: "var(--fs-12)", fontWeight: 600 }}>
      Saved{label ? `: ${label}` : ""} · updating the budget…
    </button>
  );
  // Only a call still OWED carries a pill (amber DECIDE) — the exception. A
  // made call reads off the table itself (the months it fills, and the cell
  // hovers name it), so it is a quiet row action like "Back out" (owner: the
  // RENEW / LEASE-UP pills repeated what the row already showed).
  if (label || call.mode === "contracted") {
    return (
      <button type="button" className="row-quiet-action" onClick={(e) => { e.stopPropagation(); onOpen(); }}
        aria-label={label ? `Change decision: ${label}` : `Set or back out ${call.unitRef}'s rent`}>
        {label ? "Edit call" : "Rent / back out"}
      </button>
    );
  }
  return (
    <button type="button" onClick={(e) => { e.stopPropagation(); onOpen(); }}
      style={{ border: "none", background: "none", padding: 0, cursor: "pointer" }}
      aria-label={`Decide ${call.unitRef}`}>
      <Pill tone={TONE_AMBER}>DECIDE</Pill>
    </button>
  );
}

export function DecisionModal({ call, owner, budgetYear, fromSchedule, onSave, onClose, error }: {
  call: LeasingCall;
  /** A save that failed — shown here, where the decision is being made, not
   *  only under the table behind this window. */
  error?: string | null;
  owner: { id: string; label: string; group?: string };
  budgetYear: number;
  fromSchedule: boolean;
  onSave: (p: SavePayload) => Promise<SaveResult>;
  onClose: () => void;
}) {
  const { mode, sqft, currentRent, assumption, unitRef } = call;
  const saved = assumption?.kind === "hold" && mode === "vacant" ? "none"
    : assumption?.kind === "hold" && mode === "inplace" ? "renew"
    : mode === "contracted" && !assumption ? "keep" : assumption?.kind;
  // Rent is keyed as ANNUAL $/SF — how a deal is quoted. An existing tenant's
  // box starts at what they pay today, so a flat renewal is no typing at all.
  const curPsf = sqft > 0 && currentRent ? round2((currentRent * 12) / sqft) : null;
  const savedPsf = assumption?.rentPsf ?? (assumption?.monthlyRent != null && sqft > 0 ? round2((assumption.monthlyRent * 12) / sqft) : null);
  const f2 = (n: number | null | undefined) => (n != null ? n.toFixed(2) : "");
  const [kind, setKind] = useState<string>(saved ?? "");
  const perMonth = leasedPerMonth(unitRef);
  const savedMo = assumption?.monthlyRent ?? (assumption?.rentPsf != null && sqft > 0 ? (assumption.rentPsf * sqft) / 12 : null);
  const curMo = currentRent > 0 ? currentRent : null;
  const [rent, setRent] = useState<string>(perMonth ? f2(savedMo ?? curMo) : f2(savedPsf ?? curPsf));
  const [ti, setTi] = useState<string>(perMonth ? "" : f2(assumption?.tiPsf));
  const [lc, setLc] = useState<string>(perMonth || assumption?.lcPct == null ? "" : String(assumption.lcPct));
  const [month, setMonth] = useState<number>(assumption?.startMonth ?? 1);
  // A back-out runs from `month` THROUGH this one — December by default, so a
  // single month (Revere's January) is a back-out through the same month.
  const [through, setThrough] = useState<number>(assumption?.kind === "stop" ? assumption.endMonth ?? 12 : 12);
  const [term, setTerm] = useState<string>(assumption?.termYears != null ? String(assumption.termYears) : "");
  // "Set the rent" is keyed as the MONTH's figure — a recon-only tenant (North
  // Inc) has no SF on the roll to price a $/SF against.
  const [setMo, setSetMo] = useState<string>(f2(assumption?.kind === "rent" ? savedMo : curMo));
  const liveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Saves in flight — the footer says "Saving…" until they land, so a change
  // is never left looking saved when it is not.
  const [saving, setSaving] = useState(0);
  const lastSave = useRef<Promise<boolean>>(Promise.resolve(true));
  const lastSent = useRef("");
  const save = (p: SavePayload) => {
    // Tabbing through a field that did not change is not another save.
    const body = JSON.stringify(p);
    if (body === lastSent.current) return;
    lastSent.current = body;
    setFailed(false);
    setSaving((n) => n + 1);
    lastSave.current = Promise.resolve(onSave(p)).then((r) => !!r, () => false).then((ok) => {
      if (!ok) { lastSent.current = ""; setFailed(true); }
      return ok;
    }).finally(() => setSaving((n) => Math.max(0, n - 1)));
  };
  // DONE CLOSES ONCE EVERYTHING IS SAVED: a figure still waiting out its typing
  // pause goes now, and a save that fails keeps the window open and says so.
  const [failed, setFailed] = useState(false);
  const [closing, setClosing] = useState(false);
  const unsent = useRef<(() => void) | null>(null);
  const flush = () => {
    if (liveTimer.current) { clearTimeout(liveTimer.current); liveTimer.current = null; }
    const f = unsent.current; unsent.current = null; f?.();
  };
  const done = async () => {
    if (closing) return;
    flush();
    if (failed) push();
    setClosing(true);
    const ok = await lastSave.current;
    setClosing(false);
    if (ok) onClose();
  };
  const doneRef = useRef(done);
  doneRef.current = done;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") void doneRef.current(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function push(over: Partial<{ k: string; r: string; ti: string; lc: string; mo: number; t: string; thr: number }> = {}) {
    const k = over.k ?? kind, r = over.r ?? rent, mo = over.mo ?? month, t = over.t ?? term;
    if (k === "stop") {
      const thr = Math.max(mo, over.thr ?? through);
      save({ unitRef, kind: "stop", startMonth: mo, endMonth: thr < 12 ? thr : undefined });
      return;
    }
    const tiV = over.ti ?? ti, lcV = over.lc ?? lc;
    if (k === "") return;
    const apiKind = k === "none" ? "hold" : k === "keep" ? null : k;
    if (k === "rent") {
      const v = over.r ?? setMo;
      if (v === "" || !(Number(v) > 0)) return; // nothing to save until a rent is typed
      save({ unitRef, kind: "rent", monthlyRent: Math.round(Number(v)), startMonth: mo });
      return;
    }
    if (perMonth) {
      // Korman Homes: rent is the month's figure as keyed; no TI, no LC. A
      // renewal left at today's rent carries none, so it holds today's exactly.
      const rentMo = r !== "" ? Math.round(Number(r)) : null;
      const sameMo = rentMo != null && curMo != null && Math.abs(rentMo - curMo) < 0.5;
      save({
        unitRef, kind: apiKind,
        monthlyRent: (k === "renew" && !sameMo) || k === "leaseup" ? rentMo ?? undefined : undefined,
        startMonth: mo, termYears: t !== "" ? Number(t) : undefined,
      });
      return;
    }
    const psf = r !== "" ? Number(r) : null;
    // A renewal left at today's $/SF holds today's rent exactly, rather than a
    // figure rounded back through $/SF.
    const same = psf != null && curPsf != null && Math.abs(psf - curPsf) < 0.005;
    const monthlyRent = psf == null || same || !(sqft > 0) ? undefined : Math.round((psf * sqft) / 12);
    save({
      unitRef, kind: apiKind, monthlyRent,
      // Left at today's $/SF, a renewal carries no rent at all, and the
      // projection holds today's rent exactly rather than one rounded back
      // through $/SF.
      rentPsf: (k === "renew" && !same) || k === "leaseup" ? psf ?? undefined : undefined,
      tiPsf: tiV !== "" ? Number(tiV) : undefined,
      lcPct: lcV !== "" ? Number(lcV) : undefined,
      startMonth: mo, termYears: t !== "" ? Number(t) : undefined,
    });
  }

  const end = parseMDY(call.leaseTo);
  const holdover = !!end && end.getTime() < Date.now();
  const deal = kind === "renew" || kind === "leaseup";
  const costs = deal || (kind === "hold" && mode === "inplace");
  const newMonthly = perMonth ? (deal && rent !== "" ? Number(rent) : currentRent)
    : deal && rent !== "" && sqft > 0 ? (Number(rent) * sqft) / 12 : currentRent;
  const commission = lc !== "" && term !== "" ? (Number(lc) / 100) * newMonthly * 12 * Number(term) : 0;
  const tiTotal = ti !== "" && sqft > 0 ? Number(ti) * sqft : 0;
  const effect = kind === "" && mode === "vacant" ? "Vacant until decided"
    : kind === "" && fromSchedule ? "No rent after the term until decided"
    : effectText(kind, end, budgetYear, month, Math.max(month, through));

  const num = (v: string, set: (x: string) => void, field: "r" | "ti" | "lc", aria: string, pct = false) => (
    <input value={v} inputMode="decimal" placeholder={pct ? "0" : "0.00"} aria-label={aria}
      onChange={(e) => {
        const next = e.target.value.replace(/[^0-9.]/g, "");
        set(next);
        if (liveTimer.current) clearTimeout(liveTimer.current);
        if (next === "" || Number.isFinite(Number(next))) {
          unsent.current = () => push({ [field]: next } as Partial<{ r: string; ti: string; lc: string }>);
          liveTimer.current = setTimeout(flush, 700);
        }
      }}
      onBlur={() => {
        if (liveTimer.current) { clearTimeout(liveTimer.current); liveTimer.current = null; }
        unsent.current = null;
        const f = v === "" || !Number.isFinite(Number(v)) ? "" : pct ? String(Number(v)) : Number(v).toFixed(2);
        set(f);
        push({ [field]: f } as Partial<{ r: string; ti: string; lc: string }>);
      }}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
      style={{ width: 110, textAlign: "right" }} />
  );
  const field = (label: string, control: React.ReactNode, note?: React.ReactNode) => (
    <div style={{ display: "grid", gridTemplateColumns: "120px minmax(0, 1fr)", alignItems: "center", gap: 10, padding: "6px 0" }}>
      <span style={secLabel}>{label}</span>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>{control}{note && <span className="muted" style={{ fontSize: "var(--fs-12)" }}>{note}</span>}</div>
    </div>
  );
  const fact = (label: string, value: React.ReactNode) => (
    <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
      <span style={secLabel}>{label}</span>
      <span style={{ fontSize: "var(--fs-14)", fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{value}</span>
    </div>
  );
  const tone = contributorTone(owner.id);

  const body = (
    <div onClick={() => void done()} style={{ position: "fixed", inset: 0, zIndex: 120, background: "rgba(15,23,42,0.45)", display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "80px 16px", overflowY: "auto" }}>
      <div onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Leasing decision for ${unitRef}`}
        style={{ background: "var(--card)", borderRadius: 12, width: "100%", maxWidth: 520, boxShadow: "0 20px 60px rgba(0,0,0,0.35)" }}>
        <div style={{ padding: "14px 18px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
          <div>
            <div style={{ ...secLabel, color: tone.fg }}>{owner.label}&rsquo;s call · {mode === "vacant" ? "vacant space" : mode === "contracted" ? "lease in place" : holdover ? "holdover" : "expiring lease"}</div>
            <div style={{ fontSize: 17, fontWeight: 800, marginTop: 2 }}>
              <code style={{ fontSize: "var(--fs-13)", marginRight: 8 }}>{unitRef}</code>{call.title}
            </div>
          </div>
          <div style={{ display: "flex", gap: 8, flexShrink: 0 }}>
            {failed && <button type="button" className="btn sm" onClick={onClose}>Close Without Saving</button>}
            <button type="button" className="btn sm" disabled={closing} onClick={() => void done()}>{closing ? "Saving…" : failed ? "Try Again" : "Done"}</button>
          </div>
        </div>
        <div style={{ padding: "12px 18px", display: "flex", gap: 22, flexWrap: "wrap", borderBottom: "1px solid var(--border)", background: "var(--tint-neutral-faint, rgba(15,23,42,0.025))" }}>
          {fact("SF", sqft > 0 ? sqft.toLocaleString() : "—")}
          {mode === "contracted" && fact("Rent", currentRent > 0 ? <>{money0(currentRent)}/mo{curPsf != null && <span className="muted" style={{ fontWeight: 500, fontSize: "var(--fs-12)" }}> · ${curPsf.toFixed(2)}/SF/yr</span>}</> : "—")}
          {mode === "inplace" && fact("Expiring rent", currentRent > 0 ? <>{money0(currentRent)}/mo{curPsf != null && <span className="muted" style={{ fontWeight: 500, fontSize: "var(--fs-12)" }}> · ${curPsf.toFixed(2)}/SF/yr</span>}</> : "—")}
          {mode === "inplace" && fact("Expires", end ? <span style={{ color: holdover ? "var(--c-b45309)" : undefined }}>{mmyy(end)}{holdover ? " (holdover)" : ""}</span> : "—")}
        </div>
        <div style={{ padding: "10px 18px 14px" }}>
          {field("Decision", (
            <select value={kind} className="select-brand" aria-label="Decision" style={{ width: "100%", minWidth: 0 }}
              onChange={(e) => { if (e.target.value) { setKind(e.target.value); push({ k: e.target.value }); } }}>
              {kind === "" && <option value="">Choose…</option>}
              {(mode === "inplace" ? INPLACE_CHOICES : mode === "contracted" ? CONTRACTED_CHOICES : VACANT_CHOICES).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
          ))}
          {kind === "stop" && field("Back out from", (
            <select value={month} className="select-sm" aria-label="Back out from"
              onChange={(e) => { const v = Number(e.target.value); setMonth(v); const thr = Math.max(v, through); setThrough(thr); push({ mo: v, thr }); }}>
              {MONTHS.map((mo, i) => <option key={mo} value={i + 1}>{mo} {budgetYear}</option>)}
            </select>
          ))}
          {kind === "stop" && field("Through", (
            <select value={Math.max(month, through)} className="select-sm" aria-label="Rent backed out through"
              onChange={(e) => { const v = Number(e.target.value); setThrough(v); push({ thr: v }); }}>
              {MONTHS.map((mo, i) => i + 1 >= month ? <option key={mo} value={i + 1}>{mo} {budgetYear}{i === 11 ? " — rest of the year" : ""}</option> : null)}
            </select>
          ), "no rent or recoveries in these months")}
          {kind === "rent" && field("Rent $/mo", num(setMo, setSetMo, "r", "Rent per month"),
            curMo != null ? `today ${moneyMo(curMo)}` : "no rent on the roll today")}
          {kind === "rent" && field("From", (
            <select value={month} className="select-sm" aria-label="Rent set from"
              onChange={(e) => { setMonth(Number(e.target.value)); push({ mo: Number(e.target.value) }); }}>
              {MONTHS.map((mo, i) => <option key={mo} value={i + 1}>{mo} {budgetYear}</option>)}
            </select>
          ), "earlier months keep the lease's rent")}
          {kind === "leaseup" && field("Starts paying", (
            <select value={month} className="select-sm" aria-label="Starts paying"
              onChange={(e) => { setMonth(Number(e.target.value)); push({ mo: Number(e.target.value) }); }}>
              {MONTHS.map((mo, i) => <option key={mo} value={i + 1}>{mo} {budgetYear}</option>)}
            </select>
          ))}
          {deal && perMonth && field("Rent $/mo", num(rent, setRent, "r", "Rent per month"),
            curMo != null && kind === "renew" ? `today ${moneyMo(curMo)}` : undefined)}
          {deal && !perMonth && field("Rent $/SF/yr", num(rent, setRent, "r", "Rent, annual $ per SF"),
            rent !== "" && sqft > 0 ? `= ${money0((Number(rent) * sqft) / 12)}/mo` : undefined)}
          {costs && !deal && !perMonth && curPsf != null && field("Rent $/SF/yr", <span style={{ fontWeight: 700 }}>${curPsf.toFixed(2)}</span>, "today's rent")}
          {costs && (() => {
            // Years AND months, so a renewal's term matches the lease to the
            // month — 4 yr 5 mo, not rounded to 4 or 5 (owner). Saved as
            // termYears = months ÷ 12, so the LC and the internal commission
            // read it unchanged.
            const totalMo = term !== "" ? Math.round(Number(term) * 12) : null;
            const yrs = totalMo != null ? Math.floor(totalMo / 12) : "";
            const mos = totalMo != null ? totalMo % 12 : "";
            const setParts = (y: number | "", m: number | "") => {
              const mo = (y === "" ? 0 : y) * 12 + (m === "" ? 0 : m);
              const t = y === "" && m === "" ? "" : mo > 0 ? String(mo / 12) : "";
              setTerm(t); push({ t });
            };
            return field("Term", (
              <span style={{ display: "inline-flex", gap: 4 }}>
                <select value={yrs} className="select-sm" aria-label="Lease term, years"
                  onChange={(e) => setParts(e.target.value === "" ? "" : Number(e.target.value), mos === "" ? 0 : mos)}>
                  <option value="">yrs</option>
                  {Array.from({ length: 16 }, (_, y) => <option key={y} value={y}>{y} yr</option>)}
                </select>
                <select value={mos} className="select-sm" aria-label="Lease term, months"
                  onChange={(e) => setParts(yrs === "" ? 0 : yrs, e.target.value === "" ? "" : Number(e.target.value))}>
                  <option value="">mo</option>
                  {Array.from({ length: 12 }, (_, m) => <option key={m} value={m}>{m} mo</option>)}
                </select>
              </span>
            ), totalMo ? termYearsMonths(Number(term)) : undefined);
          })()}
          {costs && !perMonth && field("TI $/SF", num(ti, setTi, "ti", "Tenant improvements, $ per SF"), tiTotal > 0 ? `= ${money0(tiTotal)}` : undefined)}
          {costs && !perMonth && field("Outside LC %", num(lc, setLc, "lc", "Leasing commission, percent of the rent over the term", true),
            lc !== "" && Number(lc) > 0 ? (term === "" ? "set a term" : commission > 0 ? `= ${money0(commission)}` : "set a rent") : undefined)}
          {costs && (() => {
            // The internal broker's own commission on the deal — Harry $1/SF at
            // the centres, Nancy's term-based $/SF at the parks — budgeted on
            // Commissions-Internal Broker (6620-8501).
            // The PROPERTY's plan, not the owner's: Harry calls the centres
            // ($1/SF) and Korman Homes (no commission plan).
            const group = owner.group ?? (owner.id === "harry" ? "SC" : "BP");
            const internal = internalCommission(group, sqft, term !== "" ? Number(term) : undefined);
            return field("Internal comm.", <span style={{ fontWeight: 700 }}>{internal > 0 ? money0(internal) : "—"}</span>,
              group === "SC" ? "$1.00/SF · to 6620-8501" : group === "BP" ? (internal > 0 ? "by term · to 6620-8501" : "set a term") : "none for this property");
          })()}
          {error && <div role="alert" style={{ marginTop: 10, color: "var(--c-b91c1c)", fontSize: "var(--fs-13)", fontWeight: 700 }}>Not saved — {error}</div>}
          <div style={{ marginTop: 10, padding: "9px 12px", borderRadius: 8, background: tone.bg, border: `1px solid ${tone.border}`, fontSize: "var(--fs-13)" }}>
            <b>In {budgetYear}:</b> {effect}
            {saving > 0 ? <span className="muted"> · Saving…</span> : assumption?.updatedAt && (
              <span className="muted"> · ✓ {assumption.updatedBy ? `${assumption.updatedBy.charAt(0)}${assumption.updatedBy.slice(1).toLowerCase()}` : "Saved"} {new Date(assumption.updatedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(body, document.body) : null;
}
