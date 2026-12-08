"use client";

// Check Requests (owner, 12/2026: "can we add check requests as a feature? …
// improve it to fit the style of our other deliverables"). The "Request for
// Check" workbook as a form: the entity, the vendor — typed, or found by name
// in Skyline's vendor list (owner: "type a vendor name and the list can
// populate to autofill") — the coding lines, the purpose; saved, it is a PDF in
// the invoice look (lib/checkRequests/pdf.ts).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CircleCheck, Download, FolderOpen, FileText, Paperclip, Plus, Search, Send, Trash2, TriangleAlert, Upload, X } from "lucide-react";
import { upload as blobUpload } from "@vercel/blob/client";
import { PageHeader } from "@/app/components/PageHeader";
import { DisplayMenu, MenuSection } from "@/app/components/DisplayMenu";
import { SortTh, type Sort } from "@/app/components/SortTh";
import { useImport } from "@/app/components/import/ImportProvider";
import { MetaLine } from "@/app/components/LastImported";
import { StatusBanner } from "@/app/components/StatusBanner";
import LoadingState from "@/app/components/LoadingState";
import { Calendar } from "@/app/components/Calendar";
import { propertyLabel } from "@/app/components/HeaderSelect";
import { th, td, thL, tdL } from "@/app/components/tableStyles";
import { pickInto } from "@/app/components/pickFiles";
import { PROPERTY_DEFS } from "@/lib/properties/data";
import { useUser } from "@/app/components/UserProvider";
import { READ_ONLY_USERS } from "@/lib/users";
import { duplicatePlan, possibleDuplicates } from "@/lib/checkRequests/duplicates";
import { vendorDisplayName } from "@/lib/checkRequests/vendorName";
import { submitterFullName, submitterInitials } from "@/lib/checkRequests/initials";
import { nextRequestNumber, requestTotal, glAccount, searchAccounts, splitAccount, statusOf, type AccountOption, type CheckRequest, type CheckRequestAttachment, type CheckRequestLine, type Vendor, ATTACHMENT_TYPES, CASH_ACCOUNTS, cashAccountOf, freeVariant, type CashAccount } from "@/lib/checkRequests/types";

const ICON = { size: 16, strokeWidth: 1.75 } as const;
const usd = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });
const cell = (n: number) => n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/New_York" });

/** Entities a check can be drawn on: every property, plus 2000 LIK Clearing,
 *  grouped as the portal's other property pickers are. */
const ENTITIES: { code: string; name: string; group: string }[] = [
  { code: "2000", name: "LIK Clearing", group: "LIK & Other" },
  ...PROPERTY_DEFS.map((p) => ({
    code: p.id, name: p.name,
    group: p.type === "Office" ? "Office" : p.type === "Retail" ? "Retail" : p.type === "Residential" ? "Residential" : "LIK & Other",
  })),
].sort((a, b) => a.code.localeCompare(b.code));
const ENTITY_GROUPS = ["Office", "Retail", "Residential", "LIK & Other"];

/** A property dropdown in the portal's format: grouped, "7010 · Parkwood". */
type SortKey = "date" | "vendor" | "description" | "total" | "by";

function EntitySelect({ value, onChange, brand, ariaLabel, allLabel }: { value: string; onChange: (v: string) => void; brand?: boolean; ariaLabel: string; allLabel?: string }) {
  return (
    <select className={brand ? "select-brand" : undefined} value={value} aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value)} style={{ width: "100%" }}>
      {allLabel ? <option value="">{allLabel}</option> : !value && <option value="">Pick the property…</option>}
      {value && !ENTITIES.some((e) => e.code === value) && <option value={value}>{value}</option>}
      {ENTITY_GROUPS.map((g) => (
        <optgroup key={g} label={g}>
          {ENTITIES.filter((e) => e.group === g).map((e) => <option key={e.code} value={e.code}>{propertyLabel(e.code, e.name)}</option>)}
        </optgroup>
      ))}
    </select>
  );
}
const entityName = (code: string) => ENTITIES.find((e) => e.code === code.trim().toUpperCase())?.name ?? "";

type VendorMeta = { count: number; skyline: { count: number; importedAt: string; importedBy: string | null; fileName: string } | null };

