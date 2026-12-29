import { describe, it, expect } from "vitest";
import { auditPathAllowed } from "./paths";

describe("data audit paths", () => {
  it("reads the portal's own APIs", () => {
    for (const p of [
      "/api/financials/operating-statements?key=9510&year=2026&period=10",
      "/api/financials/operating-statements/review?year=2026",
      "/api/financials/operating-statements/transactions?key=2300&year=2026",
      "/api/rentroll", "/api/tenant-statements", "/api/financials/budgets/draft?key=9510&year=2027",
      "/api/allocation/history", "/api/financials/bank-balances",
    ]) expect(auditPathAllowed(p), p).not.toBeNull();
  });
  it("refuses security, payroll by employee, investors, files and jobs", () => {
    for (const p of [
      "/api/site/password/reset", "/api/2fa", "/api/audit", "/api/data-audit", "/api/allocation",
      "/api/payroll", "/api/financials/budgets/payroll?year=2027", "/api/financials/budgets/payroll-pools",
      "/api/investor-k1", "/api/investor/abc", "/api/ownership", "/api/properties/7200/pa-withholding",
      "/api/blob?url=x", "/api/backups", "/api/cron/backup", "/api/portal/t",
    ]) expect(auditPathAllowed(p), p).toBeNull();
  });
  it("refuses anything that is not a plain portal API path", () => {
    for (const p of ["https://evil.example/api/x", "//evil.example/api/x", "/dashboard", "/api/../site/password",
      "/api/x/%2e%2e/site", "/api/x\\y", ""]) expect(auditPathAllowed(p), p).toBeNull();
  });
  it("returns the path without its query", () => {
    expect(auditPathAllowed("/api/rentroll/?x=1")).toBe("/api/rentroll");
  });
});
