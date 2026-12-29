// THE BUDGET REPORT PDF (`budgetReport.ts`) — the summary pages that lead the
// draft budget PDF: the book at a glance, then a page per property saying why
// it moved (an NOI bridge, the drivers, the tenants, the big projects and the
// tenants' estimates). Same look as the budget PDF behind it (`budgetPdf.ts`):
// landscape Letter, the navy band, the tinted section bars. Internal.

import "server-only";
import { PDFDocument, rgb, StandardFonts, type PDFPage, type PDFFont, type RGB } from "pdf-lib";
import type { PropertyReport, Pair, bookReport } from "./budgetReport";

const W = 792, H = 612, M = 36, CW = W - M * 2;
const NAVY = rgb(0.043, 0.29, 0.49);
const TINT = rgb(0.902, 0.933, 0.961);
const BAND = rgb(0.98, 0.984, 0.988);
const TEXT = rgb(0.063, 0.094, 0.157);
const MUTED = rgb(0.278, 0.329, 0.404);
const HAIR = rgb(0.894, 0.906, 0.925);
const GREEN = rgb(0.024, 0.463, 0.278);
const RED = rgb(0.706, 0.137, 0.094);
const AMBER = rgb(0.71, 0.278, 0.031);
const WHITE = rgb(1, 1, 1);

type Book = ReturnType<typeof bookReport>;

/** Helvetica (WinAnsi) cannot draw every character a note may carry. */
const SAFE: Record<string, string> = { "→": "->", "←": "<-", "≥": ">=", "≤": "<=", "≈": "~", "−": "-", "\u00a0": " " };
function safe(s: string): string {
  return [...String(s ?? "")].map((c) => {
    if (SAFE[c] != null) return SAFE[c];
    const code = c.charCodeAt(0);
    if (code >= 32 && code < 127) return c;
    if (code >= 160 && code < 256) return c;
    return "–—‘’“”•…€™".includes(c) ? c : "";
  }).join("");
}
const usd = (n: number) => { const v = Math.round(n || 0); if (!v) return "—"; const a = `$${Math.abs(v).toLocaleString("en-US")}`; return v < 0 ? `(${a})` : a; };
const signed = (n: number) => { const v = Math.round(n || 0); if (!v) return "—"; return `${v > 0 ? "+" : "-"}$${Math.abs(v).toLocaleString("en-US")}`; };
const pctOf = (p: Pair) => (Math.abs(p.basis) > 0.5 ? ((p.budget - p.basis) / Math.abs(p.basis)) * 100 : null);
const pctText = (v: number | null) => (v == null ? "—" : `${v >= 0 ? "+" : ""}${v.toFixed(1)}%`);
const occText = (o: PropertyReport["occupancy"]) => (o ? `${(o.jan * 100).toFixed(0)}% -> ${(o.dec * 100).toFixed(0)}%` : "—");

