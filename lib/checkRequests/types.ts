// CHECK REQUESTS (owner, 12/2026: "can we add check requests as a feature? …
// improve it to fit the style of our other deliverables"). The team's "Request
// for Check" workbook rebuilt: an entity, a vendor (Skyline's vendor # + name +
// address), lines coded entity / account / sub-account, a purpose, prepared /
// approved — drawn as a PDF in the portal's invoice look (`pdf.ts`). Pure and
// client-safe: the page and the routes share it.

export type CheckRequestLine = {
  /** The line's DESCRIPTION ("Remb PGW 11/30/25"). Its invoice # is the
   *  request's own number, never typed. (Field name kept for stored data.) */
  invoice: string;
  /** Entity the line is coded to — usually the request's own. */
  entity: string;
  account: string;   // "6110"
  sub: string;       // "8501"
  amount: number;
};

/** A file attached to a request — the invoice, a quote, a W-9 — uploaded
 *  straight to Blob (`check-requests/`) and appended to the request's PDF, so
 *  AvidXchange gets ONE PDF with its backup (owner, 12/2026: "allow user to
 *  attach files to check request submissions"). PDFs and images only — the
 *  two kinds that can ride inside a PDF. */
export type JournalLine = { side: "DR" | "CR"; account: string; amount: number };

export type InterestBackup = {
  year: number;
  /** "transfer" = the interest moved to operating; "fee" = LIK's fee on it. */
  kind: "transfer" | "fee";
  last4: string;
  account: string;   // "SD Account - NI LLC"
  entity: string;
  /** Interest credited Jan–Dec. */
  months: (number | null)[];
  interest: number;
  uo: number;
  hasUo: boolean;
  income: number;
  feePct: number | null;
  fee: number | null;
  amount: number;
};

export type CheckRequestAttachment = {
  url: string;
  name: string;
  contentType: string;
  size: number;
  uploadedAt: string;
  uploadedBy: string | null;
};

export const ATTACHMENT_TYPES = ["application/pdf", "image/jpeg", "image/png"];

export const CASH_ACCOUNTS = [1, 2, 3, 4] as const;
export type CashAccount = (typeof CASH_ACCOUNTS)[number];
/** A cash account # from anything — 1 unless it is 2, 3 or 4. */
export const cashAccountOf = (v: unknown): CashAccount => {
  const n = Number(v);
  return (CASH_ACCOUNTS as readonly number[]).includes(n) ? (n as CashAccount) : 1;
};

export type CheckRequest = {
  id: string;
  /** CR + entity + MMYY + sequence, like the other invoice numbers (PR / AE /
   *  CC + property + MMYY) — CR7010122601. Older requests keep the hyphenated
   *  form they were issued under (CR7010-1226-01). */
  number: string;
  entity: string;        // "7010"
  entityName: string;    // "Parkwood"
  vendorCode: string;    // Skyline's vendor # ("SH003")
  vendorName: string;
  vendorAddress: string; // multi-line
  dueDate: string;       // YYYY-MM-DD
  poNumber: string;
  purpose: string;
  /** Which of the four cash accounts pays it — 1 (the default) to 4 (owner,
   *  12/2026). Absent on requests saved before; an imported past one has none. */
  cashAccount?: CashAccount;
  lines: CheckRequestLine[];
  total: number;
  /** Backup appended to the request's PDF (`withAttachments.ts`). */
  attachments?: CheckRequestAttachment[];
  preparedBy: string | null;
  /** pending (saved, not yet at AvidXchange) → sent. Absent = pending.
   *  Approval happens IN AvidXchange (owner: "send them right to avid to
   *  follow that workflow of approvals in avid"). */
  status?: CheckRequestStatus;
  /** Kept for requests saved before the approval step was dropped. */
  approvedBy?: string;
  sentAt?: string | null;
  /** Where a past request came from — the workbook and sheet in Marie's
   *  Check Requests folder (`legacy.ts`). Never sent to AvidXchange. */
  importedFrom?: { file: string; sheet: string; folder?: string; at: string; by: string | null };
  /** When Marie was emailed this request — Randy's are copied to her
   *  (notifyMarie.ts), once each. */
  notifiedMarieAt?: string;
  /** Made by the portal, not typed — "mgmt-fee-interest" (the year's fee on
   *  interest income, drafted for review). Its task owner (Randy) may change
   *  and send it though someone else's login created it. */
  origin?: string;
  /** The journal entry the request books, printed at the foot of its PDF —
   *  Marie's DR / CR (owner, 12/2026: "add the debit and credit account
   *  numbers to those check requests at the bottom"). */
  journal?: JournalLine[];
  /** A calculation-backup page appended to the PDF — the month-by-month
   *  interest behind a management-fee-on-interest request. */
  interestBackup?: InterestBackup;
  createdAt: string;
  updatedAt: string;
};