export default function CheckRequestsPage() {
  // A read-only login (Randy) SUBMITS check requests and nothing more — the
  // imports and the duplicate clean-up are hidden (the server refuses them).
  const { user } = useUser();
  const submitOnly = READ_ONLY_USERS.has(user.id);
  const [list, setList] = useState<CheckRequest[] | null>(null);
  const [error, setError] = useState("");
  const [meta, setMeta] = useState<VendorMeta | null>(null);
  const [editing, setEditing] = useState<CheckRequest | "new" | null>(null);
  const [search, setSearch] = useState("");
  const [fStatus, setFStatus] = useState<"" | "pending" | "sent">("");
  const [fEntity, setFEntity] = useState("");
  const [fBy, setFBy] = useState("");
  const [fFrom, setFFrom] = useState("");
  const [fTo, setFTo] = useState("");
  const [fMin, setFMin] = useState("");
  const [fMax, setFMax] = useState("");
  const opened = useRef(false);
  // ?id= opens that request; ?status= filters.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const st = q.get("status");
    if (st === "pending" || st === "sent") setFStatus(st);
  }, []);
  const [importMsg, setImportMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);
  const pastInput = useRef<HTMLInputElement>(null);
  const pastFiles = useRef<HTMLInputElement>(null);
  const [pastProgress, setPastProgress] = useState<{ done: number; total: number } | null>(null);
  const { startImport } = useImport();
  // Every number ever issued — deleted and sent ones too — so a new request's
  // preview never repeats one AvidXchange already has.
  const [usedNumbers, setUsedNumbers] = useState<string[]>([]);

  const reload = useCallback(() => {
    fetch("/api/check-requests", { cache: "no-store" }).then(async (r) => {
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? "Couldn't load check requests");
      setList(b.requests);
      setUsedNumbers(b.usedNumbers ?? []);
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)));
    fetch("/api/check-requests/vendors", { cache: "no-store" }).then((r) => r.json()).then(setMeta).catch(() => {});
  }, []);
  useEffect(reload, [reload]);
  useEffect(() => {
    if (opened.current || !list) return;
    opened.current = true;
    const id = new URLSearchParams(window.location.search).get("id");
    const r = id ? list.find((x) => x.id === id) : null;
    if (r) setEditing(r);
  }, [list]);

  // Marie's past requests: pick the whole Check Requests folder; its
  // workbooks go up 25 at a time and every Request for Check sheet becomes a
  // read-only past request (/api/check-requests/import).
  async function importPast(picked: File[]) {
    const files = picked.filter((f) => /\.xlsx?$/i.test(f.name) && !f.name.startsWith("~$"));
    if (!files.length) { setImportMsg({ tone: "danger", text: "No Excel workbooks in that folder." }); return; }
    setImportMsg(null); setPastProgress({ done: 0, total: files.length });
    const pathOf = (f: File) => (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    try {
      await startImport({
        kind: "past-check-requests",
        title: (n) => `Importing ${n.toLocaleString("en-US")} past check request workbook${n === 1 ? "" : "s"}`,
        subtitle: "Every Request for Check sheet becomes a read-only past request — duplicates are skipped",
        files,
        uploadAll: async (all, { signal }) => {
          let imported = 0, updated = 0, duplicates = 0, removed = 0;
          const results: { status: "done" | "failed"; error?: string; detail?: string }[] = [];
          for (let i = 0; i < all.length; i += 25) {
            const batch = all.slice(i, i + 25);
            const fd = new FormData();
            batch.forEach((f) => fd.append("files", f));
            fd.append("meta", JSON.stringify(batch.map((f) => ({ path: pathOf(f), lastModified: f.lastModified }))));
            const r = await fetch("/api/check-requests/import", { method: "POST", body: fd, signal });
            const b = await r.json().catch(() => ({}));
            if (!r.ok) throw new Error(b.error ?? "Import failed");
            imported += b.imported; updated += b.updated; duplicates += b.duplicates ?? 0; removed += b.removed ?? 0;
            const bad = new Map<string, string>((b.skipped ?? []).map((x: { file: string; reason: string }) => [x.file, x.reason]));
            batch.forEach((f) => {
              const why = bad.get(pathOf(f));
              results.push(why && why !== "no Request for Check in it" ? { status: "failed", error: why } : { status: "done", detail: why ? "Not a check request" : undefined });
            });
            setPastProgress({ done: Math.min(all.length, i + batch.length), total: all.length });
          }
          setImportMsg({ tone: "success", text: `${imported.toLocaleString("en-US")} past request${imported === 1 ? "" : "s"} imported${updated ? ` · ${updated} already here, refreshed` : ""}${duplicates ? ` · ${duplicates} duplicate${duplicates === 1 ? "" : "s"} skipped` : ""}${removed ? ` · ${removed} duplicate${removed === 1 ? "" : "s"} already logged removed` : ""}` });
          return { files: results, raw: { imported, updated, duplicates, removed } };
        },
        report: (_rows, raw) => {
          const t = (raw ?? {}) as { imported?: number; updated?: number; duplicates?: number; removed?: number };
          const n = (v?: number) => (v ?? 0).toLocaleString("en-US");
          return { stats: [
            { value: n(t.imported), label: "Imported" },
            { value: n(t.updated), label: "Already here" },
            { value: n((t.duplicates ?? 0) + (t.removed ?? 0)), label: "Duplicates skipped" },
          ] };
        },
      });
      reload();
    } catch (e) {
      setImportMsg({ tone: "danger", text: e instanceof Error ? e.message : String(e) });
    } finally { setPastProgress(null); }
  }

  async function importVendors(f: File) {
    setImporting(true); setImportMsg(null);
    try {
      const fd = new FormData(); fd.append("file", f);
      const r = await fetch("/api/check-requests/vendors", { method: "POST", body: fd });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? "Import failed");
      setImportMsg({ tone: "success", text: `${b.imported.toLocaleString("en-US")} vendors imported${b.skipped ? ` · ${b.skipped} rows skipped (no vendor # or name)` : ""}` });
      reload();
    } catch (e) {
      setImportMsg({ tone: "danger", text: e instanceof Error ? e.message : String(e) });
    } finally { setImporting(false); }
  }

  const [sort, setSort] = useState<Sort<SortKey>>({ key: "date", dir: -1 });
  // Every request compared against every other (owner: "its hard for me to
  // know if its like right or not") — the banner says the answer either way.
  const dupGroups = useMemo(() => possibleDuplicates(list ?? []), [list]);
  const dupOf = useMemo(() => {
    const m = new Map<string, { group: number; reason: string }>();
    dupGroups.forEach((g, i) => g.ids.forEach((id) => m.set(id, { group: i, reason: g.reason })));
    return m;
  }, [dupGroups]);
  const [onlyDups, setOnlyDups] = useState(false);
  const [removing, setRemoving] = useState(false);
  const removable = useMemo(() => duplicatePlan(list ?? []), [list]);
  const removeCount = removable.reduce((n, g) => n + g.remove.length, 0);
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!list) return [];
    const etDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const min = Number(fMin.replace(/[$,]/g, "")), max = Number(fMax.replace(/[$,]/g, ""));
    const out = list.filter((r) => {
      if (onlyDups && !dupOf.has(r.id)) return false;
      if (fStatus && statusOf(r) !== fStatus) return false;
      if (fEntity && r.entity !== fEntity) return false;
      if (fBy && submitterInitials(r.preparedBy) !== fBy) return false;
      const d = etDay(r.createdAt);
      if (fFrom && d < fFrom) return false;
      if (fTo && d > fTo) return false;
      if (fMin.trim() && min > 0 && r.total < min) return false;
      if (fMax.trim() && max > 0 && r.total > max) return false;
      if (!q) return true;
      return [r.number, r.entity, r.entityName, r.vendorCode, r.vendorName, r.purpose, r.poNumber, r.preparedBy ?? "", submitterInitials(r.preparedBy), ...r.lines.map((l) => `${l.invoice} ${glAccount(l)}`)]
        .some((s) => s.toLowerCase().includes(q));
    });
    const val = (r: CheckRequest): string | number => {
      switch (sort.key) {
        case "date": return r.createdAt;
        case "vendor": return `${r.entity} ${r.vendorName}`.toLowerCase();
        case "description": return r.purpose.toLowerCase();
        case "total": return r.total;
        case "by": return submitterInitials(r.preparedBy).toLowerCase();
      }
    };
    if (onlyDups) return out.sort((a, b) => dupOf.get(a.id)!.group - dupOf.get(b.id)!.group || a.createdAt.localeCompare(b.createdAt));
    return out.sort((a, b) => {
      const x = val(a), y = val(b);
      const c = typeof x === "number" && typeof y === "number" ? x - y : String(x).localeCompare(String(y));
      return c * sort.dir || b.createdAt.localeCompare(a.createdAt);
    });
  }, [list, search, fStatus, fEntity, fBy, fFrom, fTo, fMin, fMax, sort, onlyDups, dupOf]);
  const activeFilters = [fStatus, fEntity, fBy, fFrom || fTo, fMin.trim() || fMax.trim()].filter(Boolean).length;
  const submitters = useMemo(() => [...new Set((list ?? []).map((r) => submitterInitials(r.preparedBy)).filter(Boolean))].sort(), [list]);
  const header = (
    <PageHeader title="Check Requests"
      info="Request a check to be printed in the office."
      actions={<>
        {/* Marie's workbooks: pick the Excel files themselves (select all in a
            year folder), or a whole folder with the icon beside it — a folder
            picker greys the files out, which read as "Excel not accepted". */}
        {!submitOnly && <>
        <button type="button" className="btn import" disabled={!!pastProgress} onClick={() => pickInto(pastFiles.current, "past-check-requests")}>
          <Upload {...ICON} aria-hidden /> {pastProgress ? `Importing ${pastProgress.done} of ${pastProgress.total}…` : "Import Past Requests"}
        </button>
        <input ref={pastFiles} type="file" hidden multiple accept=".xls,.xlsx" data-import="Past Check Requests"
          onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ""; if (fs.length) importPast(fs); }} />
        <button type="button" className="btn icon-tip" disabled={!!pastProgress} onClick={() => pastInput.current?.click()}
          aria-label="Import a whole folder of past requests" data-tip="Import a whole folder (every year)">
          <FolderOpen {...ICON} aria-hidden />
        </button>
        <input ref={pastInput} type="file" hidden multiple
          {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
          onChange={(e) => { const fs = Array.from(e.target.files ?? []); e.target.value = ""; if (fs.length) importPast(fs); }} />
        <button type="button" className="btn import" disabled={importing} onClick={() => pickInto(importInput.current, "vendor-list")}>
          <Upload {...ICON} aria-hidden /> {importing ? "Importing…" : "Import Vendor List"}
        </button>
        <input ref={importInput} type="file" data-import="Vendor List" accept=".xls,.xlsx,.csv" hidden
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importVendors(f); }} />
        </>}
        <DisplayMenu badge={activeFilters}>
          <MenuSection label="Property">
            <EntitySelect ariaLabel="Property" value={fEntity} onChange={setFEntity} allLabel="All properties" />
          </MenuSection>
          <MenuSection label="Submitted by">
            <select value={fBy} aria-label="Submitted by" onChange={(e) => setFBy(e.target.value)} style={{ width: "100%" }}>
              <option value="">Anyone</option>
              {submitters.map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </MenuSection>
          <MenuSection label="Status">
            <select value={fStatus} aria-label="Status" onChange={(e) => setFStatus(e.target.value as typeof fStatus)} style={{ width: "100%" }}>
              <option value="">Any status</option>
              <option value="pending">Not sent</option>
              <option value="sent">Sent to AvidXchange</option>
            </select>
          </MenuSection>
          <MenuSection label="Date">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <Calendar value={fFrom} onChange={setFFrom} variant="card" placeholder="From" />
              <Calendar value={fTo} onChange={setFTo} variant="card" placeholder="To" />
            </div>
          </MenuSection>
          <MenuSection label="Amount">
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              <input value={fMin} onChange={(e) => setFMin(e.target.value)} placeholder="Min $" inputMode="decimal" aria-label="Minimum amount" />
              <input value={fMax} onChange={(e) => setFMax(e.target.value)} placeholder="Max $" inputMode="decimal" aria-label="Maximum amount" />
            </div>
          </MenuSection>
          {activeFilters > 0 && (
            <button type="button" className="btn sm" onClick={() => { setFStatus(""); setFEntity(""); setFBy(""); setFFrom(""); setFTo(""); setFMin(""); setFMax(""); }}>
              <X {...ICON} aria-hidden /> Clear filters
            </button>
          )}
        </DisplayMenu>
        <button type="button" className="btn primary" onClick={() => setEditing("new")}>
          <Plus {...ICON} aria-hidden /> New Check Request
        </button>
      </>}
      meta={<MetaLine>
        {list && <span>{list.length} request{list.length === 1 ? "" : "s"}</span>}
        {meta && (meta.skyline
          ? <span>· Vendor list imported {day(meta.skyline.importedAt)}{meta.skyline.importedBy ? ` by ${meta.skyline.importedBy}` : ""}</span>
          : <span>· No vendor list imported yet</span>)}
      </MetaLine>} />
  );

  if (!list) {
    return <main className="page">{header}{error ? <StatusBanner tone="danger" title="Something went wrong">{error}</StatusBanner> : <LoadingState status="Loading check requests…" columns={6} rows={6} />}</main>;
  }

  return (
    <main className="page" style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1fr)" }}>
      {header}
      {importMsg && (
        <StatusBanner tone={importMsg.tone} title={importMsg.tone === "success" ? "Vendor list imported" : "Couldn't import the vendor list"}
          actions={<button type="button" className="btn sm" onClick={() => setImportMsg(null)} aria-label="Dismiss"><X {...ICON} /></button>}>
          {importMsg.text}
        </StatusBanner>
      )}

      {list.length > 0 && dupGroups.length > 0 && (
        <StatusBanner tone="warning" title={`${dupGroups.length} possible duplicate${dupGroups.length === 1 ? "" : "s"} to review`}
            actions={<>
              <button type="button" className="btn sm" onClick={() => setOnlyDups((v) => !v)}>{onlyDups ? "Show all requests" : "Show them"}</button>
              {removeCount > 0 && !submitOnly && <button type="button" className="btn sm primary" onClick={() => setRemoving(true)}><Trash2 {...ICON} aria-hidden /> Remove all {removeCount} duplicate{removeCount === 1 ? "" : "s"}</button>}
            </>}>
            {dupGroups.reduce((n, g) => n + g.ids.length, 0)} of {list.length} requests share a vendor and amount with another request — same invoice number or within a week.
            {removeCount === 0 && " None can be removed here — each is a request made in the portal; check them in AvidXchange."}
          </StatusBanner>
      )}

      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--border)", display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          <input type="search" placeholder="Search vendor, request #, invoice, account, description…" value={search}
            onChange={(e) => setSearch(e.target.value)} aria-label="Search check requests" style={{ width: 300, maxWidth: "100%" }} />
          {search.trim() && (
            <button type="button" className="btn sm" onClick={() => setSearch("")}>
              <X {...ICON} aria-hidden /> Clear search
            </button>
          )}
          <span className="muted" style={{ marginLeft: "auto", fontSize: "var(--fs-13)" }}>
            {shown.length} of {list.length}
          </span>
        </div>
        {shown.length === 0 ? (
          <div style={{ padding: 16, color: "var(--muted)" }}>{list.length ? "No requests match." : "No check requests yet."}</div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                <SortTh k="date" sort={sort} setSort={setSort} left firstDir={-1}>Request #</SortTh>
                <SortTh k="vendor" sort={sort} setSort={setSort} left>Property / Vendor</SortTh>
                <SortTh k="description" sort={sort} setSort={setSort} left>Description</SortTh>
                <SortTh k="total" sort={sort} setSort={setSort} firstDir={-1}>Total</SortTh>
                <SortTh k="by" sort={sort} setSort={setSort} left>By</SortTh>
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="task-row" style={{ cursor: "pointer" }}
                  // A past or sent request is locked — it is the record — so a click
                  // opens its PDF; an unsent one opens to edit (owner).
                  onClick={() => statusOf(r) === "pending"
                    ? setEditing(r)
                    : window.open(`/api/check-requests?id=${encodeURIComponent(r.id)}&pdf=1`, "_blank", "noopener,noreferrer")}>
                  <td style={{ ...tdL, width: "1%", whiteSpace: "nowrap" }}>
                    <RequestNo n={r.number} />
                    <div className="muted" style={{ fontSize: "var(--fs-13)", marginTop: 2 }}>{day(r.createdAt)}</div>
                    {statusOf(r) === "pending" && <div style={{ color: "var(--red-text, #B42318)", fontSize: "var(--fs-13)", display: "flex", gap: 4, alignItems: "center", marginTop: 2 }}><TriangleAlert size={14} strokeWidth={1.75} aria-hidden /> Not sent</div>}
                  </td>
                  <td style={{ ...tdL, whiteSpace: "normal" }}>
                    <div style={{ fontWeight: 600 }}>{propertyLabel(r.entity, r.entityName)}</div>
                    <div className="muted" style={{ fontSize: "var(--fs-13)" }}>{r.vendorCode ? `${r.vendorCode.trim().toUpperCase()} · ${vendorDisplayName(r.vendorName)}` : vendorDisplayName(r.vendorName)}</div>
                  </td>
                  <td style={{ ...tdL, whiteSpace: "normal" }}>
                    {r.purpose || "—"}
                    {dupOf.has(r.id) && <div style={{ color: "var(--amber-text, #B54708)", fontSize: "var(--fs-13)", display: "flex", gap: 4, alignItems: "center", marginTop: 2 }}><TriangleAlert size={14} strokeWidth={1.75} aria-hidden /> Possible duplicate · {dupOf.get(r.id)!.reason}</div>}
                  </td>
                  <td style={td}>{cell(r.total)}</td>
                  <td style={{ ...tdL, width: "1%", whiteSpace: "nowrap" }}>{submitterInitials(r.preparedBy) || "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {removing && (
        <RemoveDuplicatesModal plan={removable} list={list} onClose={() => setRemoving(false)}
          onDone={() => { setRemoving(false); setOnlyDups(false); reload(); }} />
      )}
      {editing && (
        <RequestModal existingNumbers={[...list.map((r) => r.number), ...usedNumbers]} onFileNumbers={list.map((r) => r.number)} hasVendors={(meta?.count ?? 0) > 0} item={editing === "new" ? null : editing} onClose={() => setEditing(null)}
          onSaved={(r) => { setList((cur) => [r, ...(cur ?? []).filter((x) => x.id !== r.id)]); setEditing(r); reload(); }}
          onDeleted={(id) => { setList((cur) => (cur ?? []).filter((x) => x.id !== id)); setEditing(null); }} />
      )}
    </main>
  );
}

