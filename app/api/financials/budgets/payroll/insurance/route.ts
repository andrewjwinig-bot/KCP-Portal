import { NextResponse } from "next/server";
import { budgetUser } from "@/lib/financials/budgets/currentUser";
import { canSeePayroll } from "@/lib/financials/budgets/contributors";
import { getPayrollBudget } from "@/lib/financials/budgets/payrollBudgetStore";
import { withRollSqft } from "@/lib/financials/budgets/payrollBudget";
import { sqftForYear } from "@/lib/financials/budgets/payrollFlowLoad";
import {
  billBackSplit, INSURANCE_BILL_SEED, insuranceInvoiceNumber, policyYearLabel, sanitizeBill, type InsuranceBill,
} from "@/lib/financials/budgets/insuranceBillBack";
import { buildInsuranceInvoicePdf } from "@/lib/financials/budgets/insuranceBillBackPdf";
import { deliverInvoicesToAvid } from "@/lib/invoicing/avidDelivery";
import { saveSentInvoiceArchive } from "@/lib/invoicing/sentInvoiceArchive";
import { ALLOC_VENDOR_CODE } from "@/lib/allocated-invoicer/invoice";
import { PROPERTY_DEFS } from "@/lib/properties/data";
import { getJSON, storeJSON } from "@/lib/storage";
import { USERS } from "@/lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// LIK'S INSURANCE, BILLED BACK ONCE (`insuranceBillBack.ts`). Behind the
// payroll budget's own gate (`canSeePayroll`) — it reads the allocation.
//   GET ?year=            → the bill, its split by property, the send record
//   GET ?year=&pdf=CODE   → one property's invoice as it would send
//   POST { action: "save", year, bill } → the policies' amounts
//   POST { action: "send", year }       → one invoice per property to AvidXchange

const PREFIX = "insurance-billbacks";
const DREW = "dwinig@kormancommercial.com";

type Record_ = { bill: InsuranceBill; sentAt?: string; sentBy?: string | null; invoiceCount?: number; billed?: number; allDelivered?: boolean };

const yearOf = (v: unknown) => { const y = Number(v); return Number.isInteger(y) && y >= 2020 && y <= 2100 ? y : null; };
const nameOf = (code: string) => PROPERTY_DEFS.find((p) => p.id === code)?.name ?? code;
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });

async function load(year: number) {
  const rec = (await getJSON(PREFIX, `${year}`, { retryOnMiss: true })) as Record_ | null;
  const base = rec?.bill ?? (INSURANCE_BILL_SEED.payrollYear === year ? INSURANCE_BILL_SEED : null);
  if (!base) return null;
  const [{ doc }, { sqft }] = await Promise.all([getPayrollBudget(year), sqftForYear(year)]);
  const pdoc = withRollSqft(doc, sqft);
  // Workers comp is the payroll budget's own premium — one figure, typed there.
  const bill: InsuranceBill = {
    ...base,
    policies: base.policies.map((p) => (p.kind === "workComp" && (pdoc.workCompPremium || 0) > 0 ? { ...p, amount: pdoc.workCompPremium! } : p)),
  };
  const split = billBackSplit(pdoc, bill);
  return { rec, bill, split };
}

