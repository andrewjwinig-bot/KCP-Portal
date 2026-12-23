// A bank's transfer confirmation, read into a Bank Transfer (owner, 12/2026:
// "could i just import the transfer confirmation and you can populate the info
// automatically? … the to and from accounts, date, amount, and the Note to
// self is the description"). Pure: the page hands it the PDF's text — its own
// text layer, or OCR when the PDF was printed through "Adobe PDF" (Type 3
// fonts, unreadable — lib/ocr/pdfOcr.ts) — and gets the fields back.
//
// Chase's confirmation: "Transfer from <name> (...9629)", "Transfer to <name>
// (...1622)", "Amount $10,000.00", "Transfer date Dec 2, 2026", "Note to self
// Payroll Advance", "Transaction number …", and a headline "You've scheduled a
// transfer of $10,000.00 to your <name> (...1622) account." Accounts are found
// by their LAST FOUR in the bank-rec registry — never by name — so the label
// saved is the same one the form's dropdown would have picked.

import { UNIQUE_BANK_ACCOUNTS } from "@/lib/bank-rec/accounts";
import { normalizeOcrText } from "@/lib/financials/bank-balances/parse";

export type ParsedTransfer = {
  date: string | null;          // YYYY-MM-DD
  bankName: string | null;      // the registry's bank ("JPM-Chase")
  fromLabel: string | null;     // "JPM 2010 Operating (x9629)" — the form's label
  toLabel: string | null;
  fromLast4: string | null;     // "9629"
  toLast4: string | null;
  amount: number | null;
  description: string;          // the "Note to self"
  reference: string | null;     // the bank's transaction number
  /** What could not be read, or a figure that disagrees with itself. */
  problems: string[];
};

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function isoDate(s: string): string | null {
  const t = s.trim();
  let m = t.match(/([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (m) {
    const mo = MONTHS[m[1].slice(0, 3).toLowerCase()];
    if (mo) return `${m[3]}-${String(mo).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  m = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{2,4})/);
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  return null;
}

const money = (s: string): number | null => {
  const n = Number(s.replace(/[^0-9.]/g, ""));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

/** The one registry account carrying these last four, else null. */
export function accountByLast4(last4: string) {
  const want = `x${last4}`;
  const hits = UNIQUE_BANK_ACCOUNTS.filter((a) => a.last4 === want);
  return hits.length === 1 ? hits[0] : null;
}
/** The label the form's dropdown saves: "<key> (<last4>)". */
export const accountLabel = (a: { key: string; accountName: string; last4: string }) => `${a.key || a.accountName} (${a.last4})`;

/** The value after a label at the start of a line ("Transfer from  2010 LIK …"). */
function after(lines: string[], label: RegExp): string | null {
  for (const line of lines) {
    const m = line.match(label);
    if (m) {
      const rest = line.slice((m.index ?? 0) + m[0].length).trim();
      if (rest) return rest;
    }
  }
  return null;
}

const last4Of = (s: string | null): string | null =>
  s?.match(/\(\s*\.{2,3}\s*(\d{4})\s*\)/)?.[1] ?? s?.match(/[xX](\d{4})\b/)?.[1] ?? null;

export function parseTransferConfirmation(rawText: string): ParsedTransfer {
  const text = normalizeOcrText(rawText.replace(/…/g, "..."));
  const lines = text.split(/\r?\n/).map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean);
  const problems: string[] = [];

  // Only the confirmation block — the "Transfer Activity" table below it lists
  // earlier transfers, which must never be read as this one.
  const end = lines.findIndex((l) => /transfer activity/i.test(l));
  const head = end >= 0 ? lines.slice(0, end) : lines;

  const fromRaw = after(head, /^transfer\s+from\b:?/i) ?? after(head, /^from(\s+account)?\b:?/i);
  const toRaw = after(head, /^transfer\s+to\b:?/i) ?? after(head, /^to(\s+account)?\b:?/i);
  const amountRaw = after(head, /^amount\b:?/i);
  const dateRaw = after(head, /^(transfer|send\s+on|deliver\s+by|scheduled)\s*date\b:?/i) ?? after(head, /^send\s+on\b:?/i) ?? after(head, /^date\b:?/i);
  const note = after(head, /^(note\s+to\s+self|memo|description)\b:?/i);
  const ref = after(head, /^(transaction|confirmation|reference)\s*(number|no\.?|#)\b:?/i);

  const fromLast4 = last4Of(fromRaw);
  const toLast4 = last4Of(toRaw);
  const from = fromLast4 ? accountByLast4(fromLast4) : null;
  const to = toLast4 ? accountByLast4(toLast4) : null;

  let amount = amountRaw ? money(amountRaw.match(/\$?\s*[\d,]+\.\d{2}/)?.[0] ?? "") : null;
  // The headline states the amount a second time — OCR must agree with itself.
  const headline = head.join(" ").match(/transfer of \$?\s*([\d,]+\.\d{2})/i);
  const headAmt = headline ? money(headline[1]) : null;
  if (amount == null) amount = headAmt;
  else if (headAmt != null && headAmt !== amount) {
    problems.push(`The amount reads two ways ($${amount.toLocaleString("en-US")} and $${headAmt.toLocaleString("en-US")}) — check it`);
  }

  if (!fromRaw) problems.push("No \"Transfer from\" account found");
  else if (!fromLast4) problems.push(`"From" has no account number: ${fromRaw}`);
  else if (!from) problems.push(`From account …${fromLast4} isn't one of our bank accounts`);
  if (!toRaw) problems.push("No \"Transfer to\" account found");
  else if (!toLast4) problems.push(`"To" has no account number: ${toRaw}`);
  else if (!to) problems.push(`To account …${toLast4} isn't one of our bank accounts`);
  if (amount == null) problems.push("No amount found");
  const date = dateRaw ? isoDate(dateRaw) : null;
  if (!date) problems.push("No transfer date found");
  if (from && to && from.bank !== to.bank) problems.push("The two accounts are at different banks");

  return {
    date,
    bankName: (from ?? to)?.bank ?? (/chase/i.test(text) ? "JPM-Chase" : null),
    fromLabel: from ? accountLabel(from) : null,
    toLabel: to ? accountLabel(to) : null,
    fromLast4,
    toLast4,
    amount,
    description: note?.trim() ?? "",
    reference: ref?.match(/[A-Z0-9-]{4,}/i)?.[0] ?? null,
    problems,
  };
}

/** Readable enough to parse without OCR? */
export function confirmationTextReadable(text: string): boolean {
  return /transfer\s+(from|to)/i.test(text) && /amount/i.test(text);
}
