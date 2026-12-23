// PULL BILLS — the real estate tax bills scanned into the share drive
// (`Data\Shared\Real Estate Tax\<year>\…`), read into the Prepaids page
// (owner, 12/2026: "should it pull Real estate tax bills from this folder …
// lets really think how to make this as automated and smart and accurate as
// possible").
//
// The GL says only THAT something was paid into 1920 and how much. The bill
// says which taxing body, the period it covers and its face / discount /
// penalty amounts — what makes the months exact and catches a payment at the
// wrong amount or a bill never paid. The files are named
// "<parcel> - <address>[ - School].pdf", so the NAME places a bill on its
// property (by the parcel numbers the budget already carries) and its body;
// the scan is OCR'd in the browser only for the amounts. Pure.

import { ASSESSED_TAXES, taxBillsFor } from "@/lib/financials/budgets/assessedTaxes";

export type TaxBody = "school" | "county" | "city";

/** A bill as read from one file, for one property (a shared parcel — Kor
 *  Center A/B/C — is one file and a bill per property at its share). */
export type TaxInvoice = {
  /** The file's path under the year folder — the bill's identity. */
  id: string;
  file: string;
  /** The property code the parcel belongs to (ASSESSED_TAXES' code). */
  code: string;
  parcel: string;
  share: number;
  body: TaxBody;
  label: string;
  taxYear: number;
  /** The bill's amounts, this property's share. `face` null = not read. */
  face: number | null;
  discount: number | null;
  penalty: number | null;
  /** First month covered, YYYY-MM, and how many. */
  coverFrom: string;
  months: number;
  /** Paid by the lender from escrow (filed under "Sent to Liberty"). */
  escrow: boolean;
  /** How the amounts were found: the bill's discount / face / penalty all
   *  agreed ("bill"), only one figure near the expected tax ("expected"),
   *  or nothing usable ("unread"). */
  read: "bill" | "expected" | "unread";
  readAt: string;
  readBy: string;
  /** The reader that read it (`BILL_READER_VERSION`) — a bill read by an
   *  older one is read again on the next Pull Bills. */
  v?: number;
  /** When the bill was saved to the share drive (YYYY-MM-DD) — about when
   *  it was received (owner). Dates a bill the lender paid from escrow. */
  receivedOn?: string | null;
};

/** Bump when reading a bill changes, so bills already read are read again
 *  (2: "SCL" in a file name is a SCHOOL bill, a parcel written with an extra
 *  zero is placed by the property code the file name starts with; 5: cents
 *  after a vertical rule — "10280|19" — and a county + township TOTAL). */
export const BILL_READER_VERSION = 5;

const digits = (s: string) => s.replace(/\D/g, "");

/** Every parcel the budget carries, by its digits → the properties on it. */
export function parcelIndex(): Map<string, { code: string; share: number; number: string }[]> {
  const out = new Map<string, { code: string; share: number; number: string }[]>();
  for (const a of ASSESSED_TAXES) for (const p of a.parcels) {
    const k = digits(p.number);
    const list = out.get(k) ?? [];
    if (!list.some((x) => x.code === a.code)) list.push({ code: a.code, share: p.share ?? 1, number: p.number });
    out.set(k, list);
  }
  return out;
}

/** The parcel a file name names — a run of digits and hyphens that is, in
 *  full, a parcel the budget carries (so Building 8's "02-001-002" never
 *  matches inside Building 1's "02-001-002-004-001"). */
export function parcelOf(name: string, index = parcelIndex()): string | null {
  for (const tok of name.match(/\d[\d-]{5,}\d/g) ?? []) {
    const d = digits(tok);
    if (index.has(d)) return d;
  }
  // The share drive names each bill "<property> P# <parcel>", the parcel
  // typed by hand ("3620 P# 02001002-004-0002" — an extra zero). A file that
  // names a property with ONE parcel is that parcel.
  const code = (name.split(/[\\/]/).pop() ?? name).match(/^\s*([0-9A-Z]{4})\b/i)?.[1]?.toUpperCase();
  if (code) {
    const mine = [...index.entries()].filter(([, owners]) => owners.some((o) => o.code === code));
    if (mine.length === 1) return mine[0][0];
  }
  return null;
}

