// A TENANT'S CAM ESTIMATE, BACKED UP — ONE PDF (owner, 12/2026: "pull a pdf
// quickly showing the 3 year history and then the comments for the 2027
// budget if they ask … formatted and professional for them to reference to
// help back up our numbers"). The reconciled actual, today's estimate and the
// budget year's, by CAM / insurance / taxes, as a table and a bar chart; and
// why it moved, in the same words as the Why column (with the budget's notes).
// The PDF itself has NO expense-by-expense breakdown (owner: "thats effectively
// giving away our budget which is more than we need") and `EstimateSupport`
// never carries one. When a tenant asks what a figure is made of, the breakdown
// is a SECOND PAGE someone chooses to add (owner, 12/28/26: "see the $ breakdown
// by cam expense to show tenants"; `split`) — the tenant's own dollars only,
// never the building's cost or the share. Built from the SAME rows
// the CAM Estimates card shows (`plainWhy`), so the document cannot disagree
// with the screen. The letterhead, tinted bars and footer are the NNN quote's and the
// tenant statements'.

import { breakdownRows } from "./estimateBreakdown";
import { snowEstimateShare } from "./snowAverage";
import { plainWhy, whyPlain, type budgetNoteIndex } from "./estimateWhy";
import type { EstimateRow } from "./estimatesByTenant";
import type { EstimatePart } from "./estimateOverrides";
import { SPLIT_NAME, splitDetail, type EstimateSplit } from "./estimateSplit";

export type SupportHistory = { label: string; recon: number | null; now: number | null; next: number; bold?: boolean };

export type EstimateSupport = {
  propertyName: string;
  propertyCode: string;
  tenant: string;
  unitRef: string;
  sqft: number;
  year: number;
  reconYear: number | null;
  history: SupportHistory[];
  why: string[];
  /** Snow Removal is in this estimate at the trailing 3-year average — the
   *  standing explanation, with the years behind it. */
  snow?: string;
};

type SnowInfo = { years: { year: number; from?: string; total: number }[]; average: number };

const PART_NAME: Record<EstimatePart, string> = { cam: "Common Area Maintenance", ins: "Insurance", ret: "Real Estate Taxes" };

/** Everything the PDF prints, from the card's own rows. Pure. */
export function estimateSupportOf(e: EstimateRow, o: {
  year: number; reconYear: number | null; propertyName: string; propertyCode: string;
  notes?: ReturnType<typeof budgetNoteIndex>;
  /** The property's snow line's 3-year average, off the draft. */
  snowAverage?: SnowInfo | null;
}): EstimateSupport {
  const ry = o.reconYear;
  const hist = (["cam", "ins", "ret"] as const).map((p): SupportHistory => {
    const w = e.why.find((x) => x.part === p);
    return { label: PART_NAME[p], recon: e.recon ? e.recon[p] : w?.recon ?? null, now: e.now ? e.now[p] : null, next: e.next[p] };
  }).filter((h) => Math.abs(h.next) >= 0.5 || Math.abs(h.now ?? 0) >= 0.5 || Math.abs(h.recon ?? 0) >= 0.5);
  const history: SupportHistory[] = [...hist, {
    label: "Total a month", recon: e.recon ? e.recon.total : null, now: e.now ? e.now.total : null, next: e.next.total, bold: true,
  }];

  const rows = breakdownRows(e.method, e.why);
  return {
    propertyName: o.propertyName, propertyCode: o.propertyCode,
    tenant: e.tenant || "Tenant", unitRef: e.unitRef, sqft: e.sqft, year: o.year, reconYear: ry,
    history,
    why: e.overridden && e.overrideNote ? [tenantWhy(e.overrideNote)] : explainedOnly(plainWhy(e, ry, o.notes, { tenant: true }).map(whyPlain).map(tenantWhy)),
    snow: snowText(e, o.year, rows, o.snowAverage),
  };
}

