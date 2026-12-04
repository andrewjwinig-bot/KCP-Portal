import "server-only";
import { readFile } from "fs/promises";
import path from "path";
import { rgb, type PDFDocument, type PDFFont } from "pdf-lib";
import { EXPIRY_COLOR, EXPIRY_LABEL, EXPIRY_ORDER, expiryBucket, isoDate, type ExpiryBucket } from "@/lib/centers/designed/staffPlanMath";
import { buildingPlanFor, floorLabel } from "./plans";

// The status report's FLOOR PLAN pages for an office building (owner: "in the
// status report instead of having the generic floorplans actually show the
// leased vs occupied space color coded and filled in"): ONE landscape page per
// building with every MAPPED floor on it (owner: "fit all … on to one page per
// building"), right after the building's rent roll, each suite filled by the
// report's OWN roll (the month being reported, not today's) in the property
// page's lease-expiry colours, so the two read alike.

const W = 792;
const H = 612;
const M = 36;

type Unit = { unitRef: string; isVacant?: boolean; occupantName?: string | null; leaseTo?: string | null; sqft?: number; amenity?: unknown };

const hex = (h: string) => rgb(parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255);

const fit = (s: string, font: PDFFont, size: number, max: number) => {
  if (font.widthOfTextAtSize(s, size) <= max) return s;
  let t = s;
  while (t.length > 1 && font.widthOfTextAtSize(`${t}…`, size) > max) t = t.slice(0, -1);
  return `${t}…`;
};

/** The grid that draws every floor largest: try each column count, keep the
 *  one whose smallest floor scale is biggest. */
export function floorGrid(floors: { width: number; height: number }[], boxW: number, boxH: number, gap = 12, labelH = 14) {
  let best = { cols: 1, rows: floors.length, scale: 0 };
  for (let cols = 1; cols <= floors.length; cols++) {
    const rows = Math.ceil(floors.length / cols);
    const cw = (boxW - gap * (cols - 1)) / cols;
    const ch = (boxH - gap * (rows - 1)) / rows - labelH;
    if (cw <= 0 || ch <= 0) continue;
    const scale = Math.min(...floors.map((f) => Math.min(cw / f.width, ch / f.height)));
    if (scale > best.scale) best = { cols, rows, scale };
  }
  return best;
}

/** ONE landscape page per building, every mapped floor on it (owner: "fit all
 *  buildings floorplans on to one page … now its like 42 pages"). Returns the
 *  number of floors drawn. */