/** Which bill a file is: a school bill says so in its name or folder;
 *  Philadelphia's one bill is the city's; everything else is the county +
 *  township / borough bill. */
export function bodyOf(path: string, parcelDigits: string, text = ""): TaxBody {
  // "SCL" is how the share drive marks a school bill ("3610 P# … - SCL.pdf");
  // the bill itself says "SCHOOL REAL ESTATE TAXES".
  if (/school|\bSCL\b/i.test(path) || /school (real estate|district)/i.test(text)) return "school";
  if (/^\d{9}$/.test(parcelDigits)) return "city";
  return "county";
}

/** Folders that hold no bills to amortize. */
export const SKIP_PATH = /assessment|appeal|notice of|reassess|\.docx?$|\.xlsx?$/i;

/** Months covered: school July–June of the bill year, everything else the
 *  calendar year. */
export function coverageOf(body: TaxBody, taxYear: number): { coverFrom: string; months: number } {
  return body === "school" ? { coverFrom: `${taxYear}-07`, months: 12 } : { coverFrom: `${taxYear}-01`, months: 12 };
}

/** Money on the page, OCR-tolerant: "12,345.67", "12.345,67", "$ 1,234.50". */
export function moneyIn(text: string): number[] {
  const out: number[] = [];
  // Grouped ("33,770.57") or plain ("33770.57" — the Bensalem bills print
  // their amounts with no commas, which the grouped form alone never read).
  for (const m of text.matchAll(/(?<![\d.,])(?:\d{1,3}(?:[,.]\d{3})+|\d+)[.,]\d{2}(?![\d])/g)) {
    const s = m[0];
    const cents = s.slice(-2);
    const whole = digits(s.slice(0, -3));
    const n = Number(`${whole}.${cents}`);
    if (n >= 1 && n < 50_000_000) out.push(n);
  }
  // Bensalem's county / township bills print the cents after a vertical RULE,
  // not a point ("10280|19"), which OCR reads as "|", "}", "]", "/" or "!"
  // (owner, 12/2026: the office buildings' county bills read no amount). A
  // whole part of 3+ digits keeps a date ("06/30/26") out.
  for (const m of text.matchAll(/(?<![\d.,|}\]\/!({\\])(\d{3,8})[|}\]\/!({\\]{1,2}(\d{2})(?![\d])/g)) {
    const n = Number(`${m[1]}.${m[2]}`);
    if (n >= 100 && n < 50_000_000) out.push(n);
  }
  return out;
}

const near = (a: number, b: number, tol = 1.5) => Math.abs(a - b) <= tol;

/** Readings of a scanned figure OCR got wrong in the ways these bills get
 *  wrong: the cents' vertical rule read as a "1" ("34169185" = 34169|85) and
 *  a leading "1" read as a "4" ("44927|00" = 14927.00). Only ever used where
 *  two of a bill's three figures agree, so a bad reading never stands alone. */
export function ocrVariants(text: string): number[] {
  const out: number[] = [];
  for (const m of text.matchAll(/(?<![\d.,])\d[\d|}\]\/!({\\]{4,10}\d(?![\d.,])/g)) {
    const s = m[0];
    const sep = s.match(/^(\d{3,8})[|}\]\/!({\\]{1,2}(\d{2})$/);
    const whole = sep ? sep[1] : /^\d{6,10}$/.test(s) ? s.slice(0, -3) : null;
    const cents = sep ? sep[2] : s.slice(-2);
    if (whole == null) continue;
    for (const w of new Set([whole, whole.startsWith("4") && whole.length >= 4 ? `1${whole.slice(1)}` : whole])) {
      const n = Number(`${w}.${cents}`);
      if (n >= 100 && n < 50_000_000) out.push(n);
    }
  }
  return out;
}

