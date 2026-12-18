"use client";
import { StatusBanner } from "@/app/components/StatusBanner";
import { PageHeader } from "@/app/components/PageHeader";
import { ChevronDown, ChevronRight, Plus } from "lucide-react";

import LoadingState from "@/app/components/LoadingState";
import { Fragment, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  LOAN_GROUPS,
  buildSchedule,
  emptyLoan,
  summarizeLoan,
  todayISO,
  type Loan,
  type LoanGroup,
} from "@/lib/debt/amortization";
import { Calendar } from "@/app/components/Calendar";
import { FilePath } from "@/app/components/FilePath";
import { LOAN_TERMS, nextPrepayChange, prepayOn, upcomingDates, type LoanTerms } from "@/lib/debt/terms";
import {
  Pill,
  StatPill,
  debtStatusTone,
  TONE_AMBER,
  TONE_NEUTRAL,
} from "@/app/components/Pill";
import {
  allocateLoanByBuilding,
  allocationBasisForLoan,
  isFundLoan,
  type BuildingAllocation,
} from "@/lib/debt/fundAllocation";

// ── formatting ───────────────────────────────────────────────────────────────

function money(n: number): string {
  return "$" + Math.round(n).toLocaleString("en-US");
}
function money2(n: number): string {
  return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function pct(n: number): string {
  return n.toFixed(2) + "%";
}
function prettyDate(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso || "—";
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}
function monthYearShort(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return iso || "—";
  return `${m[2]}/${m[1].slice(2)}`;
}

const SECTION_LABEL: React.CSSProperties = {
  fontSize: "var(--fs-11)",
  fontWeight: 700,
  textTransform: "uppercase",
  letterSpacing: "0.06em",
  color: "var(--muted)",
};

export default function DebtPage() {
  return (
    <Suspense fallback={null}>
      <DebtPageInner />
    </Suspense>
  );
}

function DebtPageInner() {
  const searchParams = useSearchParams();
  const [loans, setLoans] = useState<Loan[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [scheduleId, setScheduleId] = useState<string | null>(null);
  const [editLoan, setEditLoan] = useState<Loan | null>(null);

  const today = todayISO();

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/debt");
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Failed to load");
      setLoans(body.loans as Loan[]);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const persist = useCallback(async (next: Loan[]) => {
    setSaving(true);
    setLoans(next); // optimistic
    try {
      const res = await fetch("/api/debt", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ loans: next }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? "Save failed");
      setLoans(body.loans as Loan[]);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
      reload();
    } finally {
      setSaving(false);
    }
  }, [reload]);

  const toggleIO = useCallback((id: string) => {
    if (!loans) return;
    persist(loans.map((l) => (l.id === id ? { ...l, interestOnly: !l.interestOnly } : l)));
  }, [loans, persist]);

  const saveLoan = useCallback((loan: Loan) => {
    const base = loans ?? [];
    const exists = base.some((l) => l.id === loan.id);
    persist(exists ? base.map((l) => (l.id === loan.id ? loan : l)) : [...base, loan]);
    setEditLoan(null);
  }, [loans, persist]);

  const deleteLoan = useCallback((id: string) => {
    if (!loans) return;
    persist(loans.filter((l) => l.id !== id));
    setEditLoan(null);
    setScheduleId(null);
  }, [loans, persist]);

  // Loans grouped for the section-header layout. Empty groups are dropped.
  const grouped = useMemo(() => {
    const all = loans ?? [];
    return LOAN_GROUPS
      .map((group) => ({ group, rows: all.filter((l) => l.group === group) }))
      .filter((g) => g.rows.length > 0);
  }, [loans]);
  const totalVisible = grouped.reduce((s, g) => s + g.rows.length, 0);

  const portfolio = useMemo(() => {
    const all = loans ?? [];
    let outstanding = 0;
    let debtService = 0;
    let annualInterest = 0;
    let weightedRate = 0;
    for (const l of all) {
      const s = summarizeLoan(l, today);
      outstanding += s.projectedBalance;
      debtService += s.monthlyDebtService;
      annualInterest += s.annualInterest;
      weightedRate += s.projectedBalance * l.annualRatePct;
    }
    return {
      count: all.length,
      outstanding,
      debtService,
      annualInterest,
      avgRate: outstanding > 0 ? weightedRate / outstanding : 0,
    };
  }, [loans, today]);

  const scheduleLoan = useMemo(
    () => (loans ?? []).find((l) => l.id === scheduleId) ?? null,
    [loans, scheduleId],
  );

  // Deep-link: ?openId=<loanId> opens that loan's schedule modal once loans load.
  useEffect(() => {
    const openId = searchParams.get("openId");
    if (!openId || !loans) return;
    if (loans.some((l) => l.id === openId)) setScheduleId(openId);
  }, [searchParams, loans]);

  return (
    <main>
      <PageHeader title="Debt Tracker"
        info={<>Schedule of Debt Outstanding. Balances project live from each loan&rsquo;s terms.</>}
        actions={
          <button className="btn primary" onClick={() => setEditLoan(emptyLoan())}>
            <Plus size={16} strokeWidth={1.75} aria-hidden style={{ flexShrink: 0 }} />Add Loan
          </button>
        } />

      {error && (
        <StatusBanner tone="danger" style={{ marginTop: 16 }} title="Something went wrong">{error}</StatusBanner>
      )}

      {/* Portfolio KPIs */}
      <div className="card" style={{ marginTop: 18 }}>
        <div style={SECTION_LABEL}>Portfolio — as of {prettyDate(today)}</div>
        <div className="pills">
          <StatPill label="Total Outstanding" value={money(portfolio.outstanding)} />
          <StatPill label="Loans" value={portfolio.count} />
          <StatPill label="Monthly Debt Service" value={money(portfolio.debtService)} />
          <StatPill label="Interest (next 12 mo)" value={money(portfolio.annualInterest)} accent="var(--c-b45309)" />
          <StatPill label="Wtd. Avg Rate" value={pct(portfolio.avgRate)} />
        </div>
      </div>

      {/* Loan table */}
      <div className="card" style={{ marginTop: 14 }}>
        {loading ? (
          <LoadingState card={false} status="Loading loans…" columns={4} rows={4} />
        ) : totalVisible === 0 ? (
          <p className="muted">No loans yet.</p>
        ) : (
          <div className="tableWrap">
            <table>
              <thead>
                <tr>
                  <th>Property / Partnership</th>
                  <th>Lender</th>
                  <th style={{ textAlign: "right" }}>Rate</th>
                  <th style={{ textAlign: "right" }}>Original</th>
                  <th style={{ textAlign: "right" }}>Current Balance</th>
                  <th style={{ textAlign: "right" }}>Monthly Pmt</th>
                  <th>Maturity</th>
                  <th>Status</th>
                  <th style={{ textAlign: "center" }}>Interest-Only</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {grouped.map(({ group, rows }, gi) => (
                  <Fragment key={group}>
                    <tr>
                      <td colSpan={10} style={{
                        paddingTop: gi === 0 ? 4 : 18, paddingBottom: 6,
                        background: "transparent", borderBottom: "none",
                      }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <span style={{
                            fontSize: "var(--fs-13)", fontWeight: 800, letterSpacing: "0.06em",
                            textTransform: "uppercase",
                            color: groupTone(group).fg,
                            background: groupTone(group).bg,
                            border: `1px solid ${groupTone(group).border}`,
                            padding: "4px 12px", borderRadius: 999,
                          }}>{group}</span>
                          <span style={{ fontSize: "var(--fs-12)", color: "var(--muted)", fontWeight: 600 }}>{rows.length}</span>
                          <div style={{ flex: 1, height: 1, background: "var(--border)" }} />
                        </div>
                      </td>
                    </tr>
                    {rows.map((l) => {
                      const s = summarizeLoan(l, today);
                      return (
                        <tr key={l.id}>
                          <td>
                            <button
                              className="linkBtn"
                              onClick={() => setScheduleId(l.id)}
                              style={{ textAlign: "left" }}
                            >
                              <div style={{ fontWeight: 800 }}>{l.partnership}</div>
                              <div className="small muted">
                                {l.property ? `#${l.property} · ` : ""}{l.collateral}
                              </div>
                            </button>
                          </td>
                          <td className="small">{l.lender}</td>
                          <td style={{ textAlign: "right" }}>{pct(l.annualRatePct)}</td>
                          <td style={{ textAlign: "right" }}>{money(l.originalBalance)}</td>
                          <td style={{ textAlign: "right", fontWeight: 800 }}>{money(s.projectedBalance)}</td>
                          <td style={{ textAlign: "right" }}>{money(s.monthlyDebtService)}</td>
                          <td className="small">{monthYearShort(l.maturityDate)}</td>
                          <td><Pill tone={debtStatusTone(s.status)}>{s.status}</Pill></td>
                          <td style={{ textAlign: "center" }}>
                            <input
                              type="checkbox"
                              checked={l.interestOnly}
                              onChange={() => toggleIO(l.id)}
                              disabled={saving}
                              aria-label="Interest only"
                              style={{ cursor: saving ? "default" : "pointer", width: 16, height: 16 }}
                            />
                          </td>
                          <td style={{ textAlign: "right" }}>
                            <button
                              className="btn"
                              onClick={() => setEditLoan(l)}
                              style={{ padding: "5px 12px", fontSize: "var(--fs-13)" }}
                            >
                              Edit
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="small muted" style={{ marginTop: 12 }}>
          Click a partnership to open its live amortization schedule. Check
          Interest-Only for loans currently paying interest only (e.g. JV III,
          NI&nbsp;LLC) — the schedule and debt service recompute instantly.
        </p>
      </div>

      {loans && loans.length > 0 && <KeyDatesCard loans={loans} today={today} onOpen={setScheduleId} />}

      {scheduleLoan && (
        <ScheduleModal loan={scheduleLoan} today={today} onClose={() => setScheduleId(null)} />
      )}
      {editLoan && (
        <LoanForm
          loan={editLoan}
          saving={saving}
          onSave={saveLoan}
          onDelete={(loans ?? []).some((l) => l.id === editLoan.id) ? deleteLoan : undefined}
          onClose={() => setEditLoan(null)}
        />
      )}
    </main>
  );
}

// Loan-group section header tones (mirrors the property page's category pills).
function groupTone(group: LoanGroup): { bg: string; fg: string; border: string } {
  if (group === "Business Parks") return { bg: "var(--tint-brand-bg, rgba(11,74,125,0.10))",  fg: "var(--c-0b4a7d)", border: "var(--tint-brand-line, rgba(11,74,125,0.35))" };
  if (group === "Shopping Centers") return { bg: "rgba(13,148,136,0.10)", fg: "var(--c-0d9488)", border: "rgba(13,148,136,0.35)" };
  return { bg: "rgba(124,58,237,0.10)", fg: "var(--c-6d28d9)", border: "rgba(124,58,237,0.30)" };
}

// ── amortization schedule modal ──────────────────────────────────────────────

function ScheduleModal({ loan, today, onClose }: { loan: Loan; today: string; onClose: () => void }) {
  const schedule = useMemo(() => buildSchedule(loan, today), [loan, today]);
  const summary = useMemo(() => summarizeLoan(loan, today), [loan, today]);
  const currentRowRef = useRef<HTMLTableRowElement | null>(null);

  // Fund loans (JV III, NI LLC) are secured by a pool of buildings — split the
  // monthly debt service across them by building SF, the same basis the
  // operating-statement / CC expense allocation uses.
  const buildingAlloc = useMemo<BuildingAllocation[] | null>(
    () =>
      isFundLoan(loan)
        ? allocateLoanByBuilding(loan, {
            payment: summary.monthlyDebtService,
            principal: summary.nextPayment?.principal ?? 0,
            interest: summary.nextPayment?.interest ?? 0,
            balance: summary.projectedBalance,
          })
        : null,
    [loan, summary],
  );
  const allocBasis = allocationBasisForLoan(loan);
  const [allocOpen, setAllocOpen] = useState(true);

  useEffect(() => {
    currentRowRef.current?.scrollIntoView({ block: "center" });
  }, []);

  return (
    <div className="modalOverlay" onClick={onClose}>
      <div className="modal wide" onClick={(e) => e.stopPropagation()}>
        <div className="modalHeader">
          <div>
            <div className="modalTitle">{loan.partnership}</div>
            <div className="small muted" style={{ marginTop: 4 }}>
              {loan.lender} · {pct(loan.annualRatePct)} · {loan.amortYears}-yr amortization ·
              matures {monthYearShort(loan.maturityDate)}
            </div>
          </div>
          <button className="btn" onClick={onClose} style={{ padding: "6px 14px" }}>Close</button>
        </div>

        <div className="pills" style={{ marginTop: 4 }}>
          <StatPill label="Current Balance" value={money(summary.projectedBalance)} />
          <StatPill label="Monthly Principal" value={money2(summary.nextPayment?.principal ?? 0)} />
          <StatPill label="Monthly Interest" value={money2(summary.nextPayment?.interest ?? 0)} accent="var(--c-b45309)" />
          <StatPill label="Total Monthly Payment" value={money2(summary.monthlyDebtService)} />
        </div>

        {buildingAlloc && buildingAlloc.length > 0 && (
          <div style={{ marginTop: 18 }}>
            <button
              type="button"
              onClick={() => setAllocOpen((o) => !o)}
              className="linkBtn"
              style={{ ...SECTION_LABEL, display: "flex", gap: 8, alignItems: "center", cursor: "pointer", padding: 0 }}
            >
              <span style={{ fontSize: "var(--fs-11)", width: 12, display: "inline-block" }}>{allocOpen ? <ChevronDown size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} /> : <ChevronRight size={16} strokeWidth={1.75} aria-hidden style={{ verticalAlign: "-3px", flexShrink: 0 }} />}</span>
              <span>Monthly Debt Service by Building</span>
              <Pill tone={TONE_NEUTRAL}>{buildingAlloc.length} buildings</Pill>
              <Pill tone={allocBasis === "GL" ? TONE_NEUTRAL : TONE_AMBER}>
                {allocBasis === "GL" ? "Matches GL" : "SF estimate"}
              </Pill>
            </button>
            {allocOpen && (
              <>
                <div className="tableWrap" style={{ marginTop: 8 }}>
                  <table className="modalTable">
                    <thead>
                      <tr>
                        <th>Building</th>
                        <th style={{ textAlign: "right" }}>SF</th>
                        <th style={{ textAlign: "right" }}>Share</th>
                        <th style={{ textAlign: "right" }}>Principal</th>
                        <th style={{ textAlign: "right" }}>Interest</th>
                        <th style={{ textAlign: "right" }}>Monthly Pmt</th>
                        <th style={{ textAlign: "right" }}>Balance</th>
                      </tr>
                    </thead>
                    <tbody>
                      {buildingAlloc.map((b) => (
                        <tr key={b.id}>
                          <td style={{ fontWeight: 600 }}>
                            <span style={{ fontFamily: "monospace", fontSize: "var(--fs-12)", color: "var(--muted)", marginRight: 6 }}>{b.id}</span>
                            {b.name}
                          </td>
                          <td style={{ textAlign: "right" }}>{b.sqft.toLocaleString("en-US")}</td>
                          <td style={{ textAlign: "right" }}>{(b.share * 100).toFixed(1)}%</td>
                          <td style={{ textAlign: "right" }}>{money2(b.principal)}</td>
                          <td style={{ textAlign: "right" }}>{money2(b.interest)}</td>
                          <td style={{ textAlign: "right", fontWeight: 700 }}>{money2(b.payment)}</td>
                          <td style={{ textAlign: "right" }}>{money(b.balance)}</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr>
                        <td style={{ fontWeight: 800 }}>Total</td>
                        <td style={{ textAlign: "right", fontWeight: 700 }}>
                          {buildingAlloc.reduce((s, b) => s + b.sqft, 0).toLocaleString("en-US")}
                        </td>
                        <td style={{ textAlign: "right", fontWeight: 700 }}>100.0%</td>
                        <td style={{ textAlign: "right", fontWeight: 700 }}>{money2(buildingAlloc.reduce((s, b) => s + b.principal, 0))}</td>
                        <td style={{ textAlign: "right", fontWeight: 700 }}>{money2(buildingAlloc.reduce((s, b) => s + b.interest, 0))}</td>
                        <td style={{ textAlign: "right", fontWeight: 800 }}>{money2(buildingAlloc.reduce((s, b) => s + b.payment, 0))}</td>
                        <td style={{ textAlign: "right", fontWeight: 700 }}>{money(buildingAlloc.reduce((s, b) => s + b.balance, 0))}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <p className="small muted" style={{ marginTop: 8 }}>
                  {allocBasis === "GL" ? (
                    <>
                      Split by the fund&rsquo;s booked percentage interests, matching how the debt
                      service is allocated across its buildings in the GL. Penny-exact, so each
                      column ties to the loan total.
                    </>
                  ) : (
                    <>
                      Estimated pro-rata by building square footage (the same FUND_SF_ALLOC basis the
                      operating-statement / CC expense allocation uses) — to be confirmed against the
                      GL split. Penny-exact, so each column ties to the loan total.
                    </>
                  )}
                </p>
              </>
            )}
          </div>
        )}

        {LOAN_TERMS[loan.id] && <LoanTermsSection terms={LOAN_TERMS[loan.id]} today={today} />}

        <div style={{ ...SECTION_LABEL, marginTop: 16, display: "flex", gap: 8, alignItems: "center" }}>
          <span>Amortization Schedule</span>
          {loan.interestOnly && <Pill tone={TONE_AMBER}>Interest-Only</Pill>}
        </div>

        <div className="tableWrap" style={{ maxHeight: 420, overflow: "auto" }}>
          <table className="modalTable">
            <thead>
              <tr>
                <th>Payment Date</th>
                <th style={{ textAlign: "right" }}>Opening</th>
                <th style={{ textAlign: "right" }}>Payment</th>
                <th style={{ textAlign: "right" }}>Interest</th>
                <th style={{ textAlign: "right" }}>Principal</th>
                <th style={{ textAlign: "right" }}>Balance</th>
              </tr>
            </thead>
            <tbody>
              {schedule.map((r) => (
                <tr
                  key={r.index}
                  ref={r.isCurrent ? currentRowRef : undefined}
                  style={{
                    background: r.isCurrent
                      ? "rgba(11,74,125,0.12)"
                      : r.isPast
                        ? "rgba(15,23,42,0.03)"
                        : undefined,
                    color: r.isPast && !r.isCurrent ? "var(--muted)" : undefined,
                  }}
                >
                  <td style={{ fontWeight: r.isCurrent ? 800 : 600 }}>
                    {prettyDate(r.date)}
                    {r.isCurrent && (
                      <span style={{ marginLeft: 8 }}>
                        <Pill tone={TONE_NEUTRAL}>NEXT DUE</Pill>
                      </span>
                    )}
                  </td>
                  <td style={{ textAlign: "right" }}>{money2(r.openingBalance)}</td>
                  <td style={{ textAlign: "right" }}>{money2(r.payment)}</td>
                  <td style={{ textAlign: "right" }}>{money2(r.interest)}</td>
                  <td style={{ textAlign: "right" }}>{money2(r.principal)}</td>
                  <td style={{ textAlign: "right", fontWeight: 700 }}>{money2(r.closingBalance)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {loan.notes && (
          <div style={{ marginTop: 14 }}>
            <div style={SECTION_LABEL}>Notes</div>
            <p className="small" style={{ marginTop: 6 }}>{loan.notes}</p>
          </div>
        )}
        <p className="small muted" style={{ marginTop: 12 }}>
          Projected from a known balance of {money(loan.anchorBalance)} as of{" "}
          {prettyDate(loan.anchorDate)}. Past rows are shaded; the highlighted
          row is the next payment due.
        </p>
      </div>
    </div>
  );
}

// ── loan terms (from the executed documents) ─────────────────────────────────

/** Next 24 months of maturities, prepayment fee steps and covenant dates. */
function KeyDatesCard({ loans, today, onOpen }: { loans: Loan[]; today: string; onOpen: (id: string) => void }) {
  const until = useMemo(() => {
    const d = new Date(today + "T12:00:00");
    d.setMonth(d.getMonth() + 24);
    return d.toISOString().slice(0, 10);
  }, [today]);
  const dates = useMemo(() => upcomingDates(loans, today, until), [loans, today, until]);
  const byId = useMemo(() => new Map(loans.map((l) => [l.id, l])), [loans]);
  if (dates.length === 0) return null;
  return (
    <div className="card" style={{ marginTop: 14 }}>
      <div style={SECTION_LABEL}>Key Dates · Next 24 Months</div>
      <div style={{ marginTop: 6 }}>
        {dates.map((d, i) => {
          const l = byId.get(d.loanId);
          return (
            <div key={`${d.loanId}-${d.date}-${i}`} className="task-row"
              style={{ display: "flex", gap: 14, alignItems: "baseline", padding: "11px 2px", borderBottom: "1px solid var(--hairline)" }}>
              <span style={{ width: 96, flexShrink: 0, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{prettyDate(d.date)}</span>
              <button className="linkBtn" onClick={() => onOpen(d.loanId)} style={{ textAlign: "left", fontWeight: 600, minWidth: 0 }}>
                {l?.partnership ?? d.loanId}
              </button>
              <span className="muted" style={{ marginLeft: "auto", textAlign: "right" }}>{d.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function TermRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "170px minmax(0, 1fr)", gap: 12, padding: "9px 2px", borderBottom: "1px solid var(--hairline)" }}>
      <span className="muted" style={{ fontWeight: 600 }}>{label}</span>
      <span>{children}</span>
    </div>
  );
}

function LoanTermsSection({ terms, today }: { terms: LoanTerms; today: string }) {
  const fee = prepayOn(terms, today);
  const next = nextPrepayChange(terms, today);
  const prepayNow = terms.prepayment.length === 0
    ? terms.prepayRule ?? "No prepayment penalty."
    : fee
      ? `${fee.feePct}% today (${fee.label})${next ? ` · ${next.feePct > 0 ? `${next.feePct}%` : "free"} from ${prettyDate(next.from)}` : ""}`
      : "Free today";
  return (
    <div style={{ marginTop: 18 }}>
      <div style={SECTION_LABEL}>Loan Terms</div>
      <div style={{ marginTop: 4 }}>
        <TermRow label="Loan #">{terms.loanNumber}</TermRow>
        <TermRow label="Note / First payment">{prettyDate(terms.noteDate)} · {prettyDate(terms.firstPayment)}{terms.dayCount ? ` · ${terms.dayCount}` : ""}</TermRow>
        <TermRow label="Rate">{terms.rate}</TermRow>
        <TermRow label="Escrow">{terms.escrow}</TermRow>
        <TermRow label="Prepayment">
          <span style={{ fontWeight: 700 }}>{prepayNow}</span>
          {terms.prepayRule && terms.prepayment.length > 0 && <div className="muted">{terms.prepayRule}</div>}
        </TermRow>
        {terms.lateCharge && <TermRow label="Late charge">{terms.lateCharge}</TermRow>}
        {terms.defaultRate && <TermRow label="Default rate">{terms.defaultRate}</TermRow>}
        {terms.recourse && <TermRow label="Recourse">{terms.recourse}</TermRow>}
        {terms.guarantors && terms.guarantors.length > 0 && <TermRow label="Guarantors">{terms.guarantors.join(" · ")}</TermRow>}
        {terms.covenants && terms.covenants.length > 0 && (
          <TermRow label="Covenants">
            {terms.covenants.map((c) => <div key={c} style={{ marginBottom: 4 }}>{c}</div>)}
          </TermRow>
        )}
        {terms.keyDates && terms.keyDates.length > 0 && (
          <TermRow label="Key dates">
            {terms.keyDates.map((k) => (
              <div key={k.date + k.label} style={{ marginBottom: 4, color: k.date < today ? "var(--muted)" : undefined }}>
                <span style={{ fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{prettyDate(k.date)}</span> · {k.label}
              </div>
            ))}
          </TermRow>
        )}
        <TermRow label="Documents"><FilePath path={terms.documents} /></TermRow>
      </div>
      {terms.prepayment.length > 1 && (
        <div className="tableWrap" style={{ marginTop: 10 }}>
          <table className="modalTable">
            <thead>
              <tr><th>Prepayment period</th><th>From</th><th>Through</th><th style={{ textAlign: "right" }}>Fee</th></tr>
            </thead>
            <tbody>
              {terms.prepayment.map((b) => {
                const now = b.from <= today && today <= b.to;
                return (
                  <tr key={b.from} style={{ fontWeight: now ? 700 : undefined, color: b.to < today ? "var(--muted)" : undefined }}>
                    <td>{b.label}{now && <span style={{ marginLeft: 8 }}><Pill tone={TONE_NEUTRAL}>NOW</Pill></span>}</td>
                    <td>{prettyDate(b.from)}</td>
                    <td>{prettyDate(b.to)}</td>
                    <td style={{ textAlign: "right" }}>{b.feePct > 0 ? `${b.feePct}%` : "Free"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ── add / edit loan form ─────────────────────────────────────────────────────

function LoanForm({
  loan,
  saving,
  onSave,
  onDelete,
  onClose,
}: {
  loan: Loan;
  saving: boolean;
  onSave: (l: Loan) => void;
  onDelete?: (id: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<Loan>(loan);
  const isNew = !onDelete;

  function set<K extends keyof Loan>(key: K, value: Loan[K]) {
    setDraft((d) => ({ ...d, [key]: value }));
  }

  const fieldStyle: React.CSSProperties = { width: "100%", boxSizing: "border-box" };
  const labelStyle: React.CSSProperties = { ...SECTION_LABEL, display: "block", marginBottom: 5 };

  function numField(key: keyof Loan, label: string, step = "0.01") {
    return (
      <label style={{ display: "block" }}>
        <span style={labelStyle}>{label}</span>
        <input
          type="number"
          step={step}
          value={(draft[key] as number) || ""}
          onChange={(e) => set(key, Number(e.target.value) as never)}
          style={fieldStyle}
        />
      </label>
    );
  }
  function textField(key: keyof Loan, label: string) {
    return (
      <label style={{ display: "block" }}>
        <span style={labelStyle}>{label}</span>
        <input
          type="text"
          value={draft[key] as string}
          onChange={(e) => set(key, e.target.value as never)}
          style={fieldStyle}
        />
      </label>
    );
  }

  return (
    <div className="modalOverlay" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modalHeader">
          <div className="modalTitle">{isNew ? "Add Loan" : "Edit Loan"}</div>
          <button className="btn" onClick={onClose} style={{ padding: "6px 14px" }}>Cancel</button>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          {textField("partnership", "Partnership / Borrower")}
          {textField("property", "Property Code")}
          {textField("collateral", "Collateral")}
          {textField("lender", "Lender")}

          <label style={{ display: "block" }}>
            <span style={labelStyle}>Group</span>
            <select
              value={draft.group}
              onChange={(e) => set("group", e.target.value as LoanGroup)}
              style={fieldStyle}
            >
              {LOAN_GROUPS.map((g) => <option key={g} value={g}>{g}</option>)}
            </select>
          </label>
          {numField("annualRatePct", "Interest Rate (%)")}

          {numField("originalBalance", "Original Loan Balance", "1")}
          {numField("amortYears", "Amortization (years)", "1")}

          {numField("scheduledPayment", "Monthly P&I Payment")}
          {/* Escrow is not debt service and never touches the amortization —
              it is here because it leaves the account, and a cash figure taken
              from P&I alone is short by it every month. */}
          {numField("escrowPerMonth", "Monthly Escrow (taxes + insurance)")}
          {numField("anchorBalance", "Known Balance", "1")}

          <label style={{ display: "block" }}>
            <span style={labelStyle}>Known Balance As Of</span>
            <Calendar
              variant="card"
              value={draft.anchorDate}
              onChange={(iso) => set("anchorDate", iso)}
            />
          </label>
          {/* The bank resets escrow annually as taxes and premiums move, so
              the figure is only true from a date. */}
          <label style={{ display: "block" }}>
            <span style={labelStyle}>Escrow Effective</span>
            <Calendar
              variant="card"
              value={draft.escrowEffective ?? ""}
              onChange={(iso) => set("escrowEffective", iso)}
            />
          </label>
          <label style={{ display: "block" }}>
            <span style={labelStyle}>Maturity Date</span>
            <Calendar
              variant="card"
              value={draft.maturityDate}
              onChange={(iso) => set("maturityDate", iso)}
            />
          </label>
        </div>

        <label style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 14, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={draft.interestOnly}
            onChange={(e) => set("interestOnly", e.target.checked)}
            style={{ width: 16, height: 16, cursor: "pointer" }}
          />
          <span style={{ fontWeight: 700, fontSize: "var(--fs-14)" }}>
            Interest-only — pay monthly interest, no principal reduction
          </span>
        </label>

        <label style={{ display: "block", marginTop: 14 }}>
          <span style={labelStyle}>Notes</span>
          <textarea
            value={draft.notes}
            onChange={(e) => set("notes", e.target.value)}
            rows={3}
            style={{ ...fieldStyle, resize: "vertical" }}
          />
        </label>

        <div style={{ display: "flex", justifyContent: "space-between", marginTop: 18 }}>
          {onDelete ? (
            <button
              className="btn"
              onClick={() => onDelete(draft.id)}
              disabled={saving}
              style={{ color: "var(--c-b91c1c)", borderColor: "var(--tint-red-line, rgba(220,38,38,0.35))" }}
            >
              Delete
            </button>
          ) : <span />}
          <button
            className="btn primary"
            onClick={() => onSave(draft)}
            disabled={saving || !draft.partnership.trim()}
          >
            {saving ? "Saving…" : isNew ? "Add Loan" : "Save Changes"}
          </button>
        </div>
      </div>
    </div>
  );
}
