"use client";
// Bank Recs — Marie's process, account by account (owner, 12/2026: "these are
// maries bank rec instructions … rework the bank rec page to match this"). It
// replaced both the portal's own reconciliation (which redid Skyline's work)
// and the Bank Acc Tracker's hand ticks: each account's Statement → Rec1 →
// Rec2 is read from the files she saves in the month's folder, the portal's
// own checks say what looks wrong, and once every account is done a button
// tells Tanya she can do Management Fees. The logic: lib/bank-rec/checklist.ts.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, FolderSync, Upload } from "lucide-react";
import { PageHeader } from "@/app/components/PageHeader";
import { HeaderSelect } from "@/app/components/HeaderSelect";
import { MetaLine, titleName } from "@/app/components/LastImported";
import { StatusBanner } from "@/app/components/StatusBanner";
import { InfoPopover } from "@/app/components/InfoPopover";
import { FilePath } from "@/app/components/FilePath";
import { RoundCheck } from "@/app/components/RoundCheck";
import { HoverCard } from "@/app/components/HoverCard";
import LoadingState from "@/app/components/LoadingState";
import { StatPill } from "@/app/components/Pill";
import { th, td, thL, tdL } from "@/app/components/tableStyles";
import { pickInto } from "@/app/components/pickFiles";
import { useUser } from "@/app/components/UserProvider";
import { useImport } from "@/app/components/import/ImportProvider";
import { child, connectFolder, connectedFolder, filesUnder, folderAccessSupported, forgetFolder, grantedFolder, resolvePath, SHARE_ID, type DirHandle } from "@/app/components/shareFolder";
import { BANK_ACCOUNTS } from "@/lib/properties/data";
import { BANK_REC_DUE_DAY } from "@/lib/bank-rec/util";
import type { ChecklistRow } from "@/lib/bank-rec/checklist";
import type { TanyaNotice } from "@/lib/bank-rec/checklistLoad";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const periodLabel = (p: string) => { const [y, m] = p.split("-").map(Number); return `${MONTHS[m - 1]} ${y}`; };
const money = (n: number | null | undefined) => n == null ? "—" : (n < 0 ? "(" : "") + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + (n < 0 ? ")" : "");
const dateLabel = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
const BANK_LABEL: Record<string, string> = { "M&T": "M&T", "JPM-Chase": "Chase", "Liberty Bank": "Liberty" };
const BANK_LOGIN: Record<string, string> = { "M&T": "https://treasurycenter.mtb.com/ui/", "JPM-Chase": "https://secure.chase.com/", "Liberty Bank": "https://secure.myvirtualbranch.com/" };
const LINK_BY_LAST4: Record<string, string> = (() => {
  const m: Record<string, string> = {};
  for (const list of Object.values(BANK_ACCOUNTS)) for (const a of list) if (a.last4 && a.link && !m[a.last4]) m[a.last4] = a.link;
  return m;
})();