/** A tenant is told only the changes that carry a REASON (snow, a capital
 *  project, a budget note). A bare line name ("Parking Lot Cleaning.") says
 *  nothing, and can be no more than a coding move between two lines (owner,
 *  12/2026: 2300's 2025 cleaning was coded to Parking Lot Maintenance, so
 *  2027's cleaning read as a jump against a low 2025) — the staff screen keeps
 *  every line with its dollars. */
export function explainedOnly(why: string[]): string[] {
  return why.filter((w) => / — |: /.test(w) || w.length > 80);
}

/** The Why, as a TENANT reads it (owner, 12/2026: "we want to downplay any
 *  increases"): what goes into the estimate, without a dollar increase on
 *  every line or a figure off our budget. The staff screens keep the dollars.
 *  "Snow Removal (+$179/mo) — left out of '26 estimate" → "Snow Removal — not
 *  in the '26 estimate"; "— $25,000 Big Projects in Jul: new parking lot
 *  expansion" → "— new parking lot expansion"; a bare "includes $25,000 Big
 *  Projects in Jul" goes. Idempotent, so it also cleans a kept support. */
export function tenantWhy(s: string): string {
  let t = s
    .replace(/^RET\b/, "Real Estate Taxes")
    .replace(/^INS\b/, "Insurance")
    .replace(/\s*\([+−-]?\$[\d,]+\/mo[^)]*\)/g, "")
    .replace(/(?:;\s*|\s*—\s*)includes \$.*?(?=\.?$)/, "")
    .replace(/\$[\d,]+ [^:;—$]+?: /g, "")
    .replace(/(— |; )\$[\d,]+ for /g, "$1")
    .replace(/\bMaint\./g, "Maintenance");
  // Snow was never forgotten — it is now in the monthly estimate (owner: "it
  // makes it seem like we forgot it").
  const snow = /(left out of|not in the) ('\d{2} |this year's )?estimate(?:; now included at ((?:half |\d+% of )?(?:the 3-year average|its budget)))?/;
  // Eased in (half the average): framed as relief at reconciliation (owner,
  // 12/2026: "to prevent large sums due at the annual reconciliation").
  // The staff line now reads "new in '27, half the 3-yr avg" (tightened,
  // owner 12/2026); kept estimates may still carry the older wording above.
  const snowNew = /new in '\d{2}(?:, ((?:half |\d+% of )?(?:the )?(?:3-yr avg|its budget)))?/;
  if (snowNew.test(t)) return t.replace(/^Snow(?= —)/, "Snow Removal").replace(snowNew, (_m, how) =>
    how && /half|%/.test(how)
      ? "a portion now included in the monthly estimate"
      : `now included in the monthly estimate${how ? " at the 3-year average" : ""}`);
  if (snow.test(t)) return t.replace(snow, (_m, _a, _b, avg) =>
    avg && avg !== "the 3-year average"
      ? "a portion now included in the monthly estimate"
      : `now included in the monthly estimate${avg ? ` at ${avg}` : ""}`);
  // A budget note is an allowance, not a promise (owner: "say budgeted or
  // planned … so that we arent like promising these things to tenants"):
  // the last "— <note>" on an expense line reads "budgeted for <note>".
  const head = t.split(" — ")[0];
  const at = t.lastIndexOf(" — ");
  if (at > 0 && !/\$/.test(head) && head.length <= 60) {
    const note = t.slice(at + 3);
    if (!/^(now included|a portion now|new capital amortization|billed|was in|budgeted for|reassessed for|the city reassessed|\w+ county reassessed)/i.test(note)) {
      const lower = /^[A-Z][a-z]/.test(note) ? note[0].toLowerCase() + note.slice(1) : note;
      t = `${t.slice(0, at)} — budgeted for ${lower}`;
    }
  }
  return t;
}

/** The standing word on snow (owner, 12/2026: "snow is now being added into
 *  2027 estimates and will be estimated on 3 year averages … help spread the
 *  message so we dont need to redo it every time a tenant asks"). Only for a
 *  tenant whose estimate carries snow. */
