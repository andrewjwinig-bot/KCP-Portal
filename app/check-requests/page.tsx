"use client";

// Check Requests (owner, 12/2026: "can we add check requests as a feature? …
// improve it to fit the style of our other deliverables"). The "Request for
// Check" workbook as a form: the entity, the vendor — typed, or found by name
// in Skyline's vendor list (owner: "type a vendor name and the list can
// populate to autofill") — the coding lines, the purpose; saved, it is a PDF in
// the invoice look (lib/checkRequests/pdf.ts).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Download, FileText, Plus, Search, Trash2, Upload, X } from "lucide-react";
import { PageHeader } from "@/app/components/PageHeader";
import { MetaLine } from "@/app/components/LastImported";
import { StatusBanner } from "@/app/components/StatusBanner";
import LoadingState from "@/app/components/LoadingState";
import { Calendar } from "@/app/components/Calendar";
import { propertyLabel } from "@/app/components/HeaderSelect";
import { th, td, thL, tdL } from "@/app/components/tableStyles";
import { pickInto } from "@/app/components/pickFiles";
import { PROPERTY_DEFS } from "@/lib/properties/data";
import { requestTotal, glAccount, searchAccounts, splitAccount, type AccountOption, type CheckRequest, type CheckRequestLine, type Vendor } from "@/lib/checkRequests/types";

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
function EntitySelect({ value, onChange, brand, ariaLabel }: { value: string; onChange: (v: string) => void; brand?: boolean; ariaLabel: string }) {
  return (
    <select className={brand ? "select-brand" : undefined} value={value} aria-label={ariaLabel}
      onChange={(e) => onChange(e.target.value)} style={{ width: "100%" }}>
      {!value && <option value="">Pick the property…</option>}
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
  const [list, setList] = useState<CheckRequest[] | null>(null);
  const [error, setError] = useState("");
  const [meta, setMeta] = useState<VendorMeta | null>(null);
  const [editing, setEditing] = useState<CheckRequest | "new" | null>(null);
  const [search, setSearch] = useState("");
  const [importMsg, setImportMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [importing, setImporting] = useState(false);
  const importInput = useRef<HTMLInputElement>(null);

  const reload = useCallback(() => {
    fetch("/api/check-requests", { cache: "no-store" }).then(async (r) => {
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? "Couldn't load check requests");
      setList(b.requests);
    }).catch((e) => setError(e instanceof Error ? e.message : String(e)));
    fetch("/api/check-requests/vendors", { cache: "no-store" }).then((r) => r.json()).then(setMeta).catch(() => {});
  }, []);
  useEffect(reload, [reload]);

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

  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!list) return [];
    if (!q) return list;
    return list.filter((r) => [r.number, r.entity, r.entityName, r.vendorCode, r.vendorName, r.purpose, ...r.lines.map((l) => l.invoice)]
      .some((s) => s.toLowerCase().includes(q)));
  }, [list, search]);

  const header = (
    <PageHeader title="Check Requests"
      info="Request a check: the entity paying, the vendor, how it is coded and why. Saved, each one is a PDF in the same look as our invoices. Vendors come from Skyline's AP Vendor Listing Report — the list is company-wide, so run it for any one property, export to Excel and Import Vendor List; re-import when vendors are added. A vendor typed by hand is remembered too."
      actions={<>
        <button type="button" className="btn import" disabled={importing} onClick={() => pickInto(importInput.current, "vendor-list")}>
          <Upload {...ICON} aria-hidden /> {importing ? "Importing…" : "Import Vendor List"}
        </button>
        <input ref={importInput} type="file" data-import="Vendor List" accept=".xls,.xlsx,.csv" hidden
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importVendors(f); }} />
        <button type="button" className="btn primary" onClick={() => setEditing("new")}>
          <Plus {...ICON} aria-hidden /> New Check Request
        </button>
      </>}
      meta={<MetaLine>
        {list && <span>{list.length} request{list.length === 1 ? "" : "s"}</span>}
        {meta && (meta.skyline
          ? <span>· Vendor list: {meta.skyline.count.toLocaleString("en-US")} from Skyline, imported {day(meta.skyline.importedAt)}{meta.skyline.importedBy ? ` by ${meta.skyline.importedBy}` : ""}</span>
          : <span>· No Skyline vendor list yet{meta.count ? ` — ${meta.count} vendors remembered from requests` : " — vendors you type are remembered"}</span>)}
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

      <div className="card" style={{ padding: 0, overflowX: "auto" }}>
        <div style={{ padding: "12px 16px", borderBottom: "1px solid var(--border)" }}>
          <input type="search" placeholder="Search request #, vendor, entity, purpose…" value={search}
            onChange={(e) => setSearch(e.target.value)} aria-label="Search check requests" style={{ width: 340, maxWidth: "100%" }} />
        </div>
        {shown.length === 0 ? (
          <div style={{ padding: 16, color: "var(--muted)" }}>{list.length ? "No requests match." : "No check requests yet."}</div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 820 }}>
            <thead>
              <tr>
                <th style={thL}>Request #</th>
                <th style={thL}>Date</th>
                <th style={thL}>Vendor</th>
                <th style={thL}>Purpose</th>
                <th style={th}>Total</th>
                <th style={thL}>By</th>
                <th style={th} aria-label="PDF" />
              </tr>
            </thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.id} className="task-row" style={{ cursor: "pointer" }} onClick={() => setEditing(r)}>
                  <td style={tdL}><code>{r.number}</code></td>
                  <td style={{ ...tdL, whiteSpace: "nowrap" }}>{day(r.createdAt)}</td>
                  <td style={tdL}>
                    <div style={{ fontWeight: 600 }}>{r.vendorName}</div>
                    <div className="muted" style={{ fontSize: "var(--fs-13)" }}>{[r.vendorCode, propertyLabel(r.entity, r.entityName)].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td style={{ ...tdL, maxWidth: 320, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.purpose || "—"}</td>
                  <td style={td}>{cell(r.total)}</td>
                  <td style={tdL}>{r.preparedBy ?? "—"}</td>
                  <td style={td} onClick={(e) => e.stopPropagation()}>
                    <a className="btn sm" href={`/api/check-requests?id=${encodeURIComponent(r.id)}&pdf=1`} target="_blank" rel="noopener noreferrer">
                      <FileText {...ICON} aria-hidden /> PDF
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {editing && (
        <RequestModal hasVendors={(meta?.count ?? 0) > 0} item={editing === "new" ? null : editing} onClose={() => setEditing(null)}
          onSaved={(r) => { setList((cur) => [r, ...(cur ?? []).filter((x) => x.id !== r.id)]); setEditing(r); reload(); }}
          onDeleted={(id) => { setList((cur) => (cur ?? []).filter((x) => x.id !== id)); setEditing(null); }} />
      )}
    </main>
  );
}

