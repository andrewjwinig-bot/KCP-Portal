// The loan documents' terms, kept beside each code-managed loan (owner,
// 12/2026: "add those terms to the debt tracker so each loan is more thorough
// with the terms and we can keep better management of them all").
//
// Read from the executed notes / allonges / commitments on the share drive
// (Mortgage & Financing / Financing folders) — not the statements, which give
// balances only. Pure and client-safe: the Debt Tracker page reads it, keyed
// by the loan's id. A loan keyed by hand on the page has no terms here.

export type PrepayBand = {
  from: string;     // ISO YYYY-MM-DD, first day the fee applies
  to: string;       // ISO, last day it applies
  feePct: number;   // % of the amount prepaid; 0 = free
  label: string;    // "Loan year 1"
};

export type KeyDate = { date: string; label: string };

export type LoanTerms = {
  loanNumber: string;
  noteDate: string;            // ISO
  firstPayment: string;        // ISO, first regular payment
  dayCount?: string;           // "30/360"
  /** Fixed, or the adjustable-rate terms in words. */
  rate: string;
  escrow: string;              // what the lender collects, in words
  /** By loan year; a date outside every band is free unless `prepayRule` says otherwise. */
  prepayment: PrepayBand[];
  prepayRule?: string;         // the rule in words where it is not a flat %
  noticeDays?: number;
  lateCharge?: string;
  defaultRate?: string;
  recourse?: string;
  guarantors?: string[];
  covenants?: string[];
  keyDates?: KeyDate[];
  /** Where the executed documents live, from the share's top. */
  documents: string;
};

/** The fee band covering a date, or null where the loan may be prepaid free. */
export function prepayOn(terms: LoanTerms, iso: string): PrepayBand | null {
  const band = terms.prepayment.find((b) => b.from <= iso && iso <= b.to);
  return band && band.feePct > 0 ? band : null;
}

/** The day prepayment next becomes free (or cheaper), after `iso`. */
export function nextPrepayChange(terms: LoanTerms, iso: string): PrepayBand | null {
  return terms.prepayment.find((b) => b.from > iso) ?? null;
}

export type UpcomingDate = KeyDate & { loanId: string; kind: "maturity" | "prepay" | "term" };

/**
 * Every dated event across the loans from `today` through `untilIso`, soonest
 * first: maturities, prepayment fee steps and each loan's own key dates.
 */