export type Vendor = {
  code: string;
  name: string;
  address: string;
  /** "skyline" = from the imported Skyline vendor list; "typed" = learned
   *  from a check request someone saved. */
  source: "skyline" | "typed";
  phone?: string;
  /** The GL account Skyline codes this vendor to by default ("6990-8502") —
   *  it fills an empty coding line when the vendor is picked. */
  defaultAccount?: string;
  /** Skyline's "Got W-9" — and whether a Tax ID is on file there. The Tax ID
   *  ITSELF is never read or stored (taxpayer IDs are kept out of the portal;
   *  see the 1099 Register). */
  w9?: boolean;
  tinOnFile?: boolean;
  /** Skyline class "1Time" — a one-time vendor. */
  oneTime?: boolean;
};

/** past = one of Marie's requests from before the portal, imported for reference. */
export type CheckRequestStatus = "pending" | "sent" | "past";
export const statusOf = (r: Pick<CheckRequest, "status">): CheckRequestStatus => (r.status === "sent" || r.status === "past" ? r.status : "pending");

export const cents = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
export const requestTotal = (lines: CheckRequestLine[]) => cents(lines.reduce((s, l) => s + (Number(l.amount) || 0), 0));
export const glAccount = (l: Pick<CheckRequestLine, "account" | "sub">) =>
  [l.account.trim(), l.sub.trim()].filter(Boolean).join("-");

/** A request number someone typed (owner: "allow user to override check
 *  request number" — a voided request resubmitted as CR7010122601A): letters,
 *  digits and hyphens, at most 20 (Skyline's invoice # holds 20). Null if not. */
export function cleanRequestNumber(v: unknown): string | null {
  const s = typeof v === "string" ? v.trim().toUpperCase() : "";
  return /^[A-Z0-9][A-Z0-9-]{0,19}$/.test(s) ? s : null;
}

/** The first of `n`, `nA`, `nB` … not already used. */
export function freeVariant(n: string, used: Iterable<string>): string {
  const taken = new Set([...used].map((u) => u.toUpperCase()));
  if (!taken.has(n.toUpperCase())) return n;
  for (const c of "ABCDEFGHIJKLMNOPQRSTUVWXYZ") if (!taken.has(`${n}${c}`.toUpperCase())) return `${n}${c}`;
  return n;
}

/** The next number for an entity and month: CR7010-1226-01, -02 … */
export function nextRequestNumber(entity: string, dateISO: string, existing: string[], onFile?: string[]): string {
  const mmyy = `${dateISO.slice(5, 7)}${dateISO.slice(2, 4)}`;
  const base = `CR${entity.trim().toUpperCase()}${mmyy}`;
  // The sequence runs on the requests ON FILE; a number since deleted (a
  // voided request) is re-issued with A, B … on the end, so a resubmit reads
  // as a redo (owner: "instead of changing the number put an A").
  const seq = (onFile ?? existing).filter((n) => n.startsWith(base) && /^\d{2}$/.test(n.slice(base.length))).map((n) => Number(n.slice(base.length)) || 0);
  return freeVariant(`${base}${String(Math.max(0, ...seq) + 1).padStart(2, "0")}`, existing);
}

const fold = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Vendors matching what was typed, best first: an exact vendor #, then the
 *  # or name starting with it, then a word of the name starting with it, then
 *  anywhere in the name or address. */
export function searchVendors(vendors: Vendor[], q: string, limit = 12): Vendor[] {
  const want = fold(q);
  if (!want) return [];
  const code = q.trim().toLowerCase();
  const scored: { v: Vendor; s: number }[] = [];
  for (const v of vendors) {
    const c = v.code.toLowerCase(), n = fold(v.name);
    let s = 0;
    if (c === code) s = 100;
    else if (c.startsWith(code)) s = 80;
    else if (n.startsWith(want)) s = 70;
    else if (n.split(" ").some((w) => w.startsWith(want))) s = 55;
    else if (n.includes(want)) s = 40;
    else if (fold(v.address).includes(want)) s = 10;
    if (s) scored.push({ v, s });
  }
  return scored
    .sort((a, b) => b.s - a.s || a.v.name.localeCompare(b.v.name))
    .slice(0, limit)
    .map((x) => x.v);
}

/** Skyline's list and the typed vendors together, one per vendor #. A vendor
 *  someone typed fills in what the list lacks (an address) but never renames a
 *  Skyline vendor. */
export function mergeVendors(skyline: Vendor[], typed: Vendor[]): Vendor[] {
  const by = new Map<string, Vendor>();
  for (const v of skyline) by.set(v.code.toUpperCase(), v);
  for (const v of typed) {
    const k = v.code.toUpperCase();
    const s = by.get(k);
    if (!s) by.set(k, v);
    else if (!s.address && v.address) by.set(k, { ...s, address: v.address });
  }
  return [...by.values()];
}

