import { NextResponse } from "next/server";
import JSZip from "jszip";
import { getInvoiceArchive } from "@/lib/allocated-invoicer/invoiceArchive";
import { propertyBackupPdf } from "@/lib/allocated-invoicer/autoProcess";
import { PDFDocument } from "pdf-lib";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

// GET ?period=&file= — one archived invoice PDF (inline, to view; add
// &download=1 to save), or with no `file` the whole month as a ZIP. These are
// the PDFs exactly as they went to AvidXchange (`invoiceArchive.ts`).
export async function GET(req: Request) {
  const u = new URL(req.url);
  const period = u.searchParams.get("period") ?? "";
  const file = u.searchParams.get("file");
  // &backup=<property> — that property's supporting detail for the send: every
  // allocated GL entry × its %, against what its invoices billed (a reference,
  // for sends made before invoices carried their own backup pages).
  const backup = u.searchParams.get("backup");
  // &property=<code> — that property's invoices for the send as ONE PDF, the
  // way every invoice reads from 12/3/26 (owner: "put the backup with the
  // invoices even though they were already sent"): each invoice exactly as it
  // went to AvidXchange, then its Supporting Detail. An invoice that already
  // carries its own backup pages gets nothing added.
  const property = u.searchParams.get("property");
  if (period && property) {
    const a = await getInvoiceArchive(period);
    const invs = (a?.invoices ?? []).filter((i) => i.propertyLabel.startsWith(`${property} `))
      .sort((x, y) => Number(/SUPPLEMENTAL/i.test(x.fileName)) - Number(/SUPPLEMENTAL/i.test(y.fileName)));
    if (!invs.length) return NextResponse.json({ error: "No invoices for that property on this send." }, { status: 404 });
    const out = await PDFDocument.create();
    const add = async (bytes: Uint8Array) => {
      const src = await PDFDocument.load(bytes);
      for (const pg of await out.copyPages(src, src.getPageIndices())) out.addPage(pg);
    };
    let hasBackup = false;
    for (const i of invs) {
      const bytes = Buffer.from(i.pdfBase64, "base64");
      if (bytes.toString("latin1").includes("SUPPORTING DETAIL")) hasBackup = true;
      await add(bytes);
    }
    if (!hasBackup && !a?.reconstructed) {
      const b = await propertyBackupPdf(period, property);
      if (!("error" in b)) await add(b.buffer);
    }
    const name = `${period} - ${invs[0].propertyLabel.replace(/ — /, " - ")} - Invoice and Backup.pdf`.replace(/[^\w .()&-]+/g, "_");
    return new NextResponse(Buffer.from(await out.save()), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `${u.searchParams.get("download") ? "attachment" : "inline"}; filename="${name}"` },
    });
  }
  if (period && backup) {
    const r = await propertyBackupPdf(period, backup);
    if ("error" in r) return NextResponse.json({ error: r.error }, { status: 404 });
    return new NextResponse(r.buffer, {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `${u.searchParams.get("download") ? "attachment" : "inline"}; filename="${r.fileName.replace(/[^\w .()&-]+/g, "_")}"` },
    });
  }
  const a = period ? await getInvoiceArchive(period) : null;
  if (!a) return NextResponse.json({ error: "No archived invoices for that period." }, { status: 404 });
  const safe = (s: string) => s.replace(/[^\w .()&-]+/g, "_");
  if (file) {
    const inv = a.invoices.find((i) => i.fileName === file);
    if (!inv) return NextResponse.json({ error: "Invoice not found." }, { status: 404 });
    const name = safe(inv.fileName.split("/").pop() || "invoice.pdf");
    return new NextResponse(Buffer.from(inv.pdfBase64, "base64"), {
      headers: { "Content-Type": "application/pdf", "Content-Disposition": `${u.searchParams.get("download") ? "attachment" : "inline"}; filename="${name}"` },
    });
  }
  const zip = new JSZip();
  for (const i of a.invoices) zip.file(i.fileName, Buffer.from(i.pdfBase64, "base64"));
  const buf = await zip.generateAsync({ type: "nodebuffer" });
  return new NextResponse(buf, {
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${safe(period)} - Allocated Invoices.zip"` },
  });
}
