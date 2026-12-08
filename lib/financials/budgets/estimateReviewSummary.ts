// THE ESTIMATES REVIEW SUMMARY — the meeting copy (owner, 12/2026: "an excel
// or pdf download for the summary just showing tenants summary like this so
// we can run through each property and just scan for big changes and why …
// sort each property by biggest change"). Every property shown on CAM / RET
// Estimates, BIGGEST CHANGE FIRST (by the size of the monthly change, up or
// down), and within each property its tenants biggest change first. Each
// tenant: the reconciled actual, today's estimate, the budget year's, the
// change ($ and %), a FLAG and the why. Flags follow the jump test the budget
// card uses (`estimateJump.ts`: +15% AND +$100 a month), the same for a drop,
// plus a new charge from nothing and a figure set by hand. Built in the
// browser from the kept estimates — the SAME figures the page shows.

import type ExcelJS from "exceljs";
import { newWorkbook, titleBlock, headerBand, sectionBar, totalEmphasis, footNote, freezeAbove, repeatHeader, liveSum, liveAdd, COLOR, FMT, FONT_NAME, PRINT_WIDE } from "@/lib/excel/theme";
import type { KeptProperty, KeptTenant } from "./keptEstimates";
import { ESTIMATE_JUMP_MIN_DOLLARS, ESTIMATE_JUMP_PCT } from "./estimateJump";
import { whyPlain } from "./estimateWhy";

export type ReviewFlag = "Big increase" | "Big decrease" | "New charge";

export type ReviewTenant = {
  unitRef: string; tenant: string;
  recon: number | null; now: number | null; next: number;
  change: number; pct: number | null;
  flag: ReviewFlag | null; byHand: boolean;
  why: string[];
};
export type ReviewProperty = {
  code: string; name: string; status: string;
  recon: number; now: number; next: number; change: number; pct: number | null;
  flagged: number; tenants: ReviewTenant[];
};
export type ReviewSummary = { year: number; properties: ReviewProperty[]; recon: number; now: number; next: number; change: number; pct: number | null; flagged: number };

const pctOf = (change: number, base: number) => (base > 0.5 ? (change / base) * 100 : null);

/** The flag on one tenant's change, or null. Pure. */
export function reviewFlag(now: number | null, next: number): ReviewFlag | null {
  const base = now ?? 0;
  const change = next - base;
  if (base < 0.5) return next >= ESTIMATE_JUMP_MIN_DOLLARS ? "New charge" : null;
  const pct = (change / base) * 100;
  if (change >= ESTIMATE_JUMP_MIN_DOLLARS && pct >= ESTIMATE_JUMP_PCT) return "Big increase";
  if (change <= -ESTIMATE_JUMP_MIN_DOLLARS && pct <= -ESTIMATE_JUMP_PCT) return "Big decrease";
  return null;
}

/** Where a property stands — one phrase, as the page says it. */
function statusOf(p: KeptProperty): string {
  if (p.locked) return "Imported to Skyline";
  if (p.exported) return "Exported — not yet on the rent roll";
  if (p.gate?.blocked) return /changed/.test(p.gate.text) ? "Changed since sign-off" : "Not signed off";
  return "Signed off";
}

const bySize = (a: { change: number }, b: { change: number }) => Math.abs(b.change) - Math.abs(a.change);

/** The summary, sorted biggest change first. Pure. */
export function reviewSummary(props: KeptProperty[], year: number): ReviewSummary {
  const properties = props.map((p): ReviewProperty => {
    const tenants = p.tenants.map((t: KeptTenant): ReviewTenant => {
      const now = t.now ? t.now.total : null;
      const change = t.next.total - (now ?? 0);
      return {
        unitRef: t.unitRef, tenant: t.tenant || "Spec tenant",
        recon: t.recon && t.recon.total >= 0.5 ? t.recon.total : null, now, next: t.next.total,
        change, pct: pctOf(change, now ?? 0), flag: reviewFlag(now, t.next.total), byHand: !!t.overridden,
        why: t.why.map(whyPlain),
      };
    }).sort(bySize);
    const sum = (f: (t: ReviewTenant) => number | null) => tenants.reduce((a, t) => a + (f(t) ?? 0), 0);
    const now = sum((t) => t.now), next = sum((t) => t.next);
    return {
      code: p.code, name: p.name, status: statusOf(p),
      recon: sum((t) => t.recon), now, next, change: next - now, pct: pctOf(next - now, now),
      flagged: tenants.filter((t) => t.flag).length, tenants,
    };
  }).sort(bySize);
  const add = (f: (p: ReviewProperty) => number) => properties.reduce((a, p) => a + f(p), 0);
  const now = add((p) => p.now), next = add((p) => p.next);
  return { year, properties, recon: add((p) => p.recon), now, next, change: next - now, pct: pctOf(next - now, now), flagged: add((p) => p.flagged) };
}

