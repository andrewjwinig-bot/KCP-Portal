// Debt Tracker data model + live amortization engine.
//
// A loan is anchored to a known statement balance (`anchorBalance` as of
// `anchorDate`). The schedule is projected forward month-by-month from that
// anchor so the "current" balance and position stay live as time passes —
// no need to re-key the balance every month.

export const LOAN_GROUPS = ["Business Parks", "Shopping Centers", "Residential"] as const;
export type LoanGroup = (typeof LOAN_GROUPS)[number];

export type Loan = {
  id: string;
  property: string;          // GL property code, e.g. "3600"
  partnership: string;       // borrowing entity
  collateral: string;
  lender: string;
  group: LoanGroup;
  originalBalance: number;   // original loan amount at refinance/origination
  annualRatePct: number;     // e.g. 4.5
  amortYears: number;        // amortization term used for the P&I payment
  scheduledPayment: number;  // bank P&I payment (ignored while interest-only)
  maturityDate: string;      // ISO YYYY-MM-DD
  anchorBalance: number;     // known principal balance from a statement
  anchorDate: string;        // ISO YYYY-MM-DD the anchor balance is true
  interestOnly: boolean;
  /**
   * Monthly escrow for taxes and insurance, collected alongside P&I.
   *
   * NOT debt service, and deliberately outside the amortization: escrow is a
   * pass-through that pays the tax bill and the insurance premium, so it does
   * not touch the balance, the interest or the payoff. It is here because it
   * DOES leave the bank account — the debit at 2300 is $39,086.15 while the
   * debt service is $25,031.18 — and cash planning that reads only
   * `scheduledPayment` is short by the difference every month.
   *
   * The bank resets it annually as taxes and premiums move, so it carries the
   * date the current figure takes effect.
   */
  escrowPerMonth?: number;
  escrowEffective?: string;  // ISO YYYY-MM-DD the escrow figure starts
  /**
   * Optional fixed-principal amendment. For payment dates within
   * [startDate, endDate] the borrower pays `principalPerMonth` of principal
   * plus interest on the declining balance, so the total payment varies.
   * Outside the window the loan follows interestOnly / scheduledPayment.
   */
  amendment?: {
    startDate: string;        // ISO YYYY-MM-DD
    endDate: string;          // ISO YYYY-MM-DD
    principalPerMonth: number;
  };
  notes: string;
};

/**
 * What actually leaves the bank account each month: debt service plus escrow.
 *
 * `scheduledPayment` is P&I alone, which is the right figure for the
 * amortization and the wrong one for cash planning — at 2300 the debit is
 * $39,086.15 against debt service of $25,031.18, so anything budgeting from
 * the payment alone is short by $14,054.97 a month.
 *
 * `on` lets a projection ask for the outlay at a date: escrow carries the date
 * the bank's reset takes effect, and before that date the figure is not yet
 * true. Omit it for the current outlay.
 */
export function escrowAt(loan: Loan, on?: string): number {
  if (loan.escrowPerMonth == null) return 0;
  if (loan.escrowEffective && on && on < loan.escrowEffective) return 0;
  return loan.escrowPerMonth;
}

/**
 * Takes DEBT SERVICE rather than computing it, because `scheduledPayment` is
 * not the payment on every loan: 4000 is interest-only under a fixed-principal
 * amendment, so its actual payment is $20,050 of principal plus interest on a
 * declining balance and its `scheduledPayment` (the original P&I) is not paid
 * at all. `loanSummary().monthlyDebtService` already resolves that from the
 * schedule — pass it in rather than guessing here.
 */
export function monthlyOutlay(loan: Loan, debtService: number, on?: string): number {
  return round2(debtService + escrowAt(loan, on));
}

export type ScheduleRow = {
  index: number;
  date: string;              // ISO payment date
  openingBalance: number;
  payment: number;
  interest: number;
  principal: number;
  closingBalance: number;
  isPast: boolean;           // payment date on/before today
  isCurrent: boolean;        // first upcoming payment
};

