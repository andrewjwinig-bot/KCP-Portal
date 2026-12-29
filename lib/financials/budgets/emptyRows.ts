// EMPTY ROWS ON THE BUDGET DRAFT (owner, 12/22/26: "is there a way to clean up
// fully blank rows across the entire portfolio"). The grid hides them by
// default, with the same "Empty rows · Hide / Show" setting Operating
// Statements, Reprojections and Budgets carry. Display only: a hidden row still
// publishes, adds up and can be shown to type into.
//
// Empty = $0 in the budget, in this year AND in last year's budget, so neither a
// figure nor a comparison is ever hidden (The Office Works' $472 of property
// insurance on a line every park building leaves blank). Pure.

export type EmptyRow = {
  label?: string;
  account?: string;
  months: number[];
  total: number;
  basisTotal?: number | null;
  prior?: number | null;
  priorBills?: number | null;
  subLines?: EmptyRow[];
  items?: EmptyRow[];
  byProperty?: { total: number }[];
};

const zero = (v: number | null | undefined) => Math.abs(v || 0) < 0.5;

export function rowIsEmpty(r: EmptyRow): boolean {
  return zero(r.total) && r.months.every(zero) && zero(r.basisTotal) && zero(r.prior) && zero(r.priorBills)
    && (r.subLines ?? []).every(rowIsEmpty) && (r.items ?? []).every(rowIsEmpty)
    && (r.byProperty ?? []).every((p) => zero(p.total));
}

/** Rows where a new year's PLAN is typed, so they stay on the page at $0:
 *  Capital Improvements, and Big Projects on a line that has them (the
 *  non-recoverable lines' never carry one at any property). */
export function staysWhenEmpty(role: string, label: string, isRow = false): boolean {
  if (isRow) return role !== "non-reimbursable-expense" && /^\s*big\s+projects\s*$/i.test(label);
  return role === "capital" && /^\s*capital\s+improvements\s*$/i.test(label);
}
