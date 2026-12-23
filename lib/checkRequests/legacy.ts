// Marie's past check requests — the "REQUEST FOR CHECK" workbooks in
// Data\Accounting\Check Requests (owner, 12/2026: "prepopulate the check
// requests page with these should she want to reference from the past"). One
// request per SHEET (a workbook can hold several). The template is read by its
// LABELS, never by fixed cells — the layout drifted over the years. Pure: the
// import route reads each sheet into a grid (SheetJS, raw values, dates as
// Date) and hands it here.

import { cents, type CheckRequestLine } from "./types";

export type LegacyRequest = {
  entity: string;
  entityName: string;
  vendorCode: string;
  vendorName: string;
  vendorAddress: string;
  dueDate: string;      // YYYY-MM-DD or ""
  date: string;         // the request's DATE, YYYY-MM-DD or ""
  poNumber: string;
  purpose: string;
  preparedBy: string;
  approvedBy: string;
  lines: CheckRequestLine[];
  total: number;
};

type Cell = unknown;
const text = (v: Cell): string => (v instanceof Date ? isoDate(v) : v == null ? "" : String(v).replace(/\s+/g, " ").trim());
const norm = (v: Cell) => text(v).toUpperCase().replace(/\s+/g, "").replace(/[:.]/g, "");
const isBlank = (v: Cell) => { const t = text(v); return !t || t === "-" || t === "$"; };

