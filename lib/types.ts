export type PropertyRef = {
  key: string;
  label?: string;
  name?: string; // optional friendly name
};

export type AllocationEmployee = {
  // Preferred stable identifier (matches payroll register column L)
  employeeId?: string | number;

  // Back-compat / older sheets
  id?: string | number;
  name: string;
  employeeKey?: string;

  recoverable: boolean;

  /** "budget" = this row came from the LIK payroll budget, not the workbook. */
  source?: "workbook" | "budget";

  /**
   * Preferred allocation map: propertyKey -> fraction (0..1) or percent (0..100)
   */
  allocations?: Record<string, number>;

  /**
   * Back-compat allocation map (older code used `top`)
   */
  top?: Record<string, number>;

  /**
   * Optional grouping map: group name -> fraction (how marketing alloc splits across groups)
   */
  marketingToGroups?: Record<string, number>;
  /** The payroll budget's ENTITY split (fractions of 1), for the Skyline
   *  payroll entry's cost pools — a building-level row cannot say what was
   *  Marketing. Absent on workbook rows (their columns map directly). */
  pools?: Partial<Record<"lik" | "niLlc" | "jv3" | "sc" | "ow" | "marketing" | "other", number>>;

  // These fields are attached after merging with payroll parse results
  payrollName?: string | null;
  salaryAmt?: number;
  overtimeAmt?: number;
  overtimeHours?: number;
  holAmt?: number;
  holHours?: number;
  er401kAmt?: number;
};

export type AllocationTable = {
  employees: AllocationEmployee[];
  properties?: PropertyRef[];
  prs: {
    salaryREC: Record<string, Record<string, number>>;
    salaryNR: Record<string, Record<string, number>>;
  };
  propertyMeta: Record<string, { code?: string; label: string }>;
};

export type PayrollEmployee = {
  employeeId?: string | number;
  name: string;
  salaryAmt: number;
  overtimeAmt: number;
  overtimeHours: number;
  holAmt: number;
  holHours: number;
  er401kAmt: number;
  /** Bonus + Auto Allowance — tracked separately, allocated to properties */
  otherAmt: number;
  otherBreakdown?: Array<{ label: string; amount: number }>;
  /** Employer payroll taxes: FUTA, FICA, MEDI, SUTA */
  taxesErAmt: number;
  taxesErBreakdown?: Array<{ label: string; amount: number }>;
  /** Pay items excluded from salary — currently only Commission */
  exclusions?: Array<{ label: string; amount: number }>;
};

export type PayrollTotals = {
  salaryAmt: number;
  overtimeAmt: number;
  overtimeHours: number;
  holAmt: number;
  holHours: number;
  er401kAmt: number;
  otherAmt: number;
  taxesErAmt: number;
};

export type PayrollParseResult = {
  payDate?: string | null;
  employees: PayrollEmployee[];
  totals: PayrollTotals;
};

export type DrilldownRow = {
  employee: string;
  baseAmount: number;
  allocPct: number;
  amount: number;
  /** Category label for sub-type rows: "Bonus", "Auto Allowance", "FUTA", "FICA", etc. */
  category?: string;
};

export type PropertyInvoice = {
  propertyKey: string;
  propertyLabel: string;
  propertyName?: string;
  propertyCode?: string;
  payDate?: string | null;
  /** PR<code><MM><YY><payPeriod> — set by buildInvoices. */
  invoiceNumber?: string;
  lines?: Array<{ description: string; accCode: string; amount: number }>;
  salaryREC: number;
  salaryNR: number;
  overtime: number;
  holREC: number;
  holNR: number;
  er401k: number;
  er401kREC: number;
  er401kNR: number;
  other: number;
  otherREC: number;
  otherNR: number;
  taxesEr: number;
  taxesErREC: number;
  taxesErNR: number;
  total: number;
  drilldown?: Record<string, DrilldownRow[]>;
  /** Footnotes about excluded pay items (commissions) — not shown on PDFs */
  footnotes?: string[];
};