const blankLine = (entity: string): CheckRequestLine => ({ invoice: "", entity, account: "", sub: "", amount: 0 });

function RequestModal({ item, hasVendors, onClose, onSaved, onDeleted }: {
  item: CheckRequest | null;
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
  const [poNumber, setPoNumber] = useState(item?.poNumber ?? "");
  const [purpose, setPurpose] = useState(item?.purpose ?? "");
  const [approvedBy, setApprovedBy] = useState(item?.approvedBy ?? "");
  const [lines, setLines] = useState<(Omit<CheckRequestLine, "amount"> & { amount: string })[]>(
    (item?.lines ?? [blankLine("")]).map((l) => ({ ...l, amount: l.amount ? String(l.amount) : "" })),
  );
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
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
          vendorCode, vendorName, vendorAddress, dueDate, poNumber, purpose, approvedBy,
          lines: lines.map((l) => ({ ...l, entity: entity.trim().toUpperCase(), amount: Number(l.amount.replace(/[$,]/g, "")) || 0 })),
        }),
      });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error ?? "Couldn't save");
      dirty.current = false;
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
      <div onClick={(e) => e.stopPropagation()} style={{ background: "var(--card)", color: "var(--text)", borderRadius: 12, border: "1px solid var(--border)", maxWidth: 900, width: "100%", maxHeight: "92vh", overflowY: "auto", padding: 20, boxShadow: "0 12px 40px rgba(15,23,42,0.25)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 14 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>{item ? <>Check Request <code>{item.number}</code></> : "New Check Request"}</h2>
            {item && <div className="muted" style={{ fontSize: "var(--fs-13)", marginTop: 2 }}>Prepared {day(item.createdAt)}{item.preparedBy ? ` by ${item.preparedBy}` : ""}</div>}
          </div>
          <button type="button" className="btn sm" onClick={onClose} aria-label="Close"><X {...ICON} /></button>
        </div>

        <div style={{ display: "grid", gap: 14 }}>
          {pdf && !dirty.current && (
            <StatusBanner compact tone="success" title={`Saved · ${usd(item!.total)}`}
              actions={<>
                <a className="btn sm" href={pdf} target="_blank" rel="noopener noreferrer"><FileText {...ICON} aria-hidden /> View PDF</a>
                <a className="btn sm" href={`${pdf}&download=1`}><Download {...ICON} aria-hidden /> Download</a>
              </>}>
              {item!.vendorName} · {propertyLabel(item!.entity, item!.entityName)}
            </StatusBanner>
          )}

          <div style={{ display: "grid", gap: 14, gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)" }}>
            <Field label="Entity paying">
              <EntitySelect brand ariaLabel="Entity paying" value={entity} onChange={(v) => { dirty.current = true; changeEntity(v); }} />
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
              <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 720 }}>
                <thead>
                  <tr>
                    <th style={thL}>Invoice # / Reference</th>
                    <th style={thL}>Entity</th>
                    <th style={thL}>Account</th>
                    <th style={th}>Amount</th>
                    <th style={th} aria-label="Remove" />
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, i) => (
                    <tr key={i}>
                      <td style={{ ...tdL, padding: "6px 4px" }}><input value={l.invoice} placeholder="Remb PGW 11/30/25" onChange={(e) => setLine(i, { invoice: e.target.value })} style={{ width: "100%" }} /></td>
                      <td style={{ ...tdL, padding: "6px 8px", width: 70, whiteSpace: "nowrap" }}>{entity ? <code>{entity.trim().toUpperCase()}</code> : <span className="muted">—</span>}</td>
                      <td style={{ ...tdL, padding: "6px 4px", width: 230 }}>
                        <AccountPicker chart={chart} account={l.account} sub={l.sub}
                          onChange={(a) => setLine(i, a)} />
                      </td>
                      <td style={{ ...td, padding: "6px 4px", width: 120 }}><input value={l.amount} placeholder="0.00" inputMode="decimal" onChange={(e) => setLine(i, { amount: e.target.value })} style={{ width: "100%", textAlign: "right" }} /></td>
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

          <Field label="Purpose of payment">
            <textarea value={purpose} rows={3} style={{ width: "100%" }} placeholder="Reimburse gas bill paid by Shake 4 U ($32.98) — 11/14 – 11/30, half of the bill"
              onChange={(e) => { dirty.current = true; setPurpose(e.target.value); }} />
          </Field>

          <div style={{ display: "grid", gap: 14, gridTemplateColumns: "minmax(0, 1fr) minmax(0, 1fr)" }}>
            <Field label="PO #">
              <input value={poNumber} onChange={(e) => { dirty.current = true; setPoNumber(e.target.value); }} />
            </Field>
            <Field label="Approved by">
              <input value={approvedBy} placeholder="Leave blank to sign on paper" onChange={(e) => { dirty.current = true; setApprovedBy(e.target.value); }} />
            </Field>
          </div>

          {err && <StatusBanner compact tone="danger" title="Couldn&apos;t save">{err}</StatusBanner>}

          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <div>
              {item && (confirmDelete ? (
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
              <button type="button" className="btn primary" disabled={saving} onClick={save}>
                {saving ? "Saving…" : item ? `Save ${usd(total)}` : `Create ${usd(total)} Request`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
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
      <input ref={box} value={text} placeholder="6220-8502 or Building Maint." aria-label="Account" style={{ width: "100%" }}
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
