// The test-fit LAYOUTS PDF — one landscape page per layout: the PLAN, as big as
// the page allows (owner, 12/2026: "the 3d is kind of not helpful so maybe just
// focus on a bigger 2d view"), with its title block. Built in the browser from
// the same pictures the card and the space page show (lib/testfits), so what
// Nancy sends is what the page shows. The Korman logo heads it; the portal's
// own words — SF, Employees, SF/Employee — never RSF, and no layout name (the
// "Max / Balanced / Roomy" tabs are ours, not the prospect's).

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { imagePath, rsfPerDesk, type SavedLayoutMeta, type TestFit } from "./index";

const W = 792, H = 612, M = 32;
export const PDF_LOGO = "/site/Korman_CORPORATE_logo_WHT.png";

export async function buildTestFitPdf(tf: TestFit, fetchBytes: (path: string) => Promise<ArrayBuffer>, saved?: Record<string, SavedLayoutMeta | undefined>): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${tf.label} · Layout Options`);
  pdf.setAuthor("Korman Commercial Properties");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const navy = rgb(11 / 255, 74 / 255, 125 / 255);
  const ink = rgb(0.06, 0.09, 0.16);
  const gray = rgb(0.28, 0.33, 0.40);
  const rule = rgb(0.82, 0.84, 0.87);
  // The white Korman wordmark on the navy band; the name in type if it can't load.
  const logo = await fetchBytes(PDF_LOGO).then((b) => pdf.embedPng(b)).catch(() => null);

  for (const l of tf.layouts) {
    const page = pdf.addPage([W, H]);
    // Letterhead band: the Korman logo, the park on the right.
    const band = 46;
    page.drawRectangle({ x: 0, y: H - band, width: W, height: band, color: navy });
    if (logo) {
      const lh = 15, lw = logo.width * lh / logo.height;
      page.drawImage(logo, { x: M, y: H - band / 2 - lh / 2, width: lw, height: lh });
    } else {
      page.drawText("KORMAN COMMERCIAL PROPERTIES", { x: M, y: H - band / 2 - 4, size: 11, font: bold, color: rgb(1, 1, 1) });
    }
    const right = "Neshaminy Interplex · Trevose, PA";
    page.drawText(right, { x: W - M - font.widthOfTextAtSize(right, 10), y: H - band / 2 - 3.5, size: 10, font, color: rgb(1, 1, 1) });

    // Title and figures on one row, what's in it under the title.
    page.drawText(tf.label, { x: M, y: H - 78, size: 20, font: bold, color: ink });
    const per = rsfPerDesk(tf, l);
    const figs = `${l.desks} ${l.desks === 1 ? "Employee" : "Employees"}  ·  ${per.toLocaleString("en-US")} SF/Employee  ·  ${tf.rsf.toLocaleString("en-US")} SF`;
    page.drawText(figs, { x: W - M - bold.widthOfTextAtSize(figs, 12), y: H - 78, size: 12, font: bold, color: navy });
    if (l.summary) page.drawText(l.summary, { x: M, y: H - 96, size: 10.5, font, color: gray });

    // The plan sheet (plan + title block), as large as fits.
    const top = H - 108, bottom = 50;
    const boxW = W - 2 * M, boxH = top - bottom;
    const img = await pdf.embedJpg(await fetchBytes(imagePath(tf.unit, l.key, "2d", saved?.[l.key]?.savedAt)));
    const sc = Math.min(boxW / img.width, boxH / img.height);
    const w = img.width * sc, h = img.height * sc;
    const x0 = M + (boxW - w) / 2, y0 = bottom + (boxH - h) / 2;
    page.drawImage(img, { x: x0, y: y0, width: w, height: h });
    page.drawRectangle({ x: x0, y: y0, width: w, height: h, borderColor: rule, borderWidth: 0.75 });

    // Footnote
    page.drawText("Conceptual layout for discussion. Dimensions are approximate and should be field verified; furniture is illustrative.",
      { x: M, y: 30, size: 8.5, font, color: gray });
    page.drawText("kormancommercial.com", { x: W - M - font.widthOfTextAtSize("kormancommercial.com", 8.5), y: 30, size: 8.5, font, color: gray });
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
