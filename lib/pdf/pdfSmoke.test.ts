// PDF SMOKE TEST (owner, 12/2026: "recheck … PDFs aren't broken"). Every
// tenant-, vendor- and AvidXchange-facing PDF builder that no other test
// renders is built here from REAL seed data (each building's reconciliation)
// or a realistic fixture, then READ BACK: it must open, carry pages, and its
// text must hold the figures it was built from — and never "NaN",
// "undefined", "Infinity" or "[object Object]", the marks of a broken field.

import { describe, expect, it } from "vitest";
import { jsPDF } from "jspdf";
import { PDFDocument } from "pdf-lib";
import { pdfText } from "./pdfText";
import { renderInvoicePdf } from "./renderInvoicePdf";
import { renderCommissionInvoicePdf } from "./renderCommissionInvoicePdf";
import { buildCheckRequestPdf } from "@/lib/checkRequests/pdf";
import { drawTenantStatement } from "@/lib/cam/office/statementPdf";
import { drawRetailStatement } from "@/lib/cam/retail/statementPdf";
import { drawMonthlyStatement } from "@/lib/statements/monthlyStatementPdf";
import { DEFAULT_INSTRUCTIONS } from "@/lib/statements/payment";
import { reconcileBuilding } from "@/lib/cam/office/compute";
import { reconcileRetailBuilding } from "@/lib/cam/retail/compute";
import { buildInvoices } from "@/lib/invoicing/buildInvoices";
import type { AllocationTable, PayrollParseResult } from "@/lib/types";
import type { TenantStatement } from "@/lib/statements/types";
import * as O3610 from "@/lib/cam/office/seed/3610";
import * as O3620 from "@/lib/cam/office/seed/3620";
import * as O3640 from "@/lib/cam/office/seed/3640";
import * as O4050 from "@/lib/cam/office/seed/4050";
import * as O4060 from "@/lib/cam/office/seed/4060";
import * as O4070 from "@/lib/cam/office/seed/4070";
import * as O4080 from "@/lib/cam/office/seed/4080";
import * as O40A0 from "@/lib/cam/office/seed/40A0";
import * as O40B0 from "@/lib/cam/office/seed/40B0";
import * as O40C0 from "@/lib/cam/office/seed/40C0";
import * as R1100 from "@/lib/cam/retail/seed/1100";
import * as R2300 from "@/lib/cam/retail/seed/2300";
import * as R4500 from "@/lib/cam/retail/seed/4500";
import * as R9510 from "@/lib/cam/retail/seed/9510";

const BROKEN = /\bNaN\b|\bundefined\b|\bInfinity\b|\[object Object\]/;

/** Opens with pdf-lib, has pages, and its text carries no broken field. */
async function readBack(bytes: Uint8Array | Buffer): Promise<string> {
  const doc = await PDFDocument.load(bytes);
  expect(doc.getPageCount()).toBeGreaterThan(0);
  const text = await pdfText(bytes);
  expect(text.trim().length).toBeGreaterThan(50);
  expect(text).not.toMatch(BROKEN);
  return text;
}
const letter = () => new jsPDF({ unit: "pt", format: "letter" });
const out = (doc: jsPDF) => new Uint8Array(doc.output("arraybuffer"));
/** A figure as a PDF prints it, cents dropped — "12,345". */
const whole = (n: number) => Math.abs(Math.round(n)).toLocaleString("en-US");

const OFFICE: [string, any][] = [
  ["3610", O3610], ["3620", O3620], ["3640", O3640], ["4050", O4050], ["4060", O4060],
  ["4070", O4070], ["4080", O4080], ["40A0", O40A0], ["40B0", O40B0], ["40C0", O40C0],
];
const RETAIL: [string, any][] = [["1100", R1100], ["2300", R2300], ["4500", R4500], ["9510", R9510]];

describe("PDF smoke — office CAM / RET year-end statements, every tenant", () => {
  for (const [code, seed] of OFFICE) {
    it(`${code}: every tenant's statement opens and carries its name`, async () => {
      const pool = seed[`POOL_${code}`];
      const tenants = seed[`TENANTS_${code}_2025`];
      const result = reconcileBuilding(pool, tenants, 2025);
      expect(result.tenants.length).toBeGreaterThan(0);
      for (const t of result.tenants) {
        const doc = letter();
        drawTenantStatement(doc, t, 2025, `${code} — Test`, undefined, {
          subtitle: "2025 Year-End Statement",
          baseColLabel: `B/Y ${t.noBaseStop ? "—" : t.baseYear}`,
          actualColLabel: "Actual 2025",
          footerRight: `2025 CAM / RET Reconciliation · Suite ${t.suite}`,
        });
        const text = await readBack(out(doc));
        expect(text).toContain(String(t.name).split(" ")[0]);
      }
    });
  }
});

describe("PDF smoke — retail CAM / INS / RET year-end statements, every tenant", () => {
  for (const [code, seed] of RETAIL) {
    it(`${code}: every tenant's statement opens and carries its name`, async () => {
      const result = reconcileRetailBuilding(seed[`POOL_${code}`], seed[`TENANTS_${code}_2025`]);
      expect(result.tenants.length).toBeGreaterThan(0);
      for (const t of result.tenants) {
        const doc = letter();
        drawRetailStatement(doc, t, 2025, `${code} — Test`, undefined, {
          subtitle: "2025 Year-End Statement",
          footerRight: `2025 CAM / INS / RET Reconciliation · Suite ${t.suite}`,
        });
        const text = await readBack(out(doc));
        expect(text).toContain(String(t.name).split(" ")[0]);
      }
    });
  }
});