/** The bill's face, discount and penalty. A PA tax bill prints all three
 *  (discount 2% / face / penalty 10% in the counties; Philadelphia's 1%
 *  discount and face), so the figures that agree with each other ARE the bill
 *  — whatever else the page carries (the assessment, the mills, last year's).
 *  TWO of the three agreeing is enough: a face whose discount or penalty is on
 *  the page, or a discount and penalty that agree with each other when the
 *  face itself did not scan. A county + township bill prints each body's
 *  three AND the total's: the total is the bill (a set that is two others
 *  added together; else the set that agrees best, then the one nearest the
 *  expected tax, then the largest). With no agreeing set, the figure nearest
 *  the expected tax, within 40%. */
export function pickBillAmounts(text: string, opts: { discountPct: number; expected?: number | null }): {
  face: number | null; discount: number | null; penalty: number | null; read: TaxInvoice["read"];
} {
  const vals = [...new Set(moneyIn(text))].sort((a, b) => b - a);
  const pool = [...new Set([...vals, ...ocrVariants(text)])];
  const d = opts.discountPct / 100;
  const tol = (v: number) => Math.max(1.5, v * 0.0005);
  const find = (v: number) => pool.filter((x) => near(x, v, tol(v))).sort((a, b) => Math.abs(a - v) - Math.abs(b - v))[0] ?? null;
  const r2c = (n: number) => Math.round(n * 100) / 100;
  type Cand = { face: number; discount: number | null; penalty: number | null; score: number };
  const cands: Cand[] = [];
  const seeds = pool.flatMap((v) => [v, r2c(v / (1 - d)), r2c(v / 1.1)]);
  for (const f0 of seeds) {
    if (f0 < 50 || cands.some((c) => near(c.face, f0, tol(f0)))) continue;
    const face = find(f0), disc = find(f0 * (1 - d)), pen = find(f0 * 1.1);
    const score = (face != null ? 1 : 0) + (disc != null ? 1 : 0) + (pen != null ? 1 : 0);
    if (score < 2) continue;
    // The face as printed where it read; else from the discount, else the penalty.
    const f = face ?? (disc != null ? r2c(disc / (1 - d)) : r2c(pen! / 1.1));
    cands.push({ face: f, discount: disc, penalty: pen, score });
  }
  const top = Math.max(0, ...cands.map((c) => c.score));
  const best0 = cands.filter((c) => c.score === top);
  const faces = cands.map((c) => c.face);
  // The total wins even where a figure of it scanned worse than a column's.
  const total = cands.filter((c) => faces.some((a) => faces.some((b) => a !== b && a !== c.face && b !== c.face && near(a + b, c.face, 2))));
  const exp = opts.expected ?? null;
  const best = (total.length ? total : best0).sort((a, b) =>
    (exp ? Math.abs(a.face - exp) - Math.abs(b.face - exp) : 0) || b.face - a.face)[0] ?? null;
  if (best) return { face: best.face, discount: best.discount ?? r2c(best.face * (1 - d)), penalty: best.penalty, read: "bill" };
  if (exp && exp > 0) {
    const pick = vals.filter((v) => Math.abs(v - exp) <= exp * 0.4).sort((a, b) => Math.abs(a - exp) - Math.abs(b - exp))[0];
    if (pick != null) return { face: pick, discount: r2c(pick * (1 - d)), penalty: null, read: "expected" };
  }
  return { face: null, discount: null, penalty: null, read: "unread" };
}

/** The budget's own name and expected amount (face) for a property's bill. */
export function expectedBill(code: string, body: TaxBody, year: number): { label: string; face: number | null; discountPct: number } {
  const a = ASSESSED_TAXES.find((x) => x.code === code);
  const pct = a?.jurisdiction.discountPct ?? (body === "city" ? 1 : 2);
  const bills = taxBillsFor(code, year);
  const bill = body === "school"
    ? bills.find((b) => /school/i.test(b.label) && !/city/i.test(b.label))
    : bills.find((b) => !/school/i.test(b.label) || /city/i.test(b.label));
  const label = bill?.label ?? (body === "school" ? "School District" : body === "city" ? "City + School District" : "County + Township");
  // taxBillsFor is net of the discount; the bill's face is before it.
  const face = bill ? Math.round(bill.amount / (1 - pct / 100)) : null;
  return { label, face, discountPct: pct };
}

/** One file → a bill per property on its parcel (null: not a tax bill we
 *  can place). `text` is the PDF's text (its own layer, else OCR). */