function snowText(e: EstimateRow, year: number, rows: ReturnType<typeof breakdownRows>, avg?: SnowInfo | null): string | undefined {
  const snow = rows.find((r) => /snow/i.test(r.label) && !r.struck && Math.abs(r.annual) >= 0.5)
    // A tenant estimated on the whole pool (Parkwood's mixed centre) has no
    // snow row, yet its estimate carries the eased share all the same.
    ?? (snowEstimateShare(year) < 0.99 && avg ? rows.find((r) => r.key === "cam:all" && r.annual > 0) : undefined);
  if (!snow) return undefined;
  const m = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
  // The years behind the average, compact: "(2024 $47,514 · 2025 $47,294 ·
  // 2026 $92,650 projected)".
  const yrs = avg?.years?.length
    ? ` (${avg.years.map((y) => `${y.year} ${m(y.total)}${y.from === "reprojection" ? " projected" : ""}`).join(" · ")})`
    : "";
  // Never "was not included" (owner: it reads as if we forgot it).
  // Eased in (`snowEstimateShare`, owner 12/2026: "to prevent large sums due
  // at the annual reconciliation"): a PORTION, never "half", said matter of
  // fact (owner: "more matter a fact … but cant hurt for you to know").
  if (snowEstimateShare(year) < 0.99) {
    return `Snow removal has always been part of CAM and settled at reconciliation. Starting in ${year}, a portion of the expected cost is included in your monthly estimate, based on the property's three-year average${yrs}, to reduce the balance due at year-end.`;
  }
  return `Starting in ${year}, snow removal is included in your monthly CAM estimate, based on the property's three-year average${yrs}, so one heavy or light winter does not swing your estimate.`;
}

const PAGE_W = 612, PAGE_H = 792;
const L = 48, R = 564, W = R - L, BOTTOM = 744;
const NAVY: [number, number, number] = [11, 74, 125];
const TINT: [number, number, number] = [230, 238, 245];
const MUTED: [number, number, number] = [110, 110, 110];
const INK: [number, number, number] = [20, 20, 20];
const LINE: [number, number, number] = [205, 210, 216];
const ZEBRA: [number, number, number] = [248, 250, 252];

const usd = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`;

/** The boxed "About these estimates" note. */
const ESTIMATES_NOTE = (year: number) =>
  `These replace your current estimates starting with your January ${year} statement. They estimate your share of `
  + `the property's ${year} expenses under your lease and are not final charges. After year-end they are reconciled to `
  + `actual costs as usual — any overpayment is credited and any shortfall billed — so you only ever pay your share of `
  + `actual costs. Items noted above are budget allowances, not commitments.`;

