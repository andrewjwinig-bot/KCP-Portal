// Prepaids (lib/financials/prepaids). GET ?year= — every property's bills,
// schedule and tie-out; a GL payment not yet a bill is recorded on the read
// (it is also recorded on every GL import). GET ?summary=1 — the kept totals.
// POST JSON { action }: save | delete | dismiss | export | unexport.
// Randy, read-only, may POST here (READ_ONLY_EXTRA_WRITES) — it is his work.

import { NextResponse } from "next/server";
import * as XLSX from "xlsx";
import { actingAsUser } from "@/lib/financials/budgets/currentUser";
import { USERS } from "@/lib/users";
import { titleCase } from "@/lib/email/portalEmail";
import { submitterFullName, submitterInitials } from "@/lib/checkRequests/initials";
import { loadPrepaids, prepaidSummary, refreshPrepaidView, TRUE_UP_MIN } from "@/lib/financials/prepaids/load";
import { updatePrepaidDoc, withInvoices, type PrepaidDoc } from "@/lib/financials/prepaids/store";
import { readBillFile, parcelIndex, type TaxInvoice, BILL_READER_VERSION } from "@/lib/financials/prepaids/billFiles";
import { monthlyStatements } from "@/lib/financials/operating-statements/mappingStore";
import { listJSON } from "@/lib/storage";
import {
  jeRows, monthKey, scheduleJe, trueUpJe, defaultCoverage, PREPAID_ACCOUNT, DEFAULT_EXPENSE,
  type JeLine, type PrepaidBill, type PrepaidKind,
} from "@/lib/financials/prepaids/schedule";
import { logAudit } from "@/lib/audit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