describe("PDF smoke — monthly statement of account", () => {
  it("prints the tenant, the charges and the amount due", async () => {
    const st: TenantStatement = {
      unitRef: "9510-412", skylineUnitRef: "9510-412-CU", propertyCode: "9510", suite: "412",
      tenantName: "Touch of Class", address: ["1 Test Rd", "Lafayette Hill, PA 19444"],
      charges: [
        { dateISO: "2026-10-01", description: "Base Rent", amount: 2450, category: "rent" as any, section: "prior" as any },
        { dateISO: "2026-11-01", description: "CAM Estimate", amount: 385.5, category: "cam" as any, section: "prior" as any },
        { dateISO: null, description: "Open Credits", amount: -120, category: "credit" as any, section: "prior" as any },
      ],
      reportedBalance: 2715.5, priorBalance: 2715.5, currentTotal: 0, chargeTotal: 2715.5, tiesOut: true,
    } as TenantStatement;
    const doc = letter();
    drawMonthlyStatement(doc, st, { propLabel: "9510 — Shops of Lafayette Hill", period: "2026-11", payment: DEFAULT_INSTRUCTIONS });
    const text = await readBack(out(doc));
    expect(text).toContain("Touch of Class");
    expect(text).toContain("2,715");
  });
});

describe("PDF smoke — AvidXchange invoices", () => {
  it("payroll invoice: every property's invoice opens and shows its total", async () => {
    const table = {
      employees: [
        { name: "Cal Cane", employeeId: "9", recoverable: false, top: { "3610": 0.5, "4080": 0.5 }, allocations: { "3610": 0.5, "4080": 0.5 }, marketingToGroups: {} },
        { name: "Dee Dale", employeeId: "7", recoverable: true, top: { "2300": 1 }, allocations: { "2300": 1 }, marketingToGroups: {} },
      ],
      prs: { salaryREC: {}, salaryNR: {} }, propertyMeta: {},
    } as unknown as AllocationTable;
    const payroll = {
      payDate: "12/04/2026",
      totals: { salaryAmt: 6200, overtimeAmt: 150, overtimeHours: 3, holAmt: 0, holHours: 0, er401kAmt: 186, otherAmt: 0, taxesErAmt: 489.75 },
      employees: [
        { name: "Cal Cane", employeeId: "9", salaryAmt: 4000, overtimeAmt: 0, overtimeHours: 0, holAmt: 0, holHours: 0, er401kAmt: 120, otherAmt: 0, taxesErAmt: 306 },
        { name: "Dee Dale", employeeId: "7", salaryAmt: 2200, overtimeAmt: 150, overtimeHours: 3, holAmt: 0, holHours: 0, er401kAmt: 66, otherAmt: 0, taxesErAmt: 183.75 },
      ],
    } as unknown as PayrollParseResult;
    const invoices = buildInvoices(payroll, table);
    expect(invoices.length).toBe(3);
    for (const inv of invoices) {
      const bytes = await renderInvoicePdf({ invoice: inv, payroll, invoiceNumber: `PR${inv.propertyCode}12261` });
      const text = await readBack(bytes);
      expect(text).toContain(whole(inv.total).split(",")[0]);
      expect(text).toMatch(/LIKM4/);
    }
  });

  it("commission invoice opens with vendor, account, suite and the grossed-up total", async () => {
    const entry = {
      id: "c1", quarter: "Q4 26", tenant: "Fenningham Stevens", building: "Building 5", suite: "315",
      sqft: 2400, leaseFrom: "2026-11-01", leaseTo: "2029-10-31", termYears: 3, incentiveAmount: 720,
      comments: "", createdAt: Date.now(),
    };
    const bytes = await renderCommissionInvoicePdf({ entry, amount: 864, invoiceNumber: "Q426ICom-5-315" });
    const text = await readBack(bytes);
    for (const s of ["LIKM4", "1940-8501", "315", "Fenningham", "864"]) expect(text).toContain(s);
  });

  it("check request opens with the vendor, coding and total", async () => {
    const bytes = buildCheckRequestPdf({
      id: "x", number: "CR7010122601", entity: "7010", entityName: "Parkwood Shopping / Office Center",
      vendorCode: "SH003", vendorName: "Sharp Sweeping", vendorAddress: "1 Main St\nBensalem, PA 19020",
      dueDate: "2026-12-30", poNumber: "", purpose: "December parking lot sweeping", cashAccount: 1,
      lines: [{ invoice: "", entity: "7010", account: "6360", sub: "8502", amount: 1020 } as any],
      total: 1020, preparedBy: "Drew Winig", status: "pending", createdAt: "2026-12-16T15:00:00Z",
    } as any);
    const text = await readBack(bytes);
    for (const s of ["SKY CHECK REQUEST", "Sharp Sweeping", "6360", "1,020", "CR7010122601"]) expect(text).toContain(s);
  });
});