class Doc {
  pdf!: PDFDocument; font!: PDFFont; bold!: PDFFont; page!: PDFPage; y = 0;
  title = ""; footer = "";
  static async create(footer: string) {
    const d = new Doc();
    d.pdf = await PDFDocument.create();
    d.font = await d.pdf.embedFont(StandardFonts.Helvetica);
    d.bold = await d.pdf.embedFont(StandardFonts.HelveticaBold);
    d.footer = footer;
    return d;
  }
  text(s: string, x: number, y: number, o: { size?: number; bold?: boolean; color?: RGB; w?: number; align?: "left" | "right" | "center" } = {}) {
    const f = o.bold ? this.bold : this.font;
    let size = o.size ?? 9;
    let str = safe(s);
    if (o.w != null) {
      if (/^[(+\-]?\$[\d,]+\)?$/.test(str)) while (size > 6 && f.widthOfTextAtSize(str, size) > o.w) size -= 0.25;
      while (str.length > 1 && f.widthOfTextAtSize(str, size) > o.w) str = str.slice(0, -2) + "…";
    }
    const tw = f.widthOfTextAtSize(str, size);
    const x0 = o.align === "right" && o.w != null ? x + o.w - tw : o.align === "center" && o.w != null ? x + (o.w - tw) / 2 : x;
    this.page.drawText(str, { x: x0, y: H - y - size, size, font: f, color: o.color ?? TEXT });
  }
  /** Wrapped text; returns the height used. */
  wrap(s: string, x: number, y: number, w: number, o: { size?: number; color?: RGB; bold?: boolean; max?: number } = {}): number {
    const f = o.bold ? this.bold : this.font, size = o.size ?? 9, lh = size * 1.3;
    const words = safe(s).split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let cur = "";
    for (const w0 of words) {
      const t = cur ? `${cur} ${w0}` : w0;
      if (f.widthOfTextAtSize(t, size) > w && cur) { lines.push(cur); cur = w0; } else cur = t;
    }
    if (cur) lines.push(cur);
    const out = o.max ? lines.slice(0, o.max) : lines;
    if (o.max && lines.length > o.max) out[out.length - 1] = out[out.length - 1].replace(/.{0,2}$/, "…");
    out.forEach((ln, i) => this.page.drawText(ln, { x, y: H - y - size - i * lh, size, font: f, color: o.color ?? TEXT }));
    return out.length * lh;
  }
  rect(x: number, y: number, w: number, h: number, color: RGB, border?: RGB) {
    this.page.drawRectangle({ x, y: H - y - h, width: w, height: h, color, ...(border ? { borderColor: border, borderWidth: 0.75 } : {}) });
  }
  hline(x: number, y: number, w: number, color = HAIR, t = 0.6) {
    this.page.drawLine({ start: { x, y: H - y }, end: { x: x + w, y: H - y }, thickness: t, color });
  }
  newPage(title: string, sub: string) {
    this.page = this.pdf.addPage([W, H]);
    this.title = title;
    this.rect(0, 0, W, 54, NAVY);
    this.text(title, M, 14, { size: 17, bold: true, color: WHITE, w: CW - 150 });
    this.text(sub, M, 36, { size: 9, color: rgb(0.85, 0.9, 0.95), w: CW - 150 });
    this.text("DRAFT · FOR REVIEW", M + CW - 150, 22, { size: 9, bold: true, color: WHITE, w: 150, align: "right" });
    this.text(this.footer, M, H - 24, { size: 7.5, color: MUTED, w: CW });
    this.y = 70;
  }
  /** Room for `h` more points, else a continuation page. */
  room(h: number) {
    if (this.y + h <= H - 40) return;
    this.newPage(`${this.title.replace(/ \(cont\.\)$/, "")} (cont.)`, "");
  }
  sectionBar(label: string) {
    this.room(40);
    this.rect(M, this.y, CW, 18, TINT);
    this.text(label.toUpperCase(), M + 8, this.y + 5, { size: 8.5, bold: true, color: NAVY });
    this.y += 24;
  }
}

/** A row of tiles: label, figure, the comparison in words under it. */
function tiles(d: Doc, items: { label: string; value: string; sub: string; tone?: RGB }[]) {
  const gap = 10, w = (CW - gap * (items.length - 1)) / items.length, h = 58;
  items.forEach((t, i) => {
    const x = M + i * (w + gap);
    d.rect(x, d.y, w, h, WHITE, HAIR);
    d.text(t.label.toUpperCase(), x + 10, d.y + 9, { size: 7.5, bold: true, color: MUTED, w: w - 20 });
    d.text(t.value, x + 10, d.y + 21, { size: 17, bold: true, color: TEXT, w: w - 20 });
    d.text(t.sub, x + 10, d.y + 43, { size: 8, color: t.tone ?? MUTED, w: w - 20 });
  });
  d.y += h + 14;
}

const tone = (n: number) => (n > 0.5 ? GREEN : n < -0.5 ? RED : MUTED);
const pairSub = (p: Pair, basisYear: number, higherIsGood = true) => {
  const ch = p.budget - p.basis;
  const pc = pctOf(p);
  return { sub: `${signed(ch)}${pc != null ? ` (${pctText(pc)})` : ""} vs ${basisYear} reproj.`, tone: tone(higherIsGood ? ch : -ch) };
};

