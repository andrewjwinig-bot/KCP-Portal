"use client";

import { StatusBanner } from "@/app/components/StatusBanner";
import { reviewGroupOf } from "@/lib/financials/budgets/reviewGroups";
import { useEffect, useMemo, useRef, useState } from "react";
import { StatPill, Pill, TONE_BLUE, TONE_NEUTRAL, TONE_GREEN, TONE_TEAL, TONE_RED, type PillTone } from "../../../components/Pill";
import { BudgetStatementTable, growthOnNothing } from "./BudgetStatementTable";
import { RevenueByTenantCard } from "./RevenueByTenantCard";
import { EstimatesByTenantCard } from "./EstimatesByTenantCard";
import { SectionHead } from "./SectionHead";
import { DisplayMenu, ToggleRow } from "@/app/components/DisplayMenu";
import { BudgetKpis } from "./BudgetKpis";
import LoadingState from "@/app/components/LoadingState";
import { scaleToTotal, spreadEvenly } from "@/lib/financials/budgets/lineOverrides";
import type { BudgetDraft, BudgetDraftSection, DraftSource } from "../../../../lib/financials/budgets/draft";
import { SELECT_BRAND } from "@/app/components/YearSelect";
import { InPlaceRevenueCard } from "./InPlaceRevenueCard";
import { BookTabs } from "./BookMasthead";
import { PageHeader } from "@/app/components/PageHeader";
import { HeaderSelect } from "@/app/components/HeaderSelect";
import { MetaLine } from "@/app/components/LastImported";
import { PropertyBreakdownModal } from "./PropertyBreakdownModal";
import { useUser } from "@/app/components/UserProvider";
import { PROPERTY_DEFS } from "@/lib/properties/data";
import { CondoFeesCard, canEditCondoReserve } from "./CondoFeesCard";
import { bookById, bookForProperty, budgetBooks, bookProperties, statementCodeOf, bookCodeOf } from "@/lib/financials/budgets/books";
import { LineHistoryModal } from "./LineHistoryModal";
import { VendorHistoryModal } from "./VendorHistoryModal";
import { SourceDetail } from "./SourceBadge";
import { DebtDetail } from "./DebtDetail";
import { scopeAllowsLine, canSeePayroll } from "@/lib/financials/budgets/contributors";
import type { UserId } from "@/lib/users";
import { PayrollBudget } from "./PayrollBudget";
import { NoteDialog } from "./LineNote";
import { PayrollPoolsCard } from "./PayrollPoolsCard";
import { PublishCard } from "./PublishCard";
import { DownloadMenu } from "@/app/components/DownloadMenu";
import { RecoveryCheckCard } from "./RecoveryCheckCard";
import { EstimatesByPropertyCard } from "./EstimatesByPropertyCard";

import type { LeasingCall, SavePayload, SaveResult } from "./LeasingDecision";

// Every expense line carries its own basis (entered, tax +3%, a lease, the
// recovery estimate); what is left grows by this. Not a knob on the page — a
// per-line figure is where a line gets argued, not a master percentage.
const GROWTH = 3;