export async function drawFloorPlanPages(
  pdf: PDFDocument,
  fonts: { font: PDFFont; bold: PDFFont },
  prop: { propertyCode: string; units: Unit[] },
  opts: { name: string; reportTitle: string; asOf: Date },
): Promise<number> {
  const bp = buildingPlanFor(prop.propertyCode);
  if (!bp) return 0;
  const { font, bold } = fonts;
  const byRef = new Map<string, Unit[]>();
  for (const u of prop.units ?? []) {
    if (u.amenity) continue;
    const k = String(u.unitRef).toUpperCase();
    byRef.set(k, [...(byRef.get(k) ?? []), u]);
  }
  const floors: { f: (typeof bp.floors)[number]; png: Awaited<ReturnType<PDFDocument["embedPng"]>> }[] = [];
  for (const f of bp.floors) {
    if (!f.suites.length) continue;
    try {
      floors.push({ f, png: await pdf.embedPng(await readFile(path.join(process.cwd(), "public", f.pdfSrc ?? f.src))) });
    } catch {
      continue; // image not deployed with the function — skip the floor rather than fail the report
    }
  }
  if (!floors.length) return 0;

  const page = pdf.addPage([W, H]);
  page.drawLine({ start: { x: M, y: H - M }, end: { x: W - M, y: H - M }, thickness: 2, color: hex("#0b4a7d") });
  page.drawText(`${opts.name} · Floor Plans`, { x: M, y: H - M - 17, size: 13, font: bold, color: hex("#0f172a") });
  const rt = opts.reportTitle;
  page.drawText(rt, { x: W - M - font.widthOfTextAtSize(rt, 8), y: H - M - 14, size: 8, font, color: hex("#6b7280") });

  const top = M + 28, bottom = M + 22, gap = 12, labelH = 14;
  const boxW = W - 2 * M, boxH = H - top - bottom;
  const g = floorGrid(floors.map((x) => x.f), boxW, boxH, gap, labelH);
  const cw = (boxW - gap * (g.cols - 1)) / g.cols;
  const ch = (boxH - gap * (g.rows - 1)) / g.rows;
  const seen = new Map<ExpiryBucket, { count: number; sf: number }>();

  floors.forEach(({ f, png }, i) => {
    const col = i % g.cols, row = Math.floor(i / g.cols);
    // Centre a short last row.
    const inRow = row === g.rows - 1 ? floors.length - row * g.cols : g.cols;
    const rowOffset = ((g.cols - inRow) * (cw + gap)) / 2;
    const cellX = M + rowOffset + col * (cw + gap);
    const cellTop = top + row * (ch + gap);
    const s = Math.min(cw / f.width, (ch - labelH) / f.height);
    const iw = f.width * s, ih = f.height * s;
    const ix = cellX + (cw - iw) / 2, iyTop = cellTop + labelH + (ch - labelH - ih) / 2;
    page.drawText(floorLabel(f.floor), { x: ix, y: H - iyTop + 4, size: 9, font: bold, color: hex("#0b4a7d") });
    page.drawImage(png, { x: ix, y: H - iyTop - ih, width: iw, height: ih });

    for (const m of f.suites) {
      const rows = byRef.get(m.unit.toUpperCase()) ?? [];
      if (!rows.length) continue; // not on this month's roll — leave it uncoloured
      const occ = rows.filter((u) => !u.isVacant && u.occupantName);
      const b = expiryBucket({ status: occ.length ? "leased" : "available", leaseTo: isoDate(occ[0]?.leaseTo) }, opts.asOf);
      const sf = rows.reduce((t, u) => t + (u.sqft || 0), 0);
      const t = seen.get(b) ?? { count: 0, sf: 0 };
      seen.set(b, { count: t.count + 1, sf: t.sf + sf });
      const color = hex(EXPIRY_COLOR[b]);
      let minX = Infinity, maxX = -Infinity;
      for (const poly of m.pts) {
        for (const pt of poly.split(" ")) { const x = Number(pt.split(",")[0]); if (x < minX) minX = x; if (x > maxX) maxX = x; }
        const d = "M " + poly.split(" ").join(" L ") + " Z";
        page.drawSvgPath(d.replace(/,/g, " "), {
          x: ix, y: H - iyTop, scale: s,
          color, opacity: 0.55, borderColor: hex("#0f172a"), borderOpacity: 0.6, borderWidth: 0.4,
        });
      }
      // Suite number, and the tenant where the suite is wide enough to read it.
      const room = (maxX - minX) * s * 0.85;
      const lx = ix + m.cx * s, ly = H - (iyTop + m.cy * s);
      const num = m.unit.split("-").slice(1).join("-");
      const ns = Math.max(4.5, Math.min(8, room / 4));
      const nw = bold.widthOfTextAtSize(num, ns);
      const who = occ.length ? String(occ[0].occupantName) : "Vacant";
      const ws = ns * 0.8;
      const w2 = room >= 24 ? fit(who, font, ws, room) : "";
      page.drawText(num, { x: lx - nw / 2, y: ly + (w2 ? 0.5 : -ns / 3), size: ns, font: bold, color: hex("#0f172a") });
      if (w2) page.drawText(w2, { x: lx - font.widthOfTextAtSize(w2, ws) / 2, y: ly - ws - 0.5, size: ws, font, color: hex("#0f172a") });
    }
  });

  // Legend, for the building.
  let lx = M;
  const ly = M + 6;
  for (const b of EXPIRY_ORDER) {
    const v = seen.get(b);
    if (!v) continue;
    const label = `${EXPIRY_LABEL[b]} · ${v.count} · ${Math.round(v.sf).toLocaleString("en-US")} SF`;
    page.drawRectangle({ x: lx, y: ly - 1, width: 9, height: 9, color: hex(EXPIRY_COLOR[b]), opacity: 0.8 });
    page.drawText(label, { x: lx + 13, y: ly, size: 8, font, color: hex("#0f172a") });
    lx += 13 + font.widthOfTextAtSize(label, 8) + 16;
  }
  const unmappedNote = "Suites not shaded are common area or not yet mapped.";
  page.drawText(unmappedNote, { x: W - M - font.widthOfTextAtSize(unmappedNote, 7.5), y: ly, size: 7.5, font, color: hex("#6b7280") });
  return floors.length;
}