export function readBillFile(
  file: { path: string; text: string; saved?: string | null }, taxYear: number, by: string, at = new Date().toISOString(), index = parcelIndex(),
): TaxInvoice[] | null {
  const name = file.path.split(/[\\/]/).pop() ?? file.path;
  if (!/\.pdf$/i.test(name) || SKIP_PATH.test(file.path)) return null;
  const parcel = parcelOf(name, index) ?? parcelOf(file.path, index);
  if (!parcel) return null;
  const owners = index.get(parcel)!;
  const body = bodyOf(file.path, parcel, file.text);
  const escrow = /liberty|escrow/i.test(file.path);
  const cov = coverageOf(body, taxYear);
  // The amounts are read for the WHOLE parcel, then split by share.
  const whole = owners.reduce((s, o) => s + (expectedBill(o.code, body, taxYear).face ?? 0) / (o.share || 1), 0) / owners.length;
  const pct = expectedBill(owners[0].code, body, taxYear).discountPct;
  const amt = pickBillAmounts(file.text, { discountPct: pct, expected: whole || null });
  const part = (n: number | null, share: number) => (n == null ? null : Math.round(n * share * 100) / 100);
  return owners.map((o) => ({
    id: owners.length > 1 ? `${file.path}#${o.code}` : file.path,
    file: name,
    code: o.code,
    parcel: o.number,
    share: o.share,
    body,
    label: expectedBill(o.code, body, taxYear).label,
    taxYear,
    face: part(amt.face, o.share),
    discount: part(amt.discount, o.share),
    penalty: part(amt.penalty, o.share),
    ...cov,
    escrow,
    read: amt.read,
    readAt: at,
    readBy: by,
    v: BILL_READER_VERSION,
    receivedOn: /^\d{4}-\d{2}-\d{2}/.test(file.saved ?? "") ? file.saved!.slice(0, 10) : null,
  }));
}

// ─── Bill ↔ payment ──────────────────────────────────────────────────────

export type InvoiceMatch = {
  invoiceId: string;
  /** The recorded bill (a GL payment) it was paid by, if any. */
  billId: string | null;
  /** "face" / "discount" / "penalty" — which amount the payment was; "off" —
   *  paid, but at none of them (a payment at the wrong amount). */
  paidAs: "face" | "discount" | "penalty" | "off" | null;
  paidAmount: number | null;
};

const MONTH_MS = 31 * 86400_000;

/** Match each bill to the GL payment that paid it: the same property and
 *  kind, paid within six months of the bill's year starting (bills go out
 *  early; discounts close at the end of the window), at its discount, face or
 *  penalty to the dollar — or two bills paid by one payment. A payment within
 *  40% of a bill and at none of its amounts is matched as "off". */