/** A table: columns { label, w, align }; rows of strings (optional colors). */
function table(d: Doc, cols: { label: string; w: number; align?: "left" | "right" }[], rows: { cells: string[]; colors?: (RGB | undefined)[]; bold?: boolean; band?: boolean }[]) {
  const drawHead = () => {
    let x = M;
    for (const c of cols) { d.text(c.label.toUpperCase(), x + 4, d.y, { size: 7.5, bold: true, color: MUTED, w: c.w - 8, align: c.align }); x += c.w; }
    d.y += 12; d.hline(M, d.y, CW); d.y += 4;
  };
  drawHead();
  for (const r of rows) {
    if (d.y + 16 > H - 40) { d.room(1000); drawHead(); }
    if (r.band) d.rect(M, d.y - 2, CW, 15, BAND);
    if (r.bold) d.hline(M, d.y - 3, CW, NAVY, 1.2);
    let x = M;
    cols.forEach((c, i) => {
      d.text(r.cells[i] ?? "", x + 4, d.y + 1, { size: 8.5, bold: r.bold, color: r.colors?.[i] ?? TEXT, w: c.w - 8, align: c.align });
      x += c.w;
    });
    d.y += 15;
    if (!r.bold) d.hline(M, d.y - 2, CW, HAIR, 0.4);
  }
  d.y += 8;
}

/** The NOI bridge: last year's NOI, the revenue and expense moves, the budget. */
function bridge(d: Doc, p: PropertyReport, x: number, y: number, w: number, h: number) {
  const revCh = p.revenue.budget - p.revenue.basis;
  const opCh = -(p.opex.budget - p.opex.basis);
  const steps = [
    { label: `${p.basisYear} NOI`, from: 0, to: p.noi.basis, kind: "total" as const },
    { label: "Revenue", from: p.noi.basis, to: p.noi.basis + revCh, kind: "step" as const },
    { label: "Op Ex", from: p.noi.basis + revCh, to: p.noi.basis + revCh + opCh, kind: "step" as const },
    { label: `${p.year} NOI`, from: 0, to: p.noi.budget, kind: "total" as const },
  ];
  const vals = steps.flatMap((s) => [s.from, s.to]);
  let lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  if (hi - lo < 1) hi = lo + 1;
  // A bridge reads better zoomed on the moves when NOI is far from zero.
  const minTot = Math.min(p.noi.basis, p.noi.budget), maxTot = Math.max(p.noi.basis, p.noi.budget, ...vals);
  if (minTot > 0 && maxTot - minTot < minTot * 0.6) { lo = Math.max(0, minTot - (maxTot - minTot) * 1.2); hi = maxTot + (maxTot - minTot) * 0.15; }
  const plotTop = y + 14, plotH = h - 34;
  const Y = (v: number) => plotTop + plotH - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * plotH;
  d.text("NOI BRIDGE", x, y, { size: 7.5, bold: true, color: MUTED });
  const bw = (w - 20) / steps.length;
  steps.forEach((s, i) => {
    const bx = x + 10 + i * bw + bw * 0.18, bW = bw * 0.64;
    const a = Y(Math.max(s.from, s.to)), b = Y(Math.min(s.from, s.to));
    const color = s.kind === "total" ? NAVY : s.to >= s.from ? GREEN : RED;
    d.rect(bx, a, bW, Math.max(1, b - a), color);
    const v = s.kind === "total" ? usd(s.to) : signed(s.to - s.from);
    d.text(v, bx - 10, a - 11, { size: 7.5, bold: true, color: s.kind === "total" ? TEXT : color, w: bW + 20, align: "center" });
    d.text(s.label, bx - 10, plotTop + plotH + 5, { size: 7.5, color: MUTED, w: bW + 20, align: "center" });
  });
  if (lo > 0) d.text("Axis does not start at $0", x + w - 120, y, { size: 6.5, color: MUTED, w: 120, align: "right" });
}

