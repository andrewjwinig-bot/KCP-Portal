// A tenant's working on the budget year's pools — for a tenant on the
// reconciliation (`retail`), and for one estimated from its LEASE shares
// because it is not on it (`new` / `lease`). Every hover, breakdown and Why
// that shows the calculation reads it here, so both kinds show it. Pure.
import type { ReimbMethod } from "./reimbursementEstimate";

export const methodBasis = (m: ReimbMethod | null | undefined) =>
  m?.kind === "retail" ? m.basis : m?.kind === "new" && m.assumption === "lease" ? m.basis : undefined;