export function matchInvoices(
  invoices: TaxInvoice[],
  bills: { id: string; kind: string; amount: number; paidOn: string }[],
): InvoiceMatch[] {
  const pool = bills.filter((b) => b.kind === "ret");
  const used = new Set<string>();
  const out: InvoiceMatch[] = [];
  const window = (inv: TaxInvoice, b: { paidOn: string }) => {
    const start = Date.UTC(inv.taxYear, inv.body === "school" ? 5 : 0, 1) - 3 * MONTH_MS;
    const t = Date.parse(b.paidOn);
    return t >= start && t <= start + 12 * MONTH_MS;
  };
  const amounts = (inv: TaxInvoice) => ([["discount", inv.discount], ["face", inv.face], ["penalty", inv.penalty]] as const)
    .filter((x): x is readonly ["discount" | "face" | "penalty", number] => x[1] != null);
  const read = invoices.filter((i) => i.face != null);
  // Exact single payments first.
  for (const inv of read) {
    for (const [as, amt] of amounts(inv)) {
      const b = pool.find((x) => !used.has(x.id) && window(inv, x) && near(x.amount, amt, 1));
      if (b) { used.add(b.id); out.push({ invoiceId: inv.id, billId: b.id, paidAs: as, paidAmount: b.amount }); break; }
    }
  }
  // Two bills paid by one payment (county + school sent together).
  const open = () => read.filter((i) => !out.some((m) => m.invoiceId === i.id));
  for (const a of open()) {
    if (out.some((m) => m.invoiceId === a.id)) continue;
    for (const c of open()) {
      if (c.id === a.id || out.some((m) => m.invoiceId === c.id)) continue;
      for (const [as] of amounts(a)) {
        const sa = a[as] as number, sc = c[as] as number | null;
        if (sc == null) continue;
        const b = pool.find((x) => !used.has(x.id) && window(a, x) && near(x.amount, sa + sc, 2));
        if (b) {
          used.add(b.id);
          out.push({ invoiceId: a.id, billId: b.id, paidAs: as, paidAmount: sa }, { invoiceId: c.id, billId: b.id, paidAs: as, paidAmount: sc });
          break;
        }
      }
      if (out.some((m) => m.invoiceId === a.id)) break;
    }
  }
  // Paid, but at none of the bill's amounts.
  for (const inv of open()) {
    const face = inv.face!;
    const b = pool.filter((x) => !used.has(x.id) && window(inv, x) && Math.abs(x.amount - face) <= face * 0.4)
      .sort((x, y) => Math.abs(x.amount - face) - Math.abs(y.amount - face))[0];
    if (b) { used.add(b.id); out.push({ invoiceId: inv.id, billId: b.id, paidAs: "off", paidAmount: b.amount }); }
  }
  for (const inv of invoices) if (!out.some((m) => m.invoiceId === inv.id)) out.push({ invoiceId: inv.id, billId: null, paidAs: null, paidAmount: null });
  return out;
}

/** When a bill falls due — the last day its discount or face can be paid
 *  (YYYY-MM), from the budget's calendar. */
export function dueOf(inv: TaxInvoice): string {
  const bills = taxBillsFor(inv.code, inv.taxYear);
  const b = inv.body === "school" ? bills.find((x) => /school/i.test(x.label) && !/city/i.test(x.label)) : bills[0];
  const m = b?.dueMonth ?? (inv.body === "school" ? 8 : inv.body === "city" ? 3 : 4);
  return `${inv.taxYear}-${String(m).padStart(2, "0")}`;
}

/**
 * The bill names and dates the payment it was paid by. A bill the portal
 * recorded itself from the GL (`auto`, never edited by a person) takes the
 * bill's name, coverage and amount; a payment that paid TWO bills becomes
 * two, one per bill, so each is spread over its own months (a county bill
 * over the calendar year, a school bill July–June). A bill a person saved is
 * left as they saved it. Pure.
 */
export function applyInvoicesToBills<B extends { id: string; kind: string; amount: number; paidOn: string; description: string; coverFrom: string; months: number; auto?: boolean; updatedBy?: string; invoiceId?: string | null }>(
  bills: B[], invoices: TaxInvoice[],
): { bills: B[]; matches: InvoiceMatch[] } {
  const matches = matchInvoices(invoices, bills);
  const byBill = new Map<string, InvoiceMatch[]>();
  for (const m of matches) if (m.billId) byBill.set(m.billId, [...(byBill.get(m.billId) ?? []), m]);
  const out: B[] = [];
  for (const b of bills) {
    const ms = byBill.get(b.id);
    const mine = !!b.auto && !b.updatedBy;
    if (!ms?.length || !mine) { out.push(b); continue; }
    const invs = ms.map((m) => ({ m, inv: invoices.find((i) => i.id === m.invoiceId)! }));
    if (invs.length === 1) {
      const { inv } = invs[0];
      out.push({ ...b, description: inv.label, coverFrom: inv.coverFrom, months: inv.months, invoiceId: inv.id });
      continue;
    }
    // One payment, several bills: split it by what each bill was paid at,
    // the last taking the pennies so the parts add to the payment.
    let left = Math.round(b.amount * 100);
    invs.forEach(({ m, inv }, i) => {
      const cents = i === invs.length - 1 ? left : Math.round((m.paidAmount ?? 0) * 100);
      left -= cents;
      out.push({ ...b, id: `${b.id}#${i + 1}`, amount: cents / 100, description: inv.label, coverFrom: inv.coverFrom, months: inv.months, invoiceId: inv.id });
    });
  }
  return { bills: out, matches };
}
