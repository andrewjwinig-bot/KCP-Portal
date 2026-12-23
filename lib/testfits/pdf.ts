// The test-fit LAYOUTS PDF — one landscape page per layout: the PLAN, as big as
// the page allows (owner, 12/2026: "the 3d is kind of not helpful so maybe just
// focus on a bigger 2d view"), with its title block. Built in the browser from
// the same pictures the card and the space page show (lib/testfits), so what
// Nancy sends is what the page shows. The Korman logo heads it; the portal's
// own words — SF, Employees, SF/Employee — never RSF, and no layout name (the
// "Max / Balanced / Roomy" tabs are ours, not the prospect's).

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import type { FitoutEstimate } from "./fitoutCost";
import { imagePath, pictureStamp, picturesStale, viewerUrl, type SavedLayoutMeta, type TestFit } from "./index";

const W = 792, H = 612, M = 32, G = 14;
export const PDF_LOGO = "/site/Korman_CORPORATE_logo_WHT.png";

export async function buildTestFitPdf(
  tf: TestFit, fetchBytes: (path: string) => Promise<ArrayBuffer>, saved?: Record<string, SavedLayoutMeta | undefined>,
  /** A layout's sheet drawn fresh (a stale saved picture — picturesStale), else null for its picture. */
  sheetFor?: (key: string) => Promise<ArrayBuffer | null>,
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${tf.label} · Layout Options`);
  pdf.setAuthor("Korman Commercial Properties");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const navy = rgb(11 / 255, 74 / 255, 125 / 255);
  const rule = rgb(0.82, 0.84, 0.87);
  // The white Korman wordmark on the navy band; the name in type if it can't load.
  const logo = await fetchBytes(PDF_LOGO).then((b) => pdf.embedPng(b)).catch(() => null);

  for (const l of tf.layouts) {
    const page = pdf.addPage([W, H]);
    // Letterhead band: the Korman logo, the park and the website on the right
    // (owner: the website "feels a little out of place" under the plan).
    const band = 38;
    page.drawRectangle({ x: 0, y: H - band, width: W, height: band, color: navy });
    if (logo) {
      const lh = 14, lw = logo.width * lh / logo.height;
      page.drawImage(logo, { x: M, y: H - band / 2 - lh / 2, width: lw, height: lh });
    } else {
      page.drawText("KORMAN COMMERCIAL PROPERTIES", { x: M, y: H - band / 2 - 4, size: 11, font: bold, color: rgb(1, 1, 1) });
    }
    const right = "Neshaminy Interplex · Trevose, PA   |   kormancommercial.com";
    page.drawText(right, { x: W - M - font.widthOfTextAtSize(right, 9.5), y: H - band / 2 - 3.3, size: 9.5, font, color: rgb(1, 1, 1) });

    // The plan sheet, as large as the page allows. Its own title block carries
    // the suite, SF, Employees, SF/Employee and the caveat, so nothing repeats
    // them above or below it (owner: "remove the crossed out text").
    const top = H - band - G, bottom = G;
    const boxW = W - 2 * G, boxH = top - bottom;
    const fresh = sheetFor ? await sheetFor(l.key).catch(() => null) : null;
    const img = await pdf.embedJpg(fresh ?? await fetchBytes(imagePath(tf.unit, l.key, "2d", pictureStamp(saved?.[l.key]))));
    const sc = Math.min(boxW / img.width, boxH / img.height);
    const w = img.width * sc, h = img.height * sc;
    const x0 = G + (boxW - w) / 2, y0 = bottom + (boxH - h) / 2;
    page.drawImage(img, { x: x0, y: y0, width: w, height: h });
    page.drawRectangle({ x: x0, y: y0, width: w, height: h, borderColor: rule, borderWidth: 0.75 });
  }
  return pdf.save();
}

/** A layout's plan sheet drawn NOW, in a hidden read-only planner — for a
 *  saved layout whose stored picture predates the way pictures are taken
 *  (picturesStale: cropped, dark, the old title block). The planner draws the
 *  plan without WebGL, so this works in any browser. JPEG bytes, or null. */
async function liveSheet(tf: TestFit, key: string, people: number): Promise<ArrayBuffer | null> {
  type K = { rev: () => number; clear: () => void; view: (v: "2d" | "3d") => void; fit?: () => void; stamp?: (on: boolean) => void; snap: () => HTMLCanvasElement | null };
  type Block = (c: HTMLCanvasElement, info: Record<string, unknown>) => Promise<HTMLCanvasElement>;
  const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
  const f = document.createElement("iframe");
  f.src = viewerUrl(tf.unit, key, { view: true }) + "&embed=1";
  f.setAttribute("aria-hidden", "true");
  f.style.cssText = "position:fixed;left:-20000px;top:0;width:1400px;height:900px;border:0;pointer-events:none";
  document.body.appendChild(f);
  try {
    let k: K | null = null;
    for (let i = 0; i < 60 && !(k && k.rev()); i++) { await wait(500); k = (f.contentWindow as unknown as { __kcp?: K } | null)?.__kcp ?? null; }
    if (!k) return null;
    await wait(800);
    k.clear(); k.stamp?.(false); k.view("2d"); await wait(500); k.fit?.(); await wait(400);
    const c = k.snap();
    if (!c) return null;
    const block = (f.contentWindow as unknown as { __kcpTitleBlock?: Block } | null)?.__kcpTitleBlock;
    const [building, suite] = tf.label.split(" · ");
    const sheet = block ? await block(c, { unit: tf.unit, building, suite, rsf: tf.rsf, layout: "", people, north: tf.north ?? null }) : c;
    const b64 = sheet.toDataURL("image/jpeg", 0.88).split(",")[1];
    return Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)).buffer;
  } finally {
    f.remove();
  }
}

/** Build it and hand it to the browser as a download. */
export async function downloadTestFitPdf(tf: TestFit, saved?: Record<string, SavedLayoutMeta | undefined>): Promise<void> {
  const bytes = await buildTestFitPdf(tf, async (p) => {
    const r = await fetch(p);
    if (!r.ok) throw new Error(`Could not load ${p} (${r.status}).`);
    return r.arrayBuffer();
  }, saved, (key) => (picturesStale(saved?.[key]) ? liveSheet(tf, key, tf.layouts.find((l) => l.key === key)?.desks ?? 0) : Promise.resolve(null)));
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${tf.label.replace(/[^A-Za-z0-9 ]+/g, "").replace(/\s+/g, " ").trim()} - Layout Options.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** A SUBDIVIDE STUDY's PDF (owner, 12/2026: "when user downloads subdivision
 *  study include the proposed subdivisions but also include the TODAY layout
 *  after"): the proposed plan, its suites as a table (SF, the code's limit,
 *  desks, SF per employee, entries, windows) and what it changes, then the
 *  suite as it is today. Every page carries the letterhead band and says which
 *  it is. The two plans are the planner's own sheets, taken on download. */
export type StudyPdfRow = { name: string; /** RSF: usable + 10% (subdivide.ts) */ sf: number; usable?: number; fits?: number; desks?: number; entries?: number | null; windows?: number | null; room?: boolean };
export type StudyPdfInput = {
  label: string; studyName: string;
  proposed: Uint8Array; today: Uint8Array;
  /** People in the stock layout shown as today (its own sheet), when one is. */
  todayPeople?: number | null;
  rows: StudyPdfRow[]; suiteSf: number; suiteUsable?: number; changes?: string | null;
  /** The study's fit-out estimate (fitoutCost.ts), on its own page. */
  fitout?: (FitoutEstimate & { contingencyPct: number; rentPsf: number | null }) | null;
};

export async function buildStudyPdf(input: StudyPdfInput, fetchBytes: (path: string) => Promise<ArrayBuffer>): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`${input.label} · ${input.studyName}`);
  pdf.setAuthor("Korman Commercial Properties");
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const navy = rgb(11 / 255, 74 / 255, 125 / 255);
  const ink = rgb(16 / 255, 24 / 255, 40 / 255);
  const muted = rgb(71 / 255, 84 / 255, 103 / 255);
  const rule = rgb(0.82, 0.84, 0.87);
  const hair = rgb(0.92, 0.93, 0.94);
  const red = rgb(180 / 255, 35 / 255, 24 / 255);
  const logo = await fetchBytes(PDF_LOGO).then((b) => pdf.embedPng(b)).catch(() => null);
  const band = 38;

  const header = (caption: string) => {
    const page = pdf.addPage([W, H]);
    page.drawRectangle({ x: 0, y: H - band, width: W, height: band, color: navy });
    if (logo) {
      const lh = 14, lw = logo.width * lh / logo.height;
      page.drawImage(logo, { x: M, y: H - band / 2 - lh / 2, width: lw, height: lh });
    } else {
      page.drawText("KORMAN COMMERCIAL PROPERTIES", { x: M, y: H - band / 2 - 4, size: 11, font: bold, color: rgb(1, 1, 1) });
    }
    const right = `${input.label}   |   ${caption}`;
    page.drawText(right, { x: W - M - bold.widthOfTextAtSize(right, 10), y: H - band / 2 - 3.5, size: 10, font: bold, color: rgb(1, 1, 1) });
    return page;
  };
  const sheet = async (bytes: Uint8Array, caption: string) => {
    const page = header(caption);
    const img = await pdf.embedJpg(bytes);
    const top = H - band - G, bottom = G, boxW = W - 2 * G, boxH = top - bottom;
    const sc = Math.min(boxW / img.width, boxH / img.height);
    const w = img.width * sc, h = img.height * sc;
    const x0 = G + (boxW - w) / 2, y0 = bottom + (boxH - h) / 2;
    page.drawImage(img, { x: x0, y: y0, width: w, height: h });
    page.drawRectangle({ x: x0, y: y0, width: w, height: h, borderColor: rule, borderWidth: 0.75 });
  };

  await sheet(input.proposed, `Proposed · ${input.studyName}`);

  // The suites, as the card's table reads.
  const page = header(`Proposed Suites · ${input.studyName}`);
  let y = H - band - 44;
  page.drawText("Proposed Suites", { x: M, y, size: 18, font: bold, color: ink });
  y -= 18;
  page.drawText(`${input.label} · ${input.suiteSf.toLocaleString("en-US")} SF on the rent roll`, { x: M, y, size: 10.5, font, color: muted });
  y -= 30;
  const cols = [
    { h: "SPACE", x: M, w: 200, left: true },
    { h: "USABLE SF", x: M + 200, w: 72 },
    { h: "RSF", x: M + 272, w: 60 },
    { h: "FITS (CODE)", x: M + 332, w: 78 },
    { h: "DESKS", x: M + 410, w: 56 },
    { h: "SF / EMPLOYEE", x: M + 466, w: 92 },
    { h: "ENTRIES", x: M + 558, w: 70 },
    { h: "WINDOWS", x: M + 628, w: 100 },
  ];
  const cell = (s: string, c: typeof cols[number], yy: number, f = font, size = 10.5, color = ink) => {
    const tw = f.widthOfTextAtSize(s, size);
    page.drawText(s, { x: c.left ? c.x : c.x + c.w - tw, y: yy, size, font: f, color });
  };
  cols.forEach((c) => cell(c.h, c, y, bold, 8.5, muted));
  y -= 8;
  page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.75, color: rule });
  const n = (v: number | null | undefined) => (v ? v.toLocaleString("en-US") : "—");
  for (const r of input.rows) {
    if (y < 90) break;
    y -= 22;
    const c0 = { ...cols[0], x: cols[0].x + (r.room ? 16 : 0) };
    cell(r.name, c0, y, r.room ? font : bold, 10.5, r.room ? muted : ink);
    cell(n(r.usable), cols[1], y, font, 10.5, r.room ? muted : ink);
    cell(n(r.sf), cols[2], y, r.room ? font : bold, 10.5, r.room ? muted : ink);
    cell(n(r.fits), cols[3], y, r.room ? font : bold, 10.5, r.room ? muted : ink);
    cell(n(r.desks), cols[4], y, font, 10.5, r.desks && r.fits && r.desks > r.fits ? red : r.room ? muted : ink);
    cell(r.desks ? Math.round(r.sf / r.desks).toLocaleString("en-US") : "—", cols[5], y, font, 10.5, r.room ? muted : ink);
    if (!r.room) {
      cell(r.entries === 0 ? "No entry" : n(r.entries), cols[6], y, r.entries === 0 ? bold : font, 10.5, r.entries === 0 ? red : ink);
      cell(n(r.windows), cols[7], y);
    }
    page.drawLine({ start: { x: M, y: y - 8 }, end: { x: W - M, y: y - 8 }, thickness: 0.5, color: hair });
  }
  const pieces = input.rows.filter((r) => !r.room);
  y -= 24;
  page.drawLine({ start: { x: M, y: y + 14 }, end: { x: W - M, y: y + 14 }, thickness: 1.5, color: rule });
  cell("Suite", cols[0], y, bold);
  cell(n(input.suiteUsable), cols[1], y, bold);
  cell(n(input.suiteSf), cols[2], y, bold);
  cell(n(pieces.reduce((s, r) => s + (r.fits ?? 0), 0)), cols[3], y, bold);
  const d = pieces.reduce((s, r) => s + (r.desks ?? 0), 0);
  cell(d ? d.toLocaleString("en-US") : "—", cols[4], y, bold);
  y -= 34;
  if (input.changes) {
    page.drawText("Changes from the suite", { x: M, y, size: 10.5, font: bold, color: ink });
    y -= 16;
    page.drawText(input.changes, { x: M, y, size: 10.5, font, color: muted, maxWidth: W - 2 * M });
    y -= 26;
  }
  const notes = [
    "RSF is each space's usable SF plus a 10% load factor; the suite's RSF is the rent roll's. Fits is the most people the code allows (RSF ÷ 150).",
    "Conceptual study for discussion. Dimensions are approximate and should be field verified.",
  ];
  for (const t of notes) { page.drawText(t, { x: M, y, size: 9, font, color: muted, maxWidth: W - 2 * M }); y -= 14; }

  if (input.fitout) {
    const f = input.fitout;
    const pg = header(`Fit-Out Estimate · ${input.studyName}`);
    let yy = H - band - 44;
    pg.drawText("Fit-Out Estimate", { x: M, y: yy, size: 18, font: bold, color: ink });
    yy -= 18;
    pg.drawText(`${input.label} · ${input.studyName}`, { x: M, y: yy, size: 10.5, font, color: muted });
    yy -= 34;
    const usd = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
    const tiles: [string, string][] = [
      ["EST. COST", usd(f.total)],
      ["COST / SF", f.perRsf != null ? `$${f.perRsf.toFixed(2)}` : "—"],
      ["RENT / YR", f.annualRent != null ? usd(f.annualRent) : "—"],
      ["PAYBACK", f.months != null ? `${f.months.toLocaleString("en-US")} mo` : "—"],
    ];
    const tw = (W - 2 * M - 3 * 12) / 4;
    tiles.forEach(([l, v], i) => {
      const x = M + i * (tw + 12);
      pg.drawRectangle({ x, y: yy - 30, width: tw, height: 52, borderColor: i === 0 ? navy : rule, borderWidth: 0.75 });
      pg.drawText(v, { x: x + 12, y: yy, size: 17, font: bold, color: ink });
      pg.drawText(l, { x: x + 12, y: yy - 20, size: 8.5, font: bold, color: i === 0 ? navy : muted });
    });
    yy -= 66;
    const c1 = M, c2 = M + 420, c3 = W - M;
    const right = (t: string, x: number, y: number, f2 = font, c = ink) => pg.drawText(t, { x: x - f2.widthOfTextAtSize(t, 10.5), y, size: 10.5, font: f2, color: c });
    pg.drawText("ITEM", { x: c1, y: yy, size: 8.5, font: bold, color: muted });
    right("QUANTITY", c2, yy, bold, muted);
    right("COST", c3, yy, bold, muted);
    yy -= 8;
    pg.drawLine({ start: { x: M, y: yy }, end: { x: W - M, y: yy }, thickness: 0.75, color: rule });
    const rowsOut: [string, string, string][] = [
      ...f.lines.map((l): [string, string, string] => [l.label, l.qty, Math.round(l.amount).toLocaleString("en-US")]),
      ["Contingency", `${f.contingencyPct}%`, f.contingency.toLocaleString("en-US")],
    ];
    for (const [a, b, c] of rowsOut) {
      yy -= 20;
      pg.drawText(a, { x: c1, y: yy, size: 10.5, font, color: ink });
      right(b, c2, yy, font, muted);
      right(c, c3, yy);
      pg.drawLine({ start: { x: M, y: yy - 7 }, end: { x: W - M, y: yy - 7 }, thickness: 0.5, color: hair });
    }
    yy -= 24;
    pg.drawLine({ start: { x: M, y: yy + 14 }, end: { x: W - M, y: yy + 14 }, thickness: 1.5, color: rule });
    pg.drawText("Total", { x: c1, y: yy, size: 10.5, font: bold, color: ink });
    right(usd(f.total), c3, yy, bold);
    yy -= 32;
    const notes = [
      f.rentPsf ? `Rent: the new suites' RSF at $${f.rentPsf.toFixed(2)}/SF a year. Payback is the estimated cost over a month's rent.` : "No asking rent set, so no rent or payback.",
      "Rough estimate for discussion — get bids before committing. Walls and doors are measured off the study; paint and carpet cover the new suites' usable SF.",
    ];
    for (const t of notes) { pg.drawText(t, { x: M, y: yy, size: 9, font, color: muted, maxWidth: W - 2 * M }); yy -= 14; }
  }

  await sheet(input.today, input.todayPeople ? `Today · As Built · ${input.todayPeople} Employees` : "Today · As Built");
  return pdf.save();
}

export async function downloadStudyPdf(input: StudyPdfInput): Promise<void> {
  const bytes = await buildStudyPdf(input, async (p) => {
    const r = await fetch(p);
    if (!r.ok) throw new Error(`Could not load ${p} (${r.status}).`);
    return r.arrayBuffer();
  });
  const blob = new Blob([bytes as BlobPart], { type: "application/pdf" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `${`${input.label} ${input.studyName}`.replace(/[^A-Za-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim()}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
