import "server-only";
import { listFullGls, getTransactions } from "@/lib/financials/operating-statements/statementStore";
import { mergeTransactions } from "@/lib/financials/operating-statements/glAssemble";
import { ALLOC_PCT, PROPERTY_DEFS } from "@/lib/properties/data";
import { newWorkbook, COLOR, FMT, titleBlock, headerBand, footNote } from "@/lib/excel/theme";
import { diffEntries, originOf, groupOrigins, originLabel, type EntryChange, type OriginBook } from "./newEntries";

const MONTH = ["", "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export type NewEntriesReport = {
  year: number;
  newestFile: string;
  newestAt: string;
  priorUploads: number;
  months: number[];
  changes: EntryChange[];
};

/** The newest 2000 upload against every upload before it, for the months
 *  `fromMonth`–`toMonth` (default: every month the earlier uploads covered). */
export async function loadNewEntries(year: number, fromMonth = 1, toMonth = 12, asOf?: string | null): Promise<NewEntriesReport | { error: string }> {
  // `asOf` (a send's time): only the uploads up to it, so a later re-import
  // never changes what an earlier send is shown to have billed.
  const gls = (await listFullGls()).filter((g) => g.key === "2000" && g.year === year && (!asOf || g.uploadedAt <= asOf)).sort((a, b) => (a.uploadedAt < b.uploadedAt ? -1 : 1));
  if (gls.length < 2) return { error: "Only one 2000 GL is on file for that year — nothing to compare it with." };
  const newest = gls[gls.length - 1];
  const prior = gls.slice(0, -1);
  const before = mergeTransactions(await Promise.all(prior.map(async (g) => ({ ...g, transactions: await getTransactions(g.id) }))));
  const now = await getTransactions(newest.id);
  const months = new Set<number>();
  for (let m = fromMonth; m <= toMonth; m++) months.add(m);
  const names = { ...Object.assign({}, ...prior.map((g) => g.names ?? {})), ...(newest.names ?? {}) };
  // Other entities' books a charge can be reclassed from — 2010's (LIK
  // Management) — read the same way: every upload up to the send, newest
  // against the rest.
  const others: OriginBook[] = [];
  for (const key of ["2010"]) {
    const list = (await listFullGls()).filter((g) => g.key === key && g.year === year && (!asOf || g.uploadedAt <= asOf)).sort((a, b) => (a.uploadedAt < b.uploadedAt ? -1 : 1));
    if (!list.length) continue;
    const last = list[list.length - 1];
    const earlier = list.slice(0, -1);
    others.push({
      entity: key,
      before: earlier.length ? mergeTransactions(await Promise.all(earlier.map(async (g) => ({ ...g, transactions: await getTransactions(g.id) })))) : {},
      now: await getTransactions(last.id),
      names: { ...Object.assign({}, ...list.map((g) => g.names ?? {})) },
    });
  }
  const traced = diffEntries(before, now, months, names).map((c) => ({ ...c, origin: originOf(c, before, now, { names, others }) }));
  const changes = groupOrigins(traced, now, { names, others });
  return { year, newestFile: newest.fileName, newestAt: newest.uploadedAt, priorUploads: prior.length, months: [...months], changes };
}

const suffixOf = (a: string) => a.match(/-(\d{4})$/)?.[1] ?? "";