/** The book at a glance. */
function glance(d: Doc, b: Book) {
  d.newPage(`${b.name} · ${b.year} Budget Summary`, `Draft for review · compared with the ${b.basisYear} reprojection (actual to date + budget for the rest)`);
  const t = b.total;
  tiles(d, [
    { label: "Revenue", value: usd(t.revenue.budget), ...pairSub(t.revenue, b.basisYear) },
    { label: "Op Ex", value: usd(t.opex.budget), ...pairSub(t.opex, b.basisYear, false) },
    { label: "NOI", value: usd(t.noi.budget), ...pairSub(t.noi, b.basisYear) },
    { label: "Cash Flow After Debt", value: usd(t.cashFlow.budget), ...pairSub(t.cashFlow, b.basisYear) },
  ]);
  {
    const ch = t.noi.budget - t.noi.basis;
    const movers = [...b.properties].sort((a, c) => Math.abs(c.noi.budget - c.noi.basis) - Math.abs(a.noi.budget - a.noi.basis)).slice(0, 3)
      .map((p) => `${p.code} ${p.noi.budget >= p.noi.basis ? "+" : "-"}$${Math.abs(Math.round(p.noi.budget - p.noi.basis)).toLocaleString("en-US")}`);
    const looks = b.properties.reduce((a, p) => a + (p.estimates?.callouts.length ?? 0), 0);
    const resets = b.properties.reduce((a, p) => a + p.resets.length, 0);
    const deals = b.properties.reduce((a, p) => a + p.deals.reduce((x, y) => x + y.ti + y.lc + y.commission, 0), 0);
    const text = [
      `NOI ${ch >= 0 ? "up" : "down"} $${Math.abs(Math.round(ch)).toLocaleString("en-US")} across ${b.properties.length} properties; the biggest moves are ${movers.join(", ")}.`,
      deals >= 1000 ? `Leasing costs (TI and commissions) of $${Math.round(deals).toLocaleString("en-US")} land in ${b.year}.` : "",
      resets ? `${resets} office base year${resets === 1 ? " resets" : "s reset"}.` : "",
      looks ? `${looks} tenant estimate${looks === 1 ? "" : "s"} to look at before they go out (up 15% and $100+ a month, or a new charge).` : "No tenant estimate rises 15% and $100+ a month.",
    ].filter(Boolean).join(" ");
    d.y += d.wrap(text, M, d.y, CW, { size: 9.5, max: 4 }) + 10;
  }
  d.sectionBar("By property");
  const cols = [
    { label: "Property", w: 170 }, { label: `${b.basisYear} NOI`, w: 72, align: "right" as const }, { label: `${b.year} NOI`, w: 72, align: "right" as const },
    { label: "Change", w: 70, align: "right" as const }, { label: "%", w: 46, align: "right" as const },
    { label: "Cash Flow", w: 72, align: "right" as const }, { label: "Occ. Jan -> Dec", w: 74, align: "right" as const },
    { label: "Estimates / mo", w: 84, align: "right" as const }, { label: "To Look At", w: 60, align: "right" as const },
  ];
  const rows = b.properties.map((p, i) => {
    const ch = p.noi.budget - p.noi.basis;
    const e = p.estimates;
    const look = (e?.callouts.length ?? 0);
    return {
      cells: [`${p.code} · ${p.name}`, usd(p.noi.basis), usd(p.noi.budget), signed(ch), pctText(pctOf(p.noi)), usd(p.cashFlow.budget), occText(p.occupancy),
        e ? signed(e.next - e.now) : "—", look ? `${look} tenant${look === 1 ? "" : "s"}` : "—"],
      colors: [undefined, undefined, undefined, tone(ch), tone(ch), undefined, undefined, e ? tone(-(e.next - e.now)) : undefined, look ? AMBER : MUTED],
      band: i % 2 === 1,
    };
  });
  rows.push({ cells: ["Total", usd(t.noi.basis), usd(t.noi.budget), signed(t.noi.budget - t.noi.basis), pctText(pctOf(t.noi)), usd(t.cashFlow.budget), "", "", ""], colors: [], band: false, bold: true } as never);
  table(d, cols, rows);

  // The biggest moves across the book.
  const moves = b.properties.flatMap((p) => p.drivers.filter((x) => x.kind !== "debt").map((x) => ({ p, x })))
    .sort((a, c) => Math.abs(c.x.effect) - Math.abs(a.x.effect)).slice(0, 10);
  if (moves.length) {
    d.sectionBar("Biggest moves across the book");
    table(d, [
      { label: "Property", w: 150 }, { label: "Line", w: 170 }, { label: `${b.basisYear}`, w: 70, align: "right" }, { label: `${b.year}`, w: 70, align: "right" },
      { label: "Effect", w: 70, align: "right" }, { label: "Why", w: CW - 530 },
    ], moves.map(({ p, x }, i) => ({
      cells: [`${p.code} · ${p.name}`, x.label, usd(x.basis), usd(x.budget), signed(x.effect), x.why ?? ""],
      colors: [undefined, undefined, undefined, undefined, tone(x.effect), MUTED], band: i % 2 === 1,
    })));
  }
  const events = b.properties.flatMap((p) => p.rent.map((x) => ({ p, x }))).filter(({ x }) => x.kind !== "Renewal")
    .sort((a, c) => Math.abs(c.x.effect) - Math.abs(a.x.effect)).slice(0, 8);
  if (events.length) {
    d.sectionBar("Tenants leaving, backed out or leased up");
    table(d, [{ label: "Property", w: 150 }, { label: "Tenant", w: 200 }, { label: "Call", w: 90 }, { label: "When", w: 90 }, { label: "Rent Effect", w: 90, align: "right" }, { label: "Note", w: CW - 620 }],
      events.map(({ p, x }, i) => ({ cells: [`${p.code} · ${p.name}`, `${x.tenant} (${x.unitRef})`, x.kind, x.when, signed(x.effect), x.note ?? ""], colors: [undefined, undefined, undefined, MUTED, tone(x.effect), MUTED], band: i % 2 === 1 })));
  }
}

