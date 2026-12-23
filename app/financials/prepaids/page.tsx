"use client";
// PREPAIDS — each property's real estate tax and insurance bills, each spread
// over the months it covers; the GL's amortization tied to that schedule; and
// the Skyline import that books it. ONE table (owner, 12/2026: "simplify and
// clean up the prepaids page … its a lot to process"): a row per property,
// each kind's twelve months as dots (green = the GL booked the schedule, amber
// = it didn't, grey = still to come), one status, and the bills behind it a
// click away. Pull Bills reads the tax bills scanned into the share drive.

import React, { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronDown, ChevronRight, CircleCheck, FolderDown, Pencil, Plus, RefreshCw, Trash2, X } from "lucide-react";
import { HoverCard } from "@/app/components/HoverCard";
import { PageHeader } from "@/app/components/PageHeader";
import { HeaderSelect } from "@/app/components/HeaderSelect";
import LoadingState from "@/app/components/LoadingState";
import { StatusBanner } from "@/app/components/StatusBanner";
import { StatPill } from "@/app/components/Pill";
import { MetaLine } from "@/app/components/LastImported";
import { DownloadMenu } from "@/app/components/DownloadMenu";
import { FilePath } from "@/app/components/FilePath";
import { Calendar } from "@/app/components/Calendar";
import { th, td, thL, tdL } from "@/app/components/tableStyles";
import type { PrepaidProperty, PrepaidView, ScheduledBill, KindView, InvoiceView } from "@/lib/financials/prepaids/load";
import { connectedFolder, connectFolder, filesUnder, folderAccessSupported, resolvePath, SHARE_ID } from "@/app/components/shareFolder";
import { parcelIndex, parcelOf, SKIP_PATH } from "@/lib/financials/prepaids/billFiles";
import { amortizationOf, type PrepaidKind } from "@/lib/financials/prepaids/schedule";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const KIND_NAME: Record<PrepaidKind, string> = { ret: "Real Estate Taxes", ins: "Insurance" };
const money = (n: number) => (Math.abs(n) < 0.5 ? "—" : n < 0 ? `(${Math.round(-n).toLocaleString()})` : Math.round(n).toLocaleString());
const dollars = (n: number) => `${n < 0 ? "-" : ""}$${Math.round(Math.abs(n)).toLocaleString()}`;
const shortDate = (iso: string) => { const [y, m, d] = iso.split("-"); return `${Number(m)}/${Number(d)}/${y.slice(2)}`; };
const GREEN = "var(--c-067647)", AMBER = "var(--c-b54708)", RED = "var(--c-b42318)";
/** One status per property, in words (no tinted boxes). */
function statusOf(p: PrepaidProperty): { word: string; color: string; order: number } {
  if (!p.through) return { word: "No GL yet", color: "var(--muted)", order: 6 };
  if (p.paidOff) return { word: `Paid at the wrong amount`, color: AMBER, order: 1 };
  if (p.unpaid) return { word: `Bill not paid`, color: RED, order: 0 };
  if (Math.abs(p.trueUpTotal) >= 100) return { word: `True-up ${dollars(p.trueUpTotal)}`, color: AMBER, order: 2 };
  if (p.status === "not-scheduled") return { word: "No bill on file", color: "var(--muted)", order: 3 };
  if (Object.values(p.kinds).some((k) => k?.pending?.slice(0, p.through).some(Boolean))) return { word: "Waiting on bill", color: "var(--muted)", order: 4 };
  return { word: "On schedule", color: GREEN, order: 5 };
}

type Draft = Partial<ScheduledBill> & { kind: PrepaidKind };