export async function newEntriesWorkbook(r: NewEntriesReport): Promise<Buffer> {
  const wb = newWorkbook();
  const props = Object.keys(ALLOC_PCT).filter((id) => Object.values(ALLOC_PCT[id] ?? {}).some((p) => p > 0)).sort();
  const nameOf = (id: string) => PROPERTY_DEFS.find((p) => p.id === id)?.name ?? id;

  // Sheet 1 — every entry, new and removed.
  const ws = wb.addWorksheet("New Entries");
  const at = new Date(r.newestAt).toLocaleString("en-US", { timeZone: "America/New_York", dateStyle: "medium", timeStyle: "short" });
  let row = titleBlock(ws, { entity: "2000 LIK Clearing — G&A Allocated Accounts", document: "Entries Added or Removed Since Last Billed", asOf: `${r.newestFile} (imported ${at}) vs the ${r.priorUploads} earlier 2000 imports`, width: 10 });
  const header = ["Status", "Month", "Account", "Account Name", "Date", "Ref", "Vendor", "Description", "Amount", "New or Reclass"];
  headerBand(ws, row, header);
  const first = row + 1;
  for (const c of r.changes) {
    row++;
    const x = ws.getRow(row);
    x.values = [c.status === "new" ? "NEW — added since billed" : "REMOVED — credit", `${MONTH[c.month]} ${r.year}`, c.account, c.accountName, c.date ?? "", c.ref, c.vendor, c.description, c.amount,
      c.origin ? `${c.origin.kind === "balance" ? "Booked against" : "Reclassed from"} ${originLabel(c.origin)}` : c.status === "new" ? "New posting" : ""];
    x.getCell(9).numFmt = FMT.moneyCents;
    // Highlighted: every row here is a prior-period change.
    for (let i = 1; i <= 10; i++) x.getCell(i).fill = { type: "pattern", pattern: "solid", fgColor: { argb: c.status === "removed" ? COLOR.zebra : COLOR.warnTint } };
    x.getCell(1).font = { bold: true, color: { argb: c.status === "removed" ? COLOR.negative : COLOR.warn } };
  }
  row++;
  const tot = ws.getRow(row);
  tot.getCell(8).value = "Net added to the bucket";
  tot.getCell(8).font = { bold: true };
  const net = Math.round(r.changes.reduce((s, c) => s + c.amount, 0) * 100) / 100;
  tot.getCell(9).value = r.changes.length ? { formula: `SUM(I${first}:I${row - 1})`, result: net } : 0;
  tot.getCell(9).numFmt = FMT.moneyCents;
  tot.getCell(9).font = { bold: true };
  footNote(ws, row + 2, "Each entry is compared with every earlier 2000 import for the same month: NEW entries were not in the GL when that month was billed; REMOVED entries were billed and are no longer in the GL (reclassed out or voided). The net is what the late-charge true-up bills, before the hold. New or Reclass: Reclassed from names the income or expense account the charge sat on before (an earlier import, or the other side of the reclass entry); everything else is a new posting.", 10);
  [26, 10, 12, 28, 11, 12, 24, 44, 14, 44].forEach((w, i) => (ws.getColumn(i + 1).width = w));

  // Sheet 2 — the same entries split to each property, as the invoices split them.
  const ps = wb.addWorksheet("By Property");
  let r2 = titleBlock(ps, { entity: "2000 LIK Clearing — G&A Allocated Accounts", document: "New / Removed Entries — Allocated by Property", asOf: r.newestFile, width: 4 + props.length });
  headerBand(ps, r2, ["Month", "Account", "Description", "Amount", ...props.map((p) => `${p}`)]);
  const pFirst = r2 + 1;
  for (const c of r.changes) {
    r2++;
    const x = ps.getRow(r2);
    x.values = [`${MONTH[c.month]} ${r.year}`, c.account, `${c.status === "removed" ? "REMOVED: " : ""}${c.vendor ? c.vendor + " — " : ""}${c.description}`, c.amount,
      ...props.map((p) => Math.round(c.amount * (ALLOC_PCT[p]?.[suffixOf(c.account) as "9301"] ?? 0) * 100) / 100)];
    for (let i = 4; i <= 4 + props.length; i++) x.getCell(i).numFmt = FMT.moneyCents;
  }
  r2++;
  const t2 = ps.getRow(r2);
  t2.getCell(3).value = "Total";
  t2.getCell(3).font = { bold: true };
  for (let i = 4; i <= 4 + props.length; i++) {
    const col = ps.getColumn(i).letter;
    const cached = r.changes.reduce((s, c) => s + (i === 4 ? c.amount : c.amount * (ALLOC_PCT[props[i - 5]]?.[suffixOf(c.account) as "9301"] ?? 0)), 0);
    t2.getCell(i).value = r.changes.length ? { formula: `SUM(${col}${pFirst}:${col}${r2 - 1})`, result: Math.round(cached * 100) / 100 } : 0;
    t2.getCell(i).numFmt = FMT.moneyCents;
    t2.getCell(i).font = { bold: true };
  }
  const legend = ps.getRow(r2 + 2);
  legend.getCell(1).value = props.map((p) => `${p} ${nameOf(p)}`).join(" · ");
  [10, 12, 52, 14, ...props.map(() => 11)].forEach((w, i) => (ps.getColumn(i + 1).width = w));
  return Buffer.from(await wb.xlsx.writeBuffer());
}