/** One property's page. */
function propertyPage(d: Doc, p: PropertyReport) {
  d.newPage(`${p.code} · ${p.name}`, `${p.year} budget against the ${p.basisYear} reprojection`);
  // THE SYNOPSIS — a few sentences, the headline first.
  d.y += d.wrap(p.synopsis[0] ?? p.headline, M, d.y, CW, { size: 11, bold: true, color: NAVY, max: 2 }) + 4;
  const rest = p.synopsis.slice(1).join(" ");
  if (rest) d.y += d.wrap(rest, M, d.y, CW, { size: 9, color: TEXT, max: 6 }) + 2;
  d.y += 8;
  // Left: the summary table. Right: the NOI bridge.
  const top = d.y, leftW = 440;
  const lines: [string, Pair, boolean][] = [
    ["Total Revenues", p.revenue, true], ["Total Operating Expenses", p.opex, false], ["Net Operating Income", p.noi, true],
    ["Capital", p.capital, false], ["Debt Service", p.debt, false], ["Cash Flow After Debt Service", p.cashFlow, true],
  ];
  let y = top;
  // Label | reproj | budget | change | % — right edges at 250, 330, 405, 440.
  const c = [M, M + 174, M + 254, M + 329, M + 384];
  const cw = [170, 76, 76, 72, 54];
  [["", 0], [`${p.basisYear} Reproj.`, 0], [`${p.year} Budget`, 0], ["Change", 0], ["%", 0]].forEach(([l], i) => {
    if (i) d.text(String(l).toUpperCase(), c[i], y, { size: 7.5, bold: true, color: MUTED, w: cw[i], align: "right" });
  });
  y += 12; d.hline(M, y, leftW); y += 5;
  for (const [label, pr, good] of lines) {
    const bold = /Net Operating|Cash Flow/.test(label);
    if (bold) d.hline(M, y - 3, leftW, NAVY, 1);
    const ch = pr.budget - pr.basis;
    d.text(label, M + 2, y + 1, { size: 9, bold });
    d.text(usd(pr.basis), c[1], y + 1, { size: 9, bold, w: cw[1], align: "right" });
    d.text(usd(pr.budget), c[2], y + 1, { size: 9, bold, w: cw[2], align: "right" });
    d.text(signed(ch), c[3], y + 1, { size: 9, bold, w: cw[3], align: "right", color: tone(good ? ch : -ch) });
    d.text(pctText(pctOf(pr)), c[4], y + 1, { size: 9, w: cw[4], align: "right", color: tone(good ? ch : -ch) });
    y += 17;
  }
  y += 4;
  d.text(`Occupancy (SF paying rent): ${occText(p.occupancy)} over ${p.year}`, M + 2, y, { size: 8.5, color: MUTED });
  y += 14;
  bridge(d, p, M + leftW + 20, top - 4, CW - leftW - 20, 160);
  d.y = Math.max(y, top + 166) + 6;

  const drivers = p.drivers.slice(0, 10);
  if (drivers.length) {
    d.sectionBar("What moved it");
    table(d, [{ label: "Line", w: 190 }, { label: `${p.basisYear}`, w: 75, align: "right" }, { label: `${p.year}`, w: 75, align: "right" }, { label: "Effect", w: 75, align: "right" }, { label: "Why", w: CW - 415 }],
      drivers.map((x, i) => ({ cells: [x.label, usd(x.basis), usd(x.budget), signed(x.effect), x.why ?? ""], colors: [undefined, undefined, undefined, tone(x.effect), MUTED], band: i % 2 === 1 })));
  }
  const rent = p.rent.slice(0, 8);
  if (rent.length) {
    d.sectionBar("Tenants that move the rent");
    table(d, [{ label: "Tenant", w: 230 }, { label: "Call", w: 90 }, { label: "When", w: 110 }, { label: "Rent Effect", w: 85, align: "right" }, { label: "Note", w: CW - 515 }],
      rent.map((x, i) => ({ cells: [`${x.tenant} (${x.unitRef})`, x.kind, x.when, signed(x.effect), x.note ?? ""], colors: [undefined, undefined, MUTED, tone(x.effect), MUTED], band: i % 2 === 1 })));
  }
  if (p.taxes.length || p.resets.length || p.retBelowBase.length) {
    d.sectionBar("Taxes & base years");
    if (p.taxes.length) {
      const rows = p.taxes.map((x, i) => ({ cells: [x.line, usd(x.basis), usd(x.budget), signed(x.budget - x.basis), x.why], colors: [undefined, undefined, undefined, tone(x.basis - x.budget), MUTED], band: i % 2 === 1 }));
      if (p.retRecovery) rows.push({ cells: ["Tenants' RET recoveries", usd(p.retRecovery.basis), usd(p.retRecovery.budget), signed(p.retRecovery.budget - p.retRecovery.basis),
        p.retBelowBase.length ? `${p.retBelowBase.length} base-year tenant${p.retBelowBase.length === 1 ? "" : "s"} at $0 RET — taxes now under their base` : "follows the taxes through each tenant's share"],
        colors: [undefined, undefined, undefined, tone(p.retRecovery.budget - p.retRecovery.basis), MUTED], band: rows.length % 2 === 1 });
      table(d, [{ label: "Line", w: 190 }, { label: `${p.basisYear} Bills`, w: 80, align: "right" }, { label: `${p.year}`, w: 80, align: "right" }, { label: "Change", w: 75, align: "right" }, { label: "Why", w: CW - 425 }], rows);
    }
    if (p.resets.length) {
      table(d, [{ label: "Base-Year Reset", w: 230 }, { label: "Reset", w: 120 }, { label: "Last Recon CAM+RET", w: 110, align: "right" }, { label: `${p.year} CAM+RET`, w: 95, align: "right" }, { label: "Change", w: CW - 555, align: "right" }],
        p.resets.map((x, i) => ({ cells: [`${x.tenant} (${x.unitRef})`, `${x.date}: ${x.from ?? "?"} -> ${x.to ?? "?"}`, usd(x.before), usd(x.after), signed(x.after - x.before)],
          colors: [undefined, MUTED, undefined, undefined, tone(x.after - x.before)], band: i % 2 === 1 })));
    }
  }
  if (p.projects.length) {
    d.sectionBar("Big projects");
    table(d, [{ label: "Project", w: 330 }, { label: "Line", w: 250 }, { label: "Amount", w: CW - 580, align: "right" }],
      p.projects.map((x, i) => ({ cells: [x.name, x.line, usd(x.amount)], colors: [undefined, MUTED, undefined], band: i % 2 === 1 })));
  }
  if (p.deals.length) {
    d.sectionBar(`Leasing costs in ${p.year} — and what they buy`);
    table(d, [{ label: "Tenant", w: 190 }, { label: "Call", w: 70 }, { label: `${p.year} Cost`, w: 75, align: "right" }, { label: "Term", w: 50, align: "right" },
      { label: "Rent / Yr", w: 75, align: "right" }, { label: "Payback", w: 70, align: "right" }, { label: "Detail", w: CW - 530 }],
      p.deals.map((x, i) => ({
        cells: [`${x.tenant} (${x.unitRef})`, x.kind, usd(x.ti + x.lc + x.commission), x.termYears ? `${+x.termYears.toFixed(1)} yr` : "—", usd(x.annualRent),
          x.paybackMonths != null ? `${x.paybackMonths} mo` : "—",
          [x.ti ? `TI ${usd(x.ti)}` : "", x.lc ? `Outside LC ${usd(x.lc)}` : "", x.commission ? `Internal ${usd(x.commission)}` : ""].filter(Boolean).join(" · ")],
        colors: [undefined, MUTED, undefined, MUTED, undefined, x.paybackMonths != null && x.termYears && x.paybackMonths > x.termYears * 12 * 0.5 ? AMBER : undefined, MUTED], band: i % 2 === 1,
      })));
  }
  const e = p.estimates;
  if (e) {
    d.sectionBar("Tenant estimates (CAM / INS / RET a month)");
    d.room(30);
    d.text(`${e.tenants} tenants · billed today ${usd(e.now)}/mo -> ${p.year} ${usd(e.next)}/mo (${signed(e.next - e.now)}) · ${e.up} up · ${e.down} down · ${e.flat} flat`, M + 2, d.y, { size: 9, bold: true });
    d.y += 16;
    if (e.callouts.length) {
      table(d, [{ label: "Tenant", w: 200 }, { label: "Today", w: 65, align: "right" }, { label: `${p.year}`, w: 65, align: "right" }, { label: "Change", w: 70, align: "right" }, { label: "Flag", w: 80 }, { label: "Why", w: CW - 480 }],
        e.callouts.slice(0, 12).map((x, i) => ({
          cells: [`${x.tenant} (${x.unitRef})`, x.now == null ? "—" : usd(x.now), usd(x.next), `${signed(x.change)}${x.pct != null ? ` (${x.pct.toFixed(0)}%)` : ""}`, x.flag, x.why],
          colors: [undefined, undefined, undefined, AMBER, AMBER, MUTED], band: i % 2 === 1,
        })));
    } else {
      d.text("No tenant's estimate rises 15% and $100+ a month.", M + 2, d.y, { size: 8.5, color: GREEN });
      d.y += 16;
    }
  }
}

/** The summary pages, as a PDF. */
export async function budgetReportPdf(b: Book, opts: { built: string }): Promise<Uint8Array> {
  const d = await Doc.create(`${b.name} ${b.year} draft budget · internal review · built ${opts.built} · figures from the budget draft; the full budget follows`);
  d.pdf.setTitle(`${b.year} Budget Summary — ${b.name}`);
  d.pdf.setProducer("KCP Portal");
  if (b.properties.length > 1) glance(d, b);
  for (const p of b.properties) propertyPage(d, p);
  return d.pdf.save();
}
