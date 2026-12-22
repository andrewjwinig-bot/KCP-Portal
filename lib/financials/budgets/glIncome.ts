// INCOME THE RENT ROLL DOES NOT CARRY IS READ OFF THE GL (owner, 12/21/26:
// "miscellaneous needs to factor in the clear channel rent that is from the
// GL"). Gray's Ferry's billboard (Clear Channel, 4500-3000) is a charge line
// on the rent roll with no SF and no base rent, so the rent projection never
// budgets it — but Clear Channel pays every year. Its charges are found in
// the GL by payer (or its unit ref) on ANY revenue account, laid out over the
// last twelve posted months by calendar month and carried flat on the
// property's Miscellaneous line as its own row. What it posted to
// Miscellaneous's own accounts this year comes OFF that line's figure, so
// nothing is counted twice. Pure.

import type { GlTransaction } from "@/lib/financials/operating-statements/glParser";

export type GlIncomeSource = {
  code: string;
  /** The rent-roll unit, for the GL's suite references and the rent check. */
  unitRef: string;
  payer: RegExp;
  name: string;
  /** The budget line it is carried on. */
  line: RegExp;
};

export const GL_INCOME_SOURCES: GlIncomeSource[] = [
  { code: "4500", unitRef: "4500-3000", payer: /clear\s*channel/i, name: "Clear Channel (billboard)", line: /^miscellaneous\b/i },
];

export const glIncomeSourcesFor = (code: string) => GL_INCOME_SOURCES.filter((s) => s.code === String(code));

export type GlIncome = {
  /** The trailing twelve months, laid by calendar month (credit = positive). */
  months: number[];
  /** This year's posted charges by account and month (credit = positive). */
  postedByAccount: Record<string, number[]>;
  /** The account that carried most of it. */
  account: string | null;
  /** "Oct 25 – Sep 26": the window read. */
  window: string;
  charges: number;
};

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const isRevenueAccount = (a: string) => /^4\d{3}-\d{4}$/.test(a);

export function glIncomeOf(
  src: GlIncomeSource,
  cur: Record<string, GlTransaction[]>,
  prev: Record<string, GlTransaction[]>,
  basisYear: number,
  through: number,
): GlIncome | null {
  if (!through) return null;
  const unit = new RegExp(`\\b${src.unitRef.replace(/-/g, "-?")}\\b`, "i");
  const hit = (t: GlTransaction) => src.payer.test(`${t.vendor ?? ""} ${t.description} ${t.ref}`) || unit.test(`${t.description} ${t.ref}`);
  const months = new Array(12).fill(0);
  const postedByAccount: Record<string, number[]> = {};
  const byAcct = new Map<string, number>();
  let charges = 0;
  for (const [year, gl] of [[basisYear, cur], [basisYear - 1, prev]] as const) {
    for (const [acct, txs] of Object.entries(gl)) {
      if (!isRevenueAccount(acct)) continue;
      for (const t of txs) {
        if (t.month < 1 || t.month > 12 || !hit(t)) continue;
        const inWindow = year === basisYear ? t.month <= through : t.month > through;
        const v = -t.amount; // revenue posts as a credit
        if (inWindow) { months[t.month - 1] += v; charges++; byAcct.set(acct, (byAcct.get(acct) ?? 0) + v); }
        if (year === basisYear) (postedByAccount[acct] ??= new Array(12).fill(0))[t.month - 1] += v;
      }
    }
  }
  if (!charges || Math.abs(months.reduce((a, b) => a + b, 0)) < 1) return null;
  const account = [...byAcct.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]))[0]?.[0] ?? null;
  const yy = (y: number) => String(y).slice(2);
  const window = through >= 12
    ? `Jan – Dec ${yy(basisYear)}`
    : `${MON[through]} ${yy(basisYear - 1)} – ${MON[through - 1]} ${yy(basisYear)}`;
  return { months: months.map((v) => Math.round(v)), postedByAccount, account, window, charges };
}

/** The part of a line's NOT-YET-POSTED months that is this same income. Those
 *  months are this year's BUDGET, which carries it on the line already, and no
 *  posted charge takes it out — with November posted, December showed the
 *  billboard twice (owner, 12/22/26). A month within 15% of the income is
 *  taken whole (last year's rate on it); a larger one gives up the income and
 *  keeps the rest; a smaller one is other money and stays. */
export function budgetedIncomeOut(line: number[], income: number[], actualThrough: number): number[] {
  return line.map((v, i) => {
    const x = income[i] ?? 0;
    if (i < actualThrough || x < 1 || v < x * 0.85) return 0;
    return v <= x * 1.15 ? v : x;
  });
}
