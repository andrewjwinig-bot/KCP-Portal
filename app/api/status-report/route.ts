import { NextResponse } from "next/server";
import { heldAmount, refundedTotal } from "@/lib/deposits/deposits";
import { accountForProperty } from "@/lib/deposits/deposits";
import { PDFDocument, rgb, StandardFonts, PDFPage, PDFFont } from "pdf-lib";
import { PROPERTY_DEFS } from "../../../lib/properties/data";
import { getJSON, listJSON } from "@/lib/storage";
import { occupancyTrend } from "@/lib/rentroll/occupancyTrend";
import { markPendingCloseOuts } from "@/lib/rentroll/pendingCloseOuts";
import { amenityFor } from "@/lib/rentroll/amenities";
import { isSharedSpace, OFFICE_WORKS_CODE } from "@/lib/officeWorks/offices";
import { snapshotMonthKey } from "@/lib/rentroll/snapshot";
import { resolveDbaMap, dbaLabel } from "@/lib/centers/dba";
import { EMPTY_LEASING_ACTIVITY, type LeasingActivity } from "@/lib/leasing/types";
import { resolveCurrentRentroll, rollAsOf } from "@/lib/rentroll/current";
import { drawFloorPlanPages } from "@/lib/buildings/statusReportPages";

export const runtime = "nodejs";

// ── Page geometry (portrait letter) ──────────────────────────────────────────
// The report is portrait letter (612 × 792). Floor-plan pages stay LANDSCAPE
// (see FP_W/FP_H below) so the plan images keep the same orientation/size.
const PW = 612;
const PH = 792;
const M  = 36;

// Floor-plan pages remain landscape letter.
const FP_W = 792;
const FP_H = 612;

// pdf-lib origin is bottom-left; convert from top-left y
function py(topY: number) { return PH - topY; }
// …same conversion for the landscape floor-plan pages.
function fpy(topY: number) { return FP_H - topY; }

// ── Colors ────────────────────────────────────────────────────────────────────
const C_DARK  = rgb(0.059, 0.090, 0.161);
const C_MUTED = rgb(0.42,  0.45,  0.52);
const C_BRAND = rgb(0.043, 0.290, 0.490);
const C_LINE  = rgb(0.88,  0.89,  0.91);
const C_ALT   = rgb(0.975, 0.978, 0.982);
const C_HBKG  = rgb(0.96,  0.97,  0.98);

const KH_CODES = new Set(["9800","9820","9840","9860"]);
const OW_CODES = new Set(["4900"]);
const JV_III_CODES = new Set(["3610","3620","3640"]);
const NI_LLC_CODES = new Set(["4050","4060","4070","4080","40A0","40B0","40C0"]);
const SC_CODES     = new Set(["1100","2300","4500","7010","9510","7200","7300","1500","9200","5600","8200","9000"]);
const CATEGORY_OFFICE_CODES      = new Set([...JV_III_CODES, ...NI_LLC_CODES]);
const CATEGORY_RETAIL_CODES      = new Set([...SC_CODES]);
const CATEGORY_RESIDENTIAL_CODES = new Set([...KH_CODES]);
const CATEGORY_OW_CODES          = new Set([...OW_CODES]);
function isOfficeCode(code: string): boolean {
  const c = code.toUpperCase();
  return JV_III_CODES.has(c) || NI_LLC_CODES.has(c) || OW_CODES.has(c);
}
function applyCategory(properties: any[], category: string): any[] {
  if (category === "All") return properties;
  return properties.filter((p) => {
    const c = String(p.propertyCode).toUpperCase();
    // The Office report includes The Office Works (4900) alongside JV III + NI LLC.
    if (category === "Office")           return CATEGORY_OFFICE_CODES.has(c) || CATEGORY_OW_CODES.has(c);
    if (category === "Retail")           return CATEGORY_RETAIL_CODES.has(c);
    if (category === "Residential")      return CATEGORY_RESIDENTIAL_CODES.has(c);
    if (category === "The Office Works") return CATEGORY_OW_CODES.has(c);
    return true;
  });
}

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const MONTHS_LONG = ["January","February","March","April","May","June","July","August","September","October","November","December"];

