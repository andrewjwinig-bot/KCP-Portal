// PREPAID HISTORY — how each property's prepaids have actually been booked
// (owner, 12/2026: "check our gl history to confirm how prepaids have been
// going historically … they have different schedules like philadelphia vs
// bucks county vs montgomery county"). Read-only, per year: Prepaid Insurance
// (1910-*) and Prepaid R.E. Taxes (1920-*) month by month — what was paid in,
// what was amortized out, the month-end balance — and the pattern it shows:
// which months carried an amortization credit, the usual one, and anything
// that does not fit (a month with none, a credit balance). Pure.

export type PrepaidRow = {
  kind: "ins" | "ret";
  /** Month nets: + paid in, − amortized out. */
  nets: number[];
  opening: number | null;
  /** Month-end balances (null with no opening balance on file). */
  balances: (number | null)[];
  payments: { month: number; amount: number }[];
  /** Months (1–12) carrying an amortization credit. */
  creditMonths: number[];
  typicalCredit: number;
  /** Months through `through` with no credit while the prepaid held money. */
  gaps: number[];
  negativeMonths: number[];
  /** "Jan–Dec", "Jul–Jun", "Nov–Oct" … read off the credits. */
  pattern: string;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PREFIX = { ins: "1910-", ret: "1920-" } as const;

export function prepaidRow(
  ledger: { monthly: Record<string, number[]>; beginning?: Record<string, number> | null },
  kind: "ins" | "ret",
  through: number,
): PrepaidRow | null {
  const p = PREFIX[kind];
  const accts = Object.keys(ledger.monthly).filter((a) => a.startsWith(p));
  const beg = Object.entries(ledger.beginning ?? {}).filter(([a]) => a.startsWith(p));
  if (!accts.length && !beg.length) return null;
  const nets = new Array(12).fill(0);
  for (const a of accts) for (let i = 0; i < 12; i++) nets[i] += ledger.monthly[a]?.[i] ?? 0;
  const opening = beg.length ? beg.reduce((s, [, v]) => s + v, 0) : null;
  if (Math.abs(opening ?? 0) < 1 && nets.every((n) => Math.abs(n) < 1)) return null;
  const balances: (number | null)[] = [];
  let run = opening;
  for (let i = 0; i < 12; i++) { run = run == null ? null : run + nets[i]; balances.push(i < through ? run : null); }
  const within = nets.slice(0, through);
  const payments = within.map((n, i) => ({ month: i + 1, amount: n })).filter((x) => x.amount >= 250);
  const creditMonths = within.map((n, i) => (n <= -1 ? i + 1 : 0)).filter(Boolean);
  const credits = creditMonths.map((m) => -nets[m - 1]).sort((a, b) => a - b);
  const typicalCredit = credits.length ? credits[Math.floor(credits.length / 2)] : 0;
  const gaps: number[] = [];
  for (let m = 1; m <= through; m++) {
    const held = (balances[m - 2] ?? opening ?? 0) > 1 || payments.some((x) => x.month <= m);
    if (nets[m - 1] > -1 && held && !payments.some((x) => x.month === m)) gaps.push(m);
  }
  const negativeMonths = balances.map((b, i) => (b != null && b <= -100 ? i + 1 : 0)).filter(Boolean);
  return { kind, nets, opening, balances, payments, creditMonths, typicalCredit, gaps, negativeMonths, pattern: patternOf(creditMonths, through) };
}

/** The credits' months in words: "every month", "Jan–Oct", "Mar, Jun, Sep". */
export function patternOf(months: number[], through: number): string {
  if (!months.length) return "No amortization";
  if (months.length === through) return "Every month";
  const runs: [number, number][] = [];
  for (const m of months) {
    const last = runs[runs.length - 1];
    if (last && m === last[1] + 1) last[1] = m; else runs.push([m, m]);
  }
  return runs.map(([a, b]) => (a === b ? MONTHS[a - 1] : `${MONTHS[a - 1]}–${MONTHS[b - 1]}`)).join(", ");
}