function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** Add `n` months to an ISO date, clamping the day to the month length. */
export function isoAddMonths(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const lastDay = new Date(ny, nm + 1, 0).getDate();
  const nd = Math.min(d, lastDay);
  return `${ny}-${String(nm + 1).padStart(2, "0")}-${String(nd).padStart(2, "0")}`;
}

/** Whole months from ISO `a` to ISO `b` (negative if b precedes a). */
export function monthsBetween(a: string, b: string): number {
  const [ay, am] = a.split("-").map(Number);
  const [by, bm] = b.split("-").map(Number);
  return (by * 12 + bm) - (ay * 12 + am);
}

export function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Build the live amortization schedule for a loan, projected from its anchor.
 * Amortizing loans run until the balance is retired; interest-only loans run
 * to maturity (or 10 years out if maturity has already passed).
 */
export function buildSchedule(loan: Loan, today: string = todayISO()): ScheduleRow[] {
  const monthlyRate = loan.annualRatePct / 100 / 12;
  const rows: ScheduleRow[] = [];
  let balance = loan.anchorBalance;

  let maxRows: number;
  if (loan.interestOnly) {
    const toMaturity = monthsBetween(loan.anchorDate, loan.maturityDate);
    maxRows = toMaturity > 0 ? toMaturity : 120;
  } else {
    maxRows = 600;
  }
  // Always project at least through the end of any amendment window.
  if (loan.amendment) {
    const toAmendEnd = monthsBetween(loan.anchorDate, loan.amendment.endDate);
    if (toAmendEnd > maxRows) maxRows = toAmendEnd;
  }

  for (let i = 1; i <= maxRows; i++) {
    const date = isoAddMonths(loan.anchorDate, i);
    const opening = balance;
    const interest = round2(opening * monthlyRate);
    let principal: number;
    let payment: number;

    const amend = loan.amendment;
    const inAmendment = !!amend && date >= amend.startDate && date <= amend.endDate;
    if (inAmendment) {
      // Fixed principal + interest on the declining balance.
      principal = Math.min(round2(amend!.principalPerMonth), opening);
      payment = round2(principal + interest);
    } else if (loan.interestOnly) {
      principal = 0;
      payment = interest;
    } else {
      payment = loan.scheduledPayment;
      principal = round2(payment - interest);
      if (principal >= opening) {
        principal = opening;
        payment = round2(opening + interest);
      }
    }

    const closing = round2(opening - principal);
    rows.push({
      index: i,
      date,
      openingBalance: opening,
      payment,
      interest,
      principal,
      closingBalance: closing,
      isPast: date <= today,
      isCurrent: false,
    });
    balance = closing;
    if (!loan.interestOnly && balance <= 0.01) break;
  }

  const upcoming = rows.find((r) => !r.isPast);
  if (upcoming) upcoming.isCurrent = true;
  else if (rows.length) rows[rows.length - 1].isCurrent = true;

  return rows;
}

export type LoanSummary = {
  projectedBalance: number;  // balance as of today
  nextPayment: ScheduleRow | null;
  monthlyDebtService: number;
  annualInterest: number;    // interest over the next 12 scheduled payments
  payoffDate: string | null; // null for interest-only
  status: "Interest-Only" | "Amortizing" | "Maturity Passed";
};

/**
 * The schedule's balance as of `on`, or NULL when the schedule cannot state one.
 *
 * `buildSchedule` only projects FORWARD from `anchorBalance`/`anchorDate` — the
 * anchor is a balance read off a lender statement, and there is nothing before
 * it to roll from. Ask `summarizeLoan` for a date earlier than the anchor and it
 * finds no past rows and hands back the anchor itself, which is a balance for
 * the anchor's date wearing the date you asked for.
 *
 * That is fine inside the debt page, which only ever looks forward. It is not
 * fine for a cross-check: the balance sheet compared a 12/31/2025 ledger figure
 * against Brookwood's 2026-04-01 anchor and reported the three months of
 * principal between them as a $34,509 discrepancy, on a statement going to a
 * bank. Callers that need a balance AS OF a date must use this and handle null,
 * rather than reading a confident wrong number.
 */
export function scheduleBalanceAt(loan: Loan, on: string): number | null {
  if (on < loan.anchorDate) return null;
  return summarizeLoan(loan, on).projectedBalance;
}