export function upcomingDates(
  loans: { id: string; maturityDate: string }[],
  today: string,
  untilIso: string,
  termsOf: (id: string) => LoanTerms | undefined = (id) => LOAN_TERMS[id],
): UpcomingDate[] {
  const out: UpcomingDate[] = [];
  const inWindow = (d: string) => d >= today && d <= untilIso;
  for (const l of loans) {
    if (l.maturityDate && inWindow(l.maturityDate)) {
      out.push({ loanId: l.id, date: l.maturityDate, label: "Matures — balloon due", kind: "maturity" });
    }
    const t = termsOf(l.id);
    if (!t) continue;
    for (const b of t.prepayment) {
      if (!inWindow(b.from)) continue;
      out.push({
        loanId: l.id, date: b.from, kind: "prepay",
        label: b.feePct > 0 ? `Prepayment fee steps to ${b.feePct}%` : "Prepayment becomes free",
      });
    }
    for (const k of t.keyDates ?? []) {
      if (inWindow(k.date)) out.push({ ...k, loanId: l.id, kind: "term" });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.loanId.localeCompare(b.loanId));
}

const LIBERTY_ESCROW = "Real estate taxes + flood insurance (1/12 a month). Property insurance is paid directly.";
const LIBERTY_LATE = "5% of the payment if more than 10 days late";
const LIBERTY_DEFAULT = "Note rate + 5.00%";

const KORMAN_CO_CARVEOUT = "Non-recourse, with the usual carve-outs (environmental, misapplied deposits / insurance / rents, waste; full recourse on a transfer, fraud or a voluntary second lien).";

/** The 2020 Liberty notes (Brookwood, Parkwood): Sep–Aug loan years. */
function liberty2020Bands(): PrepayBand[] {
  return [
    { from: "2020-08-14", to: "2021-08-31", feePct: 5, label: "Loan year 1" },
    { from: "2021-09-01", to: "2022-08-31", feePct: 4, label: "Loan year 2" },
    { from: "2022-09-01", to: "2023-08-31", feePct: 3, label: "Loan year 3" },
    { from: "2023-09-01", to: "2025-08-31", feePct: 1, label: "Loan years 4–5" },
    { from: "2025-09-01", to: "2027-09-01", feePct: 0, label: "Loan years 6–7" },
  ];
}

/** Executed allonges: no penalty, from the allonge's date. */
function freeFrom(from: string, to: string): PrepayBand[] {
  return [{ from, to, feePct: 0, label: "Any time" }];
}

export const LOAN_TERMS: Record<string, LoanTerms> = {
  loan_jv3: {
    loanNumber: "Liberty 6577075625",
    noteDate: "2019-07-11",
    firstPayment: "2019-09-01",
    rate: "Fixed 4.50%. Interest only 4/2025 – 3/2028 under the Seventh Allonge (effective 4/1/2026).",
    escrow: LIBERTY_ESCROW,
    prepayment: freeFrom("2026-04-01", "2028-04-01"),
    prepayRule: "Prepay any time without penalty (Seventh Allonge).",
    lateCharge: LIBERTY_LATE,
    defaultRate: LIBERTY_DEFAULT,
    recourse: "Guaranteed (see guarantors).",
    guarantors: [
      "Steven H. Korman",
      "The Leonard I. Korman GST trusts",
      "Berton E. Korman 2012 Family Trust",
      "BEK TUA 2/23/2018",
    ],
    covenants: [
      "Excess cash flow: a report and payment to Liberty within 120 days of each fiscal year end, applied to principal.",
      "No TI & LC reserve deposits from 4/1/2026.",
    ],
    keyDates: [
      { date: "2027-04-30", label: "2026 excess cash flow report + payment due (120 days after 12/31)" },
      { date: "2028-04-30", label: "2027 excess cash flow report + payment due (120 days after 12/31)" },
    ],
    documents: "Data\\Shared\\Properties\\Business Parks\\36-Lincoln JV III\\Mortgage & Financing",
  },
  loan_nillc: {
    loanNumber: "Liberty 6576902796",
    noteDate: "2019-03-06",
    firstPayment: "2019-05-01",
    rate: "Fixed 4.90%. From 4/1/2026 through 3/1/2028: $20,050 principal + interest on the declining balance (Seventh Allonge).",
    escrow: LIBERTY_ESCROW,
    prepayment: freeFrom("2026-04-01", "2028-04-01"),
    prepayRule: "Prepay any time without penalty (Seventh Allonge).",
    lateCharge: LIBERTY_LATE,
    defaultRate: LIBERTY_DEFAULT,
    recourse: "Guaranteed (see guarantors).",
    guarantors: [
      "Leonard I. Korman GST Trust FBO Alison Feldman",
      "Leonard I. Korman GST Trust FBO Catherine Altman",
      "Leonard I. Korman GST Trust FBO Susan Schurr",
    ],
    covenants: [
      "Excess cash flow: a report and payment to Liberty within 120 days of each fiscal year end, applied to principal.",
      "Pledged account: the Leonard I. Korman Trust account (pledge 4/17/2024); its interest was applied to principal at signing.",
      "No TI & LC reserve deposits from 4/1/2026.",
    ],
    keyDates: [
      { date: "2027-04-30", label: "2026 excess cash flow report + payment due (120 days after 12/31)" },
      { date: "2028-03-01", label: "Last $20,050 principal payment" },
      { date: "2028-04-30", label: "2027 excess cash flow report + payment due (120 days after 12/31)" },
    ],
    documents: "Data\\Shared\\Properties\\Business Parks\\Neshaminy Interplex Complex\\Mortgage & Financing\\2026 Loan Modification and Extension",
  },
  loan_brookwood: {
    loanNumber: "Liberty — 2020 note",
    noteDate: "2020-08-14",
    firstPayment: "2020-10-01",
    dayCount: "30/360",
    rate: "Fixed 3.50%, 25-yr amortization, balloon at maturity.",
    escrow: LIBERTY_ESCROW,
    prepayment: liberty2020Bands(),
    prepayRule: "30 days' notice. Loan years run Sep 1 – Aug 31; no fee in years 6–7 (from 9/1/2025).",
    noticeDays: 30,
    lateCharge: LIBERTY_LATE,
    defaultRate: LIBERTY_DEFAULT,
    recourse: KORMAN_CO_CARVEOUT,
    guarantors: ["The Korman Co. (carve-outs)"],
    covenants: [
      "Keep a $100,000 minimum savings account at Liberty.",
      "LIK's security deposit account for the property stays at Liberty.",
      "Mortgage also given by Hyman Korman Co. as fee owner of 1847 & 1861 Street Rd.",
    ],
    documents: "Data\\Shared\\Properties\\Shopping Centers\\23-Brookwood S.C\\Mortgage & Financing\\2020 Refinance",
  },
  loan_parkwood: {
    loanNumber: "Liberty — 2020 note",
    noteDate: "2020-08-14",
    firstPayment: "2020-10-01",
    dayCount: "30/360",
    rate: "Fixed 3.50%, 25-yr amortization, balloon at maturity.",
    escrow: LIBERTY_ESCROW,
    prepayment: liberty2020Bands(),
    prepayRule: "30 days' notice. Loan years run Sep 1 – Aug 31; no fee in years 6–7 (from 9/1/2025).",
    noticeDays: 30,
    lateCharge: LIBERTY_LATE,
    defaultRate: LIBERTY_DEFAULT,
    recourse: KORMAN_CO_CARVEOUT,
    guarantors: ["The Korman Co. (carve-outs)"],
    covenants: [
      "Keep a $100,000 minimum savings account at Liberty.",
      "LIK's security deposit account for the property stays at Liberty.",
    ],
    documents: "Data\\Shared\\Properties\\Shopping Centers\\70-Parkwood\\Mortgage & Financing\\2020 Refinance",
  },
  loan_graysferry: {
    loanNumber: "Liberty — 2021 note",
    noteDate: "2021-09-21",
    firstPayment: "2021-11-01",
    dayCount: "30/360",
    rate: "Fixed 3.55%, 25-yr amortization, balloon at maturity.",
    escrow: LIBERTY_ESCROW,
    prepayment: [
      { from: "2021-09-21", to: "2022-09-30", feePct: 5, label: "Loan year 1" },
      { from: "2022-10-01", to: "2023-09-30", feePct: 4, label: "Loan year 2" },
      { from: "2023-10-01", to: "2025-09-30", feePct: 3, label: "Loan years 3–4" },
      { from: "2025-10-01", to: "2026-09-30", feePct: 2, label: "Loan year 5" },
      { from: "2026-10-01", to: "2028-06-02", feePct: 1, label: "Loan years 6–7" },
      { from: "2028-06-03", to: "2028-10-01", feePct: 0, label: "Last 120 days" },
    ],
    prepayRule: "30 days' notice. Loan years run Oct 1 – Sep 30; free in the last 120 days of the term.",
    noticeDays: 30,
    lateCharge: LIBERTY_LATE,
    defaultRate: LIBERTY_DEFAULT,
    recourse: KORMAN_CO_CARVEOUT,
    guarantors: ["The Korman Co. (carve-outs)"],
    covenants: [
      "Operating account at Liberty for the life of the loan.",
      "LIK's security deposit account for the property stays at Liberty.",
    ],
    documents: "Data\\Shared\\Properties\\Shopping Centers\\45-Grays Ferry\\Mortgage & Financing\\2021 Refi",
  },
  loan_butlermain: {
    loanNumber: "ICA 2026-02-1852",
    noteDate: "2026-09-03",
    firstPayment: "2026-11-01",
    rate: "6.55% fixed for 5 years, then reset for years 6–10 (5+5). 25-yr amortization.",
    escrow: "None — the tax and insurance escrows are waived by side letter (Standard Terms 2.g). Taxes and insurance are paid directly.",
    prepayment: [
      { from: "2026-09-03", to: "2036-07-02", feePct: 1, label: "Greater of 1% or yield maintenance" },
      { from: "2036-07-03", to: "2036-10-01", feePct: 0, label: "Last 90 days" },
    ],
    prepayRule: "Greater of 1% or yield maintenance, 60 days' notice. Open the last 90 days, and at the end of year 5 if the rate is not adjusted.",
    noticeDays: 60,
    recourse: "Guaranteed (see guarantors).",
    guarantors: ["Alison Korman Feldman"],
    covenants: ["Maximum 65% loan-to-value."],
    keyDates: [{ date: "2031-10-01", label: "Year-5 rate reset (open to prepay if the rate is not adjusted)" }],
    documents: "Data\\Shared\\Properties\\Shopping Centers\\9000 Butler & Main\\ICA Financing\\Loan Documents",
  },
  loan_khjoshua: {
    loanNumber: "M&T 0080462021",
    noteDate: "2026-08-21",
    firstPayment: "2026-10-01",
    rate: "5.625% fixed to 9/1/2033, then SOFR 30-day avg + 3.00% every 6 months (first change capped at 10.625%, then ±1%; floor 3%, ceiling 10.625%). Interest only for 10 years.",
    escrow: "None — waived (real estate tax, school tax, hazard insurance). M&T can reinstate it if any is paid late or paid receipts aren't sent within two weeks of its request.",
    prepayment: [],
    prepayRule: "No prepayment penalty.",
    lateCharge: "5% of the payment if more than 15 days late",
    keyDates: [
      { date: "2033-09-01", label: "First rate change (payment from 10/2033)" },
      { date: "2036-10-01", label: "Principal begins — 20-yr amortization" },
    ],
    documents: "Data\\Shared\\Properties\\Korman Homes\\3044 Joshua\\Financing\\Loan Documents",
  },
  loan_kh509: {
    loanNumber: "M&T 0080462088",
    noteDate: "2026-08-21",
    firstPayment: "2026-10-01",
    rate: "5.625% fixed to 9/1/2033, then SOFR 30-day avg + 3.00% every 6 months (first change capped at 10.625%, then ±1%; floor 3%, ceiling 10.625%). Interest only for 10 years.",
    escrow: "None — taxes and insurance are paid directly.",
    prepayment: [],
    prepayRule: "No prepayment penalty.",
    lateCharge: "5% of the payment if more than 15 days late",
    keyDates: [
      { date: "2033-09-01", label: "First rate change (payment from 10/2033)" },
      { date: "2036-10-01", label: "Principal begins — 20-yr amortization" },
    ],
    documents: "Data\\Shared\\Properties\\Korman Homes\\509 Bellaire\\Financing\\Loan Documents",
  },
};
