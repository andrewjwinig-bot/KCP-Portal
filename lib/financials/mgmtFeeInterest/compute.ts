// Management fees on interest income — the Liberty Bank accounts (owner,
// 12/2026; "2026 Mgmt Fees on Interest Income.xlsx" rebuilt). Each Liberty
// account's interest credited during the year (Liberty's Credit Interest
// report / the monthly statements), plus the property's U&O discount income
// (GL 9190-8501), is that account's interest income; LIK charges its fee on it
// — 6%, or 4% on NI LLC's security deposits. LIK's own accounts (2010) carry
// no fee: their interest is LIK's. Pure — the page, the API and the Excel all
// call `computeMgmtFeeInterest`.

export type InterestAccount = {
  last4: string;
  /** The entity the account belongs to (the GL its interest posts to). */
  code: string;
  name: string;
  /** LIK's fee on the interest, as a fraction; null = no fee (LIK's own). */
  feePct: number | null;
  /** What happens to the interest. */
  disposition: string;
  /** A Philadelphia U&O property — its U&O discount income (9190-8501) is
   *  part of the fee base. Only 7010, 7300 and 4500 file U&O (owner). */
  uoProperty?: boolean;
};

export const INTEREST_ACCOUNTS: InterestAccount[] = [
  { last4: "x7216", code: "2010", name: "SD Account - All but NI LLC", feePct: null, disposition: "Transfer to 2010 Oper" },
  { last4: "x7448", code: "4000", name: "SD Account - NI LLC", feePct: 0.04, disposition: "Transfer to 4000 Oper" },
  { last4: "x6888", code: "2300", name: "Brookwood", feePct: 0.06, disposition: "Stays in account" },
  { last4: "x9436", code: "7010", name: "Parkwood", feePct: 0.06, disposition: "Stays in account", uoProperty: true },
  { last4: "x8276", code: "2010", name: "Business MM LIK Mgmt", feePct: null, disposition: "Transfer to 2010 Oper" },
  { last4: "x8177", code: "7300", name: "Business MM Revere", feePct: 0.06, disposition: "Stays in account", uoProperty: true },
  { last4: "x8086", code: "4500", name: "Business MM Grays Ferry", feePct: 0.06, disposition: "Stays in account", uoProperty: true },
];

/** The U&O discount income account (`UO.discount` in lib/uo/config.ts). */
export const UO_INCOME_ACCOUNT = "9190-8501";
export const FEE_PAYABLE_TO = "KORM1";

export type MgmtFeeInterestDoc = {
  year: number;
  /** last4 → 12 months of interest CREDITED in that month (Jan–Dec). */
  interest: Record<string, (number | null)[]>;
  /** last4 → the U&O income typed over the GL's figure. */
  uoOverride?: Record<string, number | null>;
  /** last4 → the account's rate, as read off the December statement. */
  rates?: Record<string, number | null>;
  updatedAt?: string | null;
  updatedBy?: string | null;
  lastImport?: { at: string; by: string | null; files: string[]; credits: number } | null;
};

export type AccountResult = InterestAccount & {
  months: (number | null)[];
  interest: number;
  uo: number;
  uoFromGl: number | null;
  uoTyped: boolean;
  hasUo: boolean;
  income: number;
  /** Fee base — null where no fee applies. */
  applicable: number | null;
  fee: number | null;
  /** Months with no interest keyed or imported. */
  missing: number[];
};

export type MgmtFeeInterestResult = {
  year: number;
  accounts: AccountResult[];
  totals: { interest: number; uo: number; income: number; applicable: number; fee: number };
  /** Accounts × months still empty, through `throughMonth`. */
  missing: { last4: string; month: number }[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** `uoFromGl`: last4 → the GL's U&O income for the year (positive = income).
 *  `throughMonth`: months expected so far (12 once December's credit is in). */
export function computeMgmtFeeInterest(doc: MgmtFeeInterestDoc, uoFromGl: Record<string, number | null>, throughMonth = 12): MgmtFeeInterestResult {
  const accounts: AccountResult[] = INTEREST_ACCOUNTS.map((a) => {
    const months = Array.from({ length: 12 }, (_, i) => doc.interest[a.last4]?.[i] ?? null);
    const interest = r2(months.reduce<number>((s, v) => s + (v ?? 0), 0));
    const typed = a.uoProperty ? doc.uoOverride?.[a.last4] : null;
    const gl = a.uoProperty ? uoFromGl[a.last4] ?? null : null;
    const uo = a.uoProperty ? r2(typed ?? gl ?? 0) : 0;
    const income = r2(interest + uo);
    const applicable = a.feePct == null ? null : income;
    const fee = a.feePct == null ? null : r2(income * a.feePct);
    const missing = months.map((v, i) => (v == null && i < throughMonth ? i + 1 : 0)).filter(Boolean);
    return { ...a, months, interest, uo, uoFromGl: gl, uoTyped: typed != null, hasUo: !!a.uoProperty, income, applicable, fee, missing };
  });
  const sum = (f: (a: AccountResult) => number | null) => r2(accounts.reduce((s, a) => s + (f(a) ?? 0), 0));
  return {
    year: doc.year,
    accounts,
    totals: { interest: sum((a) => a.interest), uo: sum((a) => a.uo), income: sum((a) => a.income), applicable: sum((a) => a.applicable), fee: sum((a) => a.fee) },
    missing: accounts.flatMap((a) => a.missing.map((month) => ({ last4: a.last4, month }))),
  };
}

/** Lay interest credits read from an import onto the doc: each account's
 *  credits in a month of the year REPLACE that month (several in one month add). */
export function applyCredits(doc: MgmtFeeInterestDoc, credits: InterestCredit[]): { doc: MgmtFeeInterestDoc; applied: number } {
  const known = new Set(INTEREST_ACCOUNTS.map((a) => a.last4));
  const byCell = new Map<string, number>();
  for (const c of credits) {
    if (!known.has(c.last4) || Number(c.dateISO.slice(0, 4)) !== doc.year) continue;
    const k = `${c.last4}|${Number(c.dateISO.slice(5, 7)) - 1}`;
    byCell.set(k, r2((byCell.get(k) ?? 0) + c.amount));
  }
  const interest = { ...doc.interest };
  for (const [k, v] of Array.from(byCell)) {
    const [last4, m] = k.split("|");
    const row = [...(interest[last4] ?? Array(12).fill(null))];
    row[Number(m)] = v;
    interest[last4] = row;
  }
  return { doc: { ...doc, interest }, applied: byCell.size };
}

export type InterestCredit = { last4: string; dateISO: string; amount: number; source?: string };

// ── Reading the Credit Interest report ─────────────────────────────────────
// Liberty's report (and an export of it) lists each account with its interest
// credits. The account is named by its masked number ("xxxxxx7216", "*7216",
// "x7216", "…7216"); a credit is a line carrying a date, "interest" and an
// amount. Read line by line: an account number sets the account for the lines
// after it, and a line may carry both.

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function dateIn(line: string, year: number): string | null {
  let m = line.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/);
  if (m) {
    const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
    return `${y}-${m[1].padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  m = line.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = line.match(/\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2})(?:,?\s+(\d{4}))?/i);
  if (m) {
    const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
    return `${m[3] ?? year}-${String(mo).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
  }
  return null;
}

function accountIn(line: string): string | null {
  for (const a of INTEREST_ACCOUNTS) {
    const d = a.last4.slice(1);
    if (new RegExp(String.raw`(?:x|\*|…|\.{2,}|#|\d{4,})\s?${d}\b`, "i").test(line)) return a.last4;
    if (new RegExp(String.raw`(?:account|acct)[^\d]{0,12}\d*${d}\b`, "i").test(line)) return a.last4;
  }
  return null;
}

/** Interest credits in report / export text. `year` fills a date printed
 *  without one. */
export function parseCreditInterest(text: string, year: number): InterestCredit[] {
  const out: InterestCredit[] = [];
  let current: string | null = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    const acct = accountIn(line);
    if (acct) current = acct;
    if (!current || !/interest/i.test(line)) continue;
    const date = dateIn(line, year);
    // The credit is the line's LAST money figure (a balance may follow it on a
    // statement — then the first after "interest").
    const after = line.slice(line.search(/interest/i));
    const amts = (after.match(/-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\b/g) ?? line.match(/-?\$?\d{1,3}(?:,\d{3})*\.\d{2}\b/g) ?? [])
      .map((s) => Number(s.replace(/[$,]/g, "")));
    if (!date || !amts.length) continue;
    const amount = amts[0];
    if (!(amount > 0) || amount > 100000) continue;
    out.push({ last4: current, dateISO: date, amount });
  }
  // A report repeats nothing, but a page header can: one credit per account per day.
  const seen = new Set<string>();
  return out.filter((c) => { const k = `${c.last4}|${c.dateISO}|${c.amount}`; if (seen.has(k)) return false; seen.add(k); return true; });
}

/** The 2026 workbook's figures, so the first year opens complete. */
export const SEED_2026: MgmtFeeInterestDoc = {
  year: 2026,
  interest: {
    x7216: [51.79, 51.69, 46.34, 46.53, 50.28, 48.62, 44.37, 53.64, 50.49, 52.08, 51.84, 47.52],
    x7448: [207.4, 214.97, 195.6, 203.6, 225.71, 218.71, 197.61, 232.98, 212.44, 220.79, 220.87, 207.97],
    x6888: [3534.89, 3301.31, 2989.43, 3103.82, 3433.93, 3335.67, 3020.54, 3569.31, 3253.66, 3370.98, 3380.01, 3170.14],
    x9436: [958.06, 888.93, 804.85, 835.55, 924.3, 897.73, 812.82, 960.38, 875.33, 906.78, 909.09, 852.54],
    x8276: [1396.21, 1279.09, 1158.11, 1202.28, 1329.99, 1291.76, 1169.59, 1381.9, 1259.53, 1304.78, 1308.11, 1226.74],
    x8177: [2257.36, 2094.44, 1896.35, 1968.68, 2177.79, 2115.21, 1915.15, 2262.8, 2062.43, 2136.52, 2141.97, 2008.73],
    x8086: [2946.46, 2751.77, 2491.8, 2587.15, 2675.93, 2137.15, 1935.02, 2286.28, 2083.82, 2158.69, 2164.19, 2029.57],
  },
  // The workbook's U&O figures, kept as typed so 2026 ties to it.
  uoOverride: { x7216: 0, x7448: 0, x6888: 0, x9436: 699, x8276: 0, x8177: 352, x8086: 1037 },
  rates: { x7216: 0.004, x7448: 0.004, x6888: 0.0315, x9436: 0.03, x8276: 0.03, x8177: 0.03, x8086: 0.03 },
};

export function emptyDoc(year: number): MgmtFeeInterestDoc {
  if (year === 2026) return SEED_2026;
  return { year, interest: {}, uoOverride: {}, rates: {} };
}