/** Roll the schedule forward to `today` and derive headline numbers. */
export function summarizeLoan(loan: Loan, today: string = todayISO()): LoanSummary {
  const schedule = buildSchedule(loan, today);
  const past = schedule.filter((r) => r.isPast);
  const projectedBalance = past.length
    ? past[past.length - 1].closingBalance
    : loan.anchorBalance;

  const nextIdx = schedule.findIndex((r) => r.isCurrent);
  const nextPayment = nextIdx >= 0 ? schedule[nextIdx] : null;

  const next12 = nextIdx >= 0 ? schedule.slice(nextIdx, nextIdx + 12) : [];
  const annualInterest = round2(next12.reduce((s, r) => s + r.interest, 0));

  const amend = loan.amendment;
  const inAmendmentToday = !!amend && today >= amend.startDate && today <= amend.endDate;

  // The live next payment already reflects interest-only / amendment / P&I.
  const monthlyDebtService = nextPayment
    ? nextPayment.payment
    : loan.interestOnly
      ? round2((projectedBalance * loan.annualRatePct) / 100 / 12)
      : loan.scheduledPayment;

  const payoffDate = loan.interestOnly
    ? null
    : schedule.length
      ? schedule[schedule.length - 1].date
      : null;

  const maturityPassed = monthsBetween(today, loan.maturityDate) < 0;
  const status: LoanSummary["status"] = inAmendmentToday
    ? "Amortizing"
    : maturityPassed
      ? "Maturity Passed"
      : loan.interestOnly
        ? "Interest-Only"
        : "Amortizing";

  return { projectedBalance, nextPayment, monthlyDebtService, annualInterest, payoffDate, status };
}

export function newLoanId(): string {
  return "loan_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function emptyLoan(): Loan {
  return {
    id: newLoanId(),
    property: "",
    partnership: "",
    collateral: "",
    lender: "",
    group: "Business Parks",
    originalBalance: 0,
    annualRatePct: 0,
    amortYears: 25,
    scheduledPayment: 0,
    maturityDate: "",
    anchorBalance: 0,
    anchorDate: todayISO(),
    interestOnly: false,
    notes: "",
  };
}

/**
 * Korman loan book. Each loan is a named, code-managed constant: storage
 * reconciles the live loans to these definitions on every load, so loan
 * data is kept current here from the monthly Liberty mortgage statements.
 * All five are anchored to their 4/2026 statements (first projected
 * payment 5/1/2026).
 */

// JV III (property 3600) — Liberty Bank. Interest-only.
export const JV_III_3600_LOAN: Loan = {
  id: "loan_jv3",
  property: "3600",
  partnership: "Lincoln Subsidiary Joint Venture III",
  collateral: "O.B. #1,2,4",
  lender: "Liberty Bank",
  group: "Business Parks",
  originalBalance: 7100000,
  annualRatePct: 4.5,
  amortYears: 25,
  scheduledPayment: 39464.11,
  maturityDate: "2028-04-01",
  anchorBalance: 6139294.10,
  anchorDate: "2026-04-01",
  interestOnly: true,
  escrowPerMonth: 11908.90,
  escrowEffective: "2026-10-01",
  notes:
    "Liberty loan 6577075625. Note dated 7/11/2019, $7,100,000 @ 4.5%, P&I " +
    "$39,464.11 9/2019 – 3/2025 on a 25-yr amortization. Per the executed " +
    "Seventh Allonge (effective 4/1/2026): interest-only 4/2025 – 3/2028, " +
    "MATURES 4/1/2028; prepay any time WITHOUT penalty; no TI & LC reserve " +
    "deposits; an excess cash flow report and payment within 120 days of " +
    "each fiscal year end, applied to principal. Escrow is 1/12 of real " +
    "estate taxes + flood insurance only — property insurance is paid " +
    "directly. Guarantors: Steven H. Korman, the Leonard I. Korman GST " +
    "trusts, the Berton E. Korman 2012 Family Trust and the BEK TUA " +
    "2/23/2018. Per the 4/18/2026 " +
    "Liberty statement: principal balance $6,139,294.10, escrow balance " +
    "$115,895.31, rate 4.500%, YTD interest $92,089.42, prior-year " +
    "interest $263,945.77. Payments auto-debit from account x5631. " +
    "Liberty escrow analysis 10/2026: ESCROW SURPLUS of $41,923.65 refunded " +
    "by cheque — expect the deposit, and the escrow balance drops to about " +
    "$73,971.66. From 10/2026 the payment is interest plus escrow of " +
    "$11,908.90; there is no principal and no stated total, because the " +
    "interest moves with the balance. Still interest-only, so no P&I figure " +
    "applies — `scheduledPayment` here is the original amortizing payment " +
    "and is NOT what is billed.",
};