const money0 = (n: number) => (n < 0 ? "-$" : "$") + Math.abs(Math.round(n)).toLocaleString("en-US");
const secLabel: React.CSSProperties = { fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" };

function sourceBadge(source: DraftSource, growthPct: number, feePct?: number): { tone: PillTone; text: string } | null {
  switch (source) {
    case "reproj-growth": return null; // the Change column already reads it
    case "snow-avg": return null; // its ⓘ and comment say it
    case "reproj-flat": return null; // the Change column already reads 0.0%
    case "leases": return { tone: TONE_GREEN, text: "Leases" };
    case "cam-estimate": return { tone: TONE_TEAL, text: "Recoveries" };
    case "ret-default": return null;
    // A keyed figure already reads as typed (bold blue) — no "Entered" pill.
    case "entered": return null;
    case "loans": return { tone: TONE_TEAL, text: "Loans" };
    case "items": return null;
    case "pool": return { tone: TONE_TEAL, text: "Payroll" };
    case "fee-rollup": return { tone: TONE_TEAL, text: "Buildings' fees" };
    case "fee": return { tone: TONE_TEAL, text: `${feePct ?? "–"}%` };
    case "vacancy": return { tone: TONE_TEAL, text: "Vacant SF" };
    case "condo": return { tone: TONE_TEAL, text: "Condo" };
    case "office-lease": return null;
    case "schedule": return null;
  }
}

type PropRow = { key: string; propertyCode: string; entityName: string };

export default function BudgetDraftPage() {
  // Budget season builds NEXT year's budget (2027 in 2026), seeded from this
  // year's forecast — actuals so far, budget for the rest. The owner's call.
  const thisYear = new Date().getFullYear();
  const [props, setProps] = useState<PropRow[]>([]);
  const [key, setKey] = useState<string>("");
  const [year, setYear] = useState(thisYear + 1);
  // A long download (the Budget Report builds every property's draft) is
  // FETCHED, so a failure says so instead of saving an error page as the PDF
  // (owner, 12/21/26: "it says downloaded but didnt work").
  const [dl, setDl] = useState<{ what: string; state: "working" | "failed"; error?: string; started: number } | null>(null);
  const fetchDownload = async (url: string, what: string) => {
    setDl({ what, state: "working", started: Date.now() });
    try {
      const res = await fetch(url);
      if (!res.ok) {
        const j = await res.json().catch(() => null) as { error?: string } | null;
        throw new Error(j?.error || (res.status === 504 ? "It took longer than the server allows — try one property at a time." : `The server answered ${res.status}.`));
      }
      const blob = await res.blob();
      const cd = res.headers.get("Content-Disposition") || "";
      const name = /filename="([^"]+)"/.exec(cd)?.[1] || `${what}.pdf`;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
      setDl(null);
    } catch (e) {
      setDl({ what, state: "failed", error: e instanceof Error ? e.message : String(e), started: Date.now() });
    }
  };
  const [draft, setDraft] = useState<BudgetDraft | null>(null);
  // The line open in the note dialog.
  const [noteLine, setNoteLine] = useState<{ section: string; label: string } | null>(null);
  // A roll-up line's split by property (the book's "All …" view).
  const [breakdown, setBreakdown] = useState<{ label: string; section: string; rows: { code: string; name: string; total: number; months?: number[] }[] } | null>(null);
  const [missingBasis, setMissingBasis] = useState(false);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetch("/api/financials/budgets/draft", { cache: "no-store" })
      .then((r) => r.json()).then((j) => {
        const list: PropRow[] = j.properties ?? [];
        setProps(list);
        // Land on the first property of the book that is open, not simply the
        // first on file — Nancy opens on a park, not a shopping centre.
        const inBook = (bookById(bookId)?.properties ?? []).map((c) => list.find((p) => p.propertyCode === statementCodeOf(c))).find(Boolean);
        const first = inBook ?? list[0];
        if (first) setKey(first.key);
      }).catch(() => {});
  }, []);

  const [hideEmpty, setHideEmpty] = useState(true);
  const [refreshTick, setRefreshTick] = useState(0);
  // The line whose history is open. Clicking a line is how you argue its
  // number from its own five years rather than from last year plus a percent.
  const [histLine, setHistLine] = useState<{ label: string; mask: string; sign: 1 | -1; section: string; locked?: boolean; forecast?: number; budget?: number; months?: number[]; poolKeys?: string[] } | null>(null);
  const [vendorOpen, setVendorOpen] = useState<{ vendor: string; item: string; accounts: string[]; months: number[] } | null>(null);
  // Which BOOK is open. A property's budget is a sheet inside its book, so the
  // book leads and the property follows — picking a property inside a book
  // never changes which book you are in.
  // Each person opens on their own book — Nancy's parks, everyone else the
  // shopping centres — and can switch.
  const { user } = useUser();
  const [bookId, setBookId] = useState<string>(user.budgetScope?.codes.has("3610") ? "jv3" : "shopping-centers");
  const book = bookById(bookId) ?? bookById("shopping-centers")!;
  // The payroll book is Drew's and Alison's alone — the route enforces it;
  // this only keeps it out of everyone else's book list.
  const payrollOk = canSeePayroll(user.id as UserId);
  const isPayroll = book.id === "lik-payroll" && payrollOk;
  // The progress + rent-schedule category the book belongs to (the leasing
  // owner splits the same way: shopping centres → Harry, parks → Nancy).
  const category = bookId === "shopping-centers" ? "Shopping Centers" : bookId === "jv3" || bookId === "ni-llc" ? "Office" : book.name;

  // Typing a month re-projects the draft, and several can be in flight at once
  // as someone Tabs along a row: only the LATEST request may land, or an older
  // answer would overwrite the newer figure on screen.
  const reqSeq = useRef(0);
  const shownFor = useRef("");
  useEffect(() => {
    if (!key) return;
    const seq = ++reqSeq.current;
    const target = `${key}|${year}`;
    // A different property or year clears the grid; a refresh of the same one
    // keeps it on screen, so typing into a cell does not blank the page.
    if (shownFor.current !== target) setDraft(null);
    setLoading(true);
    const t = setTimeout(() => {
      // Wait for any save still in flight: a reload read before it lands
      // would put the old figure back on screen over the one just typed.
      const url = key.startsWith("book:")
        ? `/api/financials/budgets/draft?book=${encodeURIComponent(key.slice(5))}&year=${year}&growth=${GROWTH}`
        : `/api/financials/budgets/draft?key=${encodeURIComponent(key)}&year=${year}&growth=${GROWTH}`;
      writeQ.current.then(() => fetch(url, { cache: "no-store" }))
        .then((r) => r.json())
        .then((j) => {
          if (seq !== reqSeq.current) return;
          shownFor.current = target;
          if (j.missingBasis) { setDraft(null); setMissingBasis(true); } else { setDraft(j); setMissingBasis(false); }
        })
        // A refresh that fails keeps the budget on screen; only a first load clears.
        .catch(() => { if (seq === reqSeq.current) { if (shownFor.current !== target) setDraft(null); setMissingBasis(false); } })
        .finally(() => { if (seq === reqSeq.current) setLoading(false); });
    }, 250);
    return () => clearTimeout(t);
  }, [key, year, refreshTick]);

  // The history's suggestion, applied: the line set to that annual TOTAL with
  // its month-by-month shape kept (each month scaled by the same factor). A
  // line budgeted through sub-lines scales every sub-line alike; a Budget
  // Inputs line is keyed there, so it takes no suggestion here.
  // EVERY WRITE GOES OUT ONE AT A TIME, IN ORDER. The stores rewrite a
  // property's whole document per save, so two saves in flight at once — a
  // Tab across three months fires three — each read the document before the
  // other wrote it, and the last to land erased the rest: typed months that
  // were there until the page was refreshed.
  const writeQ = useRef<Promise<unknown>>(Promise.resolve());
  const queued = <T,>(fn: () => Promise<T>): Promise<T> => {
    const p = writeQ.current.then(fn, fn);
    writeQ.current = p.catch(() => {});
    return p;
  };

  async function applySuggestion(section: string, label: string, amount: number) {
    const sec = draft?.sections.find((x) => x.name === section);
    const line = sec?.lines.find((l) => l.label === label);
    if (!draft || !sec || !line || line.inputKind) return;
    const post = (months: number[], account?: string) => queued(() => fetch("/api/financials/budgets/line-overrides", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ year: draft.budgetYear, propertyCode: draft.propertyCode, section, label, account, months }),
    }));
    setEditError(null);
    const subs = line.subLines?.filter((x) => x.typeable) ?? [];
    const results = subs.length
      ? await Promise.all(subs.map((x) => post(scaleToTotal(x.months, line.total ? (x.total / line.total) * amount : amount / subs.length), x.account)))
      : [await post(scaleToTotal(line.months, amount))];
    if (results.some((r) => !r.ok)) setEditError("Couldn't apply the suggestion.");
    setRefreshTick((n) => n + 1);
  }

  // Type one month (or spread an annual, or clear the line). The cell shows the
  // figure at once; the re-projected draft — subtotals, NOI, recoveries on a
  // CAM line — follows from the server.
  const [editError, setEditError] = useState<string | null>(null);
  // Save (or, with "", remove) a line's note; the draft's notes update in place.
  async function saveNote(section: string, label: string, text: string): Promise<string | null> {
    if (!draft) return "No draft loaded.";
    const r = await fetch("/api/financials/budgets/line-notes", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ year: draft.budgetYear, propertyCode: draft.propertyCode, section, label, text }),
    }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    if (!r || !r.ok) return j?.error ?? "Couldn't save the note.";
    setDraft((d) => d && ({ ...d, notes: j.notes ?? {} }));
    return null;
  }

  async function editLine(sec: BudgetDraftSection, line: BudgetDraftSection["lines"][number], month: number | "all" | "accept", value: number | null, account?: string, scopeCode?: string) {
    if (!draft) return;
    setEditError(null);
    // A line built from PARTS (buckets, itemized policies, GL accounts) typed
    // on the line itself is a WHOLE-LINE override (`#@line`), which wins
    // whatever its parts add to. It used to go to Budget Inputs for insurance
    // / maintenance — which an ITEMIZED line ignores, so a typed figure (a
    // $0 Property Insurance at 9860) reverted to the items on reload.
    if (!account && line.subLines?.length && month !== "accept") account = "@line";
    // A BUCKETED line (maintenance, insurance, cleaning): its base bucket IS
    // the line's own figure, so it saves exactly as the line did — to Budget
    // Inputs for insurance / building maintenance, else as the line's typed
    // months. Every other bucket saves as a typed sub-line and adds on.
    const baseOf = (l: BudgetDraftSection["lines"][number]) => l.subLines?.find((x) => x.bucket === "base");
    const baseBucket = account ? line.subLines?.find((x) => x.account === account && x.bucket === "base") : undefined;
    const saveAccount = baseBucket ? undefined : account;
    // TAXES, INSURANCE AND BUILDING MAINTENANCE are keyed into the Budget
    // Inputs store — the same figures Greg keys on his page — never into the
    // grid's typed months. A kind can sit on more than one line, so the save is
    // the KIND's months: every line carrying it, with this edit applied.
    // A kind on MORE THAN ONE LINE (9860 carries two Insurance lines) is
    // saved PER LINE, as that line's own typed months: saving the kind would
    // re-split it across both lines by this year's shares, so a $0 typed on
    // one came straight back as its share of the other's figure.
    const sharedKind = !!line.inputKind && draft.sections.reduce((n, x) => n + x.lines.filter((l) => l.inputKind === line.inputKind).length, 0) > 1;
    if (line.inputKind && (!account || baseBucket) && !(sharedKind && month !== "accept")) {
      const kind = line.inputKind;
      // The kind's figure is each line's BASE — a bucketed line's extras
      // (a Big Project, a Liability policy) are its own typed months.
      // LIK's allocated policies ride the Insurance line but are never the kind's.
      const allocatedOf = (l: BudgetDraftSection["lines"][number]) => (l.subLines ?? []).filter((x) => x.allocated);
      const monthsOf = (l: BudgetDraftSection["lines"][number]) => baseOf(l)?.months ?? l.months.map((v, i) => v - allocatedOf(l).reduce((a, x) => a + (x.months[i] || 0), 0));
      const totalOf = (l: BudgetDraftSection["lines"][number]) => baseOf(l)?.total ?? l.total - allocatedOf(l).reduce((a, x) => a + x.total, 0);
      const lines = draft.sections.flatMap((x) => x.lines.filter((l) => l.inputKind === kind));
      const kindMonths = new Array(12).fill(0);
      for (const l of lines) monthsOf(l).forEach((v, i) => { kindMonths[i] += v || 0; });
      let body: Record<string, unknown>;
      if (month === "accept") body = { months: kindMonths };
      else if (month === "all" && value == null) body = { clear: true };
      else if (month === "all") body = { annual: Math.round(value! + lines.filter((l) => l.label !== line.label).reduce((a, l) => a + totalOf(l), 0)) };
      else {
        kindMonths[month] += Math.round(value ?? 0) - (monthsOf(line)[month] || 0);
        body = { months: kindMonths.map((v) => Math.max(0, Math.round(v))) };
        if (!baseBucket) setDraft((d) => d && ({
          ...d,
          sections: d.sections.map((x) => x.name !== sec.name ? x : {
            ...x,
            lines: x.lines.map((l) => {
              if (l.label !== line.label) return l;
              const months = l.months.slice(); months[month] = Math.round(value ?? 0);
              return { ...l, months, total: months.reduce((a, b) => a + b, 0) };
            }),
          }),
        }));
      }
      const r = await queued(() => fetch("/api/budget-inputs", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ year: draft.budgetYear, propertyCode: draft.propertyCode, kind, ...body }),
      })).catch(() => null);
      if (!r || !r.ok) {
        const j = r ? await r.json().catch(() => ({})) : {};
        setEditError(j?.error ?? "Couldn't save that figure.");
      }
      setRefreshTick((n) => n + 1);
      return;
    }
    if (month === "accept") return;
    // "@line" = the whole line typed over (its parts left as they are).
    const wholeLine = account === "@line";
    if (typeof month === "number" && value != null && account && !wholeLine) {
      // A sub-line: set its month, and the line (their sum) moves with it.
      setDraft((d) => d && ({
        ...d,
        sections: d.sections.map((s) => s.name !== sec.name ? s : {
          ...s,
          lines: s.lines.map((l) => {
            if (l.label !== line.label || !l.subLines) return l;
            // The account is a sub-line (a GL account or a bucket) or an ITEM
            // under a bucket ("Contractual/Backflow Inspections") — set its
            // month, then roll the bucket and the line up from it, so the cell
            // shows the figure at once rather than after the draft rebuilds.
            type Sub = NonNullable<typeof l.subLines>[number];
            const setMonth = (x: Sub): Sub => {
              const months = x.months.slice(); months[month] = Math.round(value);
              const typed = (x.typed ?? new Array(12).fill(false)).slice(); typed[month] = true;
              return { ...x, months, typed, total: months.reduce((a, b) => a + b, 0) };
            };
            const subLines = l.subLines.map((x) => {
              if (x.account === account) return setMonth(x);
              if (!x.items?.some((it) => it.account === account)) return x;
              const items = x.items.map((it) => (it.account === account ? setMonth(it) : it));
              const months = x.months.map((_, i) => items.reduce((a, it) => a + it.months[i], 0));
              return { ...x, items, months, total: months.reduce((a, b) => a + b, 0) };
            });
            const months = l.months.map((_, i) => subLines.reduce((a, x) => a + x.months[i], 0));
            return { ...l, subLines, months, total: months.reduce((a, b) => a + b, 0) };
          }),
        }),
      }));
    } else if (month === "all" && value != null) {
      // An annual typed on the line (or a part of it): spread evenly, as the
      // server does, so the cell reads the figure at once.
      const even = spreadEvenly;
      setDraft((d) => d && ({
        ...d,
        sections: d.sections.map((s) => s.name !== sec.name ? s : {
          ...s,
          lines: s.lines.map((l) => {
            if (l.label !== line.label) return l;
            if (account && !wholeLine && l.subLines) {
              const subLines = l.subLines.map((x) => x.account === account ? { ...x, months: even(value), total: Math.round(value), typed: new Array(12).fill(true) } : x);
              const months = l.months.map((_, i) => subLines.reduce((a, x) => a + x.months[i], 0));
              return { ...l, subLines, months, total: months.reduce((a, b) => a + b, 0) };
            }
            return { ...l, months: even(value), total: Math.round(value), typed: new Array(12).fill(true) };
          }),
        }),
      }));
    } else if (typeof month === "number" && value != null) {
      setDraft((d) => d && ({
        ...d,
        sections: d.sections.map((s) => s.name !== sec.name ? s : {
          ...s,
          lines: s.lines.map((l) => {
            if (l.label !== line.label) return l;
            const months = l.months.slice(); months[month] = Math.round(value);
            const typed = (l.typed ?? new Array(12).fill(false)).slice(); typed[month] = true;
            return { ...l, months, typed, total: months.reduce((a, b) => a + b, 0) };
          }),
        }),
      }));
    }
    const r = await queued(() => fetch("/api/financials/budgets/line-overrides", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ year: draft.budgetYear, propertyCode: scopeCode ?? draft.propertyCode, section: sec.name, label: line.label, account: saveAccount, month, value }),
    })).catch(() => null);
    if (!r || !r.ok) {
      const j = r ? await r.json().catch(() => ({})) : {};
      setEditError(j?.error ?? "Couldn't save that figure.");
    }
    setRefreshTick((n) => n + 1);
  }

  // Save one unit's leasing assumption, then re-project the draft.
  const [saveError, setSaveError] = useState<string | null>(null);
  // Saves run ONE AT A TIME: the store rewrites a property's whole set of
  // decisions on every save, so two in flight (a live-typed rent and a term
  // picked a moment later) could each write back a copy missing the other.
  const saveChain = useRef<Promise<unknown>>(Promise.resolve());
  // A leasing call still saving when the page is refreshed or closed is lost —
  // the browser asks first rather than dropping it silently.
  const pendingSaves = useRef(0);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (pendingSaves.current > 0) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  function saveAssumption(payload: SavePayload) {
    pendingSaves.current++;
    const run = saveChain.current.then(() => saveAssumptionNow(payload)).catch(() => null).finally(() => { pendingSaves.current--; });
    saveChain.current = run;
    return run;
  }
  async function saveAssumptionNow(payload: SavePayload): Promise<SaveResult> {
    if (!draft?.leasing) return null;
    setSaveError(null);
    const r = await fetch("/api/financials/budgets/leasing-assumptions", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ year: draft.budgetYear, propertyCode: draft.leasing.propertyCode, ...payload }),
    }).catch(() => null);
    if (!r || !r.ok) {
      const j = r ? await r.json().catch(() => ({})) : {};
      setSaveError(j?.error ?? "Couldn't save that assumption.");
      return null;
    }
    const j = await r.json().catch(() => ({}));
    setRefreshTick((n) => n + 1);
    return { assumption: j?.assumption ?? null };
  }

  const label = useMemo(() => props.find((p) => p.key === key), [props, key]);
  const onBook = (id: string) => {
    setBookId(id);
    // Land on the book's first property, so switching books never leaves
    // the page showing a building that is not in the book you opened.
    const b = bookById(id);
    const first = b?.properties[0];
    const match = first ? props.find((p) => p.propertyCode === statementCodeOf(first)) : undefined;
    if (match) setKey(match.key);
  };
  const onProperty = (code: string | null) => {
    // The book's roll-up: every property in it, summed (consolidate.ts).
    if (!code) { if (book.rollsUp) setKey(`book:${book.id}`); return; }
    const match = props.find((p) => p.propertyCode === statementCodeOf(code));
    if (match) setKey(match.key);
  };
  // The meta line says which budget is open: the year's kind, then the
  // property (or the book's roll-up).
  // The condo fees card: leads the condo's own tab, sits under the grid on a building's.
  const condoCard = draft?.condoFees && !key.startsWith("book:") ? (
    <CondoFeesCard fees={draft.condoFees} propertyCode={bookCodeOf(draft.propertyCode)} canEdit={canEditCondoReserve(user.id as UserId)}
      onSaved={() => setRefreshTick((t) => t + 1)} />
  ) : null;
  const condoOwnTab = !!draft && bookCodeOf(draft.propertyCode) === "3610A";
  const openName = label?.propertyCode && !key.startsWith("book:") ? bookProperties(book).find((p) => p.code === bookCodeOf(label.propertyCode))?.name : null;
  const metaText = `${year} ${isPayroll ? "Payroll Budget" : "Operating Budget"}`
    + (openName ? ` · ${label!.propertyCode} · ${openName}` : key.startsWith("book:") ? ` · All ${book.name}` : "");

  return (
    <main style={{ maxWidth: "none", width: "100%" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
      {/* Which budget you are in: the book is the page's driving picker
          (a property's budget is a sheet INSIDE a book), the year beside it,
          and the book's properties as tabs under the header, led by the
          roll-up — the order the workbook itself uses. */}
      <PageHeader title="Budget Draft"
        info="The working budget. Pick the book, then its roll-up or a property under the header; publishing writes the book to Budgets."
        pickers={<>
          <HeaderSelect value={book.id} onChange={onBook} ariaLabel="Budget" maxWidth={460} displayLabel={book.name}>
            {budgetBooks().filter((b) => payrollOk || b.id !== "lik-payroll").map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </HeaderSelect>
          <HeaderSelect value={String(year)} onChange={(v) => setYear(Number(v))} ariaLabel="Year" muted displayLabel={String(year)}>
            {[thisYear, thisYear + 1].map((y) => <option key={y} value={y}>{y}</option>)}
          </HeaderSelect>
        </>}
        actions={isPayroll ? undefined : (() => {
          // The draft as the presentation-ready budget PDF, marked DRAFT —
          // this property, or the whole book (roll-up, then each property).
          const onBookTab = key.startsWith("book:");
          const items = [
            // THE BUDGET REPORT (budgetReport.ts): the summary — at a glance,
            // why each property moved, the tenants' estimates — then the detail.
            ...(book.properties.length ? [{ label: `Budget Report — ${book.rollsUp ? `All ${book.name}` : book.name} (PDF)`,
              description: "Summary first — changes vs the reprojection, what drove them, tenant estimates to look at — then the full budget",
              onClick: () => fetchDownload(`/api/financials/budgets/draft/report?book=${encodeURIComponent(book.id)}&year=${year}`, `${year} Budget Report — ${book.rollsUp ? `All ${book.name}` : book.name}`) }] : []),
            ...(!onBookTab && label && book.properties.length > 1 ? [{ label: "Budget Report — this property (PDF)",
              description: `${label.propertyCode}: why it moved, its tenants' estimates, then its budget`,
              onClick: () => fetchDownload(`/api/financials/budgets/draft/report?key=${encodeURIComponent(key)}&year=${year}`, `${year} Budget Report — ${label.propertyCode}`) }] : []),
            ...(!onBookTab && label ? [{ label: "This property (PDF)", description: `${label.propertyCode} ${year} draft budget, marked DRAFT`,
              href: `/api/financials/budgets/draft/pdf?key=${encodeURIComponent(key)}&year=${year}` }] : []),
            ...(book.properties.length ? [{ label: `${book.rollsUp ? `All ${book.name}` : book.name} (PDF)`,
              description: book.rollsUp ? "The roll-up, then each property — marked DRAFT" : "Marked DRAFT",
              onClick: () => fetchDownload(`/api/financials/budgets/draft/pdf?book=${encodeURIComponent(book.id)}&year=${year}`, `${year} ${book.name} Draft Budget`) }] : []),
            // The Skyline Budget Import — the budget to the cent in the shaded
            // box Skyline reads, with the checks around it (skylineImportSheet.ts).
            ...(!onBookTab && label ? [{ label: "Skyline Import (this property)",
              description: book.id === "condo" ? "A sheet per building — 3610A, 3620A, 3630A, 3640A — and a sheet tying them to the condo budget" : `${label.propertyCode} — GL by month, with checks against the budget`,
              href: `/api/financials/budgets/draft/skyline?key=${encodeURIComponent(key)}&year=${year}` }] : []),
            ...(book.properties.length && book.id !== "condo" && book.properties.length > 1 ? [{ label: `Skyline Import (all ${book.name})`,
              description: "A sheet per property",
              href: `/api/financials/budgets/draft/skyline?book=${encodeURIComponent(book.id)}&year=${year}` }] : []),
          ];
          return items.length ? <DownloadMenu label="Download draft" items={items} /> : undefined;
        })()}
        meta={<MetaLine style={{ marginTop: 0 }}>{metaText}</MetaLine>} />
      <BookTabs book={book} propertyCode={label?.propertyCode ? bookCodeOf(label.propertyCode) : null} onProperty={onProperty} />

      {/* The property's budget at a glance — revenue, operating expenses,
          NOI and cash flow, each against this year's forecast. */}
      {/* The 2010 LIK PAYROLL book is not a property budget: it is the
          per-employee payroll the other books allocate (Drew & Alison only). */}
      {isPayroll ? <PayrollBudget year={year} /> : (<>
      {draft && <BudgetKpis draft={draft} />}
      {/* Publish to Budgets — on the book's roll-up, or a one-property book's
          own tab: the draft becomes the budget of record for its year. */}
      {draft && (draft.consolidated || (!book.rollsUp && book.properties.includes(bookCodeOf(draft.propertyCode)))) && (
        <PublishCard book={book} draft={draft} />
      )}
      {/* The JV III condo: the assessments its expenses set, by building
          (condoFees.ts). On the condo's OWN tab it leads (it is what that
          budget produces); on Buildings 1 / 2 / 4 it sits under the grid,
          beside the Other-Condo Fee line it explains (owner, 12/17/26). */}
      {condoCard && condoOwnTab && condoCard}


      {dl?.state === "working" && (
        <StatusBanner compact tone="info" icon="clock" title={<>Building {dl.what}…</>}>
          Every property&apos;s draft is built first — a book takes a minute or two. It downloads when it&apos;s ready.
        </StatusBanner>
      )}
      {dl?.state === "failed" && (
        <StatusBanner compact tone="danger" title={<>{dl.what} didn&apos;t download</>}
          actions={<button type="button" className="btn sm" onClick={() => setDl(null)}>Dismiss</button>}>
          {dl.error}
        </StatusBanner>
      )}
      {loading && !draft && (
        <LoadingState status={`Building the ${year} draft…`} context="Rent schedule, leasing calls, recoveries, expenses and loans" columns={4} rows={5} />
      )}
      {missingBasis && !loading && (
        <StatusBanner tone="warning" icon="clock" title={<>No {year - 1} reprojection for {label?.propertyCode ?? key} yet</>}>
          Import its {year - 1} GL so the draft has an expense baseline to grow from.
        </StatusBanner>
      )}

      {draft && (
        <>


          {/* The budget reads like the full-year operating statement it will
              be measured against: every month in its own column, revenue
              filled month by month from the leases and the recovery estimate. */}
          {/* STEP 2 — the budget itself, every month in its own column. The
              keyed expenses (taxes and insurance — Drew; building maintenance —
              Greg) are typed right here too, into the Budget Inputs store. */}
          <SectionHead id="step-expenses" title={`Expenses & review — the ${draft.budgetYear} budget`}
            summary={draft.consolidated
              ? <>The sum of {draft.consolidated.properties.length} properties · click a line for its split by property</>
              : <>Click a month or the Budget total to type it · <b>Accept</b> keeps a keyed line as shown</>}
            actions={<DisplayMenu><ToggleRow label="Empty rows" left="Hide" right="Show" active={hideEmpty ? "left" : "right"} onLeft={() => setHideEmpty(true)} onRight={() => setHideEmpty(false)} /></DisplayMenu>} />
          {editError && <StatusBanner tone="danger" title="That change didn’t save">{editError}</StatusBanner>}
          <BudgetStatementTable
            draft={draft}
            hideEmpty={hideEmpty}
            onEdit={draft.lineEditScope && !draft.consolidated ? editLine : undefined}
            canType={(section, label) => scopeAllowsLine(draft.lineEditScope ?? null, section, label)}
            notes={draft.notes}
            onNote={draft.consolidated ? undefined : (sec, label) => setNoteLine({ section: sec.name, label })}
            badgeFor={(src, feePct) => sourceBadge(src, GROWTH, feePct)}
            onRefresh={() => setRefreshTick((t) => t + 1)}
            onOpenPayroll={payrollOk ? () => { setBookId("lik-payroll"); window.scrollTo({ top: 0, behavior: "smooth" }); } : undefined}
            onVendor={draft.consolidated ? undefined : setVendorOpen}
            onLine={draft.consolidated
              ? (sec, l) => setBreakdown({ label: l.label, section: sec.name, rows: (l.byProperty ?? []).map((b) => ({ code: b.code, name: b.name, total: b.total, months: b.months })) })
              : (sec, l) => setHistLine({ label: l.label, mask: l.mask, section: sec.name, sign: sec.role === "revenue" || sec.role === "reimbursement" ? -1 : 1, locked: !!l.inputKind || l.source === "cam-estimate" || l.source === "leases" || l.source === "office-lease" || l.source === "items" || l.source === "pool" || l.source === "fee" || l.source === "fee-rollup" || l.source === "vacancy" || l.source === "electric-occ" || l.source === "loans" || l.source === "condo" || l.source === "interest", forecast: l.basisTotal, budget: l.total, months: l.months, poolKeys: l.pool?.filter((p) => !p.payrollBudget).map((p) => p.key) })}
          />
          {condoCard && !condoOwnTab && condoCard}



        </>
      )}
      {/* REVENUES — the rent schedule import, the leasing calls and every
          suite's rent and recoveries — sit BELOW the budget, the order the
          owner's own budget workbooks use: the statement first, then the
          tenants behind its revenue lines. */}
      {/* The roll-up has no rent schedule to import or leasing calls to make —
          those are each property's own (owner: the roll-up is the glance). */}
      {!key.startsWith("book:") && <InPlaceRevenueCard
        year={year}
        category={category}
        propertyCode={label?.propertyCode ?? null}
        editorLabel={typeof document !== "undefined" ? (document.cookie.match(/kcp_user=([^;]+)/)?.[1] ?? "Unknown") : "Unknown"}
      >
        {/* The rest of the Rent step: the leasing decisions for the suites
            that expire or sit vacant, then every suite's rent — contracted vs
            assumed — which reads those decisions as soon as they are saved. */}
        {draft?.leasing && (
          <RevenueByTenantCard embedded rows={draft.tenantRevenue ?? []} year={draft.budgetYear} fromSchedule={draft.leasing.fromSchedule}
            est={draft.reimbursementEstimate} tie={draft.recoveryTie ?? []} rentLine={draft.rentLineLabel}
            leasing={{
              calls: leasingCalls(draft.leasing),
              owner: draft.leasing.owner,
              dealCapital: draft.leasing.dealCapital,
              onSave: saveAssumption,
              error: saveError,
              headerExtra: <ReviewStatus year={draft.budgetYear} propertyCode={draft.propertyCode} calls={leasingCalls(draft.leasing)} refreshTick={refreshTick} />,
            }} />
        )}
      </InPlaceRevenueCard>}

      {/* THE RECOVERY CHECK sits with the recovery detail below the grid, not
          above the budget it reviews (owner). */}
      {draft?.recoveryChecks?.length ? <RecoveryCheckCard checks={draft.recoveryChecks} year={draft.budgetYear} /> : null}

      {/* What each tenant is billed a month today vs the budget — the
          change the January estimate letters carry (and the calls they start). */}
      {draft?.consolidated && draft.tenantRevenue?.length ? (
        <EstimatesByPropertyCard rows={draft.tenantRevenue} properties={draft.consolidated.properties} year={draft.budgetYear} locks={draft.estimateLocks}
          onOpen={(code) => { const match = props.find((p) => p.propertyCode === code); if (match) { setKey(match.key); window.scrollTo({ top: 0, behavior: "smooth" }); } }} />
      ) : draft?.tenantRevenue?.length ? (
        <div>
          <EstimatesByTenantCard rows={draft.tenantRevenue} est={draft.reimbursementEstimate} year={draft.budgetYear}
            propertyName={draft.propertyName} propertyCode={draft.propertyCode}
            canOverride={draft.lineEditScope === "all" && !draft.consolidated}
            queued={queued} onSaved={() => setRefreshTick((n) => n + 1)}
            sections={draft.sections} notes={draft.notes} />
        </div>
      ) : null}

      </>)}

      {/* Always visible while you work the budget — the question "what is
          holding this up" is asked continuously in a room with four people in
          it, not once when the page loads. */}
      {breakdown && draft && (
        <PropertyBreakdownModal label={breakdown.label} section={breakdown.section} year={draft.budgetYear} rows={breakdown.rows} onClose={() => setBreakdown(null)} />
      )}
      {noteLine && draft && (
        <NoteDialog label={noteLine.label} section={noteLine.section}
          note={draft.notes?.[`${noteLine.section}::${noteLine.label}`]}
          onSave={(t) => saveNote(noteLine.section, noteLine.label, t)}
          onClose={() => setNoteLine(null)} />
      )}
      {vendorOpen && draft && (
        <VendorHistoryModal viewKey={key} vendor={vendorOpen.vendor} item={vendorOpen.item} accounts={vendorOpen.accounts}
          budgetMonths={vendorOpen.months} budgetYear={draft.budgetYear} onClose={() => setVendorOpen(null)} />
      )}
      {histLine && label && (() => {
        // The line as it stands NOW — the popup edits it, and the draft
        // re-projects after every save, so the snapshot taken on click would go stale.
        const hSec = draft?.sections.find((x) => x.name === histLine.section);
        const hLine = hSec?.lines.find((x) => x.label === histLine.label);
        // A line with parts is typed here as a whole-line override (editLine).
        const hLocked = !hLine || hLine.source === "cam-estimate" || hLine.source === "leases" || hLine.source === "office-lease" || hLine.source === "pool" || hLine.source === "fee" || hLine.source === "fee-rollup" || hLine.source === "loans" || hLine.source === "vacancy" || hLine.source === "condo" || hLine.source === "interest";
        const hCanType = !!draft?.lineEditScope && !hLocked && scopeAllowsLine(draft.lineEditScope ?? null, histLine.section, histLine.label);
        return (
        <LineHistoryModal
          viewKey={key}
          propertyCode={label.propertyCode}
          label={histLine.label}
          mask={histLine.mask}
          sign={histLine.sign}
          year={year}
          forecast={histLine.forecast ?? null}
          budget={histLine.budget ?? null}
          budgetMonths={hLine?.months ?? histLine.months ?? null}
          budgetTyped={hLine?.inputKind && hLine.source === "entered" && !hLine.lineOverride ? new Array(12).fill(true) : hLine?.typed}
          badge={hLine && !growthOnNothing(hLine.source, hLine.months) ? sourceBadge(hLine.source, GROWTH, hLine.feePct) : null}
          onEdit={hCanType && hSec && hLine ? (m, v) => editLine(hSec, hLine, m, v) : undefined}
          extra={histLine.poolKeys?.length && draft ? (
            <PayrollPoolsCard year={draft.budgetYear} bookId={bookId} bookName={book.name} propertyCode={draft.propertyCode}
              onlyKeys={histLine.poolKeys} queued={queued} onSaved={() => setRefreshTick((n) => n + 1)} />
          ) : hLine?.source === "loans" && draft?.debt?.loans.length ? (
            // Debt service: the loans' schedule, the same working the line's ⓘ opens.
            <div style={{ border: "1px solid var(--border)",  borderRadius: 10, padding: "10px 14px 14px" }}>
              <div style={{ fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" }}>How it is figured</div>
              <div style={{ fontSize: 15, fontWeight: 800, margin: "2px 0 10px" }}>{draft.budgetYear} Debt Service from the Loans</div>
              <DebtDetail debt={draft.debt} year={draft.budgetYear} />
            </div>
          ) : hLine?.inputSource ? (
            // A provided figure (real estate taxes off the public record): the
            // SAME working the line's pill opens, here where the line is read.
            <div style={{ border: "1px solid var(--border)",  borderRadius: 10, padding: "10px 14px 14px" }}>
              <div style={{ fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--muted)" }}>How it is figured</div>
              <div style={{ fontSize: 15, fontWeight: 800, margin: "2px 0 6px" }}>{hLine.inputSource.title}</div>
              <SourceDetail source={hLine.inputSource} />
            </div>
          ) : null}
          onClose={() => setHistLine(null)}
          onUseSuggestion={draft?.canEditLines && !histLine.locked ? (amount) => { applySuggestion(histLine.section, histLine.label, amount); setHistLine(null); } : undefined}
        />
        );
      })()}

      </div>

    </main>
  );
}

/** When a call was made, as it is quoted back in a meeting. */

/** The leasing owner's sign-off on this property (from the Rent Roll Review
 *  page), and the way there — the page Harry / Nancy are sent. */
function ReviewStatus({ year, propertyCode, calls, refreshTick }: { year: number; propertyCode: string; calls: LeasingCall[]; refreshTick: number }) {
  const [review, setReview] = useState<{ by: string; at: string } | null | undefined>(undefined);
  useEffect(() => {
    fetch(`/api/financials/budgets/rent-review?year=${year}`, { cache: "no-store" })
      .then((r) => r.json()).then((j) => setReview(j.reviews?.[propertyCode.toUpperCase()] ?? null)).catch(() => setReview(null));
  }, [year, propertyCode, refreshTick]);
  if (review === undefined) return null;
  const latest = calls.reduce((m, c) => ((c.assumption?.updatedAt ?? "") > m ? c.assumption!.updatedAt! : m), "");
  const group = reviewGroupOf(propertyCode) ?? "SC";
  const href = `/financials/budgets/review?group=${group}&year=${year}`;
  const changed = !!review && latest > review.at;
  return (
    <a href={href} style={{ textDecoration: "none" }}>
      {review && !changed
        ? <Pill tone={TONE_GREEN}>{review.by} · {new Date(review.at).toLocaleString("en-US", { month: "short", day: "numeric" }).toUpperCase()}</Pill>
        : <Pill tone={TONE_NEUTRAL}>{changed ? "CHANGED" : "NOT CONFIRMED"} →</Pill>}
    </a>
  );
}

/** Every suite needing a leasing call, in the shape the table's pill takes. */
function leasingCalls(leasing: NonNullable<BudgetDraft["leasing"]>): LeasingCall[] {
  return [
    ...leasing.expiring.map((e) => ({ unitRef: e.unitRef, mode: "inplace" as const, title: e.tenant, sqft: e.sqft, currentRent: e.monthlyRent, leaseTo: e.leaseTo, assumption: e.assumption })),
    ...leasing.vacant.map((v) => ({ unitRef: v.unitRef, mode: "vacant" as const, title: "Vacant", sqft: v.sqft, currentRent: 0, leaseTo: null, assumption: v.assumption })),
    // Leases in place — no call owed, but one can be backed out.
    ...(leasing.contracted ?? []).map((c) => ({ unitRef: c.unitRef, mode: "contracted" as const, title: c.tenant, sqft: c.sqft, currentRent: c.monthlyRent, leaseTo: null, assumption: c.assumption })),
  ];
}

const thS: React.CSSProperties = { fontSize: "var(--fs-11)", fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--muted)" };
const tdL: React.CSSProperties = { padding: "8px 14px", borderBottom: "1px solid var(--border)", textAlign: "left", whiteSpace: "nowrap" };
const tdR: React.CSSProperties = { padding: "8px 14px", borderBottom: "1px solid var(--border)", textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };
