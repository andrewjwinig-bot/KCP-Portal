// THE DATA AUDIT — which portal APIs an audit key may read (owner, 12/2026:
// "build a skill or routine audit of all the data here … have a whole team of
// agents working on this"). Pure, so the rule is pinned by its test.
//
// An audit key reads the portal the way Drew's login does, GET only, through
// `/api/data-audit?path=…` — so every check an agent runs reads the SAME
// figures the pages show. These paths are refused whatever the key: sign-in
// and security, payroll by employee, investor tax documents and ownership,
// stored files, scheduled jobs and the public token pages.

const DENY_PREFIXES = [
  "/api/data-audit",
  "/api/site", "/api/2fa", "/api/audit", "/api/history",
  // Payroll by employee (the invoices per property stay readable)
  "/api/periods", "/api/payroll", "/api/parse-payroll", "/api/generate-all", "/api/generate-pdf",
  "/api/financials/budgets/payroll", "/api/financials/budgets/payroll-pools",
  // Investors: K-1s, ownership, the investor portal
  "/api/investor-k1", "/api/investor", "/api/ownership",
  // Stored files and backups
  "/api/blob", "/api/backups", "/api/backup", "/api/onboarding/handbook",
  // Scheduled jobs (they act) and the public token pages
  "/api/cron", "/api/portal", "/api/statement", "/api/credit-apply", "/api/budget-review", "/api/commissions-review",
];
/** Exactly these (a sub-route of them stays readable). */
const DENY_EXACT = ["/api/allocation"]; // the employee allocation workbook
/** Anywhere in the path. */
const DENY_PARTS = ["/pa-withholding"];

const under = (p: string, pre: string) => p === pre || p.startsWith(pre + "/");

/** The path part of a requested `path=` value, or null when it is not a
 *  portal API path this key may read. */
export function auditPathAllowed(raw: string): string | null {
  const s = String(raw ?? "").trim();
  if (!s.startsWith("/api/") || s.startsWith("//") || s.includes("\\")) return null;
  const pathPart = s.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  if (!/^\/api\/[A-Za-z0-9\-_./%\[\]]+$/.test(pathPart)) return null;
  if (pathPart.split("/").some((seg) => seg === ".." || seg === ".")) return null;
  let decoded = pathPart;
  try { decoded = decodeURIComponent(pathPart); } catch { return null; }
  if (decoded.includes("..")) return null;
  const lower = decoded.toLowerCase();
  if (DENY_EXACT.includes(lower)) return null;
  if (DENY_PREFIXES.some((pre) => under(lower, pre))) return null;
  if (DENY_PARTS.some((part) => lower.includes(part))) return null;
  return pathPart;
}

export const AUDIT_DENIED = { prefixes: DENY_PREFIXES, exact: DENY_EXACT, anywhere: DENY_PARTS };