/**
 * NI LLC (property 4000) — Liberty Bank. Carries a loan amendment the edit
 * UI can't express.
 *
 * Anchored to the 4/18/2026 Liberty statement: principal balance
 * $22,789,590.83, escrow balance $324,622.90, rate 4.900%. The Seventh
 * Allonge (effective 4/1/2026, executed): fixed $20,050/mo principal plus
 * interest on the declining balance through 3/1/2028; matures 4/1/2028.
 */
export const NI_LLC_4000_LOAN: Loan = {
  id: "loan_nillc",
  property: "4000",
  partnership: "Neshaminy Interplex, LLC",
  collateral: "O.B. #5,6,7,8, Kor-Center",
  lender: "Liberty Bank",
  group: "Business Parks",
  originalBalance: 26500000,
  annualRatePct: 4.9,
  amortYears: 25,
  scheduledPayment: 153376.33,
  maturityDate: "2028-04-01",
  anchorBalance: 22789590.83,
  anchorDate: "2026-04-01",
  interestOnly: true,
  amendment: {
    startDate: "2026-04-01",
    endDate: "2028-03-01",
    principalPerMonth: 20050,
  },
  escrowPerMonth: 39044.39,
  escrowEffective: "2026-10-01",
  notes:
    "Liberty loan 6576902796. Note dated 3/6/2019, $26,500,000 @ 4.9%, P&I " +
    "$153,376.33 5/2019 – 3/2025 on a 25-yr amortization; interest-only " +
    "4/2025 – 3/2026. Per the executed Seventh Allonge (effective 4/1/2026): " +
    "at signing the interest earned in the pledged Leonard I. Korman Trust " +
    "account (pledge 4/17/2024) was withdrawn to pay down principal; from " +
    "4/1/2026 through 3/1/2028 the payment is $20,050 principal plus " +
    "interest on the declining balance; MATURES 4/1/2028; prepay any time " +
    "WITHOUT penalty; no TI & LC reserve deposits; an excess cash flow " +
    "report and payment within 120 days of each fiscal year end, applied " +
    "to principal. Escrow is 1/12 of real estate taxes + flood insurance " +
    "only — property insurance is paid directly. Guarantors: the Leonard I. " +
    "Korman GST trusts FBO Alison Feldman, Catherine Altman and Susan " +
    "Schurr. Liberty's escrow-reset letter for 10/2026 bills it as " +
    "'$59,094.39, PLUS INTEREST, of which $20,050 will be for principal, " +
    "$39,044.39 will go into escrow, and the remainder will be interest " +
    "due'. " +
    "NOTE the $59,094.39 is NOT the full debit: interest is charged on top " +
    "of it, so the real monthly outlay is principal + escrow + interest on " +
    "the declining balance (roughly $152K at the current balance and 4.900%) " +
    "and it falls as the balance amortizes. Per the 4/18/2026 statement: principal balance " +
    "$22,789,590.83, escrow balance $324,622.90, rate 4.900%, YTD interest " +
    "$372,229.98, prior-year interest $1,119,319.73. Payments auto-debit " +
    "from account x2190.",
};

// Brookwood (property 2300) — Liberty Bank. Amortizing.
export const BROOKWOOD_2300_LOAN: Loan = {
  id: "loan_brookwood",
  property: "2300",
  partnership: "Brookwood Shopping Center Joint Venture",
  collateral: "Shopping Center",
  lender: "Liberty Bank",
  group: "Shopping Centers",
  originalBalance: 5000000,
  annualRatePct: 3.5,
  amortYears: 25,
  scheduledPayment: 25031.18,
  maturityDate: "2027-09-01",
  anchorBalance: 4228154.76,
  anchorDate: "2026-04-01",
  interestOnly: false,
  escrowPerMonth: 14054.97,
  escrowEffective: "2026-10-01",
  notes:
    "Note 8/2020: $5,000,000 @ 3.50% (30/360), P&I $25,031.18 from " +
    "10/1/2020 on a 25-yr amortization, balloon 9/1/2027. Prepayment with " +
    "30 days notice: 5% (loan yr 1), 4% (yr 2), 3% (yr 3), 1% (yrs 4–5), " +
    "NO fee in yrs 6–7 — loan years run Sep 1 – Aug 31, so free since " +
    "9/1/2025. Escrow is 1/12 of real estate taxes + flood insurance only — " +
    "property insurance is paid directly. Late charge 5% after 10 days; " +
    "default rate +5%. Mortgage by Hyman Korman Co. (fee owner) and the " +
    "borrower on 1847 & 1861 Street Road, Bensalem; non-recourse carve-out " +
    "guaranty by The Korman Co. Covenants: a $100,000 minimum savings " +
    "account at Liberty, and LIK's security deposit account at Liberty for " +
    "the property. Per the latest " +
    "Liberty statement: principal balance $4,228,154.76, escrow balance " +
    "$86,228.40, rate 3.500%, YTD interest $49,696.71, prior-year interest " +
    "$152,567.52. P&I $25,031.18/mo, payments auto-debit from account x5615. " +
    "Liberty escrow reset effective 10/2026: total monthly debit $39,086.15 " +
    "— P&I $25,031.18 unchanged, escrow $14,054.97. The loan terms did not " +
    "change; only the tax/flood escrow did.",
};

// Grays Ferry (property 4500) — Liberty Bank. Amortizing.
export const GRAYS_FERRY_4500_LOAN: Loan = {
  id: "loan_graysferry",
  property: "4500",
  partnership: "Grays Ferry Partners, L.P.",
  collateral: "Shopping Center",
  lender: "Liberty Bank",
  group: "Shopping Centers",
  originalBalance: 9000000,
  annualRatePct: 3.55,
  amortYears: 25,
  scheduledPayment: 45297.82,
  maturityDate: "2028-10-01",
  anchorBalance: 7908407.12,
  anchorDate: "2026-04-01",
  interestOnly: false,
  escrowPerMonth: 15416.63,
  escrowEffective: "2026-10-01",
  notes:
    "Note 9/21/2021: $9,000,000 @ 3.55% (30/360), P&I $45,297.82 from " +
    "11/1/2021 on a 25-yr amortization, 7-yr term — balloon 10/1/2028. " +
    "Prepayment with 30 days notice: 5% (loan yr 1), 4% (yr 2), 3% (yrs " +
    "3–4), 2% (yr 5), 1% (yrs 6–7) — loan years run Oct 1 – Sep 30, so 1% " +
    "now — and NO fee in the last 120 days of the term (from 6/3/2028). " +
    "Escrow is 1/12 of real estate taxes + flood insurance only — property " +
    "insurance is paid directly. Late charge 5% after 10 days; default " +
    "rate +5%. Property 2815, 3043R and 3001R Grays Ferry Ave; non-recourse " +
    "carve-out guaranty by The Korman Co. Covenants: an operating account " +
    "at Liberty, and LIK's security deposit account at Liberty for the " +
    "property. Per the latest Liberty " +
    "statement: principal balance $7,908,407.12, escrow balance $33,678.44, " +
    "rate 3.550%, YTD interest $94,226.94, prior-year interest $288,762.04. " +
    "P&I $45,297.82/mo, payments auto-debit from account x0598. " +
    "Liberty escrow reset effective 10/2026: total monthly debit $60,714.46 " +
    "— P&I $45,297.83, escrow $15,416.63. NOTE the bank's letter states P&I " +
    "one cent above the $45,297.82 previously on the statements; the loan " +
    "terms did not change.",
};

// Parkwood (property 7010) — Liberty Bank. Amortizing.
export const PARKWOOD_7010_LOAN: Loan = {
  id: "loan_parkwood",
  property: "7010",
  partnership: "Parkwood Joint Venture",
  collateral: "Shopping Center",
  lender: "Liberty Bank",
  group: "Shopping Centers",
  originalBalance: 4750000,
  annualRatePct: 3.5,
  amortYears: 25,
  scheduledPayment: 23779.62,
  maturityDate: "2027-09-01",
  anchorBalance: 4016747.06,
  anchorDate: "2026-04-01",
  interestOnly: false,
  escrowPerMonth: 13172.12,
  escrowEffective: "2026-10-01",
  notes:
    "Note 8/2020: $4,750,000 @ 3.50% (30/360), P&I $23,779.62 from " +
    "10/1/2020 on a 25-yr amortization, balloon 9/1/2027. Prepayment with " +
    "30 days notice: 5% (loan yr 1), 4% (yr 2), 3% (yr 3), 1% (yrs 4–5), " +
    "NO fee in yrs 6–7 — loan years run Sep 1 – Aug 31, so free since " +
    "9/1/2025. Escrow is 1/12 of real estate taxes + flood insurance only — " +
    "property insurance is paid directly. Late charge 5% after 10 days; " +
    "default rate +5%. Property 12301–12375 Academy Road, Philadelphia; " +
    "non-recourse carve-out guaranty by The Korman Co. Covenants: a " +
    "$100,000 minimum savings account at Liberty, and LIK's security " +
    "deposit account at Liberty for the property. Per the latest " +
    "Liberty statement: principal balance $4,016,747.06, escrow balance " +
    "$23,109.62, rate 3.500%, YTD interest $47,211.88, prior-year interest " +
    "$144,939.16. P&I $23,779.62/mo, payments auto-debit from account x5656. " +
    "Liberty escrow reset effective 10/2026: total monthly debit $36,951.74 " +
    "— P&I $23,779.62 unchanged, escrow $13,172.12. The loan terms did not " +
    "change; only the tax/flood escrow did.",
};

// Butler & Main (property 9000) — ICA (Innovative Capital Advisors) first
// mortgage, serviced by M&T Realty Capital. Amortizing from the first payment.
export const BUTLER_MAIN_9000_LOAN: Loan = {
  id: "loan_butlermain",
  property: "9000",
  partnership: "Butler & Main, LLC",
  collateral: "8-10 & 16-22 N Main St, 9-19 W Butler Ave, Ambler",
  lender: "ICA / M&T Realty Capital",
  group: "Shopping Centers",
  originalBalance: 1400000,
  annualRatePct: 6.55,
  amortYears: 25,
  scheduledPayment: 9496.69,
  maturityDate: "2036-10-01",
  // Closed 9/3/2026. The first FULL payment is the 1st of the second month
  // after closing (11/1/2026); the stub interest 9/3–9/30 was due 10/1.
  // Anchored at the full balance on 10/1 so the first projected row is 11/1.
  anchorBalance: 1400000,
  anchorDate: "2026-10-01",
  interestOnly: false,
  notes:
    "ICA Mortgage Loan No. 2026-02-1852 (commitment 7/13/2026, accepted " +
    "7/28/2026). $1,400,000 first mortgage at 6.55% on a 25-yr amortization, " +
    "P&I $9,496.69/mo. 10-yr term with a rate reset at year 5 (5+5) — the " +
    "projection holds 6.55% throughout, so it is reliable only through 2031. " +
    "Funded by UMB Bank as custodian for ICA; serviced by M&T Realty Capital " +
    "Corp (Kevin Collins, Radnor). Prepayment: greater of 1% or yield " +
    "maintenance, 60 days' notice; open the last 90 days, and at the end of " +
    "year 5 if the rate is not adjusted. Guarantor Alison Korman Feldman. " +
    "Max 65% LTV. Collateral: three mixed-use buildings, 15,045 SF on 0.58 " +
    "acres. Closed 9/3/2026; first full payment 11/1/2026 (stub interest " +
    "9/3–9/30 due 10/1). NO ESCROW: the Standard Terms (2.g) waive the tax " +
    "and insurance escrows by side letter, so property taxes and insurance " +
    "are paid directly.",
};

/** All loans are code-managed and reconciled to these definitions on load. */
/**
 * KH-Joshua 3044 LLC (property 9840) — M&T Bank. Interest-only ARM.
 *
 * NOTE the property code. The loan was handed over as "3620 KH Joshua", but
 * 3620 is Building 2 at Neshaminy Interplex; KH Joshua is 3044 Joshua Rd,
 * property 9840, and the Closing Disclosure's security interest names that
 * address.
 *
 * TWO THINGS THIS MODEL CANNOT EXPRESS, both real and both dated in the notes:
 *
 *  1. Interest-only for the first 120 payments, THEN amortizing over the
 *     remaining 20 years. `interestOnly` is a boolean with no expiry, so the
 *     projected schedule is interest-only for its whole length and is only
 *     right through 9/2036. After that the real payment steps up sharply.
 *  2. It is a 7/6 ARM. `annualRatePct` is a single fixed rate, correct only
 *     through the first change at payment 85 (10/2033); beyond that the rate
 *     floats and the projection is indicative at best.
 *
 * Both dates matter more than the 2056 maturity — the payment shock arrives
 * long before the loan does.
 */
export const KH_JOSHUA_9840_LOAN: Loan = {
  id: "loan_khjoshua",
  property: "9840",
  partnership: "KH-Joshua 3044 LLC",
  collateral: "3044 Joshua Rd, Lafayette Hill",
  lender: "M&T Bank",
  group: "Residential",
  originalBalance: 375000,
  annualRatePct: 5.625,
  amortYears: 30,
  scheduledPayment: 1757.81,
  maturityDate: "2056-09-01",
  // Balance is true from disbursement and stays there: no principal is paid
  // for ten years. Anchored a month before the first payment (10/1/2026) so
  // the projected dates land on the 1st, matching the bank's due dates.
  anchorBalance: 375000,
  anchorDate: "2026-09-01",
  interestOnly: true,
  // NO ESCROW — the borrower declined it, so taxes and insurance are paid
  // direct, NOT collected with the payment. The $1,757.81 is the whole debit.
  // Budget roughly $7,618.56/yr of property costs separately (CD page 4).
  notes:
    "Refinance closed 8/21/2026 at $375,000 with M&T Bank; first payment " +
    "10/1/2026. Product: 30-yr term, 10-YEAR INTEREST ONLY, 7/6 mo. ARM. " +
    "Initial rate 5.625% — $1,757.81/mo, which is interest only " +
    "($375,000 × 5.625% ÷ 12). NO ESCROW: escrow was declined, so property " +
    "taxes and insurance are paid directly (est. $7,618.56 in year 1) and " +
    "are NOT part of the payment. " +
    "TWO STEP-UPS AHEAD: (1) first rate change at payment 85 — 10/2033 — " +
    "then every 6 months, SOFR 30-day avg + 3.00%, floor 3%, ceiling " +
    "10.625%, capped 5% at the first change and 1% after; P&I then ranges " +
    "$938–$3,320. (2) principal begins at payment 121 — 10/2036 — " +
    "amortizing the balance over the remaining 20 years, with a maximum " +
    "payment of $3,775. The projected schedule here is interest-only " +
    "throughout and is therefore reliable only through 9/2036. " +
    "No prepayment penalty, no balloon, no negative amortization; loan is " +
    "not assumable. Late fee 5% of P&I after 15 days. Appraised value " +
    "$503,000; cash to borrower at closing $361,259.98. " +
    "M&T loan ID 0080462021 (the CD's first page carries 0080451420 from an " +
    "earlier disclosure — 0080462021 is the servicing account); MIN " +
    "1000503-5000056411-8. Checked against the executed Note (8/21/2026): " +
    "rate changes 9/1/2033 (payment from 10/2033), SOFR + 3.000% rounded to " +
    "1/8%, ceiling 10.625%, floor 3.000% (the margin); first P&I payment " +
    "10/1/2036; maturity 9/1/2056. ESCROW WAIVER (8/21/2026) covers real " +
    "estate tax, school tax and hazard insurance; M&T can reinstate escrow " +
    "if any is paid late or paid receipts are not sent within two weeks of " +
    "its request — keep the receipts. " +
    "Statement of Values: ENTITY_VALUES is a frozen 12/31/2025 snapshot and " +
    "correctly shows this entity with no debt, because the loan closed after " +
    "it. The next snapshot must pick up the $375,000 and the closing cash.",
};

export const KH_509_9800_LOAN: Loan = {
  id: "loan_kh509",
  property: "9800",
  partnership: "KH 509 LLC",
  collateral: "509 Bellaire Ave, Fort Washington",
  lender: "M&T Bank",
  group: "Residential",
  originalBalance: 476250,
  annualRatePct: 5.625,
  amortYears: 30,
  scheduledPayment: 2232.42,
  maturityDate: "2056-09-01",
  // Same shape as the Joshua Rd loan: the balance is true from disbursement
  // and stays there, because no principal is paid for ten years. Anchored a
  // month before the first payment (10/1/2026) so projected dates land on the
  // 1st, matching the bank's due dates.
  anchorBalance: 476250,
  anchorDate: "2026-09-01",
  interestOnly: true,
  // NO ESCROW — the Closing Disclosure's escrow account table reads $0.00 a
  // month and property taxes are marked not escrowed. The $2,232.42 is the
  // whole debit; taxes and insurance are paid direct.
  notes:
    "Home equity loan closed 8/21/2026 at $476,250 with M&T Bank; first " +
    "payment 10/1/2026. Product: 30-yr term, 10 YEAR INTEREST ONLY, 7/6 mo. " +
    "ARM. Initial rate 5.625% — $2,232.42/mo, which is interest only " +
    "($476,250 × 5.625% ÷ 12). NO ESCROW: the escrow account table is $0.00 " +
    "a month and property taxes are not escrowed, so they are paid directly " +
    "and are NOT part of the payment. " +
    "TWO STEP-UPS AHEAD: (1) first rate change at payment 85 — 10/2033 — " +
    "then every 6 months, SOFR 30-day avg + 3.00%, floor 3%, ceiling " +
    "10.625%, capped 5% at the first change and 1% after; P&I then ranges " +
    "$1,191–$4,217. (2) principal begins at payment 121 — 10/2036 — " +
    "amortizing the balance over the remaining 20 years, with a maximum " +
    "payment of $4,795. The projected schedule here is interest-only " +
    "throughout and is therefore reliable only through 9/2036. " +
    "No prepayment penalty, no balloon, no negative amortization; loan is " +
    "not assumable. Late fee 5% of P&I after 15 days. Appraised value " +
    "$635,000; closing costs $14,187.91; cash to borrower $459,301.59. " +
    "M&T loan ID 0080462088; MIN 1000503-5000056405-0. Payments to P.O. Box " +
    "62182, Baltimore, MD 21264. Checked against the executed Note and First " +
    "Payment Letter (8/21/2026, signed by Alison Korman Feldman as managing " +
    "member): rate changes 9/1/2033 (payment from 10/2033), SOFR + 3.000% " +
    "rounded to 1/8%, ceiling 10.625%, floor 3.000%; first P&I payment " +
    "10/1/2036; maturity 9/1/2056; first payment $2,232.42, interest only, " +
    "no taxes or insurance in it; no prepayment penalty. " +
    "Statement of Values: ENTITY_VALUES is a frozen 12/31/2025 snapshot and " +
    "correctly shows this entity with no debt, because the loan closed after " +
    "it. The next snapshot must pick up the $476,250 and the closing cash.",
};

export const MANAGED_LOANS: Loan[] = [
  KH_JOSHUA_9840_LOAN,
  KH_509_9800_LOAN,
  JV_III_3600_LOAN,
  NI_LLC_4000_LOAN,
  BROOKWOOD_2300_LOAN,
  GRAYS_FERRY_4500_LOAN,
  PARKWOOD_7010_LOAN,
  BUTLER_MAIN_9000_LOAN,
];

export const SEED_LOANS: Loan[] = MANAGED_LOANS;