const FLAG_NOTE = `Flags: Big increase / decrease = ${ESTIMATE_JUMP_PCT}%+ AND $${ESTIMATE_JUMP_MIN_DOLLARS}+ a month; New charge = billed nothing today, $${ESTIMATE_JUMP_MIN_DOLLARS}+ a month now.`;

// ── Excel ──────────────────────────────────────────────────────────────────

export async function reviewSummaryXlsx(s: ReviewSummary, scope: string): Promise<ArrayBuffer> {
  const y = s.year;
  const wb = newWorkbook();
  const col = (i: number) => String.fromCharCode(64 + i);
  const money = (c: ExcelJS.Cell) => { c.numFmt = FMT.money; c.font = { name: FONT_NAME, size: 10 }; };

  // Tenants first in the code (the summary sheet references its subtotals),
  // added second so the workbook opens on the summary.
  const sum = wb.addWorksheet("Properties", { pageSetup: PRINT_WIDE });
  const ws = wb.addWorksheet("Tenants", { pageSetup: PRINT_WIDE });

  // Tenants: A Suite · B Tenant · C actual · D today · E budget · F change · G % · H flag · I why
  const HEAD = ["Suite", "Tenant", `${y - 2} actual*`, `${y - 1} today`, `${y} estimate`, "Change / mo", "Change %", "Flag", "Why"];
  const W = HEAD.length;
  let r = titleBlock(ws, { entity: `${y} CAM / INS / RET Estimates — Review`, document: "By tenant, biggest change first", subtitle: scope, asOf: "Monthly", width: W });
  headerBand(ws, r, HEAD);
  repeatHeader(ws, r); freezeAbove(ws, r, 2);
  r++;
  const subRow = new Map<string, number>();
  for (const p of s.properties) {
    sectionBar(ws, r, `${p.code} · ${p.name}  ·  ${p.tenants.length} tenant${p.tenants.length === 1 ? "" : "s"}  ·  ${p.status}${p.flagged ? `  ·  ${p.flagged} flagged` : ""}`, W);
    r++;
    const first = r;
    for (const t of p.tenants) {
      const row = ws.getRow(r);
      row.getCell(1).value = t.unitRef;
      row.getCell(2).value = t.tenant + (t.byHand ? " (set by hand)" : "");
      const put = (c: number, v: number | null) => { row.getCell(c).value = v; money(row.getCell(c)); };
      put(3, t.recon); put(4, t.now ?? 0); put(5, t.next);
      row.getCell(6).value = { formula: `E${r}-D${r}`, result: t.change }; money(row.getCell(6));
      row.getCell(7).value = { formula: `IF(D${r}=0,"",F${r}/D${r})`, result: t.pct == null ? "" : t.pct / 100 };
      row.getCell(7).numFmt = FMT.percent;
      row.getCell(8).value = t.flag ?? "";
      row.getCell(9).value = t.why.join("  ");
      row.getCell(9).font = { name: FONT_NAME, size: 9, color: { argb: COLOR.muted } };
      row.getCell(9).alignment = { wrapText: true, vertical: "top" };
      for (let c = 1; c <= 8; c++) row.getCell(c).alignment = { ...(row.getCell(c).alignment ?? {}), vertical: "top" };
      const up = t.change > 0.5 && (t.pct == null || t.pct > 10), down = t.change < -0.5;
      for (const c of [6, 7]) row.getCell(c).font = { name: FONT_NAME, size: 10, bold: !!t.flag, color: { argb: up ? COLOR.warn : down ? COLOR.positive : COLOR.text } };
      if (t.flag) {
        row.getCell(8).font = { name: FONT_NAME, size: 10, bold: true, color: { argb: t.flag === "Big decrease" ? COLOR.positive : COLOR.warn } };
        for (let c = 1; c <= 8; c++) row.getCell(c).fill = { type: "pattern", pattern: "solid", fgColor: { argb: t.flag === "Big decrease" ? COLOR.positiveTint : COLOR.warnTint } };
      }
      r++;
    }
    const last = r - 1;
    const tot = ws.getRow(r);
    tot.getCell(2).value = `Total ${p.code}`;
    totalEmphasis(tot.getCell(2));
    const vals: Record<number, number[]> = {
      3: p.tenants.map((t) => t.recon ?? 0), 4: p.tenants.map((t) => t.now ?? 0), 5: p.tenants.map((t) => t.next), 6: p.tenants.map((t) => t.change),
    };
    for (const [k, v] of Object.entries(vals)) {
      const i = Number(k), c = tot.getCell(i);
      const total = v.reduce((a, b) => a + b, 0);
      c.value = p.tenants.length ? liveSum(`${col(i)}${first}:${col(i)}${last}`, total, v) : 0;
      c.numFmt = FMT.money; totalEmphasis(c);
    }
    tot.getCell(7).value = { formula: `IF(D${r}=0,"",F${r}/D${r})`, result: p.pct == null ? "" : p.pct / 100 };
    tot.getCell(7).numFmt = FMT.percent; totalEmphasis(tot.getCell(7));
    subRow.set(p.code, r);
    r += 2;
  }
  // Grand total sums the SUBTOTALS, never the tenants again.
  const subs = s.properties.map((p) => subRow.get(p.code)!);
  const g = ws.getRow(r);
  g.getCell(2).value = "Total — all properties";
  totalEmphasis(g.getCell(2), { grand: true });
  const pv: Record<number, number[]> = { 3: s.properties.map((p) => p.recon), 4: s.properties.map((p) => p.now), 5: s.properties.map((p) => p.next), 6: s.properties.map((p) => p.change) };
  for (const [k, v] of Object.entries(pv)) {
    const i = Number(k), c = g.getCell(i);
    c.value = liveAdd(subs.map((n) => `${col(i)}${n}`), v.reduce((a, b) => a + b, 0), v);
    c.numFmt = FMT.money; totalEmphasis(c, { grand: true });
  }
  g.getCell(7).value = { formula: `IF(D${r}=0,"",F${r}/D${r})`, result: s.pct == null ? "" : s.pct / 100 };
  g.getCell(7).numFmt = FMT.percent; totalEmphasis(g.getCell(7), { grand: true });
  const grandRow = r;
  footNote(ws, r + 2, `A month. * ${y - 2} = the tenant's reconciled actual (amount due ÷ 12); ${y - 1} = what is billed today; ${y} = the budget's estimate. Properties and tenants are sorted by the size of the change, up or down. ${FLAG_NOTE} Prepared from the budget drafts; unaudited.`, W);
  ws.columns = [{ width: 12 }, { width: 30 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 10 }, { width: 13 }, { width: 70 }];

  // Properties: A Property · B Tenants · C actual · D today · E budget · F change · G % · H flagged · I status
  const SH = ["Property", "Tenants", `${y - 2} actual*`, `${y - 1} today`, `${y} estimate`, "Change / mo", "Change %", "Flagged", "Status"];
  let q = titleBlock(sum, { entity: `${y} CAM / INS / RET Estimates — Review`, document: "By property, biggest change first", subtitle: scope, asOf: "Monthly", width: SH.length });
  headerBand(sum, q, SH);
  freezeAbove(sum, q, 1);
  q++;
  const firstP = q;
  for (const p of s.properties) {
    const row = sum.getRow(q), n = subRow.get(p.code)!;
    row.getCell(1).value = `${p.code} · ${p.name}`;
    row.getCell(2).value = p.tenants.length;
    const ref = (i: number, v: number) => { const c = row.getCell(i); c.value = { formula: `Tenants!${col(i)}${n}`, result: v }; money(c); };
    ref(3, p.recon); ref(4, p.now); ref(5, p.next); ref(6, p.change);
    row.getCell(7).value = { formula: `IF(D${q}=0,"",F${q}/D${q})`, result: p.pct == null ? "" : p.pct / 100 };
    row.getCell(7).numFmt = FMT.percent;
    const up = p.change > 0.5 && (p.pct == null || p.pct > 10);
    for (const c of [6, 7]) row.getCell(c).font = { name: FONT_NAME, size: 10, color: { argb: up ? COLOR.warn : p.change < -0.5 ? COLOR.positive : COLOR.text } };
    row.getCell(8).value = p.flagged || "";
    if (p.flagged) row.getCell(8).font = { name: FONT_NAME, size: 10, bold: true, color: { argb: COLOR.warn } };
    row.getCell(9).value = p.status;
    if (p.status !== "Signed off" && p.status !== "Imported to Skyline") row.getCell(9).font = { name: FONT_NAME, size: 10, color: { argb: COLOR.negative } };
    q++;
  }
  const lastP = q - 1;
  const t = sum.getRow(q);
  t.getCell(1).value = "Total";
  totalEmphasis(t.getCell(1), { grand: true });
  const tv: Record<number, number[]> = { 2: s.properties.map((p) => p.tenants.length), ...pv, 8: s.properties.map((p) => p.flagged) };
  for (const [k, v] of Object.entries(tv)) {
    const i = Number(k), c = t.getCell(i);
    c.value = s.properties.length ? liveSum(`${col(i)}${firstP}:${col(i)}${lastP}`, v.reduce((a, b) => a + b, 0), v) : 0;
    c.numFmt = i === 2 || i === 8 ? FMT.number : FMT.money; totalEmphasis(c, { grand: true });
  }
  t.getCell(7).value = { formula: `IF(D${q}=0,"",F${q}/D${q})`, result: s.pct == null ? "" : s.pct / 100 };
  t.getCell(7).numFmt = FMT.percent; totalEmphasis(t.getCell(7), { grand: true });
  void grandRow;
  footNote(sum, q + 2, `A month. Each property's figures are its subtotal on the Tenants sheet. ${FLAG_NOTE}`, SH.length, 30);
  sum.columns = [{ width: 40 }, { width: 9 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 12 }, { width: 10 }, { width: 9 }, { width: 30 }];
  return wb.xlsx.writeBuffer() as Promise<ArrayBuffer>;
}

