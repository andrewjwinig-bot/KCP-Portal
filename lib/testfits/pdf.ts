// The test-fit LAYOUTS PDF — one landscape page per layout: the plan, the 3D
// view, desks and RSF per person. Built in the browser from the same images
// the card and the space page show (lib/testfits), so what Nancy sends is what
// the page shows. A sales sheet, not an invoice, so it has its own simple look.

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { capacityText, imagePath, rsfPerDesk, type SavedLayoutMeta, type TestFit } from "./index";

const W = 792, H = 612, M = 36;

export async function buildTestFitPdf(tf: TestFit, fetchBytes: (path: string) => Promise<ArrayBuffer>, saved?: Record<string, SavedLayoutMeta | undefined>): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${tf.label} · Layout Options`);
  pdf.setAuthor("Korman Commercial Properties");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const navy = rgb(11 / 255, 74 / 255, 125 / 255);
  const ink = rgb(0.06, 0.09, 0.16);
  const gray = rgb(0.28, 0.33, 0.40);
  const rule = rgb(0.89, 0.91, 0.93);

  for (const [n, l] of tf.layouts.entries()) {
    const page = pdf.addPage([W, H]);
    // Letterhead band
    page.drawRectangle({ x: 0, y: H - 54, width: W, height: 54, color: navy });
    page.drawText("KORMAN COMMERCIAL PROPERTIES", { x: M, y: H - 33, size: 11, font: bold, color: rgb(1, 1, 1) });
    const right = `Neshaminy Interplex · Trevose, PA`;
    page.drawText(right, { x: W - M - font.widthOfTextAtSize(right, 10), y: H - 33, size: 10, font, color: rgb(1, 1, 1) });

    // Title + figures
    page.drawText(`${tf.label} · ${l.name}`, { x: M, y: H - 90, size: 22, font: bold, color: ink });
    const figs = `${l.desks} people  ·  ${rsfPerDesk(tf, l)} RSF per person  ·  ${tf.rsf.toLocaleString("en-US")} RSF`;
    page.drawText(figs, { x: M, y: H - 112, size: 12, font: bold, color: navy });
    page.drawText(l.summary, { x: M, y: H - 130, size: 11, font, color: gray });
    const of = `Layout ${n + 1} of ${tf.layouts.length}  ·  ${capacityText(tf)}`;
    page.drawText(of, { x: W - M - font.widthOfTextAtSize(of, 10), y: H - 112, size: 10, font, color: gray });

    // The plan (left) and the 3D view (right), each fitted into its box.
    const top = H - 146, bottom = 62, gap = 16;
    const boxW = (W - 2 * M - gap) / 2, boxH = top - bottom;
    for (const [i, view] of (["2d", "3d"] as const).entries()) {
      const img = await pdf.embedJpg(await fetchBytes(imagePath(tf.unit, l.key, view, saved?.[l.key]?.savedAt)));
      const s = Math.min(boxW / img.width, boxH / img.height);
      const w = img.width * s, h = img.height * s;
      const x0 = M + i * (boxW + gap);
      page.drawRectangle({ x: x0, y: bottom, width: boxW, height: boxH, borderColor: rule, borderWidth: 1 });
      page.drawImage(img, { x: x0 + (boxW - w) / 2, y: bottom + (boxH - h) / 2, width: w, height: h });
    }

    // Footnote
    page.drawLine({ start: { x: M, y: 48 }, end: { x: W - M, y: 48 }, thickness: 0.75, color: rule });
    page.drawText("Conceptual layout for discussion. Dimensions are approximate and should be field verified; furniture is illustrative.",
      { x: M, y: 34, size: 8.5, font, color: gray });
    page.drawText("kormancommercial.com", { x: W - M - font.widthOfTextAtSize("kormancommercial.com", 8.5), y: 34, size: 8.5, font, color: gray });
  }
  return pdf.save();
}

/** Build it and hand it to the browser as a download. */
export async function downloadTestFitPdf(tf: TestFit, saved?: Record<string, SavedLayoutMeta | undefined>): Promise<void> {
  const bytes = await buildTestFitPdf(tf, async (p) => {
    const r = await fetch(p);
    if (!r.ok) throw new Error(`Could not load ${p} (${r.status}).`);
    return r.arrayBuffer();
  }, saved);
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${tf.label.replace(/[^A-Za-z0-9 ]+/g, "").replace(/\s+/g, " ").trim()} - Layout Options.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