export async function GET(req: Request) {
  const user = await budgetUser();
  if (!canSeePayroll(user)) return NextResponse.json({ error: "The payroll budget is restricted." }, { status: 403 });
  const url = new URL(req.url);
  const year = yearOf(url.searchParams.get("year"));
  if (!year) return NextResponse.json({ error: "year is required" }, { status: 400 });
  const got = await load(year);
  if (!got) return NextResponse.json({ bill: null });
  const { rec, bill, split } = got;
  const pdfFor = url.searchParams.get("pdf");
  if (pdfFor) {
    const property = split.properties.find((p) => p.code === pdfFor);
    if (!property) return NextResponse.json({ error: "No invoice for that property." }, { status: 404 });
    const number = insuranceInvoiceNumber(property.code, bill);
    const pdf = buildInsuranceInvoicePdf({ bill, property, propertyName: nameOf(property.code), invoiceNumber: number, invoiceDate: rec?.sentAt?.slice(0, 10) ?? today() });
    return new NextResponse(Buffer.from(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${number}.pdf"` } });
  }
  return NextResponse.json({
    bill,
    split: { ...split, properties: split.properties.map((p) => ({ ...p, name: nameOf(p.code), invoiceNumber: insuranceInvoiceNumber(p.code, bill) })) },
    sent: rec?.sentAt ? { at: rec.sentAt, by: rec.sentBy ?? null, invoiceCount: rec.invoiceCount ?? 0, billed: rec.billed ?? 0, allDelivered: rec.allDelivered !== false } : null,
  });
}

export async function POST(req: Request) {
  const user = await budgetUser();
  if (!canSeePayroll(user)) return NextResponse.json({ error: "The payroll budget is restricted." }, { status: 403 });
  const body = await req.json().catch(() => null);
  const year = yearOf(body?.year);
  if (!year) return NextResponse.json({ error: "year is required" }, { status: 400 });
  const by = USERS[user!]?.label ?? String(user);

  if (body?.action === "save") {
    const rec = (await getJSON(PREFIX, `${year}`, { retryOnMiss: true })) as Record_ | null;
    if (rec?.sentAt) return NextResponse.json({ error: "Already sent to AvidXchange — the amounts are locked." }, { status: 409 });
    const base = rec?.bill ?? INSURANCE_BILL_SEED;
    await storeJSON(PREFIX, `${year}`, { ...(rec ?? {}), bill: sanitizeBill(body.bill, base) });
    return NextResponse.json({ ok: true });
  }

  if (body?.action === "send") {
    const got = await load(year);
    if (!got) return NextResponse.json({ error: "No insurance bill for that year." }, { status: 404 });
    const { rec, bill, split } = got;
    if (!split.properties.length) return NextResponse.json({ error: "Nothing to bill." }, { status: 400 });
    const date = today();
    const invoices = split.properties.map((p) => {
      const number = insuranceInvoiceNumber(p.code, bill);
      const pdf = buildInsuranceInvoicePdf({ bill, property: p, propertyName: nameOf(p.code), invoiceNumber: number, invoiceDate: date });
      return { propertyLabel: `${p.code} — ${nameOf(p.code)}`, fileName: `${number}.pdf`, pdf: Buffer.from(pdf), code: p.code, amount: p.total };
    });
    const result = await deliverInvoicesToAvid({
      source: "insurance",
      label: "Insurance",
      period: bill.id,
      periodLabel: `${policyYearLabel(bill)} insurance`,
      invoices: invoices.map(({ propertyLabel, fileName, pdf }) => ({ propertyLabel, fileName, pdf })),
      byProperty: split.properties.map((p) => ({ code: p.code, name: nameOf(p.code), amount: p.total })),
      total: split.billed,
      teamCc: [DREW],
      vendorCode: ALLOC_VENDOR_CODE,
      by,
    });
    if (result.inProgress) return NextResponse.json({ error: "Already sending — wait a moment and refresh." }, { status: 409 });
    if (!result.mailConfigured) return NextResponse.json({ error: "Email isn't configured, so nothing was sent." }, { status: 503 });
    const sentAt = new Date().toISOString();
    if (result.avidSent > 0 || result.allDelivered) {
      await saveSentInvoiceArchive({
        source: "insurance", period: bill.id, sentAt, sentBy: by,
        invoices: invoices.map((i) => ({ fileName: i.fileName, propertyLabel: i.propertyLabel, code: i.code, amount: i.amount, pdfBase64: i.pdf.toString("base64") })),
      });
      await storeJSON(PREFIX, `${year}`, { ...(rec ?? {}), bill, sentAt, sentBy: by, invoiceCount: invoices.length, billed: split.billed, allDelivered: result.allDelivered });
    }
    return NextResponse.json({ ok: true, result, invoiceCount: invoices.length, billed: split.billed });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