/** A request's status in words, with its icon (no tinted pills). */
/** A request number in the list: an imported request with several invoice
 *  numbers shows the first and "+n" (the rest are on the request). */
function RequestNo({ n }: { n: string }) {
  const parts = n.split(" · ");
  const first = parts[0].length > 18 ? `${parts[0].slice(0, 17)}…` : parts[0];
  return <><code>{first}</code>{parts.length > 1 && <span className="muted" style={{ marginLeft: 4, fontSize: "var(--fs-13)" }}>+{parts.length - 1}</span>}</>;
}

const blankLine = (entity: string): CheckRequestLine => ({ invoice: "", entity, account: "", sub: "", amount: 0 });

/** Confirm before removing duplicate past requests: every group with the one
 *  that stays and the ones that go. The server re-derives the plan and removes
 *  only what it agrees on (`/api/check-requests/duplicates`). */
function RemoveDuplicatesModal({ plan, list, onClose, onDone }: {
  plan: ReturnType<typeof duplicatePlan>; list: CheckRequest[]; onClose: () => void; onDone: () => void;
}) {
  const byId = useMemo(() => new Map(list.map((r) => [r.id, r])), [list]);
  const ids = plan.flatMap((g) => g.remove);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const row = (id: string, keep: boolean) => {
    const r = byId.get(id);
    if (!r) return null;
    return (
      <tr key={id}>
        <td style={{ ...tdL, whiteSpace: "nowrap" }}><RequestNo n={r.number} /><div className="muted" style={{ fontSize: "var(--fs-13)" }}>{day(r.createdAt)}</div></td>
        <td style={{ ...tdL, whiteSpace: "normal" }}>{vendorDisplayName(r.vendorName)}<div className="muted" style={{ fontSize: "var(--fs-13)" }}>{r.purpose || "—"}</div></td>
        <td style={td}>{usd(r.total)}</td>
        <td style={{ ...tdL, whiteSpace: "nowrap", color: keep ? "var(--green-text, #067647)" : "var(--red-text, #B42318)", fontWeight: 600 }}>{keep ? "Keep" : "Remove"}</td>
      </tr>
    );
  };
  async function go() {
    setBusy(true); setErr(null);
    try {
      const res = await fetch("/api/check-requests/duplicates", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ remove: ids }) });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(b.error || `Couldn't remove them (${res.status})`);
      onDone();
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false); }
  }
  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 100, backgroundColor: "rgba(15,23,42,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "var(--card)", color: "var(--text)", borderRadius: 12, border: "1px solid var(--border)", maxWidth: 880, width: "100%", maxHeight: "92vh", overflowY: "auto", padding: 20, boxShadow: "0 12px 40px rgba(15,23,42,0.25)", display: "grid", gap: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Remove {ids.length} duplicate{ids.length === 1 ? "" : "s"}</h2>
            <div className="muted" style={{ fontSize: "var(--fs-13)", marginTop: 2 }}>One request in each group stays. Only imported past requests are removed — the nightly backup still holds them.</div>
          </div>
          <button type="button" className="btn sm" onClick={onClose} aria-label="Close"><X {...ICON} /></button>
        </div>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead><tr><th style={thL}>Request #</th><th style={thL}>Vendor / Description</th><th style={th}>Total</th><th style={thL} aria-label="Action" /></tr></thead>
          {plan.map((g) => (
            <tbody key={g.keep}>
              <tr><td colSpan={4} className="muted" style={{ ...tdL, fontSize: "var(--fs-13)", fontWeight: 700, paddingTop: 14 }}>{g.reason}</td></tr>
              {row(g.keep, true)}
              {g.remove.map((id) => row(id, false))}
            </tbody>
          ))}
        </table>
        {err && <StatusBanner compact tone="danger" title="Couldn&apos;t remove them">{err}</StatusBanner>}
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" className="btn" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="btn primary" onClick={go} disabled={busy || !ids.length}>
            <Trash2 {...ICON} aria-hidden /> {busy ? "Removing…" : `Remove ${ids.length} duplicate${ids.length === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </div>
  );
}

function RequestModal({ item, existingNumbers, onFileNumbers, hasVendors, onClose, onSaved, onDeleted }: {
  item: CheckRequest | null;
  /** Every request # on file — a new request previews the number it will get. */
  existingNumbers: string[];
  onFileNumbers: string[];
  /** Any vendor to search (Skyline's list or one typed before) — the search
   *  box is hidden until there is (owner: "until then its just a dead box"). */
  hasVendors: boolean;
  onClose: () => void;
  onSaved: (r: CheckRequest) => void;
  onDeleted: (id: string) => void;
}) {
  const [entity, setEntity] = useState(item?.entity ?? "");
  const [vendorCode, setVendorCode] = useState(item?.vendorCode ?? "");
  const [vendorName, setVendorName] = useState(item?.vendorName ?? "");
  const [vendorAddress, setVendorAddress] = useState(item?.vendorAddress ?? "");
  const [dueDate, setDueDate] = useState(item?.dueDate ?? "");
  // No PO # on the form (owner); one on a past request is kept and still prints.
  const poNumber = item?.poNumber ?? "";
  const [purpose, setPurpose] = useState(item?.purpose ?? "");
  const [cashAccount, setCashAccount] = useState<CashAccount>(item?.cashAccount ?? 1);
  const [attachments, setAttachments] = useState<CheckRequestAttachment[]>(item?.attachments ?? []);
  const [uploading, setUploading] = useState(0);
  const status = item ? statusOf(item) : "pending";
  // The invoice # is the request's own number — the one AvidXchange books it
  // under (owner: "why is Invoice # still an entry and not hardcoded?"). A new
  // request previews the number it will get; a change of entity re-numbers it.
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const autoNo = item && item.entity === entity.trim().toUpperCase() ? item.number
    : entity ? nextRequestNumber(entity, today, existingNumbers, onFileNumbers) : "";
  // The number can be typed over (owner: a voided request resubmitted as
  // …01A); blank goes back to the automatic one.
  const [typedNo, setTypedNo] = useState<string>("");
  const invoiceNo = typedNo.trim().toUpperCase() || autoNo;
  const noTaken = !!typedNo.trim() && typedNo.trim().toUpperCase() !== item?.number
    && existingNumbers.some((n) => n.toUpperCase() === typedNo.trim().toUpperCase());
  const locked = status !== "pending";
  const [confirmSend, setConfirmSend] = useState(false);
  const [notice, setNotice] = useState<{ tone: "success" | "warning" | "danger"; title: string; text: string } | null>(null);
  const [lines, setLines] = useState<(Omit<CheckRequestLine, "amount"> & { amount: string })[]>(
    (item?.lines ?? [blankLine("")]).map((l) => ({ ...l, amount: l.amount ? String(l.amount) : "" })),
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const canDelete = !READ_ONLY_USERS.has(useUser().user.id);
  const dirty = useRef(false);
  // The chart of accounts for the account search — every account the portal's
  // GLs name, the paying entity's own first.
  const [chart, setChart] = useState<AccountOption[]>([]);
  useEffect(() => {
    fetch(`/api/check-requests/accounts?entity=${encodeURIComponent(entity)}`, { cache: "no-store" })
      .then((r) => r.json()).then((b) => setChart(b.accounts ?? [])).catch(() => {});
  }, [entity]);

  const total = requestTotal(lines.map((l) => ({ ...l, amount: Number(l.amount.replace(/[$,]/g, "")) || 0 })));
  const setLine = (i: number, patch: Partial<(typeof lines)[number]>) => {
    dirty.current = true;
    setLines((cur) => cur.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  };
  // A line's entity follows the request's until someone changes it.
  const changeEntity = (v: string) => {
    const prev = entity;
    setEntity(v);
    void prev;
    // Every line is coded to the paying entity — locked to it (owner).
    setLines((cur) => cur.map((l) => ({ ...l, entity: v.trim().toUpperCase() })));
  };

  function pickVendor(v: Vendor) {
    setVendorCode(v.code); setVendorName(v.name);
    if (v.address) setVendorAddress(v.address);
    setPicked(v);
    // Skyline's default account for the vendor fills any line not yet coded.
    const def = v.defaultAccount?.match(/^(\d{4})-(\d{4})$/);
    if (def) setLines((cur) => cur.map((l) => (l.account ? l : { ...l, account: def[1], sub: def[2] })));
  }
  const [picked, setPicked] = useState<Vendor | null>(null);

  async function save() {
    setSaving(true); setErr("");
    try {
      const r = await fetch("/api/check-requests", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: item?.id, entity, entityName: entityName(entity) || item?.entityName || "",
          vendorCode, vendorName, vendorAddress, dueDate, poNumber, purpose, cashAccount, attachments,
          number: typedNo.trim() ? typedNo.trim().toUpperCase() : undefined,
          lines: lines.map((l) => ({ ...l, entity: entity.trim().toUpperCase(), amount: Number(l.amount.replace(/[$,]/g, "")) || 0 })),
        }),
      });
      const b = await r.json();
      if (!r.ok) { if (b.suggest) setTypedNo(b.suggest); throw new Error(b.error ?? "Couldn't save"); }
      dirty.current = false;
      setConfirmSend(false);
      setNotice(statusOf(b.request) === "sent"
        ? { tone: "success", title: "Sent to AvidXchange", text: `${b.request.number} · ${usd(b.request.total)} to ${b.request.vendorName} — approve it in AvidXchange.` }
        : { tone: "danger", title: "Saved — not sent to AvidXchange", text: b.avid?.inProgress ? "Another send is running; try again in a minute." : b.avid?.mailConfigured === false ? "Mail is not configured." : "The email to AvidXchange failed. Send it again." });
      onSaved(b.request);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally { setSaving(false); }
  }

  async function remove() {
    if (!item) return;
    const r = await fetch(`/api/check-requests?id=${encodeURIComponent(item.id)}`, { method: "DELETE" });
    if (r.ok) onDeleted(item.id); else setErr("Couldn't delete");
  }

  const pdf = item ? `/api/check-requests?id=${encodeURIComponent(item.id)}&pdf=1` : null;

  return (
    <div onClick={onClose} style={{ position: "fixed", inset: 0, zIndex: 100, backgroundColor: "rgba(15,23,42,0.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: "var(--card)", color: "var(--text)", borderRadius: 12, border: "1px solid var(--border)", maxWidth: 1120, width: "100%", maxHeight: "96vh", overflowY: "auto", padding: 20, boxShadow: "0 12px 40px rgba(15,23,42,0.25)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 14 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>{item ? <>Check Request <code>{item.number}</code></> : "New Check Request"}</h2>
            {item && <div className="muted" style={{ fontSize: "var(--fs-13)", marginTop: 2 }}>Submitted {day(item.createdAt)}{item.preparedBy ? ` by ${submitterFullName(item.preparedBy)}` : ""}</div>}
          </div>
          <button type="button" className="btn sm" onClick={onClose} aria-label="Close"><X {...ICON} /></button>
        </div>

        <div style={{ display: "grid", gap: 14 }}>
          {notice && <StatusBanner compact tone={notice.tone} title={notice.title}>{notice.text}</StatusBanner>}
          {pdf && !dirty.current && status === "past" && (
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <a className="btn sm" href={pdf} target="_blank" rel="noopener noreferrer"><FileText {...ICON} aria-hidden /> View PDF</a>
              <a className="btn sm" href={`${pdf}&download=1`}><Download {...ICON} aria-hidden /> Download</a>
            </div>
          )}
          {pdf && !dirty.current && status !== "past" && (
            <StatusBanner compact tone={status === "sent" ? "success" : "danger"}
              title={status === "sent" ? `Sent to AvidXchange · ${usd(item!.total)}` : `Not sent to AvidXchange · ${usd(item!.total)}`}
              actions={<>
                <a className="btn sm" href={pdf} target="_blank" rel="noopener noreferrer"><FileText {...ICON} aria-hidden /> View PDF</a>
                <a className="btn sm" href={`${pdf}&download=1`}><Download {...ICON} aria-hidden /> Download</a>
              </>}>
              {vendorDisplayName(item!.vendorName)} · {propertyLabel(item!.entity, item!.entityName)}
              {item!.sentAt ? ` · sent ${day(item!.sentAt)}` : ""}
            </StatusBanner>
          )}
          {locked && status !== "past" && (
            <div className="muted" style={{ fontSize: "var(--fs-13)" }}>Sent to AvidXchange — kept as the record and can no longer be changed. Approve, correct or void it in AvidXchange.</div>
          )}

          <fieldset disabled={locked} style={{ border: 0, padding: 0, margin: 0, minWidth: 0, display: "grid", gap: 14 }}>
          <div style={{ display: "grid", gap: 14, gridTemplateColumns: "minmax(0, 1fr) 200px 150px minmax(0, 1fr)" }}>
            <Field label="Entity paying">
              <EntitySelect brand ariaLabel="Entity paying" value={entity} onChange={(v) => { dirty.current = true; changeEntity(v); }} />
            </Field>
            <Field label="Request #">
              <input value={typedNo || autoNo} aria-label="Request #" maxLength={20} placeholder="Pick the entity" style={{ width: "100%", fontFamily: "var(--font-mono, monospace)" }}
                onChange={(e) => { dirty.current = true; setTypedNo(e.target.value === autoNo ? "" : e.target.value.toUpperCase()); }} />
              {noTaken && (
                <div style={{ fontSize: "var(--fs-13)", color: "var(--red-text, #B42318)", marginTop: 4 }}>
                  Already used — <button type="button" className="text-link" style={{ fontSize: "inherit" }} onClick={() => setTypedNo(freeVariant(typedNo.trim().toUpperCase(), existingNumbers))}>use {freeVariant(typedNo.trim().toUpperCase(), existingNumbers)}</button>
                </div>
              )}
            </Field>
            <Field label="Cash account">
              <select value={cashAccount} aria-label="Cash account" style={{ width: "100%" }} onChange={(e) => { dirty.current = true; setCashAccount(cashAccountOf(e.target.value)); }}>
                {CASH_ACCOUNTS.map((n) => <option key={n} value={n}>Cash Acc # {n}</option>)}
              </select>
            </Field>
            <Field label="Due date">
              <Calendar value={dueDate} onChange={(v) => { dirty.current = true; setDueDate(v); }} variant="card" placeholder="Upon receipt" />
            </Field>
          </div>

          <Field label="Vendor">
            {hasVendors && <VendorSearch onPick={(v) => { dirty.current = true; pickVendor(v); }} />}
            <div style={{ display: "grid", gap: 10, gridTemplateColumns: "140px minmax(0, 1fr)", marginTop: hasVendors ? 10 : 0 }}>
              <input value={vendorCode} placeholder="Vendor #" aria-label="Vendor #" onChange={(e) => { dirty.current = true; setVendorCode(e.target.value); }} />
              <input value={vendorName} placeholder="Vendor name" aria-label="Vendor name" onChange={(e) => { dirty.current = true; setVendorName(e.target.value); }} />
            </div>
            {picked && picked.code === vendorCode && vendorMeta(picked) && (
              <div className="muted" style={{ fontSize: "var(--fs-13)", marginTop: 6 }}>{vendorMeta(picked)}</div>
            )}
            <textarea value={vendorAddress} rows={2} placeholder="Address" aria-label="Vendor address" style={{ marginTop: 10, width: "100%" }}
              onChange={(e) => { dirty.current = true; setVendorAddress(e.target.value); }} />
          </Field>

          <Field label="Coding">
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 640 }}>
                <thead>
                  <tr>
                    <th style={thL}>Invoice #</th>
                    <th style={thL}>Entity</th>
                    <th style={thL}>Account</th>
                    <th style={th}>Amount</th>
                    <th style={th} aria-label="Remove" />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i}>
                      <td style={{ ...tdL, padding: "6px 8px", width: 130, whiteSpace: "nowrap" }}>{status === "past" ? (l.invoice || <span className="muted">—</span>) : invoiceNo ? <code>{invoiceNo}</code> : <span className="muted">—</span>}</td>
                      <td style={{ ...tdL, padding: "6px 8px", width: 70, whiteSpace: "nowrap" }}>{entity ? <code>{entity.trim().toUpperCase()}</code> : <span className="muted">—</span>}</td>
                      <td style={{ ...tdL, padding: "6px 4px", width: 300 }}>
                        <AccountPicker chart={chart} account={l.account} sub={l.sub}
                          onChange={(a) => setLine(i, a)} />
                      </td>
                      <td style={{ ...td, padding: "6px 4px", width: 130 }}><input value={l.amount} placeholder="0.00" inputMode="decimal" onChange={(e) => setLine(i, { amount: e.target.value })} style={{ width: "100%", textAlign: "right" }} /></td>
                      <td style={{ ...td, padding: "6px 4px", width: 40 }}>
                        {lines.length > 1 && (
                          <button type="button" className="btn sm" aria-label="Remove line" onClick={() => { dirty.current = true; setLines((cur) => cur.filter((_, j) => j !== i)); }}><X {...ICON} /></button>
                        )}
                      </td>
                    </tr>
                  ))}
                  <tr>
                    <td style={{ ...tdL, borderTop: "2px solid var(--border)" }} colSpan={3}>
                      <button type="button" className="btn sm" onClick={() => { dirty.current = true; setLines((cur) => [...cur, { ...blankLine(entity.trim().toUpperCase()), amount: "" }]); }}>
                        <Plus {...ICON} aria-hidden /> Add Line
                      </button>
                    </td>
                    <td style={{ ...td, borderTop: "2px solid var(--border)", fontWeight: 800 }}>{usd(total)}</td>
                    <td style={{ ...td, borderTop: "2px solid var(--border)" }} />
                  </tr>
                </tbody>
              </table>
            </div>
          </Field>

          <Field label="Description">
            <textarea value={purpose} rows={1} style={{ width: "100%", minHeight: 42, resize: "vertical" }} placeholder="Reimburse gas bill paid by Shake 4 U ($32.98) — 11/14 – 11/30, half of the bill"
              onChange={(e) => { dirty.current = true; setPurpose(e.target.value); }} />
          </Field>
          </fieldset>

          <Attachments files={attachments} locked={locked}
            onChange={(f) => { dirty.current = true; setAttachments(f); }}
            onBusy={(n) => setUploading((u) => u + n)} onError={setErr} />

          {err && <StatusBanner compact tone="danger" title="Couldn&apos;t save">{err}</StatusBanner>}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div>
              {item && status !== "sent" && canDelete && (confirmDelete ? (
                <span style={{ display: "inline-flex", gap: 6 }}>
                  <button type="button" className="btn sm" style={{ color: "var(--red-text, #B42318)" }} onClick={remove}>Delete {item.number}</button>
                  <button type="button" className="btn sm" onClick={() => setConfirmDelete(false)}>Keep</button>
                </span>
              ) : (
                <button type="button" className="btn sm" onClick={() => setConfirmDelete(true)}><Trash2 {...ICON} aria-hidden /> Delete</button>
              ))}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="btn" onClick={onClose}>Close</button>
              {!locked && (confirmSend ? (
                <>
                  <button type="button" className="btn primary" disabled={saving || uploading > 0} onClick={save}>
                    <Send {...ICON} aria-hidden /> {saving ? "Sending…" : `Yes — send ${usd(total)} to AvidXchange`}
                  </button>
                  <button type="button" className="btn" disabled={saving} onClick={() => setConfirmSend(false)}>Not yet</button>
                </>
              ) : (
                <button type="button" className="btn primary" disabled={uploading > 0} onClick={() => setConfirmSend(true)}>
                  <Send {...ICON} aria-hidden /> {uploading > 0 ? "Uploading…" : `Send ${usd(total)} to AvidXchange`}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The request's backup — the invoice, a quote — uploaded straight to Blob
 *  (a scan is often over the 4.5 MB a request can carry) and appended to the
 *  PDF AvidXchange receives (owner, 12/2026: "allow user to attach files to
 *  check request submissions"). PDFs and images only. */
function Attachments({ files, locked, onChange, onBusy, onError }: {
  files: CheckRequestAttachment[]; locked: boolean;
  onChange: (f: CheckRequestAttachment[]) => void; onBusy: (delta: number) => void; onError: (msg: string) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const cur = useRef(files);
  cur.current = files;
  const seg = (v: string) => v.replace(/[^\w.\-]+/g, "_").slice(0, 80) || "attachment";
  async function add(list: FileList | null) {
    const picked = Array.from(list ?? []);
    if (ref.current) ref.current.value = "";
    const ok = picked.filter((f) => ATTACHMENT_TYPES.includes(f.type) || /\.pdf$/i.test(f.name));
    if (ok.length < picked.length) onError("Only PDFs, JPEGs and PNGs can be attached — they ride inside the PDF sent to AvidXchange.");
    for (const f of ok) {
      onBusy(1);
      try {
        const b = await blobUpload(`check-requests/${seg(f.name)}`, f, {
          access: "private", handleUploadUrl: "/api/check-requests/blob-upload",
          contentType: f.type || "application/pdf", multipart: f.size > 8 * 1024 * 1024,
        });
        onChange([...cur.current, { url: b.url, name: f.name, contentType: f.type || "application/pdf", size: f.size, uploadedAt: new Date().toISOString(), uploadedBy: null }]);
      } catch (e) {
        onError(`${f.name} didn't upload: ${e instanceof Error ? e.message : "upload failed"}`);
      } finally { onBusy(-1); }
    }
  }
  if (locked && !files.length) return null;
  const kb = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
  return (
    <Field label="Attachments">
      <div style={{ display: "grid", gap: 4 }}>
        {files.map((f) => (
          <div key={f.url} className="task-row" style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 2px", borderBottom: "1px solid var(--hairline)" }}>
            <Paperclip {...ICON} aria-hidden />
            <a className="text-link" href={`/api/blob?url=${encodeURIComponent(f.url)}`} target="_blank" rel="noreferrer" style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.name}</a>
            <span className="muted" style={{ fontSize: "var(--fs-12)" }}>{kb(f.size)}</span>
            {!locked && (
              <button type="button" className="btn sm icon-tip" data-tip="Remove" aria-label={`Remove ${f.name}`}
                onClick={() => onChange(cur.current.filter((x) => x.url !== f.url))}><X {...ICON} aria-hidden /></button>
            )}
          </div>
        ))}
        {!locked && (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <button type="button" className="btn sm" onClick={() => ref.current?.click()}><Paperclip {...ICON} aria-hidden /> Attach files</button>
            <span className="muted" style={{ fontSize: "var(--fs-12)" }}>PDF or image · added to the PDF AvidXchange receives</span>
            <input ref={ref} type="file" multiple hidden accept="application/pdf,.pdf,image/jpeg,image/png"
              onChange={(e) => void add(e.target.files)} />
          </div>
        )}
      </div>
    </Field>
  );
}