/** Draw one tenant's support, starting on the current page. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function drawEstimateSupport(doc: any, d: EstimateSupport, dateLabel: string, split?: EstimateSplit | null) {
  const fill = (c: number[]) => doc.setFillColor(c[0], c[1], c[2]);
  const ink = (c: number[]) => doc.setTextColor(c[0], c[1], c[2]);
  const stroke = (c: number[]) => doc.setDrawColor(c[0], c[1], c[2]);
  const font = (style: "bold" | "normal" | "italic", size: number) => { doc.setFont("helvetica", style); doc.setFontSize(size); };

  const footer = () => {
    stroke(LINE); doc.setLineWidth(0.6); doc.line(L, 752, R, 752);
    ink(MUTED); font("normal", 8);
    doc.text("Korman Commercial Properties  ·  8 Neshaminy Interplex, Suite 400  ·  Trevose, PA 19053  ·  215.638.1050", L, 766);
    // A long tenant name ran into the address: the suite alone, then.
    const who = `${d.tenant}  ·  ${d.unitRef}`;
    doc.text(doc.getTextWidth(who) <= 118 ? who : `Suite ${d.unitRef}`, R, 766, { align: "right" });
  };
  const letterhead = (small = false) => {
    // A slim band (owner: "keep these as 1 page pdfs … we can tighten the header").
    fill(NAVY); doc.rect(0, 0, PAGE_W, small ? 50 : 60, "F");
    ink([255, 255, 255]); font("bold", small ? 18 : 21); doc.text("KORMAN", L, small ? 32 : 38);
    stroke([255, 255, 255]); doc.setLineWidth(0.7);
    const bx = small ? 145 : 158;
    doc.line(bx, small ? 18 : 21, bx, small ? 36 : 42);
    font("normal", small ? 6.5 : 7); doc.text("COMMERCIAL", bx + 9, small ? 26 : 30); doc.text("PROPERTIES", bx + 9, small ? 34 : 39);
    font("bold", small ? 12 : 14); doc.text(`${d.year} CAM Estimate`, R, small ? 28 : 31, { align: "right" });
    font("normal", 9); doc.text(small ? "continued" : dateLabel, R, small ? 40 : 45, { align: "right" });
  };
  let y = 0;
  const room = (h: number) => {
    if (y + h <= BOTTOM) return;
    footer(); doc.addPage(); letterhead(true); y = 80;
    ink(INK); font("normal", 10);
  };

  letterhead();
  y = 88;
  ink(INK); font("bold", 16); doc.text(d.tenant, L, y);
  y += 15; ink(MUTED); font("normal", 10);
  doc.text(`${d.propertyName}  ·  Suite ${d.unitRef}${d.sqft ? `  ·  ${Math.round(d.sqft).toLocaleString("en-US")} SF` : ""}`, L, y);
  y += 18;

  // Three tiles: the reconciled actual, today's estimate, the budget year's.
  const total = d.history[d.history.length - 1];
  const tiles: [string, string, string][] = [
    [`${d.reconYear ?? "Last"} actual`, total.recon != null ? `${usd(total.recon)}/mo` : "–", d.reconYear ? `${d.reconYear} reconciliation` : "No reconciliation on file"],
    [`${d.year - 1} estimate`, total.now != null ? `${usd(total.now)}/mo` : "–", "Billed today"],
    [`${d.year} estimate`, `${usd(total.next)}/mo`, "Starts with your January statement"],
  ];
  const tw = (W - 2 * 12) / 3;
  tiles.forEach(([label, value, sub], i) => {
    const x = L + i * (tw + 12);
    stroke(LINE); doc.setLineWidth(0.8); doc.roundedRect(x, y, tw, 50, 6, 6, "S");
    ink(MUTED); font("bold", 8); doc.text(label.toUpperCase(), x + 12, y + 14);
    ink(INK); font("bold", 16); doc.text(value, x + 12, y + 31);
    ink(MUTED); font("normal", 8.5); doc.text(sub, x + 12, y + 43);
  });
  y += 62;

  const bar = (title: string) => {
    room(60);
    fill(TINT); doc.rect(L, y, W, 20, "F");
    ink(NAVY); font("bold", 9.5); doc.text(title, L + 8, y + 13.5); y += 20;
  };

  // Three years, a month.
  bar("Three-year history · a month");
  const hc = [L + 8, R - 220, R - 110, R - 8];
  const hHead = () => {
    ink(MUTED); font("bold", 8);
    ["", `${d.reconYear ?? "Last"} actual`, `${d.year - 1} estimate`, `${d.year} estimate`].forEach((t, i) =>
      doc.text(t.toUpperCase(), hc[i], y + 14, i === 0 ? undefined : { align: "right" }));
    y += 20; stroke(LINE); doc.setLineWidth(0.6); doc.line(L, y, R, y);
  };
  hHead();
  d.history.forEach((h, i) => {
    room(18);
    if (h.bold) { stroke(INK); doc.setLineWidth(1.2); doc.line(L, y, R, y); }
    else if (i % 2 === 1) { fill(ZEBRA); doc.rect(L, y, W, 18, "F"); }
    ink(INK); font(h.bold ? "bold" : "normal", 10);
    doc.text(h.label, hc[0], y + 13);
    doc.text(h.recon != null ? usd(h.recon) : "–", hc[1], y + 13, { align: "right" });
    doc.text(h.now != null ? usd(h.now) : "–", hc[2], y + 13, { align: "right" });
    doc.text(usd(h.next), hc[3], y + 13, { align: "right" });
    y += 18;
  });
  y += 12;

  // ONE PAGE, always (owner): measure what is left to draw, and give the
  // chart only the room that leaves — shorter bars, else no chart at all.
  const why = explainedOnly(d.why.map(tenantWhy)); // a kept support too
  font("normal", 10);
  const whyH = why.length ? 20 + 8 + why.reduce((a, w) => a + doc.splitTextToSize(w, W - 22).length * 13 + 4, 0) + 6 : 0;
  font("normal", 9.5);
  const snowH = d.snow ? 20 + doc.splitTextToSize(d.snow, W - 16).length * 12 + 12 : 0;
  font("normal", 9);
  const estH = 4 + 22 + doc.splitTextToSize(ESTIMATES_NOTE(d.year), W - 20).length * 11 + 6; // room(eh + 4)
  const chartRoom = BOTTOM - y - whyH - snowH - estH - (20 + 36 + 26) - 6; // 6: a little give
  const H = Math.min(62, chartRoom);

  // The same three years, drawn — a bar per year in each category.
  const cats = d.history.filter((h) => !h.bold);
  if (cats.length && H >= 28) {
    bar("At a glance · a month");
    const top = y + 36, base = top + H;
    const series: { label: string; color: number[]; of: (h: SupportHistory) => number | null }[] = [
      { label: `${d.reconYear ?? "Last"} actual`, color: [190, 196, 204], of: (h) => h.recon },
      { label: `${d.year - 1} estimate`, color: [132, 166, 196], of: (h) => h.now },
      { label: `${d.year} estimate`, color: NAVY, of: (h) => h.next },
    ];
    // Legend.
    let lx = L + 8;
    font("normal", 8.5);
    for (const sr of series) {
      fill(sr.color); doc.rect(lx, y + 9, 9, 9, "F");
      ink(INK); doc.text(sr.label, lx + 13, y + 16.5);
      lx += 13 + doc.getTextWidth(sr.label) + 18;
    }
    const max = Math.max(1, ...cats.flatMap((h) => series.map((sr) => sr.of(h) ?? 0)));
    const gw = W / cats.length, bw = Math.min(46, (gw - 40) / 3), gap = 6;
    stroke(LINE); doc.setLineWidth(0.6); doc.line(L, base, R, base);
    cats.forEach((h, gi) => {
      const x0 = L + gi * gw + (gw - (3 * bw + 2 * gap)) / 2;
      series.forEach((sr, si) => {
        const v = sr.of(h);
        if (v == null || v < 0.5) return;
        const bh = (v / max) * H, x = x0 + si * (bw + gap);
        fill(sr.color); doc.rect(x, base - bh, bw, bh, "F");
        ink(MUTED); font("normal", 8);
        doc.text(usd(v), x + bw / 2, base - bh - 4, { align: "center" });
      });
      ink(INK); font("bold", 9);
      doc.text(h.label === "Common Area Maintenance" ? "CAM" : h.label === "Real Estate Taxes" ? "Real Estate Taxes" : h.label, L + gi * gw + gw / 2, base + 14, { align: "center" });
    });
    y = base + 26;
  }

  // Why it moved.
  if (why.length) {
    bar(`Main changes in ${d.year}`);
    y += 8;
    ink(INK); font("normal", 10);
    for (const w of why) {
      const wrapped = doc.splitTextToSize(w, W - 22);
      room(wrapped.length * 13 + 4);
      fill(NAVY); doc.circle(L + 10, y + 3.5, 1.8, "F");
      doc.text(wrapped, L + 20, y + 7);
      y += wrapped.length * 13 + 4;
    }
    y += 6;
  }

  // Snow — the standing explanation.
  if (d.snow) {
    bar("About Snow Removal");
    font("normal", 9.5);
    const sl = doc.splitTextToSize(d.snow, W - 16);
    room(sl.length * 12 + 12);
    ink(INK); font("normal", 9.5);
    doc.text(sl, L + 8, y + 14);
    y += sl.length * 12 + 12;
  }

  // These are estimates — the reconciliation decides what is owed (owner:
  // "they owe what they owe either way"). Said plainly, in its own box.
  const est = ESTIMATES_NOTE(d.year);
  font("normal", 9);
  const el = doc.splitTextToSize(est, W - 20);
  const eh = 22 + el.length * 11 + 6;
  room(eh + 4);
  y += 2;
  stroke(LINE); doc.setLineWidth(0.8); doc.roundedRect(L, y, W, eh, 5, 5, "S");
  ink(NAVY); font("bold", 9.5); doc.text("About these estimates", L + 10, y + 16);
  ink(INK); font("normal", 9); doc.text(el, L + 10, y + 29);
  y += eh;
  footer();
  if (!split?.parts.length) return;

  // PAGE 2 — the estimate, expense by expense, in the tenant's own dollars.
  const usd2 = (n: number) => `${n < 0 ? "-" : ""}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  doc.addPage(); letterhead(true); y = 78;
  ink(INK); font("bold", 13); doc.text(`What makes up your ${d.year} estimate`, L, y);
  y += 14; ink(MUTED); font("normal", 9.5); doc.text(`${d.tenant}  ·  Suite ${d.unitRef}  ·  a month`, L, y);
  y += 14;
  for (const p of split.parts) {
    const billed = Math.abs(p.monthly) >= 0.5;
    room(20 + 17 * Math.min(3, p.lines.length));
    fill(TINT); doc.rect(L, y, W, 20, "F");
    ink(NAVY); font("bold", 9.5); doc.text(SPLIT_NAME[p.part], L + 8, y + 13.5);
    doc.text(billed ? usd2(p.monthly) : split.quarterly ? "Billed quarterly" : "Settled at reconciliation", R - 8, y + 13.5, { align: "right" });
    y += 20;
    if (billed && p.basis) { ink(MUTED); font("italic", 8.5); doc.text(p.basis, L + 8, y + 12); y += 16; }
    splitDetail(p).forEach((l, i) => {
      room(17);
      if (i % 2 === 1) { fill(ZEBRA); doc.rect(L, y, W, 17, "F"); }
      ink(l.kind && l.kind !== "admin" ? MUTED : INK); font("normal", 9.5);
      doc.text(l.label, L + 18, y + 12); doc.text(usd2(l.monthly), R - 8, y + 12, { align: "right" });
      y += 17;
    });
    y += 6;
  }
  room(60);
  stroke(INK); doc.setLineWidth(1.2); doc.line(L, y, R, y);
  ink(INK); font("bold", 10.5); doc.text("Total a month", L + 8, y + 15); doc.text(usd2(split.total), R - 8, y + 15, { align: "right" });
  y += 32;
  ink(MUTED); font("normal", 8.5);
  const foot = [...(split.notes ?? []), `Each amount is your share of that expense, estimated for ${d.year} and reconciled to actual cost after year-end.`];
  for (const f of foot) { const t = doc.splitTextToSize(f, W); room(t.length * 11); doc.text(t, L, y); y += t.length * 11 + 2; }
  footer();
}

/** One PDF for one tenant, or every tenant a page each. A tenant given with
 *  its `split` gets the expense breakdown as a second page. */
export async function estimateSupportPdf(list: (EstimateSupport & { split?: EstimateSplit | null })[], dateLabel: string): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  list.forEach((d, i) => { if (i) doc.addPage(); drawEstimateSupport(doc, d, dateLabel, d.split); });
  void PAGE_H;
  return doc.output("blob");
}