// ── Helpers ───────────────────────────────────────────────────────────────────
function money(n: number) {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}
// Whole-dollar money (no cents) — used for CAM/RET/Other columns.
function money0(n: number) {
  return "$" + Math.round(n).toLocaleString("en-US");
}
// 2-digit base year for the B/Y column: 4-digit year → last 2 digits; 2-digit
// stays; non-numeric markers (NNN, GROSS, …) shown as-is.
function baseYear2(raw: number | string | null | undefined): string {
  if (raw == null || raw === "") return "—";
  const s = String(raw).trim();
  if (/^\d{4}$/.test(s)) return s.slice(2);
  if (/^\d{2}$/.test(s)) return s;
  return s.toUpperCase();
}
function sqftFmt(n: number) { return n.toLocaleString("en-US"); }
function parseDate(s: string | null | undefined): Date | null {
  if (!s) return null;
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  return new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2]));
}
function daysUntil(d: Date): number {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.ceil((d.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}
function fmtDate(s: string | null | undefined): string {
  if (!s) return "—";
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return s;
  return `${m[1].padStart(2,"0")}/${m[2].padStart(2,"0")}/${m[3].slice(2)}`;
}
function propDisplayName(code: string, fallback: string): string {
  return PROPERTY_DEFS.find(p => p.id.toUpperCase() === code.toUpperCase())?.name ?? fallback;
}
function propAddress(code: string): string | null {
  const def = PROPERTY_DEFS.find(p => p.id.toUpperCase() === code.toUpperCase());
  if (!def) return null;
  return [def.address, def.city, [def.state, def.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ");
}
function parsePeriod(reportFrom: string): string {
  const m = reportFrom?.match(/^(\d{1,2})\/\d+\/(\d{4})$/);
  if (!m) return "";
  return `${MONTHS[parseInt(m[1]) - 1]}-${m[2].slice(2)}`;
}

type ColDef = { header: string; width: number; align: "left" | "right" };

function buildCols(hideNNN: boolean, showBaseYear: boolean): ColDef[] {
  if (hideNNN) {
    return [
      { header: "Tenant",       width: 175, align: "left"  },
      { header: "Unit",         width: 42,  align: "left"  },
      { header: "Sq Ft",        width: 55,  align: "right" },
      { header: "Lease From",   width: 60,  align: "left"  },
      { header: "Lease To",     width: 60,  align: "left"  },
      ...(showBaseYear ? [{ header: "B/Y", width: 30, align: "right" as const }] : []),
      { header: "Ann. $/sf",  width: 55,  align: "right" },
      { header: "Base Rent/mo", width: 75,  align: "right" },
      { header: "Gross/mo",     width: 75,  align: "right" },
    ];
  }
  return [
    { header: "Tenant",       width: showBaseYear ? 122 : 130, align: "left"  },
    { header: "Unit",         width: 38,  align: "left"  },
    { header: "Sq Ft",        width: 48,  align: "right" },
    { header: "Lease From",   width: 56,  align: "left"  },
    { header: "Lease To",     width: 56,  align: "left"  },
    ...(showBaseYear ? [{ header: "B/Y", width: 28, align: "right" as const }] : []),
    { header: "Ann. $/sf",  width: 50,  align: "right" },
    { header: "Base Rent/mo", width: 62,  align: "right" },
    { header: "CAM/mo",       width: 50,  align: "right" },
    { header: "RET/mo",       width: 50,  align: "right" },
    { header: "Other/mo",     width: 50,  align: "right" },
    { header: "Gross/mo",     width: 60,  align: "right" },
  ];
}

// Scale a column set down proportionally so it fits within `maxW` (the portrait
// content width). Widths tuned for the old landscape page would otherwise
// overflow; small tables (already narrower than maxW) are left untouched.
function fitCols(cols: ColDef[], maxW: number): ColDef[] {
  const total = cols.reduce((s, c) => s + c.width, 0);
  if (total <= maxW) return cols;
  const k = maxW / total;
  return cols.map((c) => ({ ...c, width: c.width * k }));
}

// Trim a string with an ellipsis so it fits within maxW at the given font/size
// (portrait columns are narrower than the old landscape ones, so long tenant
// names would otherwise overrun into the next column).
function fitText(s: string, font: PDFFont, size: number, maxW: number): string {
  if (!s || font.widthOfTextAtSize(s, size) <= maxW) return s;
  let hi = s.length;
  while (hi > 1 && font.widthOfTextAtSize(s.slice(0, hi) + "…", size) > maxW) hi--;
  return s.slice(0, hi) + "…";
}

/** A conference / training room, or one of The Office Works' shared rooms:
 *  common area on the roll, never a lease — it carries no lease dates here
 *  (owner, 12/2026). */
function isCommonArea(unit: any): boolean {
  const ref = String(unit?.unitRef ?? "");
  if (unit?.amenity || amenityFor(ref)) return true;
  const [code, suite = ""] = ref.split("-");
  return code === OFFICE_WORKS_CODE && isSharedSpace(suite, String(unit?.occupantName ?? ""));
}

function cellVal(col: string, unit: any, tenantMeta?: Record<string, { baseYear?: number | string | null }>): string {
  switch (col) {
    case "Tenant":       return unit.isVacant ? "Vacant" : (unit.occupantName || "");
    case "Unit":         {
      // Show just the suite (drop the building-code prefix — rows are already
      // grouped by building). "3610-101" → "101".
      const ref = unit.unitRef || "";
      const i = ref.indexOf("-");
      return i >= 0 ? ref.slice(i + 1) : ref;
    }
    case "Sq Ft":        return sqftFmt(unit.sqft);
    case "Lease From":   return isCommonArea(unit) ? "—" : fmtDate(unit.leaseFrom);
    case "Lease To":     return isCommonArea(unit) ? "—" : fmtDate(unit.leaseTo);
    case "B/Y":          return unit.isVacant ? "—" : baseYear2(tenantMeta?.[unit.unitRef]?.baseYear);
    case "Base Rent/mo": return unit.baseRent  ? money(unit.baseRent)  : "—";
    case "Ann. $/sf":  return unit.annualRentPerSqft ? `$${unit.annualRentPerSqft.toFixed(2)}` : "—";
    case "CAM/mo":       return unit.opexMonth  ? money0(unit.opexMonth)  : "—";
    case "RET/mo":       return unit.reTaxMonth ? money0(unit.reTaxMonth) : "—";
    case "Other/mo":     return unit.otherMonth ? money0(unit.otherMonth) : "—";
    case "Gross/mo":     return unit.grossRentTotal ? money(unit.grossRentTotal) : "—";
    default:             return "";
  }
}

// ── Building-color palettes for the stacked Lease Expirations chart ──────────
// (mirrors the dashboard ExpirationChart palette so the report matches).
const RETAIL_BUILDING_COLORS: Record<string, [number, number, number]> = {
  "1100": [0.043, 0.290, 0.490],
  "1500": [0.145, 0.388, 0.922],
  "2300": [0.051, 0.580, 0.533],
  "4500": [0.086, 0.639, 0.290],
  "5600": [0.518, 0.800, 0.086],
  "7010": [0.851, 0.467, 0.024],
  "7200": [0.918, 0.345, 0.047],
  "7300": [0.863, 0.149, 0.149],
  "8200": [0.859, 0.153, 0.467],
  "9200": [0.486, 0.227, 0.929],
  "9510": [0.310, 0.275, 0.898],
};
const RESIDENTIAL_BUILDING_COLORS: Record<string, [number, number, number]> = {
  "9800": [0.035, 0.569, 0.698],
  "9820": [0.055, 0.455, 0.565],
  "9840": [0.082, 0.369, 0.459],
  "9860": [0.024, 0.714, 0.831],
};

/**
 * Shared "Portfolio Occupancy + Lease Expirations" page used by Retail
 * and Residential reports. Filtered properties are the only input —
 * subtitle / footer wording / building color palette come from opts.
 */
function drawScopedOccupancyAndExpirations(
  pdfDoc: PDFDocument,
  font: PDFFont,
  fontBold: PDFFont,
  props: any[],
  periodStr: string,
  opts: {
    subtitle: string;
    expirationsSubtitle: string;
    footerNoun: string;
    colorPalette: Record<string, [number, number, number]>;
  },
): void {
  type Bar = { code: string; name: string; occupied: number; vacant: number; total: number };
  const bars: Bar[] = props
    .map((p: any) => {
      let occ = 0, vac = 0;
      for (const u of p.units) {
        if (u.isVacant) vac += u.sqft;
        else            occ += u.sqft;
      }
      const code = String(p.propertyCode).toUpperCase();
      return {
        code,
        name: propDisplayName(code, p.reportedPropertyName || code),
        occupied: occ,
        vacant: vac,
        total: p.totalSqft,
      };
    })
    .filter((b: Bar) => b.total > 0)
    .sort((a: Bar, b: Bar) => a.code.localeCompare(b.code));

  const totalOcc = bars.reduce((s, b) => s + b.occupied, 0);
  const totalVac = bars.reduce((s, b) => s + b.vacant, 0);
  const totalSf = totalOcc + totalVac;
  const occPct = totalSf > 0 ? (totalOcc / totalSf) * 100 : 0;

  const occColor = (p: number) =>
    p >= 90 ? rgb(0.086, 0.639, 0.290)
    : p >= 70 ? rgb(0.043, 0.290, 0.490)
    : rgb(0.851, 0.467, 0.024);

  const kSqft = (n: number) => n >= 1000 ? `${Math.round(n / 1000)}k` : String(n);

  const periodTopRight = periodStr || "####";
  const prW = fontBold.widthOfTextAtSize(periodTopRight, 11);

  // ── Single page: Portfolio Occupancy (top half) + Lease Expirations (bottom half)
  const page = pdfDoc.addPage([PW, PH]);
  page.drawLine({ start: { x: M, y: py(M) }, end: { x: PW - M, y: py(M) }, thickness: 2, color: C_BRAND });
  page.drawText(periodTopRight, { x: PW - M - prW, y: py(M + 14), size: 11, font: fontBold, color: C_DARK });

  const title = "Occupancy & Lease Expirations";
  const titleSz = 20;
  const titleW = fontBold.widthOfTextAtSize(title, titleSz);
  page.drawText(title, { x: (PW - titleW) / 2, y: py(M + 36), size: titleSz, font: fontBold, color: C_DARK });
  const subSz = 10;
  const subW = font.widthOfTextAtSize(opts.subtitle, subSz);
  page.drawText(opts.subtitle, { x: (PW - subW) / 2, y: py(M + 54), size: subSz, font, color: C_BRAND });

  // ── Section A: Portfolio Occupancy ─────────────────────────────
  {
    const sectionTop = M + 70;
    page.drawText("PORTFOLIO OCCUPANCY", { x: M, y: py(sectionTop + 9), size: 9, font: fontBold, color: C_MUTED });

    const headlineTop = sectionTop + 14;
    const pctColor = occColor(occPct);
    const pctText = `${occPct.toFixed(1)}%`;
    const pctSz = 28;
    page.drawText(pctText, { x: M + 6, y: py(headlineTop + pctSz - 2), size: pctSz, font: fontBold, color: pctColor });
    page.drawText("OCCUPIED", { x: M + 6, y: py(headlineTop + pctSz + 10), size: 7, font: fontBold, color: C_MUTED });

    const barLeft = M + 100;
    const barRight = PW - M - 8;
    const barWidth = barRight - barLeft;
    const barH = 18;
    const barTop = headlineTop + 4;
    page.drawRectangle({ x: barLeft, y: py(barTop + barH), width: barWidth, height: barH, color: rgb(0.93, 0.94, 0.95), borderColor: C_LINE, borderWidth: 1 });
    const fillW = barWidth * (occPct / 100);
    if (fillW > 0) {
      page.drawRectangle({ x: barLeft, y: py(barTop + barH), width: fillW, height: barH, color: pctColor });
    }
    const labelY = barTop + barH + 11;
    const lblOcc = `${sqftFmt(totalOcc)} occupied`;
    const lblVac = `${sqftFmt(totalVac)} vacant`;
    const lblTot = `${sqftFmt(totalSf)} total sf`;
    page.drawText(lblOcc, { x: barLeft, y: py(labelY), size: 8, font, color: C_DARK });
    const vW = font.widthOfTextAtSize(lblVac, 8);
    page.drawText(lblVac, { x: barLeft + (barWidth - vW) / 2, y: py(labelY), size: 8, font, color: C_DARK });
    const tW = font.widthOfTextAtSize(lblTot, 8);
    page.drawText(lblTot, { x: barRight - tW, y: py(labelY), size: 8, font, color: C_DARK });

    const colsTop = labelY + 14;
    const usableW = PW - 2 * M;
    const colW = bars.length > 0 ? usableW / bars.length : usableW;
    const colH = 70;
    for (let i = 0; i < bars.length; i++) {
      const b = bars[i];
      const bpct = b.total > 0 ? (b.occupied / b.total) * 100 : 0;
      const bColor = occColor(bpct);
      const cx = M + i * colW;
      const colInnerW = 32;
      const colInnerX = cx + (colW - colInnerW) / 2;
      const pctLbl = `${bpct.toFixed(1)}%`;
      const pctW = fontBold.widthOfTextAtSize(pctLbl, 9);
      page.drawText(pctLbl, { x: cx + (colW - pctW) / 2, y: py(colsTop), size: 9, font: fontBold, color: bColor });
      const colBarTop = colsTop + 5;
      page.drawRectangle({ x: colInnerX, y: py(colBarTop + colH), width: colInnerW, height: colH, color: rgb(0.94, 0.95, 0.96), borderColor: C_LINE, borderWidth: 0.5 });
      const fillH2 = colH * (bpct / 100);
      if (fillH2 > 0) {
        page.drawRectangle({ x: colInnerX, y: py(colBarTop + colH), width: colInnerW, height: fillH2, color: bColor });
      }
      const codeY = colBarTop + colH + 10;
      const codeW = fontBold.widthOfTextAtSize(b.code, 8);
      page.drawText(b.code, { x: cx + (colW - codeW) / 2, y: py(codeY), size: 8, font: fontBold, color: C_DARK });
      const sqftLbl = `${kSqft(b.occupied)}/${kSqft(b.total)} sf`;
      const sqftW = font.widthOfTextAtSize(sqftLbl, 6.5);
      page.drawText(sqftLbl, { x: cx + (colW - sqftW) / 2, y: py(codeY + 9), size: 6.5, font, color: C_MUTED });
    }
  }

  const midY = M + 270;
  page.drawLine({ start: { x: M, y: py(midY) }, end: { x: PW - M, y: py(midY) }, thickness: 0.5, color: C_LINE });

  // ── Section B: Lease Expirations ───────────────────────────────
  {
    const today = new Date();
    today.setDate(1);
    today.setHours(0, 0, 0, 0);
    type Period = { key: string; label: string; start: Date; end: Date };
    const periods: Period[] = [];
    for (let i = 0; i < 24; i++) {
      const start = new Date(today.getFullYear(), today.getMonth() + i, 1);
      const end = new Date(today.getFullYear(), today.getMonth() + i + 1, 0);
      end.setHours(23, 59, 59);
      periods.push({
        key: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}`,
        label: `${MONTHS[start.getMonth()]} '${String(start.getFullYear()).slice(-2)}`,
        start,
        end,
      });
    }
    function parseRentDate(s: string | null | undefined): Date | null {
      if (!s) return null;
      const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
      if (!m) return null;
      return new Date(Number(m[3]), Number(m[1]) - 1, Number(m[2]));
    }

    const perPeriod = new Map<string, Map<string, number>>();
    const buildingSet = new Set<string>();
    let totalScopeSqft = 0;
    let expiringSqft = 0;
    let expiringAnnualGross = 0;
    for (const p of props) {
      totalScopeSqft += p.totalSqft;
      const code = String(p.propertyCode).toUpperCase();
      for (const u of p.units) {
        if (u.isVacant) continue;
        const lt = parseRentDate(u.leaseTo);
        if (!lt) continue;
        const period = periods.find((pp) => lt >= pp.start && lt <= pp.end);
        if (!period) continue;
        let byProp = perPeriod.get(period.key);
        if (!byProp) { byProp = new Map(); perPeriod.set(period.key, byProp); }
        byProp.set(code, (byProp.get(code) ?? 0) + u.sqft);
        buildingSet.add(code);
        expiringSqft += u.sqft;
        expiringAnnualGross += u.grossRentTotal * 12;
      }
    }
    const buildingList = [...buildingSet].sort();

    const colorFor = (code: string) => {
      const c = opts.colorPalette[code] ?? [0.42, 0.45, 0.52];
      return rgb(c[0], c[1], c[2]);
    };

    let maxPeriodPct = 0.05;
    for (const p of periods) {
      const byProp = perPeriod.get(p.key);
      if (!byProp) continue;
      let total = 0;
      for (const v of byProp.values()) total += v;
      const pctVal = total / Math.max(1, totalScopeSqft);
      if (pctVal > maxPeriodPct) maxPeriodPct = pctVal;
    }
    const niceMax = Math.max(0.01, Math.ceil(maxPeriodPct * 100) / 100);

    page.drawText("LEASE EXPIRATIONS", { x: M, y: py(midY + 14), size: 9, font: fontBold, color: C_MUTED });
    page.drawText(opts.expirationsSubtitle, { x: M + 130, y: py(midY + 14), size: 9, font, color: C_BRAND });

    const chartLeft = M + 30;
    const chartRight = PW - M - 8;
    const chartTop = midY + 24;
    const chartBottom = PH - M - 60;
    const chartW = chartRight - chartLeft;
    const chartH = chartBottom - chartTop;
    const barCount = periods.length;
    const colGap = 3;
    const barW3 = (chartW - colGap * (barCount - 1)) / barCount;

    const ticks = 4;
    for (let t = 0; t <= ticks; t++) {
      const yFrac = t / ticks;
      const tickY = chartBottom - yFrac * chartH;
      page.drawLine({ start: { x: chartLeft, y: py(tickY) }, end: { x: chartRight, y: py(tickY) }, thickness: 0.4, color: C_LINE });
      const tickLabel = `${Math.round(yFrac * niceMax * 100)}%`;
      const tlW = font.widthOfTextAtSize(tickLabel, 7);
      page.drawText(tickLabel, { x: chartLeft - 6 - tlW, y: py(tickY + 3), size: 7, font, color: C_MUTED });
    }

    for (let i = 0; i < periods.length; i++) {
      const p = periods[i];
      const bx = chartLeft + i * (barW3 + colGap);
      const byProp = perPeriod.get(p.key);
      const lblW = font.widthOfTextAtSize(p.label, 6.5);
      page.drawText(p.label, { x: bx + (barW3 - lblW) / 2, y: py(chartBottom + 12), size: 6.5, font, color: C_MUTED });
      if (!byProp) continue;
      let total = 0;
      for (const v of byProp.values()) total += v;
      const totalPct = total / Math.max(1, totalScopeSqft);
      const stackH = (totalPct / niceMax) * chartH;
      if (totalPct > 0) {
        const pctStr = `${(totalPct * 100).toFixed(1)}%`;
        const pctStrW = fontBold.widthOfTextAtSize(pctStr, 7);
        page.drawText(pctStr, { x: bx + (barW3 - pctStrW) / 2, y: py(chartBottom - stackH - 4), size: 7, font: fontBold, color: C_DARK });
      }
      let accH = 0;
      for (const code of buildingList) {
        const v = byProp.get(code) ?? 0;
        if (v <= 0) continue;
        const segH = (v / Math.max(1, totalScopeSqft) / niceMax) * chartH;
        const segY = chartBottom - accH - segH;
        page.drawRectangle({ x: bx, y: py(segY + segH), width: barW3, height: segH, color: colorFor(code) });
        accH += segH;
      }
    }

    page.drawLine({ start: { x: chartLeft, y: py(chartBottom) }, end: { x: chartRight, y: py(chartBottom) }, thickness: 0.6, color: C_DARK });

    const legendY = chartBottom + 24;
    const legendItemW = 60;
    const totalLegendW = buildingList.length * legendItemW;
    const legendStartX = (PW - totalLegendW) / 2;
    for (let i = 0; i < buildingList.length; i++) {
      const code = buildingList[i];
      const lx = legendStartX + i * legendItemW;
      page.drawRectangle({ x: lx, y: py(legendY + 8), width: 10, height: 10, color: colorFor(code) });
      page.drawText(code, { x: lx + 14, y: py(legendY + 6), size: 9, font, color: C_DARK });
    }

    const pctOfPortfolio = totalScopeSqft > 0 ? (expiringSqft / totalScopeSqft) * 100 : 0;
    const grossM = expiringAnnualGross / 1_000_000;
    const footerSummary = `Total expiring in window: ${sqftFmt(expiringSqft)} sf · $${grossM.toFixed(2)}M gross rent / yr · ${pctOfPortfolio.toFixed(1)}% of ${opts.footerNoun}`;
    const fW = font.widthOfTextAtSize(footerSummary, 9);
    page.drawText(footerSummary, { x: (PW - fW) / 2, y: py(legendY + 20), size: 9, font, color: C_MUTED });
  }
}

// ── Main handler ──────────────────────────────────────────────────────────────
export async function POST(req: Request) {
  try {
    const body = await req.json();
    const { category, tenantMeta, month } = body as {
      properties?: any[];
      category: string;
      reportFrom?: string;
      tenantMeta?: Record<string, { baseYear?: number | string | null }>;
      month?: string; // "YYYY-MM" — when set, generate from a historical snapshot
    };
    let properties: any[];
    let fullProperties: any[];
    let reportFrom: string;
    if (month && /^\d{4}-\d{2}$/.test(month)) {
      const own = (await getJSON("rentroll-history", month)) as { properties: any[]; reportFrom?: string } | null;
      if (!own) {
        return new NextResponse("Snapshot not found", { status: 404 });
      }
      // The month AS OF it: a property this month's import did not carry is
      // taken from its latest earlier roll, as the Rent Roll page shows it.
      const others = ((await listJSON("rentroll-history")) as any[]).filter((s) => s && snapshotMonthKey(s) !== snapshotMonthKey(own as any));
      const snap = rollAsOf([...others, own] as any[], snapshotMonthKey(own as any)) ?? own;
      fullProperties = snap.properties ?? [];
      properties = applyCategory(fullProperties, category);
      const [yy, mm] = month.split("-");
      reportFrom = snap.reportFrom ?? `${mm}/01/${yy}`;
    } else {
      properties = body.properties ?? [];
      reportFrom = body.reportFrom ?? "";
      // Pull the unfiltered current rent roll so the Occupancy Summary can
      // always include Office Works (4900) regardless of the category filter.
      try {
        const cur = (await resolveCurrentRentroll()) as { properties?: any[] } | null;
        fullProperties = cur?.properties?.length ? cur.properties : properties;
      } catch {
        fullProperties = properties;
      }
    }

    // A lease that has ended, still on the roll and billing nothing is a
    // pending close-out: its space counts VACANT everywhere in the report
    // (owner, 12/2026 — GLT Transportation 4070-115).
    const reportToday = new Date();
    properties = markPendingCloseOuts(properties, reportToday);
    fullProperties = markPendingCloseOuts(fullProperties, reportToday);

    const pdfDoc   = await PDFDocument.create();
    const font     = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

    const periodStr  = parsePeriod(reportFrom);
    const reportTitle = `${category} — ${periodStr} Status Report`;

    // Leasing activity is used by both the Lease Activity Summary page and the
    // Upcoming Lease Expirations section (for per-unit comments).
    let topLeasing: LeasingActivity = EMPTY_LEASING_ACTIVITY;
    try {
      const raw = (await getJSON("leasing-activity", "all")) as LeasingActivity | null;
      if (raw) topLeasing = { ...EMPTY_LEASING_ACTIVITY, ...raw };
    } catch { /* ignore */ }
    const expirationComments = topLeasing.expirationComments ?? {};

    const ROW_H  = 17;
    const HEAD_H = 22;

    // ── Page factory ─────────────────────────────────────────────────────────
    function newPage(): { page: PDFPage; curY: number } {
      const page = pdfDoc.addPage([PW, PH]);
      // top rule
      page.drawLine({ start: { x: M, y: py(M) }, end: { x: PW - M, y: py(M) }, thickness: 2, color: C_BRAND });
      // report title top-right
      const rtW = font.widthOfTextAtSize(reportTitle, 8);
      page.drawText(reportTitle, { x: PW - M - rtW, y: py(M + 14), size: 8, font, color: C_MUTED });
      return { page, curY: M + 22 };
    }

    // ── Draw table header row, return height consumed ────────────────────────
    function drawHeader(page: PDFPage, curY: number, cols: ColDef[], tableX: number, tableW: number) {
      page.drawRectangle({ x: tableX, y: py(curY + HEAD_H), width: tableW, height: HEAD_H, color: C_HBKG });
      page.drawLine({ start: { x: tableX, y: py(curY + HEAD_H) }, end: { x: tableX + tableW, y: py(curY + HEAD_H) }, thickness: 0.75, color: C_LINE });
      let cx = tableX;
      for (const col of cols) {
        // Drop the "/mo" suffix — the Monthly group label above these columns
        // conveys the per-month basis.
        const label = col.header.replace(/\/mo$/, "");
        const tw = fontBold.widthOfTextAtSize(label, 7.5);
        const tx = col.align === "right" ? cx + col.width - 4 - tw : cx + 4;
        page.drawText(label, { x: tx, y: py(curY + HEAD_H - 7), size: 7.5, font: fontBold, color: C_DARK });
        cx += col.width;
      }
      return HEAD_H;
    }

    // Rent-roll header with a "MONTHLY" group label bracketing the contiguous
    // per-month columns (Base Rent … Gross) above the column headers.
    const MGROUP_H = 12;
    function drawRentRollHeader(page: PDFPage, curY: number, cols: ColDef[], tableX: number, tableW: number) {
      let x = tableX, startX = -1, endX = -1;
      for (const col of cols) {
        if (/\/mo$/.test(col.header)) { if (startX < 0) startX = x; endX = x + col.width; }
        x += col.width;
      }
      if (startX >= 0) {
        const label = "MONTHLY";
        const lw = fontBold.widthOfTextAtSize(label, 7);
        page.drawText(label, { x: startX + (endX - startX - lw) / 2, y: py(curY + MGROUP_H - 3), size: 7, font: fontBold, color: C_MUTED });
        page.drawLine({ start: { x: startX + 2, y: py(curY + MGROUP_H) }, end: { x: endX - 2, y: py(curY + MGROUP_H) }, thickness: 0.5, color: C_LINE });
      }
      const gh = startX >= 0 ? MGROUP_H : 0;
      return gh + drawHeader(page, curY + gh, cols, tableX, tableW);
    }

    // ── Cover page ────────────────────────────────────────────────────────────
    {
      const { page } = newPage();

      // Title — two lines (swaps to the shopping-center wordmark on retail
      // reports; office / all reports keep the Neshaminy Interplex header)
      const isRetail = category === "Retail";
      const isResidential = category === "Residential";
      const line1 = isRetail
        ? "Korman Commercial Shopping Center"
        : isResidential
          ? "Korman Homes"
          : "Neshaminy Interplex Business Center";
      const line2 = "Leasing Status Report";
      const titleSz = 24;
      const line1W = fontBold.widthOfTextAtSize(line1, titleSz);
      const line2W = fontBold.widthOfTextAtSize(line2, titleSz);
      page.drawText(line1, { x: (PW - line1W) / 2, y: py(200), size: titleSz, font: fontBold, color: C_DARK });
      page.drawText(line2, { x: (PW - line2W) / 2, y: py(232), size: titleSz, font: fontBold, color: C_DARK });

      // Period (e.g. "May 2026") below title
      const m = reportFrom?.match(/^(\d{1,2})\/\d+\/(\d{4})$/);
      const periodLong = m ? `${MONTHS_LONG[parseInt(m[1]) - 1]} ${m[2]}` : "";
      if (periodLong) {
        const plSz = 14;
        const plW = font.widthOfTextAtSize(periodLong, plSz);
        page.drawText(periodLong, { x: (PW - plW) / 2, y: py(262), size: plSz, font, color: C_BRAND });
      }

      // Summary stat boxes
      const totSqft  = properties.reduce((s: number, p: any) => s + p.totalSqft,    0);
      const totOcc   = properties.reduce((s: number, p: any) => s + p.occupiedSqft, 0);
      const totGross = properties.reduce((s: number, p: any) => s + p.units.reduce((u: number, u2: any) => u + u2.grossRentTotal, 0), 0);
      const occ      = totSqft > 0 ? (totOcc / totSqft) * 100 : 0;

      const stats = [
        { label: "Properties",    value: String(properties.length) },
        { label: "Total Sq Ft",   value: sqftFmt(totSqft)          },
        { label: "Occupancy",     value: `${occ.toFixed(1)}%`      },
        { label: "Gross Rent/mo", value: `$${Math.round(totGross).toLocaleString("en-US")}` },
      ];
      const boxW = 140;
      const boxH = 56;
      const gap  = 12;
      const startX = (PW - (stats.length * boxW + (stats.length - 1) * gap)) / 2;
      stats.forEach((s, i) => {
        const x = startX + i * (boxW + gap);
        const y = py(330);
        page.drawRectangle({ x, y: y - boxH, width: boxW, height: boxH, color: C_HBKG, borderColor: C_LINE, borderWidth: 1 });
        const vw = fontBold.widthOfTextAtSize(s.value, 15);
        page.drawText(s.value, { x: x + (boxW - vw) / 2, y: y - 24, size: 15, font: fontBold, color: C_DARK });
        const lw = font.widthOfTextAtSize(s.label, 9);
        page.drawText(s.label, { x: x + (boxW - lw) / 2, y: y - 41, size: 9, font, color: C_MUTED });
      });

      // ── Bottom-left: generated date ──
      const now = new Date();
      const generated = `Generated ${MONTHS_LONG[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`;
      page.drawText(generated, { x: M, y: M + 10, size: 9, font, color: C_MUTED });

      // ── Bottom-right: Korman Commercial Properties wordmark ──
      const word1 = "KORMAN";
      const word2 = "COMMERCIAL";
      const word3 = "PROPERTIES";
      // KORMAN big bold
      const w1Size = 16;
      const w1W = fontBold.widthOfTextAtSize(word1, w1Size);
      // Small uppercase tagline (two stacked lines)
      const tagSize = 7;
      const tagW = Math.max(font.widthOfTextAtSize(word2, tagSize), font.widthOfTextAtSize(word3, tagSize));
      const dividerW = 1;
      const innerGap = 8;
      const totalLogoW = w1W + innerGap + dividerW + innerGap + tagW;
      const logoRight = PW - M;
      const baseY = M + 10;
      const logoLeft = logoRight - totalLogoW;
      // KORMAN
      page.drawText(word1, { x: logoLeft, y: baseY + 2, size: w1Size, font: fontBold, color: C_DARK });
      // Divider
      const divX = logoLeft + w1W + innerGap;
      page.drawLine({ start: { x: divX, y: baseY }, end: { x: divX, y: baseY + 16 }, thickness: 1, color: C_DARK });
      // Tagline lines (top: COMMERCIAL, bottom: PROPERTIES)
      const tagX = divX + innerGap;
      page.drawText(word2, { x: tagX, y: baseY + 10, size: tagSize, font, color: C_DARK });
      page.drawText(word3, { x: tagX, y: baseY + 2,  size: tagSize, font, color: C_DARK });
    }

    // ── Occupancy Summary page (Office buildings — JV III + NI LLC + 4900) ───
    if (category !== "Retail" && category !== "Residential") {
      const includeCodes = new Set([...JV_III_CODES, ...NI_LLC_CODES, ...OW_CODES]);
      const officeProps = fullProperties.filter((p: any) => includeCodes.has(String(p.propertyCode).toUpperCase()));

      // Pull leasing-activity to compute Pending + Vacating per property
      let leasingForSummary: LeasingActivity = EMPTY_LEASING_ACTIVITY;
      try {
        const raw = (await getJSON("leasing-activity", "all")) as LeasingActivity | null;
        if (raw) leasingForSummary = { ...EMPTY_LEASING_ACTIVITY, ...raw };
      } catch { /* default empty */ }

      const BUILDING_LABEL_TO_CODE: Record<string, string> = {
        "1": "3610", "2": "3620", "4": "3640",
        "5": "4050", "6": "4060", "7": "4070", "8": "4080",
        "Kor A": "40A0", "Kor B": "40B0", "Kor C": "40C0",
        "Office Works": "4900",
      };
      function buildingLabelToCode(label: string): string | null {
        const trimmed = (label ?? "").trim();
        // Multi-building labels like "1,6,8" — only count if single building
        if (trimmed.includes(",")) return null;
        return BUILDING_LABEL_TO_CODE[trimmed] ?? null;
      }
      type DeltaRow = { pendingSuites: number; pendingSqft: number; vacatingSuites: number; vacatingSqft: number };
      const emptyDelta = (): DeltaRow => ({ pendingSuites: 0, pendingSqft: 0, vacatingSuites: 0, vacatingSqft: 0 });
      const deltaByCode: Record<string, DeltaRow> = {};
      for (const p of leasingForSummary.pendingLeases) {
        const code = buildingLabelToCode(p.building);
        if (!code) continue;
        const d = (deltaByCode[code] ??= emptyDelta());
        d.pendingSuites += 1;
        d.pendingSqft += p.sqft || 0;
      }
      for (const v of leasingForSummary.tenantsVacating) {
        // Prefer linked unitRef → resolve to property code; otherwise use the
        // typed building label.
        let code: string | null = null;
        if (v.unitRef) code = v.unitRef.split("-")[0].toUpperCase();
        if (!code) code = buildingLabelToCode(v.building);
        if (!code) continue;
        const d = (deltaByCode[code] ??= emptyDelta());
        d.vacatingSuites += 1;
        d.vacatingSqft += v.sqft || 0;
      }
      function deltaFor(codes: Set<string>): DeltaRow {
        const out = emptyDelta();
        for (const c of codes) {
          const d = deltaByCode[c];
          if (!d) continue;
          out.pendingSuites += d.pendingSuites;
          out.pendingSqft += d.pendingSqft;
          out.vacatingSuites += d.vacatingSuites;
          out.vacatingSqft += d.vacatingSqft;
        }
        return out;
      }
      if (officeProps.length) {
        type Row = { code: string; name: string; total: number; occSuites: number; occSqft: number; vacSuites: number; vacSqft: number };
        function tally(prop: any): Row {
          let occSuites = 0, occSqft = 0, vacSuites = 0, vacSqft = 0;
          for (const u of prop.units) {
            if (u.isVacant) { vacSuites++; vacSqft += u.sqft; }
            else            { occSuites++; occSqft += u.sqft; }
          }
          const code = String(prop.propertyCode).toUpperCase();
          return {
            code,
            name: propDisplayName(code, prop.reportedPropertyName || code),
            total: prop.totalSqft,
            occSuites, occSqft, vacSuites, vacSqft,
          };
        }
        function sumRows(rows: Row[]): Row {
          return rows.reduce((acc, r) => ({
            code: "", name: "",
            total:     acc.total     + r.total,
            occSuites: acc.occSuites + r.occSuites,
            occSqft:   acc.occSqft   + r.occSqft,
            vacSuites: acc.vacSuites + r.vacSuites,
            vacSqft:   acc.vacSqft   + r.vacSqft,
          }), { code: "", name: "", total: 0, occSuites: 0, occSqft: 0, vacSuites: 0, vacSqft: 0 });
        }
        function pctOf(part: number, whole: number): string {
          if (whole === 0) return "0%";
          return `${Math.round((part / whole) * 100)}%`;
        }

        const allRows = officeProps.map(tally);
        const jvRows = allRows.filter(r => JV_III_CODES.has(r.code));
        const niRows = allRows.filter(r => NI_LLC_CODES.has(r.code));
        const owRows = allRows.filter(r => OW_CODES.has(r.code));

        // Building order to match the requested layout
        const NI_ORDER = ["40A0", "40B0", "40C0", "4050", "4060", "4070", "4080"];
        jvRows.sort((a, b) => a.code.localeCompare(b.code));
        niRows.sort((a, b) => {
          const ai = NI_ORDER.indexOf(a.code); const bi = NI_ORDER.indexOf(b.code);
          return (ai === -1 ? 999 : ai) - (bi === -1 ? 999 : bi);
        });

        const jvTotal    = sumRows(jvRows);
        const niTotal    = sumRows(niRows);
        const grandTotal = sumRows([...jvRows, ...niRows]); // Office Works tabulated separately below

        // ── Page setup
        const page = pdfDoc.addPage([PW, PH]);
        page.drawLine({ start: { x: M, y: py(M) }, end: { x: PW - M, y: py(M) }, thickness: 2, color: C_BRAND });
        // Period top right
        const periodTopRight = periodStr || "####";
        const prW = fontBold.widthOfTextAtSize(periodTopRight, 11);
        page.drawText(periodTopRight, { x: PW - M - prW, y: py(M + 14), size: 11, font: fontBold, color: C_DARK });

        // Title + subtitle
        const title = "Occupancy Summary Report";
        const titleSz = 22;
        const titleW = fontBold.widthOfTextAtSize(title, titleSz);
        page.drawText(title, { x: (PW - titleW) / 2, y: py(M + 40), size: titleSz, font: fontBold, color: C_DARK });
        const subtitle = "Neshaminy Interplex Status Report";
        const subSz = 10;
        const subW = font.widthOfTextAtSize(subtitle, subSz);
        page.drawText(subtitle, { x: (PW - subW) / 2, y: py(M + 60), size: subSz, font, color: C_BRAND });

        // ── Table layout
        const labelW = 100;
        const totW   = 60;
        const grpW   = 135;            // # Suites + Sq Ft + %
        const grpSubW = [42, 60, 33];  // child widths
        const tableW = labelW + totW + grpW * 3;
        const tableX = (PW - tableW) / 2;
        const ROW_H_LOC = 18;

        const grpStartXs = [
          tableX + labelW + totW,
          tableX + labelW + totW + grpW,
          tableX + labelW + totW + grpW * 2,
        ];

        function drawGroupHeaders(yTop: number, pendingHeader: boolean) {
          const labels = ["Total", "Occupied", "Vacant", pendingHeader ? "W/ Pending & Vacating*" : "Occupied"];
          // "Total" sits over the totW column; the others over each grpW column
          const xs = [tableX + labelW + totW / 2, ...grpStartXs.map(x => x + grpW / 2)];
          for (let i = 0; i < labels.length; i++) {
            const lab = labels[i];
            const tw = fontBold.widthOfTextAtSize(lab, 9);
            page.drawText(lab, { x: xs[i] - tw / 2, y: py(yTop + 12), size: 9, font: fontBold, color: C_DARK });
          }
        }

        function drawColumnHeaders(yTop: number) {
          // First group has "Sq. Ft" only, subsequent ones have # Suites / Sq. Ft / %
          // Total column header
          const totHdr = "Sq. Ft";
          const tw = font.widthOfTextAtSize(totHdr, 8);
          page.drawText(totHdr, { x: tableX + labelW + totW - 6 - tw, y: py(yTop + 11), size: 8, font, color: C_MUTED });
          // Group sub-column headers
          const subHdrs = ["# Suites", "Sq. Ft", "%"];
          for (const grpX of grpStartXs) {
            let cx = grpX;
            for (let i = 0; i < subHdrs.length; i++) {
              const w = grpSubW[i];
              const lab = subHdrs[i];
              const lw = font.widthOfTextAtSize(lab, 8);
              // Center the "# Suites" column; right-align Sq. Ft and %.
              const x = i === 0 ? cx + (w - lw) / 2 : cx + w - 6 - lw;
              page.drawText(lab, { x, y: py(yTop + 11), size: 8, font, color: C_MUTED });
              cx += w;
            }
          }
        }

        // Slightly darker than the global C_ALT for better readability on this page.
        const ROW_ALT_BG = rgb(0.91, 0.92, 0.93);

        // Vertical gridlines only at the four boundaries from the source
        // report: after the 2nd column (Total Sq Ft), 5th column (Occupied %),
        // 8th column (Vacant %), and the right edge (after Pending %).
        const groupDividerXs = [
          tableX + labelW + totW,       // after Total (col 2)
          grpStartXs[1],                // after Occupied (col 5)
          grpStartXs[2],                // after Vacant (col 8)
          tableX + tableW,              // right edge (col 11)
        ];
        function drawTableVerticals(topY: number, bottomY: number) {
          // Extend a couple of points above the group-header band so the
          // verticals visibly clear the header text.
          const startY = topY - 2;
          for (const bx of groupDividerXs) {
            page.drawLine({ start: { x: bx, y: py(startY) }, end: { x: bx, y: py(bottomY) }, thickness: 0.5, color: C_LINE });
          }
        }

        function drawDataRow(yTop: number, label: string, row: Row, alt: boolean, bold: boolean, delta?: DeltaRow) {
          if (alt) {
            page.drawRectangle({ x: tableX, y: py(yTop + ROW_H_LOC), width: tableW, height: ROW_H_LOC, color: ROW_ALT_BG });
          }
          const f = bold ? fontBold : font;
          // Label
          page.drawText(label, { x: tableX + 6, y: py(yTop + ROW_H_LOC - 5), size: 9, font: f, color: C_DARK });
          // Total Sq Ft
          const totVal = sqftFmt(row.total);
          const totW2 = f.widthOfTextAtSize(totVal, 9);
          page.drawText(totVal, { x: tableX + labelW + totW - 6 - totW2, y: py(yTop + ROW_H_LOC - 5), size: 9, font: f, color: C_DARK });
          // Group cells: Occupied | Vacant | W/ Pending & Vacating
          const d = delta ?? emptyDelta();
          const pendingSuites  = row.occSuites + d.pendingSuites - d.vacatingSuites;
          const pendingSqft    = row.occSqft + d.pendingSqft - d.vacatingSqft;
          const groups: [number, number, number][] = [
            [row.occSuites, row.occSqft, Math.round((row.occSqft / Math.max(row.total, 1)) * 100)],
            [row.vacSuites, row.vacSqft, Math.round((row.vacSqft / Math.max(row.total, 1)) * 100)],
            [pendingSuites, pendingSqft, Math.round((pendingSqft / Math.max(row.total, 1)) * 100)],
          ];
          for (let i = 0; i < grpStartXs.length; i++) {
            const [s, sf, p] = groups[i];
            const vals = [String(s), sqftFmt(sf), `${p}%`];
            let cx = grpStartXs[i];
            for (let j = 0; j < vals.length; j++) {
              const w = grpSubW[j];
              const tw = f.widthOfTextAtSize(vals[j], 9);
              // Center the "# Suites" value; right-align Sq. Ft and %.
              const x = j === 0 ? cx + (w - tw) / 2 : cx + w - 6 - tw;
              page.drawText(vals[j], { x, y: py(yTop + ROW_H_LOC - 5), size: 9, font: f, color: C_DARK });
              cx += w;
            }
          }
        }

        // ── Table 1: Entity ──
        let curY = M + 90;
        const t1Top = curY;
        // Group header bar
        drawGroupHeaders(curY, true);
        curY += 16;
        // Column header row + Entity label
        const entHdr = "Entity";
        page.drawText(entHdr, { x: tableX + 6, y: py(curY + 11), size: 8, font, color: C_MUTED });
        drawColumnHeaders(curY);
        curY += 16;
        // Bottom rule under headers
        page.drawLine({ start: { x: tableX, y: py(curY) }, end: { x: tableX + tableW, y: py(curY) }, thickness: 0.5, color: C_DARK });

        const entityRows: { label: string; row: Row; delta: DeltaRow }[] = [];
        if (jvRows.length) entityRows.push({ label: "JVIII LLC",     row: jvTotal, delta: deltaFor(JV_III_CODES) });
        if (niRows.length) entityRows.push({ label: "Neshaminy LLC", row: niTotal, delta: deltaFor(NI_LLC_CODES) });
        const allOfficeCodes = new Set<string>([...JV_III_CODES, ...NI_LLC_CODES]);
        const grandDelta = deltaFor(allOfficeCodes);

        for (let i = 0; i < entityRows.length; i++) {
          drawDataRow(curY, entityRows[i].label, entityRows[i].row, i % 2 === 0, false, entityRows[i].delta);
          curY += ROW_H_LOC;
        }
        // Total row
        page.drawLine({ start: { x: tableX, y: py(curY) }, end: { x: tableX + tableW, y: py(curY) }, thickness: 0.5, color: C_DARK });
        drawDataRow(curY, "TOTAL:", grandTotal, false, true, grandDelta);
        drawTableVerticals(t1Top, curY + ROW_H_LOC);
        curY += ROW_H_LOC + 14;

        // ── Table 2: Building ──
        const t2Top = curY;
        drawGroupHeaders(curY, false);
        curY += 16;
        page.drawText("Building", { x: tableX + 6, y: py(curY + 11), size: 8, font, color: C_MUTED });
        drawColumnHeaders(curY);
        curY += 16;
        page.drawLine({ start: { x: tableX, y: py(curY) }, end: { x: tableX + tableW, y: py(curY) }, thickness: 0.5, color: C_DARK });

        const buildingRows: { label: string; row: Row; delta: DeltaRow }[] = [];
        for (const r of jvRows) buildingRows.push({ label: r.name, row: r, delta: deltaFor(new Set([r.code])) });
        for (const r of niRows) buildingRows.push({ label: r.name, row: r, delta: deltaFor(new Set([r.code])) });

        for (let i = 0; i < buildingRows.length; i++) {
          drawDataRow(curY, buildingRows[i].label, buildingRows[i].row, i % 2 === 0, false, buildingRows[i].delta);
          curY += ROW_H_LOC;
        }
        page.drawLine({ start: { x: tableX, y: py(curY) }, end: { x: tableX + tableW, y: py(curY) }, thickness: 0.5, color: C_DARK });
        drawDataRow(curY, "TOTAL:", grandTotal, false, true, grandDelta);
        drawTableVerticals(t2Top, curY + ROW_H_LOC);
        curY += ROW_H_LOC + 14;

        // ── Table 3: The Office Works (4900) ──
        if (owRows.length) {
          const t3Top = curY;
          drawGroupHeaders(curY, false);
          curY += 16;
          page.drawText("Entity", { x: tableX + 6, y: py(curY + 11), size: 8, font, color: C_MUTED });
          drawColumnHeaders(curY);
          curY += 16;
          page.drawLine({ start: { x: tableX, y: py(curY) }, end: { x: tableX + tableW, y: py(curY) }, thickness: 0.5, color: C_DARK });
          for (let i = 0; i < owRows.length; i++) {
            const owDelta = deltaFor(new Set([owRows[i].code]));
            drawDataRow(curY, "Office Works", owRows[i], i % 2 === 0, false, owDelta);
            curY += ROW_H_LOC;
          }
          drawTableVerticals(t3Top, curY);
          curY += 8;
        }

        // Footnote
        page.drawText(
          "* Occupied Space + Pending Leases - Tenants Vacating.",
          { x: tableX, y: py(curY + 10), size: 8, font, color: C_MUTED },
        );
        curY += 30;

        // ── Trailing 6-month occupancy (JV III + NI LLC), off the monthly
        // rent-roll snapshots. A month with no roll yet is left off the line.
        try {
          const snaps = (await listJSON("rentroll-history")) as any[];
          const keys = snaps.filter((s) => s && Array.isArray(s.properties)).map((s) => snapshotMonthKey(s)).sort();
          const endMonth = month && /^\d{4}-\d{2}$/.test(month) ? month : keys[keys.length - 1];
          if (endMonth) {
            const SERIES = [
              { label: "JV III",  codes: JV_III_CODES, color: rgb(0.165, 0.471, 0.839) }, // --series-1
              { label: "NI LLC",  codes: NI_LLC_CODES, color: rgb(0.922, 0.408, 0.204) }, // --series-2
            ];
            // Each month judged as of its own last day: a lease ended and
            // billing nothing (a pending close-out) reads vacant there too.
            const asOfMonthEnd = (key: string) => { const [y, m] = key.split("-").map(Number); return new Date(y, m, 0); };
            const judged = snaps.map((s) => s && Array.isArray(s.properties)
              ? { ...s, properties: markPendingCloseOuts(s.properties, asOfMonthEnd(snapshotMonthKey(s))) }
              : s);
            const trend = occupancyTrend(judged, endMonth, 6, SERIES);
            const vals = trend.flatMap((t) => SERIES.map((g) => t.pct[g.label])).filter((v): v is number => v != null);
            if (vals.length) {
              const CH_H = 190;
              let cPage = page;
              if (curY + CH_H > PH - M) {
                cPage = pdfDoc.addPage([PW, PH]);
                cPage.drawLine({ start: { x: M, y: py(M) }, end: { x: PW - M, y: py(M) }, thickness: 2, color: C_BRAND });
                curY = M + 20;
              }
              cPage.drawText("TRAILING 6-MONTH OCCUPANCY", { x: tableX, y: py(curY + 9), size: 9, font: fontBold, color: C_MUTED });
              // Legend, right-aligned on the heading line
              let lx = tableX + tableW;
              for (const g of [...SERIES].reverse()) {
                const lw = font.widthOfTextAtSize(g.label, 8);
                lx -= lw;
                cPage.drawText(g.label, { x: lx, y: py(curY + 9), size: 8, font, color: C_DARK });
                lx -= 14;
                cPage.drawLine({ start: { x: lx, y: py(curY + 6) }, end: { x: lx + 10, y: py(curY + 6) }, thickness: 2, color: g.color });
                cPage.drawCircle({ x: lx + 5, y: py(curY + 6), size: 2.2, color: g.color });
                lx -= 14;
              }
              // Y axis: 5-point steps, tight to the data, never over 100%.
              const lo = Math.max(0, Math.floor((Math.min(...vals) - 2) / 5) * 5);
              const hi = Math.min(100, Math.ceil((Math.max(...vals) + 2) / 5) * 5);
              const yMax = hi > lo ? hi : lo + 5;
              const plotX = tableX + 34, plotW = tableW - 44;
              const plotTop = curY + 24, plotH = CH_H - 60;
              const yAt = (v: number) => plotTop + plotH - ((v - lo) / (yMax - lo)) * plotH;
              const step = yMax - lo > 20 ? 10 : 5;
              for (let v = lo; v <= yMax + 0.001; v += step) {
                const yy = yAt(v);
                cPage.drawLine({ start: { x: plotX, y: py(yy) }, end: { x: plotX + plotW, y: py(yy) }, thickness: 0.5, color: C_LINE });
                const t = `${v}%`;
                cPage.drawText(t, { x: plotX - 6 - font.widthOfTextAtSize(t, 7.5), y: py(yy + 2.5), size: 7.5, font, color: C_MUTED });
              }
              const colW = plotW / trend.length;
              const xAt = (i: number) => plotX + colW * (i + 0.5);
              trend.forEach((t, i) => {
                const [yy, mm] = t.month.split("-");
                const lab = `${MONTHS[Number(mm) - 1].slice(0, 3)} ${yy.slice(2)}`;
                cPage.drawText(lab, { x: xAt(i) - font.widthOfTextAtSize(lab, 8) / 2, y: py(plotTop + plotH + 14), size: 8, font, color: C_DARK });
              });
              for (const [gi, g] of SERIES.entries()) {
                let prev: { x: number; y: number } | null = null;
                trend.forEach((t, i) => {
                  const v = t.pct[g.label];
                  if (v == null) { prev = null; return; }
                  const pt = { x: xAt(i), y: yAt(v) };
                  if (prev) cPage.drawLine({ start: { x: prev.x, y: py(prev.y) }, end: { x: pt.x, y: py(pt.y) }, thickness: 2, color: g.color });
                  prev = pt;
                });
                trend.forEach((t, i) => {
                  const v = t.pct[g.label];
                  if (v == null) return;
                  const x = xAt(i), y = yAt(v);
                  cPage.drawCircle({ x, y: py(y), size: 3, color: g.color, borderColor: rgb(1, 1, 1), borderWidth: 1 });
                  // Value label: the higher series above its point, the lower below.
                  const other = t.pct[SERIES[1 - gi].label];
                  const above = other == null || v >= other;
                  const txt = `${v.toFixed(1)}%`;
                  const tw = fontBold.widthOfTextAtSize(txt, 7.5);
                  cPage.drawText(txt, { x: x - tw / 2, y: py(above ? y - 7 : y + 13), size: 7.5, font: fontBold, color: g.color });
                });
              }
              const note = "Occupied sq ft ÷ total sq ft, from each month's rent roll.";
              cPage.drawText(note, { x: tableX, y: py(plotTop + plotH + 30), size: 7.5, font, color: C_MUTED });
            }
          }
        } catch { /* no history — the summary stands without the chart */ }
      }
    }

    // ── Retail / Residential: Portfolio Occupancy chart + Lease Expirations
    if (category === "Retail") {
      const retailProps = fullProperties.filter((p: any) =>
        CATEGORY_RETAIL_CODES.has(String(p.propertyCode).toUpperCase()),
      );
      if (retailProps.length) {
        drawScopedOccupancyAndExpirations(pdfDoc, font, fontBold, retailProps, periodStr, {
          subtitle: "Korman Commercial Shopping Center Status Report",
          expirationsSubtitle: "Stacked by building · Shopping Centers · % of SF expiring · next 24 months",
          footerNoun: "the retail portfolio",
          colorPalette: RETAIL_BUILDING_COLORS,
        });
      }
    }

    if (category === "Residential") {
      const residentialProps = fullProperties.filter((p: any) =>
        CATEGORY_RESIDENTIAL_CODES.has(String(p.propertyCode).toUpperCase()),
      );
      if (residentialProps.length) {
        drawScopedOccupancyAndExpirations(pdfDoc, font, fontBold, residentialProps, periodStr, {
          subtitle: "Korman Homes Status Report",
          expirationsSubtitle: "Stacked by building · Korman Homes · % of SF expiring · next 24 months",
          footerNoun: "the residential portfolio",
          colorPalette: RESIDENTIAL_BUILDING_COLORS,
        });
      }
    }

    // ── Upcoming Lease Expirations summary (invoked at the very end) ──────────
    // Prebuild the DBA map per property code once (shopping centers only), so
    // both the rent-roll tables and the expirations section can relabel
    // tenants synchronously as "DBA (rent-roll name)".
    const dbaByCodeMap = new Map<string, Record<string, string> | null>();
    for (const prop of properties) {
      const c = (prop.propertyCode as string).toUpperCase();
      if (!dbaByCodeMap.has(c)) dbaByCodeMap.set(c, await resolveDbaMap(c));
    }

    const renderUpcomingExpirations = () => {
      type ExpRow = { propName: string; tenant: string; unit: string; sqft: number; leaseTo: string; days: number };
      const buckets: { label: string; min: number; max: number; rows: ExpRow[] }[] = [
        { label: "Three Month Expirations",          min: 0,   max: 90,  rows: [] },
        { label: "Four – Six Month Expirations",     min: 91,  max: 180, rows: [] },
        { label: "Seven – Twelve Month Expirations", min: 181, max: 365, rows: [] },
      ];
      for (const prop of properties) {
        const pcode = (prop.propertyCode as string).toUpperCase();
        const name = propDisplayName(pcode, prop.reportedPropertyName || prop.propertyCode);
        const pdba = dbaByCodeMap.get(pcode) ?? null;
        for (const unit of prop.units as any[]) {
          if (unit.isVacant || isCommonArea(unit)) continue;
          if (!unit.leaseTo) continue;
          const d = parseDate(unit.leaseTo);
          if (!d) continue;
          const days = daysUntil(d);
          if (unit.baseRent === 0 && unit.grossRentTotal === 0) continue;
          // Skip past-due and beyond 12 months.
          if (days < 0 || days > 365) continue;
          const bucket = buckets.find(b => days >= b.min && days <= b.max);
          if (bucket) bucket.rows.push({ propName: name, tenant: dbaLabel(pdba, unit.occupantName || ""), unit: unit.unitRef || "", sqft: unit.sqft, leaseTo: fmtDate(unit.leaseTo), days });
        }
      }
      // Sort each bucket by days ascending
      for (const b of buckets) b.rows.sort((a, b2) => a.days - b2.days);

      const hasAny = buckets.some(b => b.rows.length > 0);
      if (hasAny) {
        const EXP_COLS: ColDef[] = [
          { header: "Tenant",        width: 150, align: "left"  },
          { header: "Property",      width: 116, align: "left"  },
          { header: "Unit",          width: 58,  align: "left"  },
          { header: "Sq Ft",         width: 46,  align: "right" },
          { header: "Lease Expires", width: 66,  align: "left"  },
          { header: "Tenant Status", width: 98,  align: "left"  },
        ];
        const tableW = EXP_COLS.reduce((s, c) => s + c.width, 0);
        const tableX = (PW - tableW) / 2;

        let { page, curY } = newPage();

        // Section title
        page.drawText("Upcoming Lease Expirations", { x: M, y: py(curY + 18), size: 16, font: fontBold, color: C_DARK });
        curY += 28;

        let grandTenants = 0;
        let grandSqft    = 0;

        const drawBucket = (bucket: { label: string; rows: ExpRow[] }): number => {

          // Bucket header — ensure room
          if (curY + 24 > PH - M - 10) { ({ page, curY } = newPage()); }

          // Bucket label bar
          page.drawRectangle({ x: M, y: py(curY + 20), width: PW - 2 * M, height: 20, color: C_BRAND });
          page.drawText(bucket.label, { x: M + 6, y: py(curY + 14), size: 9, font: fontBold, color: rgb(1,1,1) });
          curY += 24;

          // Column headers
          curY += drawHeader(page, curY, EXP_COLS, tableX, tableW);

          let bucketSqft = 0;
          for (let i = 0; i < bucket.rows.length; i++) {
            if (curY + ROW_H > PH - M - 26) {
              ({ page, curY } = newPage());
              curY += drawHeader(page, curY, EXP_COLS, tableX, tableW);
            }
            const row = bucket.rows[i];
            bucketSqft += row.sqft;
            if (i % 2 === 1) page.drawRectangle({ x: tableX, y: py(curY + ROW_H), width: tableW, height: ROW_H, color: C_ALT });
            const comment = expirationComments[row.unit] ?? {};
            // Drop the building-code prefix from the unit (the Property column
            // is right beside it). "4060-207" → "207".
            const suite = row.unit.includes("-") ? row.unit.slice(row.unit.indexOf("-") + 1) : row.unit;
            const vals: Record<string, string> = {
              "Property": row.propName, "Tenant": row.tenant, "Unit": suite,
              "Sq Ft": sqftFmt(row.sqft), "Lease Expires": row.leaseTo,
              "Tenant Status": comment.tenantStatus ?? "",
            };
            let cx = tableX;
            for (const col of EXP_COLS) {
              const f    = col.header === "Tenant" ? fontBold : font;
              const raw  = vals[col.header] || "";
              const val  = col.align === "left" ? fitText(raw, f, 8, col.width - 6) : raw;
              const tw   = f.widthOfTextAtSize(val, 8);
              const tx   = col.align === "right" ? cx + col.width - 4 - tw : cx + 4;
              page.drawText(val, { x: tx, y: py(curY + ROW_H - 5), size: 8, font: f, color: C_DARK });
              cx += col.width;
            }
            page.drawLine({ start: { x: tableX, y: py(curY + ROW_H) }, end: { x: tableX + tableW, y: py(curY + ROW_H) }, thickness: 0.2, color: C_LINE });
            curY += ROW_H;
          }

          // Bucket subtotal
          if (curY + ROW_H > PH - M - 10) { ({ page, curY } = newPage()); }
          page.drawLine({ start: { x: tableX, y: py(curY + 1) }, end: { x: tableX + tableW, y: py(curY + 1) }, thickness: 1.2, color: C_DARK });
          page.drawRectangle({ x: tableX, y: py(curY + ROW_H + 1), width: tableW, height: ROW_H, color: C_HBKG });
          const subLabel = `${bucket.rows.length} tenant${bucket.rows.length !== 1 ? "s" : ""}   ·   ${sqftFmt(bucketSqft)} sf`;
          const subW = fontBold.widthOfTextAtSize(subLabel, 8);
          page.drawText(subLabel, { x: tableX + tableW - 4 - subW, y: py(curY + ROW_H - 4), size: 8, font: fontBold, color: C_DARK });
          curY += ROW_H + 10;
          return bucketSqft;
        };

        for (const bucket of buckets) {
          if (!bucket.rows.length) continue;
          grandSqft    += drawBucket(bucket);
          grandTenants += bucket.rows.length;
        }

        // Grand total (the upcoming expirations only)
        if (grandTenants) {
          if (curY + 24 > PH - M - 10) { ({ page, curY } = newPage()); }
          page.drawLine({ start: { x: M, y: py(curY + 1) }, end: { x: PW - M, y: py(curY + 1) }, thickness: 1.5, color: C_DARK });
          page.drawRectangle({ x: M, y: py(curY + 22), width: PW - 2 * M, height: 22, color: C_HBKG });
          page.drawText("Total", { x: M + 6, y: py(curY + 14), size: 9, font: fontBold, color: C_DARK });
          const totLabel = `${grandTenants} tenant${grandTenants !== 1 ? "s" : ""}   ·   ${sqftFmt(grandSqft)} sf`;
          const totW = fontBold.widthOfTextAtSize(totLabel, 9);
          page.drawText(totLabel, { x: PW - M - 6 - totW, y: py(curY + 14), size: 9, font: fontBold, color: C_DARK });
          curY += 34;
        }
      }
    };

    // ── Per-property sections ─────────────────────────────────────────────────
    // For Korman Homes (residential) properties we share pages across
    // iterations so all four mini-rent-rolls land on one page instead of
    // taking four separate pages each. Threshold: ~200pt left, enough for
    // a typical heading + stats + small unit table + totals.
    let kHomesPage: PDFPage | null = null;
    let kHomesY = 0;
    const PROP_ROW_H = 21; // taller than the base ROW_H so rent rolls aren't scrunched
    for (const prop of properties) {
      const code    = (prop.propertyCode as string).toUpperCase();
      const units   = prop.units as any[];
      const hideNNN = KH_CODES.has(code) || OW_CODES.has(code);
      const showBaseYear = isOfficeCode(code);
      // Public display-name (DBA) map for shopping-center tenants (null for
      // non-centers). Prebuilt cache — see dbaByCodeMap.
      const dbaMap = dbaByCodeMap.get(code) ?? null;

      // Property totals — also used to decide which columns to hide.
      const totSqft  = units.reduce((s: number, u: any) => s + u.sqft,           0);
      const totBase  = units.reduce((s: number, u: any) => s + u.baseRent,        0);
      const totCAM   = units.reduce((s: number, u: any) => s + u.opexMonth,       0);
      const totRET   = units.reduce((s: number, u: any) => s + u.reTaxMonth,      0);
      const totOther = units.reduce((s: number, u: any) => s + u.otherMonth,      0);
      const totGross = units.reduce((s: number, u: any) => s + u.grossRentTotal,  0);
      const avgPerSf = totSqft > 0 ? (totBase * 12) / totSqft : null;

      // Hide the per-month dollar columns that are zero for every tenant in this
      // property, and give the reclaimed width to the Tenant column.
      const colTotals: Record<string, number> = { "CAM/mo": totCAM, "RET/mo": totRET, "Other/mo": totOther };
      const dropped = new Set(Object.entries(colTotals).filter(([, v]) => v === 0).map(([k]) => k));
      const built   = buildCols(hideNNN, showBaseYear);
      const freed    = built.filter((c) => dropped.has(c.header)).reduce((s, c) => s + c.width, 0);
      const kept     = built.filter((c) => !dropped.has(c.header)).map((c) => (c.header === "Tenant" ? { ...c, width: c.width + freed } : c));
      const cols     = fitCols(kept, PW - 2 * M);

      const tableW  = cols.reduce((s, c) => s + c.width, 0);
      const tableX  = (PW - tableW) / 2;
      const name    = propDisplayName(code, prop.reportedPropertyName || code);
      const address = propAddress(code);
      const isKHomes = KH_CODES.has(code);
      // Approx vertical budget for this property: header + address +
      // stats + rule + table header + N rows + totals row + spacing.
      const projectedHeight = 22 + (address ? 16 : 0) + 16 + 10 + MGROUP_H + HEAD_H + units.length * PROP_ROW_H + PROP_ROW_H + 24;

      let page: PDFPage;
      let curY: number;
      if (isKHomes && kHomesPage && kHomesY + projectedHeight <= PH - M - 10) {
        // Continue on the shared residential page; draw a divider above.
        page = kHomesPage;
        kHomesPage.drawLine({ start: { x: M, y: py(kHomesY + 6) }, end: { x: PW - M, y: py(kHomesY + 6) }, thickness: 0.5, color: C_LINE });
        curY = kHomesY + 18;
      } else {
        ({ page, curY } = newPage());
      }

      // Property heading. On a dedicated page, sit the name/code up in the top
      // band (next to the report title) to save a row; on the shared KHomes
      // page keep it inline above each mini-table.
      if (isKHomes) {
        page.drawText(name, { x: M, y: py(curY + 18), size: 16, font: fontBold, color: C_DARK });
        const codeX = M + fontBold.widthOfTextAtSize(name, 16) + 8;
        page.drawText(code, { x: codeX, y: py(curY + 16), size: 10, font, color: C_MUTED });
        curY += 22;
      } else {
        page.drawText(name, { x: M, y: py(M + 17), size: 13, font: fontBold, color: C_DARK });
        const codeX = M + fontBold.widthOfTextAtSize(name, 13) + 6;
        page.drawText(code, { x: codeX, y: py(M + 16), size: 9, font, color: C_MUTED });
        // curY already sits below the top band — no dedicated name row.
      }

      if (address) {
        page.drawText(address, { x: M, y: py(curY + 12), size: 9, font, color: C_MUTED });
        curY += 16;
      }

      // Stats line
      const occ      = prop.totalSqft > 0 ? (prop.occupiedSqft / prop.totalSqft) * 100 : 0;
      const propGross = units.reduce((s: number, u: any) => s + u.grossRentTotal, 0);
      const statParts = [
        `Occupied: ${sqftFmt(prop.occupiedSqft)} sf`,
        `Vacant: ${sqftFmt(prop.vacantSqft)} sf`,
        `Total: ${sqftFmt(prop.totalSqft)} sf`,
        `Occupancy: ${occ.toFixed(1)}%`,
        ...(propGross > 0 ? [`Gross: ${money(propGross)}/mo`] : []),
      ];
      page.drawText(statParts.join("   ·   "), { x: M, y: py(curY + 11), size: 9, font, color: C_MUTED });
      curY += 16;

      // Rule
      page.drawLine({ start: { x: M, y: py(curY + 2) }, end: { x: PW - M, y: py(curY + 2) }, thickness: 0.5, color: C_LINE });
      curY += 10;

      // Table header (with the MONTHLY group label)
      curY += drawRentRollHeader(page, curY, cols, tableX, tableW);

      // Fit all rows (+ the totals row) on this page when we can: shrink the row
      // height toward a floor if they'd overflow, otherwise keep the comfortable
      // default. KHomes mini-tables keep the default (they never overflow).
      const rowH = isKHomes
        ? PROP_ROW_H
        : Math.max(15, Math.min(PROP_ROW_H, Math.floor(((PH - M - 30) - curY) / (units.length + 1))));

      // Unit rows
      for (let i = 0; i < units.length; i++) {
        const unit = units[i];

        // Page break check (leave room for totals row)
        if (curY + rowH > PH - M - 30) {
          ({ page, curY } = newPage());
          curY += drawRentRollHeader(page, curY, cols, tableX, tableW);
        }

        // Alternating bg
        if (i % 2 === 1) {
          page.drawRectangle({ x: tableX, y: py(curY + rowH), width: tableW, height: rowH, color: C_ALT });
        }

        let cx = tableX;
        for (const col of cols) {
          const fs   = 8;
          const useBold = col.header === "Tenant" && !unit.isVacant;
          // On the Tenant column, relabel shopping-center tenants with a DBA as
          // "DBA (rent-roll name)" so the printed report is clear (hover isn't
          // available on paper/PDF).
          const raw  = (col.header === "Tenant" && !unit.isVacant && dbaMap)
            ? dbaLabel(dbaMap, unit.occupantName || "")
            : cellVal(col.header, unit, tenantMeta);
          // Only trim the (variable-length) Tenant name; unit refs, dates and
          // money columns must always render in full.
          const val  = col.header === "Tenant" ? fitText(raw, useBold ? fontBold : font, fs, col.width - 6) : raw;
          const tw   = (useBold ? fontBold : font).widthOfTextAtSize(val, fs);
          const tx   = col.align === "right" ? cx + col.width - 4 - tw : cx + 4;
          page.drawText(val, {
            x: tx, y: py(curY + rowH - 7),
            size: fs,
            font: useBold ? fontBold : font,
            color: unit.isVacant ? C_MUTED : C_DARK,
          });
          cx += col.width;
        }
        page.drawLine({ start: { x: tableX, y: py(curY + rowH) }, end: { x: tableX + tableW, y: py(curY + rowH) }, thickness: 0.2, color: C_LINE });
        curY += rowH;
      }

      // Totals row
      if (curY + rowH + 4 > PH - M - 10) {
        ({ page, curY } = newPage());
      }
      page.drawLine({ start: { x: tableX, y: py(curY + 1) }, end: { x: tableX + tableW, y: py(curY + 1) }, thickness: 1.5, color: C_DARK });
      page.drawRectangle({ x: tableX, y: py(curY + rowH + 1), width: tableW, height: rowH, color: C_HBKG });
      const totalVals: Record<string, string> = {
        "Tenant":       "Totals",
        "Sq Ft":        sqftFmt(totSqft),
        "Base Rent/mo": totBase  ? money(totBase)  : "—",
        "Ann. $/sf":  avgPerSf ? `$${avgPerSf.toFixed(2)}` : "—",
        "CAM/mo":       totCAM   ? money0(totCAM)   : "—",
        "RET/mo":       totRET   ? money0(totRET)   : "—",
        "Other/mo":     totOther ? money0(totOther) : "—",
        "Gross/mo":     totGross ? money(totGross) : "—",
      };
      let cx2 = tableX;
      for (const col of cols) {
        const val = totalVals[col.header] || "";
        const tw  = fontBold.widthOfTextAtSize(val, 8);
        const tx  = col.align === "right" ? cx2 + col.width - 4 - tw : cx2 + 4;
        page.drawText(val, { x: tx, y: py(curY + rowH - 6), size: 8, font: fontBold, color: C_DARK });
        cx2 += col.width;
      }

      // Pending close-outs: the lease has ended and the tenant has moved out,
      // but Skyline still carries them until their charges close. The suite
      // is counted VACANT above (and in every occupancy figure); here, under
      // the Totals, it says who it was (owner, 12/2026 — 4070-115).
      const closeOuts = units.filter((u: any) => u.pendingCloseOut);
      if (closeOuts.length) {
        let cy = curY + rowH + 14;
        if (cy + 18 + closeOuts.length * 14 > PH - M - 10) { ({ page, curY: cy } = newPage()); }
        page.drawText("PENDING CLOSE-OUTS", { x: tableX, y: py(cy + 9), size: 8, font: fontBold, color: C_DARK });
        cy += 14;
        for (const u of closeOuts) {
          const who = fitText(dbaMap ? dbaLabel(dbaMap, u.closeOutTenant || "") : (u.closeOutTenant || ""), fontBold, 8, 190);
          page.drawText(who, { x: tableX, y: py(cy + 9), size: 8, font: fontBold, color: C_DARK });
          const rest = `Suite ${cellVal("Unit", u)}   ·   ${sqftFmt(u.sqft || 0)} sf   ·   Lease ended ${fmtDate(u.closeOutLeaseTo)}   ·   Moved out — space available, charges not yet closed in Skyline`;
          page.drawText(fitText(rest, font, 8, tableW - 196), { x: tableX + 196, y: py(cy + 9), size: 8, font, color: C_MUTED });
          cy += 14;
        }
        curY = cy - rowH;
      }

      // After the totals row, remember the current page/Y for the next
      // residential property so it can stack on the same page.
      if (isKHomes) {
        kHomesPage = page;
        kHomesY = curY + rowH + 8;
      }

      // An office building with mapped floors: its floor plans, coloured by
      // this month's roll, right after its rent roll (lib/buildings).
      try {
        const [mm, dd, yyyy] = String(reportFrom).split("/");
        const asOf = yyyy ? new Date(Number(yyyy), Number(mm) - 1, Number(dd) || 1) : new Date();
        await drawFloorPlanPages(pdfDoc, { font, bold: fontBold }, prop, { name, reportTitle, asOf });
      } catch (e) {
        console.warn(`[status-report] floor plans for ${code}:`, e instanceof Error ? e.message : e);
      }
    }

    // ── Security Deposits page ───────────────────────────────────────────────
    try {
      const depManifest = (await getJSON("security-deposits-manifest", "all")) as
        { deposits?: any[] } | null;
      const allDeposits = Array.isArray(depManifest?.deposits) ? depManifest!.deposits : [];
      // Keep the section consistent with the report's category scope.
      const catCodes =
        category === "Office"           ? CATEGORY_OFFICE_CODES
        : category === "Retail"         ? CATEGORY_RETAIL_CODES
        : category === "Residential"    ? CATEGORY_RESIDENTIAL_CODES
        : category === "The Office Works" ? CATEGORY_OW_CODES
        : null;
      const deposits = catCodes
        ? allDeposits.filter((d) => catCodes.has(String(d.propertyCode).toUpperCase()))
        : allDeposits;
      if (deposits.length > 0) {
        const ACCOUNTS = [
          { key: "ni-llc",     bank: "Liberty x7448", label: "NI LLC Security Deposits" },
          { key: "office-works", bank: "M&T x3777", label: "The Office Works Security Deposits" },
          { key: "all-but-ni", bank: "Liberty x7216", label: "Security Deposits — All but NI LLC" },
        ];
        const fmtMoney = (n: number) => "$" + Math.round(n).toLocaleString("en-US");
        const fmtDate  = (iso: string) => {
          const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
          return m ? `${m[2]}/${m[3]}/${m[1].slice(2)}` : "—";
        };
        const tableX = M;
        const tableW = PW - 2 * M;
        const DCOLS = [
          { h: "Tenant",  x: M,       w: 250, align: "left"  as const },
          { h: "Unit",    x: M + 250, w: 85,  align: "left"  as const },
          { h: "Check #", x: M + 335, w: 90,  align: "left"  as const },
          { h: "Amount",  x: M + 425, w: 110, align: "right" as const },
          { h: "Date",    x: M + 535, w: 95,  align: "left"  as const },
          { h: "Image",   x: M + 630, w: 90,  align: "left"  as const },
        ];

        let { page: dPage, curY: dY } = newPage();
        dPage.drawText("Security Deposits", { x: M, y: py(M + 18), size: 13, font: fontBold, color: C_DARK });
        dY = M + 40;
        // "Held" excludes any deposits that have been refunded to the tenant.
        const heldDeposits = deposits.filter((d) => !d.refunded);
        const grandTotal = heldDeposits.reduce((s, d) => s + heldAmount(d), 0);
        dPage.drawText(`Total held: ${fmtMoney(grandTotal)} across ${heldDeposits.length} deposit check${heldDeposits.length === 1 ? "" : "s"}`,
          { x: M, y: py(dY), size: 9, font, color: C_MUTED });
        dY += 22;

        const drawCell = (text: string, col: typeof DCOLS[number], bold: boolean) => {
          const f = bold ? fontBold : font;
          const t = text || "—";
          const tw = f.widthOfTextAtSize(t, 8);
          const tx = col.align === "right" ? col.x + col.w - 6 - tw : col.x + 6;
          dPage.drawText(t, { x: tx, y: py(dY + ROW_H - 5), size: 8, font: f, color: C_DARK });
        };

        for (const acct of ACCOUNTS) {
          const rows = deposits
            .filter((d) => accountForProperty(String(d.propertyCode ?? "")) === acct.key)
            .sort((a, b) => String(a.tenantCompany || "").localeCompare(String(b.tenantCompany || "")));
          if (rows.length === 0) continue;
          if (dY > PH - M - 90) ({ page: dPage, curY: dY } = newPage());

          const acctTotal = rows.reduce((s, d) => s + heldAmount(d), 0);
          dPage.drawText(`${acct.label}  ·  ${acct.bank}`, { x: M, y: py(dY + 11), size: 9.5, font: fontBold, color: C_BRAND });
          const atW = fontBold.widthOfTextAtSize(fmtMoney(acctTotal), 9.5);
          dPage.drawText(fmtMoney(acctTotal), { x: PW - M - atW, y: py(dY + 11), size: 9.5, font: fontBold, color: C_DARK });
          dY += 20;

          dPage.drawRectangle({ x: tableX, y: py(dY + HEAD_H), width: tableW, height: HEAD_H, color: C_HBKG });
          for (const col of DCOLS) {
            const tw = font.widthOfTextAtSize(col.h, 7.5);
            const tx = col.align === "right" ? col.x + col.w - 6 - tw : col.x + 6;
            dPage.drawText(col.h, { x: tx, y: py(dY + HEAD_H - 7), size: 7.5, font: fontBold, color: C_DARK });
          }
          dY += HEAD_H;

          let alt = false;
          for (const d of rows) {
            if (dY > PH - M - ROW_H) {
              ({ page: dPage, curY: dY } = newPage());
            }
            if (alt) {
              dPage.drawRectangle({ x: tableX, y: py(dY + ROW_H), width: tableW, height: ROW_H, color: C_ALT });
            }
            const tenantLabel = d.refunded
              ? `${d.tenantCompany || ""}  (Refunded${d.refundDate ? " " + fmtDate(d.refundDate) : ""})`
              : String(d.tenantCompany || "");
            drawCell(tenantLabel, DCOLS[0], true);
            drawCell(String(d.unitRef || ""), DCOLS[1], false);
            drawCell(String(d.checkNumber || ""), DCOLS[2], false);
            drawCell(d.amount ? fmtMoney(refundedTotal(d) > 0 && !d.refunded && !d.tenantDefaulted ? heldAmount(d) : Number(d.amount)) : "—", DCOLS[3], false);
            drawCell(fmtDate(d.checkDate), DCOLS[4], false);
            drawCell(d.checkImage ? "On file" : "—", DCOLS[5], false);
            dY += ROW_H;
            alt = !alt;
          }
          dY += 18;
        }
      }
    } catch { /* ignore — deposits section is best-effort */ }

    // Upcoming Lease Expirations is the last section of the report.
    renderUpcomingExpirations();

    // Footer on every page: the generation date (left) + report title (right),
    // so any single page carries its provenance.
    const gd = new Date();
    const footerText = `Generated ${MONTHS_LONG[gd.getMonth()]} ${gd.getDate()}, ${gd.getFullYear()}`;
    const ftW = font.widthOfTextAtSize(reportTitle, 7);
    for (const pg of pdfDoc.getPages()) {
      pg.drawText(footerText, { x: M, y: 20, size: 7, font, color: C_MUTED });
      pg.drawText(reportTitle, { x: PW - M - ftW, y: 20, size: 7, font, color: C_MUTED });
    }

    const pdfBytes  = await pdfDoc.save();
    const safeName  = reportTitle.replace(/[^a-z0-9\-_. ]/gi, "_");

    return new NextResponse(Buffer.from(pdfBytes), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeName}.pdf"`,
      },
    });
  } catch (err) {
    console.error("Status report error:", err);
    return new NextResponse("Failed to generate report", { status: 500 });
  }
}