/** Type a vendor name (or #) — the best matches from Skyline's list and the
 *  vendors typed before; picking one fills the vendor #, name and address. */
function VendorSearch({ onPick }: { onPick: (v: Vendor) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Vendor[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const seq = useRef(0);

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) { setHits([]); return; }
    const mine = ++seq.current;
    const t = setTimeout(() => {
      fetch(`/api/check-requests/vendors?q=${encodeURIComponent(term)}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((b) => { if (mine === seq.current) { setHits(b.vendors ?? []); setActive(0); } })
        .catch(() => {});
    }, 180);
    return () => clearTimeout(t);
  }, [q]);

  const pick = (v: Vendor) => { onPick(v); setQ(""); setHits([]); setOpen(false); };

  return (
    <div style={{ position: "relative" }}>
      <div style={{ position: "relative" }}>
        <Search {...ICON} aria-hidden style={{ position: "absolute", left: 12, top: "50%", transform: "translateY(-50%)", color: "var(--muted)" }} />
        <input value={q} placeholder="Find a vendor — type a name or vendor #" aria-label="Find a vendor"
          style={{ width: "100%", paddingLeft: 36 }}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (!hits.length) return;
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(hits.length - 1, a + 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
            else if (e.key === "Enter") { e.preventDefault(); pick(hits[active]); }
            else if (e.key === "Escape") setOpen(false);
          }} />
      </div>
      {open && q.trim().length >= 2 && (
        <div role="listbox" style={{ position: "absolute", zIndex: 5, left: 0, right: 0, top: "calc(100% + 4px)", background: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, boxShadow: "0 8px 24px rgba(15,23,42,0.15)", maxHeight: 300, overflowY: "auto" }}>
          {hits.length === 0 ? (
            <div className="muted" style={{ padding: "10px 12px", fontSize: "var(--fs-14)" }}>No vendor matches — type the vendor # and name below.</div>
          ) : hits.map((v, i) => (
            <button key={v.code} type="button" role="option" aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); pick(v); }}
              onMouseEnter={() => setActive(i)}
              style={{ display: "block", width: "100%", textAlign: "left", padding: "9px 12px", border: "none", borderBottom: "1px solid var(--hairline)", background: i === active ? "var(--canvas, #F4F6F9)" : "transparent", color: "var(--text)", cursor: "pointer" }}>
              <span style={{ fontWeight: 600 }}>{v.name}</span> <code style={{ marginLeft: 6 }}>{v.code}</code>
              <span className="muted" style={{ fontSize: "var(--fs-12)", marginLeft: 8 }}>{vendorMeta(v)}</span>
              {v.address && <div className="muted" style={{ fontSize: "var(--fs-13)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{v.address.replace(/\n/g, ", ")}</div>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div style={{ fontSize: "var(--fs-13)", fontWeight: 700, color: "var(--muted)", textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 6 }}>{label}</div>
      {children}
    </div>
  );
}

/** The account on a coding line: type the code ("6220-8502", "6220") or the
 *  name ("building maint") and pick from the portal's chart, or type a code
 *  the chart doesn't carry — it is split into account and sub on leaving. */
function AccountPicker({ chart, account, sub, onChange }: {
  chart: AccountOption[]; account: string; sub: string;
  onChange: (a: { account: string; sub: string }) => void;
}) {
  const code = glAccount({ account, sub });
  const [text, setText] = useState(code);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  useEffect(() => { if (!open) setText(code); }, [code, open]);
  const hits = useMemo(() => (open ? searchAccounts(chart, text) : []), [chart, text, open]);
  const name = chart.find((a) => a.account === code)?.name;
  // The list is drawn in a portal at the input's position, so the coding
  // table's own scroller and the modal never cut it off.
  const box = useRef<HTMLInputElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null);
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const r = box.current?.getBoundingClientRect();
      if (!r) return;
      const up = window.innerHeight - r.bottom < 300 && r.top > 300;
      setPos({ left: r.left, top: up ? r.top - 4 : r.bottom + 4, width: Math.max(r.width, 380), up });
    };
    place();
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    return () => { window.removeEventListener("scroll", place, true); window.removeEventListener("resize", place); };
  }, [open, text]);
  const pick = (a: AccountOption) => {
    const s = splitAccount(a.account)!;
    onChange(s); setText(a.account); setOpen(false);
  };
  const commit = () => {
    setOpen(false);
    const s = splitAccount(text);
    if (s) onChange(s);
    else if (!text.trim()) onChange({ account: "", sub: "" });
    else setText(code);
  };
  return (
    <div style={{ position: "relative" }}>
      <input ref={box} value={text} placeholder="6220-8502 or Building Maint. — blank if unknown" aria-label="Account" style={{ width: "100%" }}
        onFocus={(e) => { setOpen(true); e.currentTarget.select(); }}
        onChange={(e) => { setText(e.target.value); setOpen(true); setActive(0); }}
        onBlur={() => setTimeout(commit, 120)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((x) => Math.min(hits.length - 1, x + 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setActive((x) => Math.max(0, x - 1)); }
          else if (e.key === "Enter" && hits[active]) { e.preventDefault(); pick(hits[active]); }
          else if (e.key === "Escape") setOpen(false);
        }} />
      {!open && name && <div className="muted" style={{ fontSize: "var(--fs-12)", marginTop: 2, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</div>}
      {open && hits.length > 0 && pos && typeof document !== "undefined" && createPortal(
        <div role="listbox" style={{ position: "fixed", zIndex: 1000, left: Math.min(pos.left, window.innerWidth - pos.width - 8), width: pos.width, top: pos.up ? undefined : pos.top, bottom: pos.up ? window.innerHeight - pos.top : undefined, backgroundColor: "var(--card)", border: "1px solid var(--border)", borderRadius: 8, boxShadow: "0 8px 24px rgba(15,23,42,0.15)", maxHeight: 280, overflowY: "auto" }}>
          {hits.map((a, i) => (
            <button key={a.account} type="button" role="option" aria-selected={i === active}
              onMouseDown={(e) => { e.preventDefault(); pick(a); }} onMouseEnter={() => setActive(i)}
              style={{ display: "flex", gap: 10, alignItems: "baseline", width: "100%", textAlign: "left", padding: "8px 12px", border: "none", borderBottom: "1px solid var(--hairline)", backgroundColor: i === active ? "var(--canvas, #F4F6F9)" : "transparent", color: "var(--text)", cursor: "pointer" }}>
              <code>{a.account}</code>
              <span style={{ flex: 1 }}>{a.name}</span>
              {!a.used && <span className="muted" style={{ fontSize: "var(--fs-12)" }}>not on this entity&apos;s GL</span>}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </div>
  );
}

/** What Skyline says about a vendor, in words: "W-9 on file · Default 6990-8502". */
function vendorMeta(v: Vendor): string {
  return [
    v.w9 === true ? "W-9 on file" : v.w9 === false ? "No W-9" : "",
    v.oneTime ? "One-time vendor" : "",
    v.defaultAccount ? `Default ${v.defaultAccount}` : "",
    v.phone ?? "",
  ].filter(Boolean).join(" · ");
}