const yearOf = (v: unknown) => { const y = Number(v); return y >= 2020 && y <= 2100 ? y : new Date().getFullYear(); };
const ACCT = /^\d{4}-\d{4}$/;
const YM = /^\d{4}-\d{2}$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function who() {
  const id = await actingAsUser().catch(() => null);
  const name = id ? submitterFullName(titleCase(USERS[id as keyof typeof USERS]?.label ?? id)) : "Portal";
  return { id, name, initials: submitterInitials(name) || "RL" };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const year = yearOf(url.searchParams.get("year"));
  try {
    if (url.searchParams.get("summary")) return NextResponse.json(await prepaidSummary(year));
    // The bills already read for the year, so Pull Bills reads only new files.
    if (url.searchParams.get("bills")) {
      const docs = (await listJSON("prepaid-bills", { fresh: true }).catch(() => [])) as PrepaidDoc[];
      const read = docs.flatMap((d) => (d?.invoices ?? []).filter((i) => i.taxYear === year && i.read !== "unread" && (i.v ?? 1) >= BILL_READER_VERSION).map((i) => i.id.split("#")[0]));
      return NextResponse.json({ year, read: [...new Set(read)] });
    }
    const me = await who();
    const stale = url.searchParams.get("staleBefore") || undefined;
    return NextResponse.json(await loadPrepaids(year, url.searchParams.get("key") || undefined, { staleBefore: stale, by: me.name }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}

function cleanBill(raw: Partial<PrepaidBill>, by: string): PrepaidBill | string {
  const kind: PrepaidKind = raw.kind === "ins" ? "ins" : "ret";
  const amount = Math.round(Number(raw.amount) * 100) / 100;
  if (!(amount > 0)) return "Enter the bill's amount.";
  const paidOn = String(raw.paidOn ?? "");
  if (!DATE.test(paidOn)) return "Enter the date it was paid.";
  const description = String(raw.description ?? "").trim().slice(0, 80) || (kind === "ins" ? "Insurance" : "Real estate taxes");
  const cov = defaultCoverage(kind, description, paidOn);
  const coverFrom = YM.test(String(raw.coverFrom ?? "")) ? String(raw.coverFrom) : cov.coverFrom;
  const months = Math.min(36, Math.max(1, Math.round(Number(raw.months) || cov.months)));
  const expenseAccount = ACCT.test(String(raw.expenseAccount ?? "")) ? String(raw.expenseAccount) : DEFAULT_EXPENSE[kind];
  const prepaidAccount = ACCT.test(String(raw.prepaidAccount ?? "")) ? String(raw.prepaidAccount) : PREPAID_ACCOUNT[kind];
  const at = new Date().toISOString();
  return {
    id: String(raw.id || `b-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`),
    kind, description, amount, paidOn, coverFrom, months, expenseAccount, prepaidAccount,
    paymentId: raw.paymentId ?? null,
    exportedThrough: raw.exportedThrough ?? null,
    note: raw.note ? String(raw.note).slice(0, 200) : undefined,
    auto: false,
    createdBy: raw.createdBy ?? by, createdAt: raw.createdAt ?? at, updatedBy: by, updatedAt: at,
  };
}

export async function POST(req: Request) {
  const me = await who();
  const body = await req.json().catch(() => ({}));
  const action = String(body.action ?? "");
  const key = String(body.key ?? "");
  try {
    if (action === "save") {
      const bill = cleanBill(body.bill ?? {}, me.name);
      if (typeof bill === "string") return NextResponse.json({ error: bill }, { status: 400 });
      await updatePrepaidDoc(key, (d) => {
        const old = d.bills.find((b) => b.id === bill.id);
        // A change to what the bill covers re-opens months already sent.
        const moved = old && (old.amount !== bill.amount || old.coverFrom !== bill.coverFrom || old.months !== bill.months);
        const next = { ...bill, exportedThrough: moved ? null : old?.exportedThrough ?? bill.exportedThrough ?? null, createdBy: old?.createdBy ?? bill.createdBy, createdAt: old?.createdAt ?? bill.createdAt };
        return { ...d, bills: old ? d.bills.map((b) => (b.id === bill.id ? next : b)) : [...d.bills, next] };
      });
      await logAudit({ event: "prepaids.save", user: me.id ?? me.name, ip: null, detail: `${key} · ${bill.description} · $${bill.amount}` }).catch(() => undefined);
    } else if (action === "delete") {
      const id = String(body.id ?? "");
      await updatePrepaidDoc(key, (d) => {
        const gone = d.bills.find((b) => b.id === id);
        // An automatic bill removed stays removed (its payment set aside).
        const dismissed = gone?.paymentId ? [...new Set([...d.dismissed, gone.paymentId])] : d.dismissed;
        return { ...d, bills: d.bills.filter((b) => b.id !== id), dismissed };
      });
      await logAudit({ event: "prepaids.delete", user: me.id ?? me.name, ip: null, detail: `${key} · ${id}` }).catch(() => undefined);
    } else if (action === "dismiss") {
      const pid = String(body.paymentId ?? "");
      await updatePrepaidDoc(key, (d) => ({ ...d, dismissed: [...new Set([...d.dismissed, pid])] }));
    } else if (action === "unexport") {
      const id = String(body.id ?? "");
      await updatePrepaidDoc(key, (d) => ({ ...d, bills: d.bills.map((b) => (b.id === id ? { ...b, exportedThrough: null } : b)) }));
    } else if (action === "bills") {
      return pullBills(yearOf(body.year), Array.isArray(body.files) ? body.files : [], me);
    } else if (action === "export") {
      return exportImport(yearOf(body.year), key || null, me, body.part === "trueups" ? "trueups" : "schedule");
    } else {
      return NextResponse.json({ error: "Unknown action." }, { status: 400 });
    }
    // Rebuild the one property just changed; every other view is kept.
    if (key) await refreshPrepaidView(key, yearOf(body.year), me.name).catch(() => null);
    return NextResponse.json(await loadPrepaids(yearOf(body.year), undefined, { by: me.name, budgetMs: 60_000 }));
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 503 });
  }
}

/**
 * The Skyline import (a machine import — bare, positional, never themed): per
 * property, the true-up owed through the last posted month, then every bill's
 * months still to come. Bills remember the months sent, and the true-up is
 * recorded until a GL import shows it, so a second export never books twice.
 */
/** Two imports, two jobs (owner): the SCHEDULE books every recorded bill's
 *  months still to come — run when new bills come in; the TRUE-UPS correct
 *  months already posted that the GL booked off the schedule. */
async function exportImport(year: number, key: string | null, me: { id: string | null; name: string; initials: string }, part: "schedule" | "trueups") {
  const view = await loadPrepaids(year, key ?? undefined, { by: me.name, budgetMs: 60_000 });
  const lines: JeLine[] = [];
  const at = new Date().toISOString();
  let props = 0;
  const touched: string[] = [];
  for (const p of view.properties) {
    const before = lines.length;
    const postedIdx = year * 12 + p.through - 1;
    const throughYm = monthKey(postedIdx);
    const trueUps: { kind: PrepaidKind; amount: number }[] = [];
    for (const kind of ["ret", "ins"] as PrepaidKind[]) {
      const k = p.kinds[kind];
      if (part !== "trueups" || !k || !k.hasBills || k.pendingTrueUp || p.through < 1 || Math.abs(k.trueUp) < TRUE_UP_MIN) continue;
      lines.push(...trueUpJe(p.key, kind, k.trueUp, throughYm, k.expenseAccount, k.prepaidAccount));
      trueUps.push({ kind, amount: k.trueUp });
    }
    const sched = part === "schedule" ? scheduleJe(p.key, p.bills.filter((b) => !b.escrow), postedIdx) : { lines: [] as JeLine[], through: {} as Record<string, string> };
    lines.push(...sched.lines);
    if (lines.length === before) continue;
    props++;
    touched.push(p.key);
    await updatePrepaidDoc(p.key, (d) => ({
      ...d,
      bills: d.bills.map((b) => (sched.through[b.id] ? { ...b, exportedThrough: sched.through[b.id] } : b)),
      trueUps: [...d.trueUps, ...trueUps.map((t) => ({ ...t, through: throughYm, at, by: me.name }))],
    }));
  }
  for (const k of touched) await refreshPrepaidView(k, year, me.name).catch(() => null);
  if (!lines.length) return NextResponse.json({ error: `${part === "trueups" ? "No true-ups due — every posted month ties to the schedule, or its true-up is already sent." : "Nothing new to schedule — every bill's months are already in a Skyline import."}` }, { status: 409 });
  const ws = XLSX.utils.aoa_to_sheet(jeRows(lines, me.initials));
  ws["!cols"] = [{ wch: 6 }, { wch: 7 }, { wch: 12 }, { wch: 4 }, { wch: 11 }, { wch: 26 }, { wch: 9 }, { wch: 12 }];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Sheet1");
  const buf = XLSX.write(wb, { type: "array", bookType: "xlsx" }) as ArrayBuffer;
  await logAudit({ event: "prepaids.export", user: me.id ?? me.name, ip: null, detail: `${year} · ${key ?? "all"} · ${props} properties · ${lines.length} lines` }).catch(() => undefined);
  return new NextResponse(new Uint8Array(buf), { headers: {
    "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "Content-Disposition": `attachment; filename="Prepaid ${part === "trueups" ? "True-ups" : "Amortization Schedule"} ${year}.xlsx"`,
  } });
}


/**
 * PULL BILLS — the tax bills the page read from the share drive (the text of
 * each PDF, its own or OCR'd in the browser). Each is placed on its property
 * by the parcel in its file name, its amounts read off the page, and kept on
 * the property's prepaid record; an automatic bill it paid takes its name and
 * months. A re-read of the same file replaces it.
 */
async function pullBills(year: number, files: { path?: string; text?: string; saved?: string }[], me: { id: string | null; name: string }) {
  const at = new Date().toISOString();
  const index = parcelIndex();
  const maps = await monthlyStatements();
  const keyFor = (code: string) => maps.find((m) => m.key === code)?.key ?? maps.find((m) => m.propertyCode === code)?.key ?? null;
  const byKey = new Map<string, TaxInvoice[]>();
  const unplaced: string[] = [];
  let unread = 0;
  for (const f of files.slice(0, 40)) {
    const path = String(f.path ?? "").slice(0, 400);
    if (!path) continue;
    const invs = readBillFile({ path, text: String(f.text ?? "").slice(0, 40_000), saved: typeof f.saved === "string" ? f.saved : null }, year, me.name, at, index);
    if (!invs) { unplaced.push(path); continue; }
    for (const inv of invs) {
      const key = keyFor(inv.code);
      if (!key) { unplaced.push(path); continue; }
      if (inv.read === "unread") unread++;
      byKey.set(key, [...(byKey.get(key) ?? []), inv]);
    }
  }
  for (const [key, invs] of byKey) {
    await updatePrepaidDoc(key, (d) => {
      const ids = new Set(invs.map((i) => i.id));
      return withInvoices({ ...d, invoices: [...(d.invoices ?? []).filter((i) => !ids.has(i.id)), ...invs] });
    });
    await refreshPrepaidView(key, year, me.name).catch(() => null);
  }
  const read = [...byKey.values()].reduce((s, l) => s + l.length, 0);
  if (read) await logAudit({ event: "prepaids.bills", user: me.id ?? me.name, ip: null, detail: `${read} bills read for ${year}` }).catch(() => undefined);
  return NextResponse.json({ read, unread, unplaced: [...new Set(unplaced)] });
}