export default function PrepaidsPage() {
  const now = new Date().getFullYear();
  const [year, setYear] = useState(now);
  const [data, setData] = useState<(PrepaidView & { remaining?: number }) | null>(null);
  const [staleBefore, setStaleBefore] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [edit, setEdit] = useState<{ key: string; name: string; bill: Draft } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [pull, setPull] = useState<{ tone: "info" | "success" | "warning" | "danger"; title: string; detail?: string; pick?: boolean } | null>(null);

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

  // PULL BILLS: the year's tax bills scanned into the share drive, read in the
  // browser (the PDF's own text, else OCR) and sent up for the server to place
  // by parcel and match to the GL. Files already read are skipped.
  // `pick`: choose the folder again — the one remembered is another part of
  // the share drive (picked for another import), with no Real Estate Tax in it.
  const pullBills = async (pick = false) => {
    setBusy("pull"); setPull(null); setError("");
    try {
      const root = pick ? await connectFolder(SHARE_ID) : ((await connectedFolder(SHARE_ID)) ?? (await connectFolder(SHARE_ID)));
      if (!root) { setBusy(""); return; }
      const segs = ["Data", "Shared", "Real Estate Tax", String(year)];
      const dir = await resolvePath(root, segs);
      if (!dir) {
        setPull({ tone: "warning", title: `The connected folder is "${root.name}"`, detail: `Real Estate Tax\\${year} isn't inside it. Choose KCP - Documents (or the Real Estate Tax folder) instead.`, pick: true });
        return;
      }
      const index = parcelIndex();
      const all = (await filesUnder(dir, 6)).filter((f) => /\.pdf$/i.test(f.path) && !SKIP_PATH.test(f.path) && parcelOf(f.path.split("/").pop() ?? "", index));
      const known = new Set<string>(((await fetch(`/api/financials/prepaids?bills=1&year=${year}`).then((r) => r.json()).catch(() => ({}))) as { read?: string[] }).read ?? []);
      const todo = all.filter((f) => !known.has(f.path));
      if (!todo.length) {
        setPull({ tone: "success", title: all.length ? `Every bill is already read — ${all.length} on file for ${year}` : `No tax bills found in Real Estate Tax\\${year}`, detail: all.length ? undefined : "Bills are found by the parcel number in the file name." });
        return;
      }
      const { pdfTextLayer, ocrPdfs } = await import("@/lib/ocr/pdfOcr");
      let read = 0, unread = 0;
      const unplaced: string[] = [];
      for (let i = 0; i < todo.length; i += 10) {
        const batch = todo.slice(i, i + 10);
        const files = await Promise.all(batch.map((f) => f.handle.getFile()));
        const texts = await Promise.all(files.map((f) => pdfTextLayer(f).catch(() => "")));
        const scans = texts.map((t, j) => (/\d[\d,]*\.\d{2}/.test(t) ? -1 : j)).filter((j) => j >= 0);
        if (scans.length) {
          const ocr = await ocrPdfs(scans.map((j) => files[j]), (fi) => setPull({ tone: "info", title: `Reading bills · ${Math.min(todo.length, i + scans[fi] + 1)} of ${todo.length}`, detail: "Scanned bills are read on this computer — leave the page open." }));
          scans.forEach((j, n) => { texts[j] = ocr[n] ?? ""; });
        }
        setPull({ tone: "info", title: `Reading bills · ${Math.min(todo.length, i + batch.length)} of ${todo.length}` });
        const r = await fetch("/api/financials/prepaids", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "bills", year, files: batch.map((f, j) => ({ path: f.path, text: texts[j], saved: files[j].lastModified ? new Date(files[j].lastModified).toISOString() : null })) }) });
        const j = await r.json();
        if (!r.ok) throw new Error(j.error ?? `Couldn't save the bills (${r.status})`);
        read += j.read ?? 0; unread += j.unread ?? 0; unplaced.push(...(j.unplaced ?? []));
      }
      setPull({
        tone: unread || unplaced.length ? "warning" : "success",
        title: `Read ${read} tax bill${read === 1 ? "" : "s"} for ${year}`,
        detail: [unread ? `${unread} with no amount readable — add the figure on the bill` : "", unplaced.length ? `${unplaced.length} not placed: ${unplaced.slice(0, 3).map((p) => p.split("/").pop()).join(", ")}` : ""].filter(Boolean).join(" · ") || "Each is matched to the payment in the GL.",
      });
      load();
    } catch (e) { setPull({ tone: "danger", title: "Couldn't read the bills", detail: e instanceof Error ? e.message : String(e) }); }
    finally { setBusy(""); }
  };

  const t = data?.totals;
  const tally = data ? monthsTally(data.properties) : null;
  const rows = data ? [...data.properties].sort((a, b) => statusOf(a).order - statusOf(b).order || a.key.localeCompare(b.key)) : [];
  return (
    <main style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}>
      <PageHeader
        title="Prepaids"
        info={<>
          <p style={{ margin: 0 }}>Every real estate tax and insurance bill, spread over the months it covers — school bills July–June, county, township and Philadelphia the calendar year, insurance from the November 1 renewal. A payment into Prepaid (1910 / 1920) is recorded from the GL on its own, and each month ticks off when the GL&apos;s amortization matches.</p>
          <p style={{ margin: "8px 0 0" }}><b>Pull Bills</b> reads the tax bills scanned into the share drive (Chrome or Edge): each is placed by the parcel number in its file name and matched to its payment, so a bill paid at the wrong amount, or not paid, is called out. <b>Skyline Import</b>: the <b>Amortization Schedule</b> (new bills&apos; months still to come) and the <b>True-ups</b> (posted months the GL booked off schedule), each one file for every property.</p>
          <div style={{ marginTop: 8 }}><FilePath path={"Data\\Shared\\Real Estate Tax\\{year}"} year={year} label="Bills from" /></div>
        </>}
        pickers={<HeaderSelect value={String(year)} onChange={(v) => setYear(Number(v))} displayLabel={String(year)} ariaLabel="Year">
          {[now + 1, now, now - 1].map((y) => <option key={y} value={y}>{y}</option>)}
        </HeaderSelect>}
        actions={<>
          {folderAccessSupported() && <button type="button" className="btn import" disabled={!!busy || !data} onClick={() => pullBills()}>
            <FolderDown size={16} strokeWidth={1.75} aria-hidden /> {busy === "pull" ? "Reading Bills…" : "Pull Bills"}</button>}
          <button type="button" className="btn icon-tip" data-tip="Re-read every GL" aria-label="Refresh" disabled={!!staleBefore || !data}
            onClick={() => setStaleBefore(new Date().toISOString())}><RefreshCw size={16} strokeWidth={1.75} /></button>
          <DownloadMenu label="Skyline Import" disabled={!!busy || !data} items={[
            { label: "Amortization Schedule", description: "New bills' months still to come", onClick: () => exportImport("schedule") },
            { label: "True-ups", description: "Posted months booked off schedule", onClick: () => exportImport("trueups") },
          ]} />
        </>}
        meta={data ? <MetaLine label="Read from the GL" at={data.computedAt}>{data.remaining ? ` · reading ${data.remaining} more propert${data.remaining === 1 ? "y" : "ies"}…` : ""}</MetaLine> : null}
      />
      {error && <StatusBanner tone="danger" title="Something went wrong">{error}</StatusBanner>}
      {pull && <StatusBanner tone={pull.tone} title={pull.title} compact
        actions={pull.pick ? <button type="button" className="btn sm" onClick={() => pullBills(true)}><FolderDown size={16} strokeWidth={1.75} aria-hidden /> Choose Folder</button> : undefined}>{pull.detail}</StatusBanner>}
      {!data && !error && <LoadingState status="Reading every property's prepaids…" />}
      {t && tally && (
        <div className="pills">
          <StatPill label="Months Tied" value={`${tally.tied} of ${tally.judged}`} sub={tally.off ? `${tally.off} booked off schedule` : "every posted month ties"} />
          <StatPill label="True-ups Due" value={t.trueUps ? dollars(t.trueUpTotal) : "—"} sub={t.trueUps ? `${t.trueUps} propert${t.trueUps === 1 ? "y" : "ies"}` : "booked on schedule"} />
          <StatPill label="Tax Bills" value={t.bills ?? 0} sub={!t.bills ? "Pull Bills to read them" : t.unpaid || t.paidOff ? [t.unpaid ? `${t.unpaid} not paid` : "", t.paidOff ? `${t.paidOff} wrong amount` : ""].filter(Boolean).join(" · ") : "every one paid"} />
        </div>
      )}
      {data && (
        <div className="card" style={{ padding: 0, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 760 }}>
            <thead><tr>
              <th style={thL}>Property</th><th style={thL}>Real Estate Taxes</th><th style={thL}>Insurance</th><th style={thL}>Status</th><th style={{ ...th, width: 32 }} />
            </tr></thead>
            <tbody>
              {rows.map((p) => {
                const s = statusOf(p);
                const isOpen = open === p.key;
                return (
                  <React.Fragment key={p.key}>
                    <tr className="task-row" onClick={() => setOpen(isOpen ? null : p.key)} style={{ cursor: "pointer" }}>
                      <td style={tdL}><code>{p.key}</code> <span style={{ fontWeight: 600 }}>{p.name}</span></td>
                      <td style={tdL}><Dots k={p.kinds.ret} year={year} kind="ret" /></td>
                      <td style={tdL}><Dots k={p.kinds.ins} year={year} kind="ins" /></td>
                      <td style={{ ...tdL, color: s.color, fontWeight: 600, whiteSpace: "nowrap" }}>{s.word}</td>
                      <td style={td}>{isOpen ? <ChevronDown size={16} strokeWidth={1.75} /> : <ChevronRight size={16} strokeWidth={1.75} />}</td>
                    </tr>
                    {isOpen && (
                      <tr><td colSpan={5} style={{ padding: "4px 16px 18px", maxWidth: 0, background: "var(--card)" }}>
                        <Detail p={p} year={year}
                          onAdd={() => setEdit({ key: p.key, name: p.name, bill: { kind: "ret" } })}
                          onEdit={(bill) => setEdit({ key: p.key, name: p.name, bill })}
                          onDelete={(bill) => post({ action: "delete", key: p.key, id: bill.id })} />
                      </td></tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {edit && <BillModal draft={edit} busy={busy === "save"} onClose={() => setEdit(null)}
        onSave={async (bill) => { if (await post({ action: "save", key: edit.key, bill })) setEdit(null); }} />}
    </main>
  );
}

/** A month ties when the GL booked the schedule's figure to the dollar. */
const TIE = 1;
type MonthState = "tied" | "off" | "open" | "empty" | "waiting";
const monthState = (k: KindView, i: number): MonthState => {
  const sched = k.scheduled[i] ?? 0, booked = k.booked[i] ?? 0;
  if (k.pending?.[i]) return "waiting";
  if (i >= k.through) return Math.abs(sched) < TIE ? "empty" : "open";
  if (Math.abs(sched) < TIE && Math.abs(booked) < TIE) return "empty";
  return Math.abs(booked - sched) < TIE ? "tied" : "off";
};

function monthsTally(props: PrepaidProperty[]) {
  let tied = 0, off = 0;
  for (const p of props) for (const k of Object.values(p.kinds)) {
    if (!k?.hasBills) continue;
    for (let i = 0; i < k.through; i++) {
      const st = monthState(k, i);
      if (st === "tied") tied++; else if (st === "off") off++;
    }
  }
  return { tied, off, judged: tied + off };
}

/** Twelve dots: green the GL booked the schedule, amber it booked something
 *  else, grey still to come. The months that are off are in the hover. */
function Dots({ k, year, kind }: { k?: KindView; year: number; kind: PrepaidKind }) {
  if (!k) return <span className="muted">—</span>;
  if (!k.hasBills) return <span className="muted" style={{ fontSize: "var(--fs-13)" }}>No bill on file</span>;
  const states = MONTHS.map((_, i) => monthState(k, i));
  const color: Record<MonthState, string> = { tied: GREEN, off: AMBER, open: "transparent", empty: "transparent", waiting: "var(--border)" };
  const strip = (
    <span style={{ display: "inline-flex", gap: 3, alignItems: "center" }} aria-label={`${KIND_NAME[kind]} by month`}>
      {states.map((st, i) => (
        <span key={i} style={{
          width: 10, height: 10, borderRadius: 999, background: color[st],
          border: st === "open" ? "1px solid var(--muted)" : st === "empty" ? "1px solid var(--hairline)" : "none",
        }} />
      ))}
    </span>
  );
  const off = states.map((st, i) => (st === "off" ? i : -1)).filter((i) => i >= 0);
  const waiting = states.map((st, i) => (st === "waiting" ? i : -1)).filter((i) => i >= 0);
  const waitRow = waiting.length ? [{ label: `${MONTHS[waiting[0]]}${waiting.length > 1 ? `–${MONTHS[waiting[waiting.length - 1]]}` : ""}`, value: `waiting on ${k.waitingOn?.[0] ?? "the bill"}` }] : [];
  const sched = k.scheduled.slice(0, k.through).reduce((s, n) => s + n, 0);
  const booked = k.booked.slice(0, k.through).reduce((s, n) => s + n, 0);
  return (
    <HoverCard title={`${KIND_NAME[kind]} ${year}`}
      rows={off.length
        ? [...off.slice(0, 8).map((i) => ({ label: MONTHS[i], value: `${dollars(k.booked[i])} vs ${dollars(k.scheduled[i])}`, color: AMBER })), ...waitRow]
        : waitRow.length ? waitRow : [{ label: "Every posted month", value: "ties", color: GREEN }]}
      footer={k.through ? { label: `Through ${MONTHS[k.through - 1]}`, value: `${dollars(booked)} vs ${dollars(sched)}` } : undefined}>
      {strip}
    </HoverCard>
  );
}

const INVOICE_WORD: Record<InvoiceView["status"], (i: InvoiceView) => { text: string; color?: string }> = {
  paid: (i) => ({ text: `Paid at ${i.paidAs} · ${dollars(i.paidAmount ?? 0)}`, color: GREEN }),
  "paid-off": (i) => ({ text: `Paid ${dollars(i.paidAmount ?? 0)} — bill reads ${dollars(i.discount ?? 0)} discount / ${dollars(i.face ?? 0)} face`, color: AMBER }),
  escrow: () => ({ text: "Paid by Liberty from escrow" }),
  unpaid: (i) => ({ text: `Not paid — due ${MONTHS[Number(i.due.slice(5)) - 1]} ${i.due.slice(0, 4)}`, color: RED }),
  due: (i) => ({ text: `Due ${MONTHS[Number(i.due.slice(5)) - 1]} ${i.due.slice(0, 4)}` }),
};

/** A bill's name, readable: the tax bill's own when one is matched; a bill
 *  recorded from the GL is named by what it is (its raw GL text — "Record
 *  School RE Tx Pd 7/21/25" — is only a note), and a repeated vendor reads once. */
function billTitle(b: ScheduledBill): string {
  if (b.auto && !b.updatedBy && !b.invoiceId) {
    if (b.kind === "ins") { const y = Number(b.coverFrom.slice(0, 4)); return `Insurance ${y}–${String(y + 1).slice(2)}`; }
    return b.coverFrom.endsWith("-07") ? "School taxes" : "County + township taxes";
  }
  const parts = b.description.split(/\s*[·—]\s*/).map((x) => x.trim()).filter(Boolean);
  return [...new Set(parts)].join(" · ") || KIND_NAME[b.kind];
}

/** A property opened: per kind, the SCHEDULE spelled out month by month
 *  (owner: "spell it out more clearly what the pieces are and the subtotals and
 *  the breakdown of each bills amortization that go into the monthly
 *  prepaids"). A row per bill — what it puts into each month of the year (its
 *  amount ÷ the months it covers) — then the Schedule (the bills added up: what
 *  should be expensed each month), what the GL Booked, and the Difference.
 *  The year's differences add up to the true-up. */
function Detail({ p, year, onAdd, onEdit, onDelete }: {
  p: PrepaidProperty; year: number; onAdd: () => void; onEdit: (b: Draft) => void; onDelete: (b: ScheduledBill) => void;
}) {
  const [removing, setRemoving] = useState<string | null>(null);
  const invoices = p.invoices ?? [];
  const kinds = (["ret", "ins"] as PrepaidKind[]).filter((k) => p.kinds[k] || p.bills.some((b) => b.kind === k) || p.expected.some((e) => e.kind === k) || (k === "ret" && invoices.length));
  const cell: React.CSSProperties = { ...td, padding: "8px 6px", fontSize: "var(--fs-13)" };
  const head: React.CSSProperties = { ...th, padding: "8px 6px" };
  const icon: React.CSSProperties = { padding: "0 3px", textTransform: "none" };
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  return (
    <div style={{ display: "grid", gap: 22, paddingTop: 6 }}>
      {kinds.map((kind) => {
        const k = p.kinds[kind];
        const bills = p.bills.filter((b) => b.kind === kind);
        const invs = (kind === "ret" ? invoices : []).filter((i) => i.status !== "paid" && !(i.status === "escrow" && (i.discount ?? i.face) != null));
        const expected = p.expected.filter((e) => e.kind === kind);
        const through = k?.through ?? 0;
        const perBill = bills.map((b) => {
          const m = new Array(12).fill(0);
          for (const a of amortizationOf(b)) if (Number(a.month.slice(0, 4)) === year) m[Number(a.month.slice(5)) - 1] += a.amount;
          return m as number[];
        });
        const sched = k?.scheduled ?? MONTHS.map((_, i) => sum(perBill.map((m) => m[i])));
        const booked = MONTHS.map((_, i) => (k && i < through ? k.booked[i] ?? 0 : null));
        const diff = MONTHS.map((_, i) => (booked[i] == null ? null : (booked[i] as number) - (sched[i] ?? 0)));
        const toDate = (a: (number | null)[]) => sum(a.slice(0, through).map((x) => x ?? 0));
        const fig = (n: number | null, opts: { bold?: boolean; color?: string } = {}) =>
          <td style={{ ...cell, fontWeight: opts.bold ? 700 : undefined, color: opts.color }}>{n == null ? "" : money(n)}</td>;
        return (
          <div key={kind} style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 980 }}>
              <thead><tr>
                <th style={{ ...thL, padding: "8px 6px", minWidth: 220 }}>{KIND_NAME[kind]}</th>
                {MONTHS.map((m) => <th key={m} style={head}>{m}</th>)}
                <th style={head}>{year}</th>
              </tr></thead>
              <tbody>
                {bills.map((b, n) => (
                  <tr key={b.id} className="task-row">
                    <td style={{ ...tdL, padding: "8px 6px" }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
                        <span style={{ fontWeight: 600 }}>
                          {b.note || b.description !== billTitle(b)
                            ? <HoverCard title={billTitle(b)} rows={[{ label: "In the GL", value: b.note || b.description }]}><span>{billTitle(b)}</span></HoverCard>
                            : billTitle(b)}
                        </span>
                        {b.escrow ? null : removing === b.id
                          ? <><button type="button" className="row-quiet-action" style={{ opacity: 1, color: RED }} onClick={() => { setRemoving(null); onDelete(b); }}>Remove</button>
                              <button type="button" className="row-quiet-action" style={{ opacity: 1 }} onClick={() => setRemoving(null)}>Keep</button></>
                          : <><button type="button" className="row-quiet-action icon-tip" data-tip="Edit" aria-label="Edit" style={icon} onClick={() => onEdit(b)}><Pencil size={16} strokeWidth={1.75} /></button>
                              <button type="button" className="row-quiet-action icon-tip" data-tip="Remove" aria-label="Remove" style={icon} onClick={() => setRemoving(b.id)}><Trash2 size={16} strokeWidth={1.75} /></button></>}
                      </div>
                      <div className="muted" style={{ fontSize: "var(--fs-13)" }}>{b.escrow ? `${dollars(b.amount)} paid by Liberty from escrow · received ${shortDate(b.paidOn)}` : `${dollars(b.amount)} paid ${shortDate(b.paidOn)}`} · {b.coverage} · {dollars(b.monthly)}/mo</div>
                    </td>
                    {perBill[n].map((v, i) => fig(Math.abs(v) < 0.5 ? null : v))}
                    {fig(sum(perBill[n]))}
                  </tr>
                ))}
                {!bills.length && (
                  <tr><td colSpan={14} style={{ ...tdL, color: "var(--muted)" }}>No bill on file — the GL amortizes {KIND_NAME[kind].toLowerCase()} with nothing to schedule it against.</td></tr>
                )}
                <tr>
                  <td style={{ ...tdL, padding: "8px 6px", fontWeight: 700, borderTop: "2px solid var(--border)" }}>Schedule</td>
                  {sched.map((v, i) => <td key={i} style={{ ...cell, fontWeight: 700, borderTop: "2px solid var(--border)" }}>{money(v)}</td>)}
                  <td style={{ ...cell, fontWeight: 700, borderTop: "2px solid var(--border)" }}>{money(sum(sched))}</td>
                </tr>
                {k && (
                  <tr>
                    <td style={{ ...tdL, padding: "8px 6px" }}>GL booked</td>
                    {booked.map((v, i) => fig(v))}
                    {fig(toDate(booked))}
                  </tr>
                )}
                {k && through > 0 && (
                  <tr>
                    <td style={{ ...tdL, padding: "8px 6px" }}>Difference</td>
                    {diff.map((v, i) => (
                      k.pending?.[i] && v != null
                        ? <td key={i} style={{ ...cell, color: "var(--muted)" }}>Waiting</td>
                        : <td key={i} style={{ ...cell, color: v != null && Math.abs(v) >= 1 ? AMBER : GREEN, fontWeight: 600 }}>
                            {v == null ? "" : Math.abs(v) < 1 ? <CircleCheck size={16} strokeWidth={1.75} /> : money(v)}
                          </td>
                    ))}
                    <td style={{ ...cell, fontWeight: 700, color: Math.abs(k.trueUp) >= 100 ? AMBER : GREEN }}>
                      {Math.abs(k.trueUp) < 1 ? "Ties" : money(-k.trueUp)}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {k && through > 0 && <TieOut k={k} year={year} />}
            {(invs.length > 0 || expected.length > 0) && (
              <div style={{ marginTop: 8 }}>
                {invs.map((i) => {
                  const w = INVOICE_WORD[i.status](i);
                  return (
                    <div key={i.id} className="task-row" style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 2px", borderBottom: "1px solid var(--hairline)", fontSize: "var(--fs-14)" }}>
                      <span className="muted">{i.label}{i.face != null ? ` · bill ${dollars(i.face)}` : " · amount not readable"}{i.receivedOn ? ` · received ${shortDate(i.receivedOn)}` : ""}</span>
                      <span style={{ color: w.color ?? "var(--muted)", fontWeight: w.color ? 600 : 400 }}>{w.text}</span>
                    </div>
                  );
                })}
                {expected.map((e, n) => (
                  <div key={`e-${n}`} className="task-row" style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "8px 2px", borderBottom: "1px solid var(--hairline)", fontSize: "var(--fs-14)", color: "var(--muted)" }}>
                    <span>{e.label} · not on the schedule yet</span>
                    <span>{e.escrow ? "Paid by Liberty from escrow" : `Expected ~${dollars(e.amount)} in ${MONTHS[e.dueMonth - 1]}`}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })}
      <div><button type="button" className="btn sm" onClick={onAdd}><Plus size={16} strokeWidth={1.75} /> Add Bill</button></div>
    </div>
  );
}

/** Under the grid: the year to date in one sentence, and what it means. */
function TieOut({ k, year }: { k: KindView; year: number }) {
  const sched = k.scheduled.slice(0, k.through).reduce((s, n) => s + n, 0);
  const booked = k.booked.slice(0, k.through).reduce((s, n) => s + n, 0);
  const off = Math.abs(k.trueUp) >= 100;
  const w = (k.pending ?? []).map((p, i) => (p && i < k.through ? i : -1)).filter((i) => i >= 0);
  return (
    <div style={{ padding: "8px 6px 0", fontSize: "var(--fs-14)" }}>
      {w.length > 0 && (
        <div className="muted" style={{ marginBottom: 4 }}>
          {MONTHS[w[0]]}{w.length > 1 ? `–${MONTHS[w[w.length - 1]]}` : ""} wait on {k.waitingOn?.join(", ") || "a bill"}, paid by Liberty from escrow and not in the prepaid. Pull Bills reads it from the share drive; until then those months are not judged.
        </div>
      )}
      <span className="muted">Through {MONTHS[k.through - 1]} {year}: the schedule says {dollars(sched)}, the GL booked {dollars(booked)}. </span>
      {k.pendingTrueUp
        ? <span className="muted">A true-up of {dollars(k.pendingTrueUp.amount)} was sent {shortDate(k.pendingTrueUp.at.slice(0, 10))} and is waiting on the next GL.</span>
        : off
          ? <span style={{ color: AMBER, fontWeight: 600 }}>The True-ups import books the {dollars(Math.abs(k.trueUp))} {k.trueUp > 0 ? "under-booked" : "over-booked"}.</span>
          : <span style={{ color: GREEN, fontWeight: 600 }}>It ties.</span>}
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