// ── PDF ────────────────────────────────────────────────────────────────────

const NAVY = [11, 74, 125], INK = [16, 24, 40], MUTED = [71, 84, 103], LINE = [228, 231, 236];
const AMBER = [181, 71, 8], GREEN = [6, 118, 71], AMBER_TINT = [254, 243, 226], GREEN_TINT = [229, 245, 236], BAND = [244, 246, 249];
const n0 = (n: number | null) => (n == null || Math.abs(n) < 0.5 ? "–" : Math.round(n).toLocaleString("en-US"));
const sgn = (n: number) => (Math.abs(n) < 0.5 ? "–" : `${n > 0 ? "+" : "-"}${Math.abs(Math.round(n)).toLocaleString("en-US")}`);
const pctS = (n: number | null, change: number) => (Math.abs(change) < 0.5 ? "" : n == null ? "new" : `${n > 0 ? "+" : "-"}${Math.abs(n).toFixed(1)}%`);

/** Landscape: the properties table, then each property's tenants. */
export async function reviewSummaryPdf(s: ReviewSummary, scope: string, dateLabel: string): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const doc: any = new jsPDF({ unit: "pt", format: "letter", orientation: "landscape" });
  const PW = 792, L = 36, R = PW - 36, BOTTOM = 570;
  const fill = (c: number[]) => doc.setFillColor(c[0], c[1], c[2]);
  const ink = (c: number[]) => doc.setTextColor(c[0], c[1], c[2]);
  const stroke = (c: number[]) => doc.setDrawColor(c[0], c[1], c[2]);
  const font = (style: "bold" | "normal" | "italic", size: number) => { doc.setFont("helvetica", style); doc.setFontSize(size); };
  const y0 = s.year;
  let page = 1;
  const footer = () => {
    stroke(LINE); doc.setLineWidth(0.6); doc.line(L, 584, R, 584);
    ink(MUTED); font("normal", 7.5);
    doc.text(`Korman Commercial Properties  ·  ${y0} CAM Estimates Review  ·  ${scope}  ·  Prepared from the budget drafts  ·  Unaudited`, L, 596);
    doc.text(`Page ${page}`, R, 596, { align: "right" });
  };
  const letterhead = (small = false) => {
    // The tenant backup's letterhead (estimateSupportPdf.ts), landscape.
    fill(NAVY); doc.rect(0, 0, PW, small ? 44 : 58, "F");
    ink([255, 255, 255]); font("bold", small ? 17 : 21); doc.text("KORMAN", L, small ? 29 : 37);
    stroke([255, 255, 255]); doc.setLineWidth(0.7);
    const bx = L + (small ? 87 : 107);
    doc.line(bx, small ? 15 : 20, bx, small ? 33 : 41);
    font("normal", small ? 6.5 : 7); doc.text("COMMERCIAL", bx + 9, small ? 23 : 29); doc.text("PROPERTIES", bx + 9, small ? 31 : 38);
    font("bold", small ? 11.5 : 14); doc.text(`${y0} CAM / INS / RET Estimates`, R, small ? 25 : 30, { align: "right" });
    font("normal", small ? 8 : 9); doc.text(small ? `Review  ·  ${scope}  ·  continued` : `Review  ·  ${scope}  ·  ${dateLabel}`, R, small ? 36 : 44, { align: "right" });
  };
  let y = 0;
  const newPage = () => { footer(); doc.addPage(); page++; letterhead(true); y = 66; };
  const room = (h: number) => { if (y + h > BOTTOM) { newPage(); return true; } return false; };

  // Columns: tenant · actual · today · estimate · change · % · flag · why
  const C = { tenant: L, recon: L + 210, now: L + 262, next: L + 314, change: L + 370, pct: L + 418, flag: L + 426, why: L + 494 };
  const WHY_W = R - C.why;
  const head = (first: string) => {
    ink(MUTED); font("bold", 7.5);
    doc.text(first.toUpperCase(), C.tenant, y);
    doc.text(`${y0 - 2}*`, C.recon, y, { align: "right" });
    doc.text(String(y0 - 1), C.now, y, { align: "right" });
    doc.text(String(y0), C.next, y, { align: "right" });
    doc.text("CHANGE", C.change, y, { align: "right" });
    doc.text("%", C.pct, y, { align: "right" });
    doc.text("FLAG", C.flag, y);
    doc.text(first === "Property" ? "STATUS" : "WHY", C.why, y);
    y += 4; stroke(LINE); doc.setLineWidth(0.8); doc.line(L, y, R, y); y += 11;
  };
  const tone = (change: number, pct: number | null) => (change > 0.5 && (pct == null || pct > 10) ? AMBER : change < -0.5 ? GREEN : INK);
  const figures = (recon: number | null, now: number | null, next: number, change: number, pct: number | null, bold: boolean) => {
    font(bold ? "bold" : "normal", 8.5);
    ink(MUTED); doc.text(n0(recon), C.recon, y, { align: "right" });
    ink(INK); doc.text(n0(now), C.now, y, { align: "right" });
    font("bold", 8.5); doc.text(n0(next), C.next, y, { align: "right" });
    ink(tone(change, pct)); doc.text(sgn(change), C.change, y, { align: "right" });
    font(bold ? "bold" : "normal", 8); doc.text(pctS(pct, change), C.pct, y, { align: "right" });
  };

  // ── Page 1: the properties ──
  letterhead();
  y = 82;
  ink(INK); font("bold", 13); doc.text("By property — biggest change first", L, y);
  y += 13; ink(MUTED); font("normal", 8.5);
  doc.text(`A month. ${y0 - 2}* = reconciled actual · ${y0 - 1} = billed today · ${y0} = budget estimate. ${s.properties.length} properties · ${s.flagged} tenants flagged.`, L, y);
  y += 18;
  head("Property");
  for (const p of s.properties) {
    room(14);
    font("bold", 8.5); ink(INK);
    doc.text(doc.splitTextToSize(`${p.code} · ${p.name}`, 200)[0], C.tenant, y);
    figures(p.recon, p.now, p.next, p.change, p.pct, false);
    if (p.flagged) { ink(AMBER); font("bold", 8); doc.text(`${p.flagged} flagged`, C.flag, y); }
    const done = p.status === "Signed off" || p.status === "Imported to Skyline";
    ink(done ? MUTED : [180, 35, 24]); font("normal", 8); doc.text(p.status, C.why, y);
    y += 5; stroke(LINE); doc.setLineWidth(0.4); doc.line(L, y, R, y); y += 10;
  }
  room(16);
  stroke(INK); doc.setLineWidth(1.2); doc.line(L, y - 7, R, y - 7); y += 3;
  ink(INK); font("bold", 9); doc.text("Total", C.tenant, y);
  figures(s.recon, s.now, s.next, s.change, s.pct, true);
  if (s.flagged) { ink(AMBER); font("bold", 8); doc.text(`${s.flagged} flagged`, C.flag, y); }
  y += 18;
  ink(MUTED); font("italic", 7.5); doc.text(FLAG_NOTE, L, y);

  // ── Each property's tenants ──
  for (const p of s.properties) {
    newPage();
    fill(BAND); doc.rect(L - 4, y - 12, R - L + 8, 30, "F");
    ink(NAVY); font("bold", 12); doc.text(`${p.code} · ${p.name}`, L, y + 1);
    ink(MUTED); font("normal", 8.5);
    doc.text(`${p.tenants.length} tenant${p.tenants.length === 1 ? "" : "s"}  ·  ${p.status}${p.flagged ? `  ·  ${p.flagged} flagged` : ""}`, L, y + 13);
    font("bold", 9.5); ink(tone(p.change, p.pct));
    doc.text(`${n0(p.now)} to ${n0(p.next)} a month  (${sgn(p.change)}${p.pct != null && Math.abs(p.change) >= 0.5 ? `, ${pctS(p.pct, p.change)}` : ""})`, R, y + 7, { align: "right" });
    y += 34;
    head("Tenant");
    for (const t of p.tenants) {
      font("normal", 7.5);
      const why = t.why.flatMap((w) => doc.splitTextToSize(w, WHY_W - 4)) as string[];
      const h = Math.max(22, 6 + why.length * 9.5);
      if (room(h + 2)) head("Tenant");
      if (t.flag) { fill(t.flag === "Big decrease" ? GREEN_TINT : AMBER_TINT); doc.rect(L - 4, y - 9, R - L + 8, h, "F"); }
      ink(INK); font("bold", 8.5);
      doc.text(doc.splitTextToSize(t.tenant + (t.byHand ? " (set by hand)" : ""), 205)[0], C.tenant, y);
      ink(MUTED); font("normal", 7.5); doc.text(t.unitRef, C.tenant, y + 9);
      figures(t.recon, t.now, t.next, t.change, t.pct, !!t.flag);
      if (t.flag) { ink(t.flag === "Big decrease" ? GREEN : AMBER); font("bold", 7.5); doc.text(t.flag, C.flag, y); }
      ink(INK); font("normal", 7.5); doc.text(why, C.why, y);
      y += h - 9 + 4;
      stroke(LINE); doc.setLineWidth(0.4); doc.line(L, y - 4, R, y - 4); y += 9;
    }
    room(16);
    stroke(INK); doc.setLineWidth(1.2); doc.line(L, y - 7, R, y - 7); y += 3;
    ink(INK); font("bold", 9); doc.text(`Total ${p.code}`, C.tenant, y);
    figures(p.recon, p.now, p.next, p.change, p.pct, true);
  }
  footer();
  return doc.output("blob");
}