/** Rows of Skyline's vendor list (any sheet as a grid of cells) → vendors.
 *  Read by the HEADINGS — a vendor # column ("Vendor", "Vendor #", "Code",
 *  "Key") and a name column; address / city / state / zip columns are joined
 *  where present. With no heading row, a first column that looks like a vendor
 *  # (letters + digits, no spaces) beside a name is taken. */
export function vendorsFromRows(rows: unknown[][]): { vendors: Vendor[]; skipped: number } {
  const listing = vendorsFromApListing(rows);
  if (listing) return listing;
  const txt = (c: unknown) => (c == null ? "" : String(c)).replace(/\s+/g, " ").trim();
  const grid = rows.map((r) => (r ?? []).map(txt));
  const isCodeHead = (s: string) => /^(vendor|payee)?\s*(#|no\.?|num(ber)?|code|id|key)$/i.test(s) || /^vendor$/i.test(s);
  const isNameHead = (s: string) => /name/i.test(s);
  let head = -1, codeCol = -1, nameCol = -1;
  for (let r = 0; r < Math.min(grid.length, 25) && head < 0; r++) {
    const c = grid[r].findIndex(isCodeHead);
    const n = grid[r].findIndex((s, i) => i !== c && isNameHead(s));
    if (c >= 0 && n >= 0) { head = r; codeCol = c; nameCol = n; }
  }
  const out = new Map<string, Vendor>();
  let skipped = 0;
  const codeLike = (s: string) => /^[A-Za-z0-9][A-Za-z0-9&.\-_]{1,14}$/.test(s) && /\d|^[A-Z]{3,}$/.test(s);
  if (head >= 0) {
    const h = grid[head];
    const col = (re: RegExp) => h.findIndex((s) => re.test(s));
    const addrCols = h.map((s, i) => (/address|addr|street/i.test(s) ? i : -1)).filter((i) => i >= 0);
    const city = col(/^city/i), state = col(/^st(ate)?$/i), zip = col(/zip|postal/i);
    for (const row of grid.slice(head + 1)) {
      const code = row[codeCol] ?? "", name = row[nameCol] ?? "";
      if (!code && !name) continue;
      if (!code || !name || isCodeHead(code)) { skipped++; continue; }
      const street = addrCols.map((i) => row[i]).filter(Boolean).join("\n");
      const csz = [row[city], [row[state], row[zip]].filter(Boolean).join(" ")].filter(Boolean).join(", ");
      out.set(code.toUpperCase(), { code, name, address: [street, csz].filter(Boolean).join("\n"), source: "skyline" });
    }
  } else {
    for (const row of grid) {
      const [code = "", name = ""] = row;
      if (!code && !name) continue;
      if (!codeLike(code) || !name || codeLike(name)) { skipped++; continue; }
      out.set(code.toUpperCase(), { code, name, address: row.slice(2).filter(Boolean).join("\n"), source: "skyline" });
    }
  }
  return { vendors: [...out.values()], skipped };
}

/** One account in the chart a check request codes to — every account any
 *  imported GL has named (codes are the same across properties), `used` when
 *  the entity's own GL carries it. */
export type AccountOption = { account: string; name: string; used: boolean };

/** Split "6220-8502" / "62208502" / "6220" into account + sub. */
export function splitAccount(s: string): { account: string; sub: string } | null {
  const t = s.trim();
  let m = t.match(/^(\d{4})\s*[-.\s]?\s*(\d{4})$/);
  if (m) return { account: m[1], sub: m[2] };
  m = t.match(/^(\d{4})$/);
  return m ? { account: m[1], sub: "" } : null;
}

/** Accounts matching what was typed — a number ("6220", "6220-85") or words
 *  of the name ("building maint") — the entity's own accounts first. */
export function searchAccounts(chart: AccountOption[], q: string, limit = 10): AccountOption[] {
  const t = q.trim().toLowerCase();
  if (!t) return [];
  const digits = t.replace(/[^0-9]/g, "");
  const words = t.split(/[^a-z0-9&]+/).filter((w) => w && !/^\d+$/.test(w));
  const scored: { a: AccountOption; s: number }[] = [];
  for (const a of chart) {
    const code = a.account.replace(/-/g, "");
    const name = a.name.toLowerCase();
    let s = 0;
    if (digits && /^[\d\s-]+$/.test(t)) {
      if (code === digits) s = 100;
      else if (code.startsWith(digits)) s = 80;
    } else if (words.length && words.every((w) => name.includes(w))) {
      s = name.startsWith(words[0]) ? 70 : name.split(/[^a-z0-9&]+/).some((x) => x.startsWith(words[0])) ? 60 : 45;
      if (digits && !code.startsWith(digits)) s = 0;
    }
    if (s) scored.push({ a, s: s + (a.used ? 10 : 0) });
  }
  return scored
    .sort((x, y) => y.s - x.s || x.a.account.localeCompare(y.a.account))
    .slice(0, limit)
    .map((x) => x.a);
}

/** Skyline's "AP Vendor Listing Report" exported to Excel: a heading row
 *  ("Vendor Key", "Vendor Name", "Phone Number", "Default Account", "Got W-9",
 *  "Class" — "Tax ID" on the row under it), then each vendor as a block — the
 *  key and name on its first row, the address down the name column, a blank
 *  row after. Columns are found by their headings, never by position. Null
 *  when the rows are not that report. The Tax ID column is only tested for
 *  being filled; its value is never copied. */
const TIN_SHAPE = /^\d{2}-?\d{7}$|^\d{3}-?\d{2}-?\d{4}$/;

export function vendorsFromApListing(rows: unknown[][]): { vendors: Vendor[]; skipped: number } | null {
  const txt = (c: unknown) => (c == null ? "" : String(c)).replace(/\s+/g, " ").trim();
  const grid = rows.map((r) => (r ?? []).map(txt));
  const head = grid.findIndex((r) => r.some((c) => /^vendor key$/i.test(c)) && r.some((c) => /^vendor name$/i.test(c)));
  if (head < 0) return null;
  const h = grid[head], h2 = grid[head + 1] ?? [];
  const col = (row: string[], re: RegExp) => row.findIndex((c) => re.test(c));
  const kC = col(h, /^vendor key$/i), nC = col(h, /^vendor name$/i);
  const phC = col(h, /^phone/i), acC = col(h, /^default account$/i), w9C = col(h, /w-?9/i);
  const clC = col(h, /^class$/i) >= 0 ? col(h, /^class$/i) : col(h2, /^class$/i);
  const tinC = col(h2, /^tax id$/i) >= 0 ? col(h2, /^tax id$/i) : col(h, /^tax id$/i);
  const out = new Map<string, Vendor>();
  let skipped = 0;
  let cur: { v: Vendor; lines: string[] } | null = null;
  const close = () => { if (cur) { cur.v.address = cur.lines.join("\n"); out.set(cur.v.code.toUpperCase(), cur.v); cur = null; } };
  for (let i = head + 2; i < grid.length; i++) {
    const r = grid[i];
    const key = (r[kC] ?? "").replace(/^[,\s]+/, ""), name = r[nC] ?? "";
    if (!r.some(Boolean)) { close(); continue; }
    if (key && name && !/^vendor/i.test(key) && !/^user:?$/i.test(key) && !/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(key)) {
      close();
      const acct = acC >= 0 ? (r[acC] ?? "") : "";
      cur = {
        v: {
          code: key, name, address: "", source: "skyline",
          phone: phC >= 0 && r[phC] ? r[phC] : undefined,
          defaultAccount: /^\d{4}-\d{4}$/.test(acct) ? acct : undefined,
          w9: w9C >= 0 ? /^yes$/i.test(r[w9C] ?? "") : undefined,
          // Crystal prints the Tax ID a column off its heading, so look either
          // side of it, and only for the SHAPE of a TIN — the value is never kept.
          tinOnFile: tinC >= 0 ? [tinC - 1, tinC, tinC + 1].some((c) => TIN_SHAPE.test(r[c] ?? "")) : undefined,
          oneTime: clC >= 0 ? /^1\s*time$/i.test(r[clC] ?? "") : undefined,
        },
        lines: [],
      };
    } else if (cur && !key && name && r.filter(Boolean).length === 1) {
      cur.lines.push(name);
    } else if (key || name) {
      skipped++;
    }
  }
  close();
  return { vendors: [...out.values()], skipped };
}

/** The invoice number(s) Marie put on a request imported from her workbooks —
 *  how Skyline knows it (owner: "they should follow what was on the old
 *  invoice names"). Its lines' INVOICE # cells, distinct, in order. */
export function legacyInvoiceNumber(r: Pick<CheckRequest, "lines">): string {
  const seen: string[] = [];
  for (const l of r.lines) { const v = l.invoice.trim(); if (v && v !== "-" && !seen.includes(v)) seen.push(v); }
  return seen.join(" · ");
}

/** A request with its number as it is known: an imported one by its old
 *  invoice number (a CR number only where the sheet carried none). */
export function withKnownNumber<T extends CheckRequest>(r: T): T {
  if (r.status !== "past") return r;
  const legacy = legacyInvoiceNumber(r);
  return legacy ? { ...r, number: legacy } : r;
}