function isoDate(d: Date): string {
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}
/** A date cell as YYYY-MM-DD: a Date, an Excel serial, or "1/5/2026". */
export function dateOf(v: Cell): string {
  if (v instanceof Date && !isNaN(v.getTime())) return isoDate(v);
  if (typeof v === "number" && v > 20000 && v < 80000) return isoDate(new Date(Date.UTC(1899, 11, 30) + v * 86_400_000));
  const m = text(v).match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2}|\d{4})$/);
  if (!m) return "";
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  return `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}
/** A money cell: a number, or "$ 7,484.00", "(12.00)". */
export function moneyOf(v: Cell): number | null {
  if (typeof v === "number" && isFinite(v)) return v;
  const t = text(v).replace(/[$,\s]/g, "");
  if (!t || t === "-") return null;
  const neg = /^\(.*\)$/.test(t);
  const n = Number(t.replace(/[()]/g, ""));
  return isFinite(n) ? (neg ? -n : n) : null;
}

/** Is this grid a Request for Check? */
export const isCheckRequestSheet = (grid: Cell[][]) =>
  grid.some((r) => r.some((c) => norm(c) === "REQUESTFORCHECK")) && grid.some((r) => r.some((c) => norm(c).startsWith("VENDORNAME")));

export function parseLegacyRequest(grid: Cell[][]): LegacyRequest | null {
  if (!isCheckRequestSheet(grid)) return null;
  const find = (label: string): [number, number] | null => {
    for (let r = 0; r < grid.length; r++) for (let c = 0; c < (grid[r]?.length ?? 0); c++) if (norm(grid[r][c]) === label) return [r, c];
    return null;
  };
  const after = (pos: [number, number] | null, skip: (v: Cell) => boolean = isBlank): Cell => {
    if (!pos) return "";
    const row = grid[pos[0]] ?? [];
    // The next filled cell — unless it is the NEXT LABEL ("ENTITY NAME:"),
    // which means this field was left blank on the sheet.
    for (let c = pos[1] + 1; c < row.length; c++) if (!skip(row[c])) return /:\s*$/.test(text(row[c])) ? "" : row[c];
    return "";
  };

  const entity = text(after(find("ENTITY#"))).toUpperCase();
  const entityName = text(after(find("ENTITYNAME")));
  const vendorCode = text(after(find("VENDOR#"))).toUpperCase();
  const vendorName = text(after(find("VENDORNAME")));

  // The address: beside ADDRESS:, then the lines below in the same column
  // until a blank one.
  const addrAt = find("ADDRESS");
  const address: string[] = [];
  if (addrAt) {
    const row = grid[addrAt[0]] ?? [];
    let col = -1;
    const isLabel = (v: Cell) => /:$/.test(text(v)) || norm(v) === "DUEDATE";
    for (let c = addrAt[1] + 1; c < row.length; c++) if (!isBlank(row[c])) { if (!isLabel(row[c])) col = c; break; }
    if (col >= 0) for (let r = addrAt[0]; r < grid.length && r < addrAt[0] + 6; r++) {
      const v = text(grid[r]?.[col]);
      if (!v) break;
      address.push(v);
    }
  }

  // Due date: beside the label, or the cell under it ("PI" = paid immediately).
  const dueAt = find("DUEDATE");
  let dueDate = dateOf(after(dueAt));
  if (!dueDate && dueAt) dueDate = dateOf(grid[dueAt[0] + 1]?.[dueAt[1]]);

  // The coding table: its header row names the columns; rows run until PO # / TOTAL.
  const lines: CheckRequestLine[] = [];
  const head = grid.findIndex((r) => r.some((c) => norm(c) === "INVOICE#") && r.some((c) => norm(c) === "AMOUNT"));
  if (head >= 0) {
    const h = grid[head];
    const col = (k: string) => h.findIndex((c) => norm(c).startsWith(k));
    const ci = col("INVOICE#"), ce = col("ENTITY"), ca = col("ACCT"), cs = col("SUB"), cm = col("AMOUNT");
    for (let r = head + 1; r < grid.length; r++) {
      const row = grid[r] ?? [];
      if (row.some((c) => norm(c).startsWith("PO#") || norm(c) === "TOTAL")) break;
      // The amount sits at or just after its heading ($ in its own cell).
      let amount: number | null = null;
      for (let c = Math.max(0, cm - 1); c < row.length; c++) { const m = moneyOf(row[c]); if (m != null) amount = m; }
      const invoice = ci >= 0 ? text(row[ci]) : "";
      if (!amount && !invoice) continue;
      const acct = ca >= 0 ? text(row[ca]).replace(/\.0+$/, "") : "";
      const sub = cs >= 0 ? text(row[cs]).replace(/\.0+$/, "") : "";
      const lineEntity = ce >= 0 && !isBlank(row[ce]) ? text(row[ce]).toUpperCase() : entity;
      lines.push({ invoice: invoice === "-" ? "" : invoice, entity: lineEntity, account: acct === "-" ? "" : acct, sub: sub === "-" ? "" : sub, amount: cents(amount ?? 0) });
    }
  }
  const totalRow = grid.find((r) => r.some((c) => norm(c) === "TOTAL"));
  let total = lines.reduce((t, l) => t + l.amount, 0);
  if (totalRow) { const vals = totalRow.map(moneyOf).filter((v): v is number => v != null); if (vals.length) total = vals[vals.length - 1]; }

  const poAt = grid.flatMap((r, ri) => r.map((c, ci) => (norm(c).startsWith("PO#") ? [ri, ci] as [number, number] : null))).find(Boolean) ?? null;
  const po = text(after(poAt, (v) => isBlank(v) || norm(v) === "TOTAL" || moneyOf(v) != null));

  const purposeAt = find("PURPOSEOFPAYMENT");
  const purpose = purposeAt ? (grid[purposeAt[0]] ?? []).slice(purposeAt[1] + 1).map(text).filter(Boolean).join(" ") : "";

  const req: LegacyRequest = {
    entity, entityName, vendorCode, vendorName, vendorAddress: address.join("\n"),
    dueDate, date: dateOf(after(find("DATE"))), poNumber: po,
    purpose, preparedBy: text(after(find("PREPAREDBY"))), approvedBy: text(after(find("APPROVEDBY"))),
    lines: lines.filter((l) => l.amount || l.invoice), total: cents(total),
  };
  // A blank template (the folder keeps a few) is not a request.
  if (!req.vendorName && !req.lines.some((l) => l.amount)) return null;
  return req;
}

/** What makes two check requests THE SAME request, whatever file or path it
 *  came from (owner: "make sure no duplicate check requests get logged"): the
 *  entity, the vendor, the day, the total to the cent, the purpose and every
 *  coding line. Marie's folder keeps copies (a file saved twice, a sheet
 *  copied into the next workbook), so a path can't tell them apart. */
export function requestFingerprint(r: {
  entity: string; vendorCode: string; vendorName: string; day: string;
  total: number; purpose: string; lines: Pick<CheckRequestLine, "account" | "sub" | "amount">[];
}): string {
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "");
  const vendor = r.vendorCode.trim() ? r.vendorCode.trim().toUpperCase() : squash(r.vendorName);
  const lines = r.lines
    .filter((l) => Math.round(l.amount * 100))
    .map((l) => `${l.account.trim()}-${l.sub.trim()}:${Math.round(l.amount * 100)}`)
    .sort().join(",");
  return [r.entity.trim().toUpperCase(), vendor, r.day, Math.round(r.total * 100), squash(r.purpose), lines].join("|");
}