function priorMonth(): string {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

type Data = { rows: ChecklistRow[]; summary: { total: number; done: number; out: number; allDone: boolean }; tanya: TanyaNotice | null; updatedAt: string | null; comments: Record<string, string> };

const GOOD = "var(--c-067647, #067647)", BAD = "var(--c-b42318, #B42318)", WARN = "var(--c-b54708, #B54708)";

/** Marie's instructions, as the page's (i). */
function Instructions({ period }: { period: string }) {
  const y = period.slice(0, 4), mm = period.slice(5);
  const step: React.CSSProperties = { margin: "2px 0 0", paddingLeft: 18, display: "grid", gap: 3 };
  return (
    <div style={{ display: "grid", gap: 10, maxWidth: 560, fontSize: "var(--fs-13)" }}>
      <div style={{ fontWeight: 800 }}>Bank recs, each month</div>
      <div>
        <b>1. Download every bank statement</b> into the month&rsquo;s folder, a folder per bank (Chase · Liberty · M&amp;T). Shortcut: highlight last month&rsquo;s, change the dates to the new month end and save in the new month&rsquo;s folder. <b>Start with the accounts that take tenant deposits</b> (listed first below) — it leaves time to chase a missing deposit.
        <div style={{ marginTop: 6 }}><FilePath label="Save to" path={`Data\\Accounting\\!${y} Year End\\Bank Account Reconciliations\\${mm} ${MONTHS[Number(mm) - 1]} ${y}`} /></div>
      </div>
      <div><b>2. Skyline: General Ledger › Check Book › Stmt Processing › Bank Stmt Entry</b>
        <ol style={step}><li>Select the bank account — OK. Enter the statement date (the new month end).</li><li>Confirm last month&rsquo;s ending balance is the new statement&rsquo;s beginning balance.</li><li>Enter the new statement balance, Tab, Save.</li><li>Highlight the transactions to clear and press the space bar (N turns to Y). Research anything missing.</li><li>OK, then Cancel.</li></ol></div>
      <div><b>3. Rec1 — Stmt Processing › Bank Statement Reconciliation</b>
        <ol style={step}><li>Select the account, Save; reconcile date = the new month end; Preview.</li><li>Out of balance: research (Calc Difference). Print correctly? NO.</li><li>In balance: Export to the month&rsquo;s bank folder, renaming the statement&rsquo;s file from STMT to <b>REC1</b>. Print correctly? YES. Reconcile transactions? YES.</li></ol></div>
      <div><b>4. Rec2</b> — only once Rec1 is in balance. Same screen; Preview (totals only). Save it as <b>REC2</b>. Print correctly? YES. Reconcile transactions? YES. An account with no activity is saved once, as <b>Rec1&amp;2</b>.</div>
      <div><b>5.</b> <b>Pull from Share Drive</b> — the first time, choose your KCP - Documents folder and, when Chrome asks, <b>Allow on every visit</b>; after that the page reads the month&rsquo;s folder on its own each time it opens. Every account should read Done. Then <b>tell Tanya</b> she can do Management Fees.</div>
    </div>
  );
}

function StepCell({ state, children, tip }: { state: "done" | "missing" | "wrong"; children: React.ReactNode; tip?: React.ReactNode }) {
  const color = state === "done" ? GOOD : state === "wrong" ? BAD : undefined;
  const body = <span className={state === "missing" ? "muted" : undefined} style={{ color, fontWeight: state === "missing" ? 400 : 600, whiteSpace: "nowrap" }}>{children}</span>;
  return tip ? <HoverCard title="File" rows={[]} body={<div style={{ fontSize: "var(--fs-13)", maxWidth: 360, wordBreak: "break-word" }}>{tip}</div>}>{body}</HoverCard> : body;
}

const STATUS_COLOR: Record<ChecklistRow["status"], string | undefined> = { Done: GOOD, Out: BAD, Rec2: WARN, Rec1: undefined, Statement: undefined, "Not on Skyline": undefined };
const STATUS_WORD: Record<ChecklistRow["status"], string> = { Done: "Done", Out: "Out of balance", Rec2: "Needs Rec2", Rec1: "Needs Rec1", Statement: "Needs statement", "Not on Skyline": "Not on Skyline" };

export default function BankRecsPage() {
  const { user } = useUser();
  const { startImport } = useImport();
  const [period, setPeriod] = useState(() => {
    if (typeof window !== "undefined") { const p = new URLSearchParams(window.location.search).get("period"); if (p && /^\d{4}-\d{2}$/.test(p)) return p; }
    return priorMonth();
  });
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: "success" | "warning" | "danger"; title: string; meta?: string } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [onlyOpen, setOnlyOpen] = useState(false);
  const [confirmTanya, setConfirmTanya] = useState(false);
  const [sending, setSending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [canPull, setCanPull] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const comments = useRef<Record<string, string>>({});
  useEffect(() => setCanPull(folderAccessSupported()), []);

  const load = useCallback(async (p = period) => {
    setError(null);
    const r = await fetch(`/api/bank-rec/checklist?period=${p}`, { cache: "no-store" }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    if (!j?.ok) { setError(j?.error ?? "Could not load the bank recs."); return; }
    comments.current = j.comments ?? {};
    setData(j);
  }, [period]);
  useEffect(() => { setData(null); setConfirmTanya(false); load(period); }, [period, load]);

  async function importFiles(list: File[]) {
    const files = list.filter((f) => /\.pdf$/i.test(f.name) && !f.name.startsWith("~$") && !f.name.startsWith("."));
    if (!files.length) { setNote({ tone: "warning", title: "No PDFs in what was chosen", meta: "Bank statements and the Rec1 / Rec2 reports are PDFs." }); return; }
    setNote(null);
    await startImport({
      kind: "bank-rec",
      title: (n) => `Reading ${n} bank rec file${n === 1 ? "" : "s"} for ${periodLabel(period)}`,
      subtitle: "Bank statements · Rec1 · Rec2 — matched by the account number inside each",
      files, by: user?.label, concurrency: 3,
      upload: async (file, { signal }) => {
        const fd = new FormData(); fd.append("period", period); fd.append("file", file);
        const r = await fetch("/api/bank-rec/month/files", { method: "POST", body: fd, signal });
        const j = await r.json().catch(() => ({}));
        const res = j?.result;
        if (!r.ok || !res) return { status: "failed", error: j?.error ?? "Could not read" };
        return { status: res.ok ? "done" : "failed", error: res.ok ? undefined : res.note, entity: res.account ? `${res.account} · ${res.last4}` : res.last4 ?? file.name, detail: res.note };
      },
      report: (rows) => ({ stats: [
        { value: String(rows.filter((r) => r.status === "done").length), label: "files read" },
        { value: String(rows.filter((r) => r.status === "failed").length), label: "need a look" },
      ] }),
    });
    await load();
  }

  // The month's folder straight from the synced share drive (Chrome / Edge):
  // "!<year> Year End\Bank Account Reconciliations\<NN Month YYYY>\<Bank>".
  // SILENT (owner, 12/17/26: "can i just link it to the folder where marie
  // saves all the statements and it can find them there?"): once the share
  // drive is connected and the browser lets the page read it without asking,
  // opening a month reads that month's folder on its own — only files the
  // page hasn't read yet, and saying nothing when there are none.
  async function pull(opts: { root?: DirHandle; silent?: boolean } = {}) {
    const y = period.slice(0, 4), mm = period.slice(5);
    const where = `!${y} Year End\\Bank Account Reconciliations`;
    const quiet = (n: typeof note) => { if (!opts.silent) setNote(n); };
    try {
      const root = opts.root ?? (await connectedFolder(SHARE_ID)) ?? (await connectFolder(SHARE_ID));
      if (!root) return;
      let month: DirHandle | null = null;
      if (/^\d{2}\s/.test(root.name) && /\d{4}\s*$/.test(root.name)) {
        if (root.name.startsWith(`${mm} `) && root.name.trim().endsWith(y)) month = root;
        else { if (opts.silent) return; await forgetFolder(SHARE_ID); setNote({ tone: "warning", title: `You connected "${root.name}", not ${periodLabel(period)}`, meta: "Click again and choose the Bank Account Reconciliations folder (or KCP - Documents)." }); return; }
      } else {
        const recsDir = await resolvePath(root, ["Data", "Accounting", `!${y} Year End`, "Bank Account Reconciliations"]);
        if (!recsDir) { if (opts.silent) return; await forgetFolder(SHARE_ID); setNote({ tone: "danger", title: `Couldn't find ${where} in "${root.name}"`, meta: "Click again and choose your KCP - Documents folder (or the Bank Account Reconciliations folder)." }); return; }
        month = await child(recsDir, (n) => n.startsWith(`${mm} `));
        if (!month) { quiet({ tone: "warning", title: `No ${mm} folder in ${where} yet`, meta: `The ${periodLabel(period)} statements haven't been saved.` }); return; }
      }
      const known = new Set((data?.rows ?? []).flatMap((r) => [r.statement.file, r.rec1.file, r.rec2.file]).filter(Boolean) as string[]);
      const found = (await filesUnder(month, 2)).filter((f) => /\.pdf$/i.test(f.handle.name) && !(opts.silent && known.has(f.handle.name)));
      if (!found.length) { quiet({ tone: "warning", title: `No PDFs in "${month.name}"`, meta: "Looked in each bank's folder." }); return; }
      await importFiles(await Promise.all(found.map((f) => f.handle.getFile())));
    } catch (e) {
      quiet({ tone: "danger", title: "Couldn't read the share drive", meta: (e as Error).message });
    }
  }

  const autoTried = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!data || !canPull || autoTried.current.has(period)) return;
    autoTried.current.add(period);
    grantedFolder(SHARE_ID).then((root) => { if (root) pull({ root, silent: true }); }).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, canPull, period]);

  async function post(body: Record<string, unknown>): Promise<boolean> {
    const r = await fetch("/api/bank-rec/checklist", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ period, ...body }) }).catch(() => null);
    const j = r ? await r.json().catch(() => null) : null;
    if (!j?.ok) { setNote({ tone: "danger", title: j?.error ?? "That didn't save." }); return false; }
    comments.current = j.comments ?? {};
    setData(j);
    return true;
  }

  async function sendTanya() {
    setSending(true);
    const ok = await post({ action: "tanya", again: !!data?.tanya });
    setSending(false);
    if (ok) { setConfirmTanya(false); setNote({ tone: "success", title: "Tanya was emailed", meta: "She can do Management Fees." }); }
  }

  const commentTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function saveComment(last4: string, text: string) {
    comments.current = { ...comments.current, [last4]: text };
    if (commentTimer.current) clearTimeout(commentTimer.current);
    commentTimer.current = setTimeout(() => {
      fetch("/api/bank-rec/comments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ patch: { [`${last4}|${period}`]: text.trim() ? text : null } }) }).catch(() => {});
    }, 600);
  }

  const months = useMemo(() => {
    const list: string[] = []; const d = new Date(); d.setDate(1);
    for (let i = 0; i < 18; i++) { list.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`); d.setMonth(d.getMonth() - 1); }
    if (!list.includes(period)) list.push(period);
    return list.sort().reverse();
  }, [period]);

  const s = data?.summary;
  const due = useMemo(() => { const [y, m] = period.split("-").map(Number); return new Date(y, m, BANK_REC_DUE_DAY); }, [period]);
  const overdue = !!s && !s.allDone && Date.now() > due.getTime() + 86400000;
  const rows = (data?.rows ?? []).filter((r) => !onlyOpen || (!r.done && !r.na));
  const bands: { title: string; rows: ChecklistRow[] }[] = [
    { title: "Tenant Deposits — do these first", rows: rows.filter((r) => r.tenantDeposits && !r.na) },
    { title: "Other Accounts", rows: rows.filter((r) => !r.tenantDeposits && !r.na) },
    { title: "Not on Skyline", rows: rows.filter((r) => r.na) },
  ].filter((b) => b.rows.length);
  const withChecks = (data?.rows ?? []).filter((r) => r.checks.length && !r.na).length;

  return (
    <main style={{ display: "grid", gap: 14 }}>
      <PageHeader
        title="Bank Recs"
        info={<>Marie&rsquo;s bank recs, account by account: the statement, Rec1 in balance and Rec2, read from the files she saves in the month&rsquo;s folder. When every account is done, tell Tanya she can do Management Fees.</>}
        pickers={<HeaderSelect value={period} onChange={setPeriod} ariaLabel="Month" displayLabel={periodLabel(period)}>{months.map((p) => <option key={p} value={p}>{periodLabel(p)}</option>)}</HeaderSelect>}
        dragging={dragging}
        dropHandlers={{
          onDragOver: (e: React.DragEvent) => { e.preventDefault(); setDragging(true); },
          onDragLeave: () => setDragging(false),
          onDrop: (e: React.DragEvent) => { e.preventDefault(); setDragging(false); importFiles([...e.dataTransfer.files]); },
        }}
        actions={<>
          <button className="btn import" onClick={() => pickInto(fileInput.current, "bank-recs")}><Upload size={16} strokeWidth={1.75} aria-hidden /> Import Bank Rec Files</button>
          {canPull && <button className="btn" onClick={() => pull()}><FolderSync size={16} strokeWidth={1.75} aria-hidden /> Pull from Share Drive</button>}
          <InfoPopover label="Marie's steps"><Instructions period={period} /></InfoPopover>
          <input ref={fileInput} type="file" data-import="Bank Rec Files" hidden multiple accept=".pdf" onChange={(e) => { importFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
        </>}
        meta={data ? <MetaLine>
          <span>{s!.done} of {s!.total} done</span>
          <span>Due {due.toLocaleDateString("en-US", { month: "short", day: "numeric" })}</span>
          {data.updatedAt && <span>Files read {dateLabel(data.updatedAt)}</span>}
        </MetaLine> : undefined}
      >
        {note && <StatusBanner compact tone={note.tone} title={note.title}>{note.meta}</StatusBanner>}
        {error && <StatusBanner compact tone="danger" title={error} />}
      </PageHeader>

      {!data && !error && <LoadingState status="Loading bank recs…" context={periodLabel(period)} columns={5} rows={8} />}

      {data && s && (
        s.allDone ? (
          <StatusBanner tone="success" title={`${periodLabel(period)} bank recs are done`}
            actions={confirmTanya ? <>
              <button className="btn" onClick={() => setConfirmTanya(false)} disabled={sending}>Cancel</button>
              <button className="btn primary" onClick={sendTanya} disabled={sending}>{sending ? "Sending…" : "Send"}</button>
            </> : <button className={data.tanya ? "btn" : "btn primary"} onClick={() => setConfirmTanya(true)}>{data.tanya ? "Tell Tanya Again" : "Tell Tanya — Management Fees"}</button>}>
            {confirmTanya
              ? <>Email Tanya ({"trovkin@"}) that every {periodLabel(period)} bank rec is done and she can do Management Fees · Marie copied.</>
              : data.tanya ? <>Tanya told {dateLabel(data.tanya.sentAt)}{data.tanya.by ? ` by ${titleName(data.tanya.by)}` : ""} · {s.total} accounts</> : <>All {s.total} accounts reconciled with Rec1 and Rec2 saved · Tanya can do Management Fees once told.</>}
          </StatusBanner>
        ) : s.out > 0 ? (
          <StatusBanner tone="danger" title={`${s.out} account${s.out === 1 ? " is" : "s are"} out of balance`}>Research in Skyline before running Rec2 · {s.done} of {s.total} done</StatusBanner>
        ) : (
          <StatusBanner tone="warning" icon={overdue ? undefined : "clock"} title={`${s.total - s.done} of ${s.total} accounts to finish${overdue ? " — past due" : ""}`}>
            Due {due.toLocaleDateString("en-US", { month: "short", day: "numeric" })} · {s.done} done
          </StatusBanner>
        )
      )}

      {data && s && (
        <div className="pills" style={{ justifyContent: "flex-start", marginTop: 0 }}>
          <StatPill label="Done" value={`${s.done} of ${s.total}`} total />
          <StatPill label="Statements" value={data.rows.filter((r) => !r.na && r.statement.state === "done").length} />
          <StatPill label="Rec1 In Balance" value={data.rows.filter((r) => !r.na && r.rec1.state === "done").length} />
          <StatPill label="Out of Balance" value={s.out} accent={s.out ? BAD : undefined} />
          <StatPill label="To Check" value={withChecks} accent={withChecks ? WARN : undefined} sub="beginning, balance or old items" />
        </div>
      )}

      {data && (
        <div className="card" style={{ padding: 0 }}>
          <div style={{ padding: "14px 18px 8px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
            <div style={{ fontSize: 17, fontWeight: 800 }}>Accounts</div>
            <label style={{ display: "inline-flex", gap: 6, alignItems: "center", fontSize: "var(--fs-13)", cursor: "pointer" }}>
              <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> Only accounts not done
            </label>
          </div>
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 820 }}>
              <thead><tr>
                <th style={{ ...thL, width: 44 }} />
                <th style={thL}>Account</th>
                <th style={th}>Statement</th>
                <th style={thL}>Rec1</th>
                <th style={thL}>Rec2</th>
                <th style={thL}>Status</th>
              </tr></thead>
              <tbody>
                {bands.map((b) => (
                  <Fragment key={b.title}>
                    <tr style={{ background: "var(--tint-brand-bg, rgba(11,74,125,0.07))" }}>
                      <td colSpan={6} style={{ ...tdL, fontWeight: 800 }}>{b.title} <span className="muted" style={{ fontWeight: 500, fontSize: "var(--fs-12)" }}>· {b.rows.filter((r) => r.done).length} of {b.rows.length} done</span></td>
                    </tr>
                    {b.rows.map((r) => {
                      const isOpen = open === r.last4;
                      return (
                        <Fragment key={r.last4}>
                          <tr className="task-row" onClick={() => setOpen(isOpen ? null : r.last4)} style={{ cursor: "pointer", borderTop: "1px solid var(--hairline)" }}>
                            <td style={{ ...tdL, paddingRight: 0 }} onClick={(e) => e.stopPropagation()}>
                              {!r.na && (r.done && !r.manual
                                ? <HoverCard title="Done from the files" rows={[]} body={<div style={{ fontSize: "var(--fs-13)" }}>Rec1 in balance and Rec2 saved.</div>}><span><RoundCheck done onToggle={() => {}} label="Done" /></span></HoverCard>
                                : <RoundCheck done={r.done} onToggle={() => post({ action: "tick", last4: r.last4, done: !r.done })} label={`Mark ${r.name} done`} />)}
                            </td>
                            <td style={{ ...tdL, whiteSpace: "normal" }}>
                              <span className="muted" aria-hidden style={{ marginRight: 4 }}>{isOpen ? <ChevronDown size={16} strokeWidth={1.75} style={{ verticalAlign: "-3px" }} /> : <ChevronRight size={16} strokeWidth={1.75} style={{ verticalAlign: "-3px" }} />}</span>
                              <span style={{ fontWeight: 600 }}>{r.name}</span>
                              <div className="muted" style={{ fontSize: "var(--fs-12)", marginLeft: 20 }}>{BANK_LABEL[r.bank] ?? r.bank} <code>{r.last4}</code>
                                {comments.current[r.last4] ? <> · {comments.current[r.last4]}</> : null}</div>
                              {r.checks.length > 0 && <div style={{ fontSize: "var(--fs-12)", color: r.status === "Out" ? BAD : WARN, marginLeft: 20 }}>{r.checks[0]}{r.checks.length > 1 ? ` · +${r.checks.length - 1} more` : ""}</div>}
                            </td>
                            <td style={td}>{r.na ? <span className="muted">—</span>
                              : <StepCell state={r.statement.state} tip={r.statement.file}>{r.statement.state === "missing" ? "Not saved" : r.statement.ending == null ? "Unreadable" : money(r.statement.ending)}</StepCell>}</td>
                            <td style={tdL}>{r.na ? <span className="muted">—</span>
                              : <StepCell state={r.rec1.state} tip={r.rec1.file}>{r.rec1.state === "missing" ? "Not saved" : r.rec1.state === "wrong" ? `Out ${money(Math.abs(r.rec1.difference ?? 0))}` : r.rec1.combined ? "Rec1&2 · In Balance" : "In Balance"}</StepCell>}</td>
                            <td style={tdL}>{r.na ? <span className="muted">—</span>
                              : <StepCell state={r.rec2.state} tip={r.rec2.file}>{r.rec2.state === "missing" ? "Not saved" : r.rec2.combined ? "Rec1&2" : "Saved"}</StepCell>}</td>
                            <td style={{ ...tdL, fontWeight: 600, color: STATUS_COLOR[r.status] }}>{STATUS_WORD[r.status]}{r.manual ? <span className="muted" style={{ fontWeight: 400 }}> · ticked</span> : null}</td>
                          </tr>
                          {isOpen && (
                            <tr><td colSpan={6} style={{ padding: "6px 18px 16px 62px", background: "var(--tint-brand-faint, rgba(11,74,125,0.025))", maxWidth: 0 }}>
                              <div style={{ display: "grid", gap: 10, fontSize: "var(--fs-13)" }}>
                                {r.checks.length > 0 && <div><div style={{ fontWeight: 700, marginBottom: 2 }}>To check</div>{r.checks.map((c) => <div key={c} style={{ color: r.status === "Out" && c.includes("out of balance") ? BAD : WARN }}>{c}</div>)}</div>}
                                {r.statement.beginning != null && <div className="muted">Statement {money(r.statement.beginning)} → {money(r.statement.ending)}</div>}
                                {r.open.length > 0 && <div>
                                  <div style={{ fontWeight: 700, marginBottom: 4 }}>Still unreconciled ({r.open.length})</div>
                                  <table style={{ borderCollapse: "collapse" }}><tbody>{r.open.slice(0, 25).map((o, i) => (
                                    <tr key={i}><td style={{ padding: "2px 14px 2px 0" }}>{o.dateISO}</td><td style={{ padding: "2px 14px 2px 0" }}><code>{o.ref}</code></td><td style={{ padding: "2px 14px 2px 0" }}>{o.description}</td>
                                      <td style={{ padding: "2px 14px 2px 0", textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{money(o.amount)}</td>
                                      <td style={{ padding: "2px 0", color: o.days >= 60 ? WARN : undefined }} className={o.days >= 60 ? undefined : "muted"}>{o.days} days</td></tr>
                                  ))}</tbody></table>
                                </div>}
                                <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                                  <a className="text-link" href={LINK_BY_LAST4[r.last4] ?? BANK_LOGIN[r.bank]} target="_blank" rel="noreferrer">Open {BANK_LABEL[r.bank] ?? r.bank} <ChevronRight size={16} strokeWidth={1.75} aria-hidden /></a>
                                </div>
                                <label style={{ display: "grid", gap: 4, maxWidth: 520 }}>
                                  <span className="muted" style={{ fontSize: "var(--fs-12)" }}>Note</span>
                                  <input defaultValue={comments.current[r.last4] ?? ""} onChange={(e) => saveComment(r.last4, e.target.value)} placeholder="e.g. waiting on Liberty's statement" />
                                </label>
                              </div>
                            </td></tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </main>
  );
}
