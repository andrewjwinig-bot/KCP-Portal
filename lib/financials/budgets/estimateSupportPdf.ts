// A TENANT'S CAM ESTIMATE, BACKED UP — ONE PDF (owner, 12/2026: "pull a pdf
// quickly showing the 3 year history and then the comments for the 2027
// budget if they ask … formatted and professional for them to reference to
// help back up our numbers"). The reconciled actual, today's estimate and the
// budget year's, by CAM / insurance / taxes; why it moved, in the same words
// as the Why column; and the expense-by-expense breakdown with each budget
// line's note. Built from the SAME rows the CAM Estimates card shows
// (`breakdownRows`, `plainWhy`), so the document cannot disagree with the
// screen. The letterhead, tinted bars and footer are the NNN quote's and the
// tenant statements'.

import { breakdownRows } from "./estimateBreakdown";
import { plainWhy, whyPlain, type budgetNoteIndex } from "./estimateWhy";
import type { EstimateRow } from "./estimatesByTenant";
import type { EstimatePart } from "./estimateOverrides";

export type SupportHistory = { label: string; recon: number | null; now: number | null; next: number; bold?: boolean };
export type SupportLine = { label: string; pct: number | null; prior: number | null; next: number; note?: string };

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
  lines: SupportLine[];
  notCharged: string[];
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
  const months = (p: EstimatePart) => e.why.find((x) => x.part === p)?.months || 12;
  const acct = (label: string) => (e.method?.kind === "retail" ? e.method.basis?.cam?.lines?.find((l) => l.label === label)?.glAccount : undefined);
  const lines: SupportLine[] = rows
    .filter((r) => !r.struck && (Math.abs(r.annual / months(r.part)) >= 1 || Math.abs((r.prior ?? 0) / 12) >= 1))
    .map((r) => {
      const label = r.label.replace(/ \*$/, "");
      const note = o.notes?.find(r.part === "ins" ? "Insurance" : r.part === "ret" ? "Real Estate Taxes" : label, r.part === "cam" ? acct(label) : undefined) ?? r.note;
      const pct = r.priorPool && r.pool != null && r.priorPool > 0 ? ((r.pool - r.priorPool) / r.priorPool) * 100 : null;
      return {
        // The internal reconciling rows read plainly to a tenant.
        label: /recovery-ratio check/.test(label) ? "Adjustment to the property's recoverable total"
          : /cap, occupancy & rounding/.test(label) ? `Lease cap, occupancy & rounding (${ry ?? "last"} reconciliation)` : label,
        pct, prior: r.prior == null ? null : r.prior / 12, next: r.annual / months(r.part),
        note: note ?? undefined,
      };
    })
    .sort((a, b) => Math.abs(b.next - (b.prior ?? 0)) - Math.abs(a.next - (a.prior ?? 0)));

  return {
    propertyName: o.propertyName, propertyCode: o.propertyCode,
    tenant: e.tenant || "Tenant", unitRef: e.unitRef, sqft: e.sqft, year: o.year, reconYear: ry,
    history,
    why: e.overridden && e.overrideNote ? [e.overrideNote] : plainWhy(e, ry, o.notes).map(whyPlain),
    lines,
    notCharged: rows.filter((r) => r.struck).map((r) => r.label.replace(/ \*$/, "")),
    snow: snowText(e, o.year, rows, o.snowAverage),
  };
}

/** The standing word on snow (owner, 12/2026: "snow is now being added into
 *  2027 estimates and will be estimated on 3 year averages … help spread the
 *  message so we dont need to redo it every time a tenant asks"). Only for a
 *  tenant whose estimate carries snow. */
function snowText(e: EstimateRow, year: number, rows: ReturnType<typeof breakdownRows>, avg?: SnowInfo | null): string | undefined {
  const snow = rows.find((r) => /snow/i.test(r.label) && !r.struck && Math.abs(r.annual) >= 0.5);
  if (!snow) return undefined;
  const m = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`;
  const yrs = avg?.years?.length
    ? ` — ${avg.years.map((y) => `${y.year} ${m(y.total)}${y.from === "reprojection" ? " (projected)" : ""}`).join(" · ")}, an average of ${m(avg.average)} a year for the property`
    : "";
  const leftOut = e.method?.kind === "retail" ? `Snow removal was not included in the ${year - 1} estimates. ` : "";
  return `${leftOut}Starting in ${year} it is part of your monthly estimate, budgeted at the property's trailing three-year average${yrs}, so one heavy or light winter does not swing your estimate. Like every expense, it is reconciled to the actual cost after the year ends.`;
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
const signed = (n: number) => (Math.abs(n) < 0.5 ? "–" : `${n > 0 ? "+" : "-"}$${Math.abs(Math.round(n)).toLocaleString("en-US")}`);
const pctS = (n: number | null) => (n == null ? "–" : `${n >= 0 ? "+" : "-"}${Math.abs(n).toFixed(0)}%`);

/** Draw one tenant's support, starting on the current page. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function drawEstimateSupport(doc: any, d: EstimateSupport, dateLabel: string) {
  const fill = (c: number[]) => doc.setFillColor(c[0], c[1], c[2]);
  const ink = (c: number[]) => doc.setTextColor(c[0], c[1], c[2]);
  const stroke = (c: number[]) => doc.setDrawColor(c[0], c[1], c[2]);
  const font = (style: "bold" | "normal" | "italic", size: number) => { doc.setFont("helvetica", style); doc.setFontSize(size); };

  const footer = () => {
    stroke(LINE); doc.setLineWidth(0.6); doc.line(L, 752, R, 752);
    ink(MUTED); font("normal", 8);
    doc.text("Korman Commercial Properties  ·  8 Neshaminy Interplex, Suite 400  ·  Trevose, PA 19053  ·  215.638.1050", L, 766);
    doc.text(`${d.tenant}  ·  ${d.unitRef}`, R, 766, { align: "right" });
  };
  const letterhead = (small = false) => {
    fill(NAVY); doc.rect(0, 0, PAGE_W, small ? 56 : 84, "F");
    ink([255, 255, 255]); font("bold", small ? 18 : 24); doc.text("KORMAN", L, small ? 36 : 46);
    stroke([255, 255, 255]); doc.setLineWidth(0.7);
    const bx = small ? 145 : 170;
    doc.line(bx, small ? 20 : 26, bx, small ? 40 : 50);
    font("normal", small ? 6.5 : 7.5); doc.text("COMMERCIAL", bx + 10, small ? 28 : 34); doc.text("PROPERTIES", bx + 10, small ? 37 : 45);
    font("bold", small ? 12 : 15); doc.text(`${d.year} CAM Estimate`, R, small ? 32 : 38, { align: "right" });
    font("normal", 9.5); doc.text(small ? "continued" : dateLabel, R, small ? 45 : 54, { align: "right" });
  };
  let y = 0;
  const room = (h: number) => {
    if (y + h <= BOTTOM) return;
    footer(); doc.addPage(); letterhead(true); y = 80;
    ink(INK); font("normal", 10);
  };

  letterhead();
  y = 116;
  ink(INK); font("bold", 16); doc.text(d.tenant, L, y);
  y += 16; ink(MUTED); font("normal", 10);
  doc.text(`${d.propertyName}  ·  Suite ${d.unitRef}${d.sqft ? `  ·  ${Math.round(d.sqft).toLocaleString("en-US")} SF` : ""}`, L, y);
  y += 24;

  // Three tiles: the reconciled actual, today's estimate, the budget year's.
  const total = d.history[d.history.length - 1];
  const tiles: [string, string, string][] = [
    [`${d.reconYear ?? "Last"} actual`, total.recon != null ? `${usd(total.recon)}/mo` : "–", d.reconYear ? `${d.reconYear} reconciliation` : "No reconciliation on file"],
    [`${d.year - 1} estimate`, total.now != null ? `${usd(total.now)}/mo` : "–", "Billed today"],
    [`${d.year} estimate`, `${usd(total.next)}/mo`, total.now != null ? `${signed(total.next - total.now)} a month` : "New this year"],
  ];
  const tw = (W - 2 * 12) / 3;
  tiles.forEach(([label, value, sub], i) => {
    const x = L + i * (tw + 12);
    stroke(i === 2 ? NAVY : LINE); doc.setLineWidth(i === 2 ? 1.2 : 0.8); doc.roundedRect(x, y, tw, 62, 6, 6, "S");
    ink(i === 2 ? NAVY : MUTED); font("bold", 8); doc.text(label.toUpperCase(), x + 12, y + 17);
    ink(INK); font("bold", 16); doc.text(value, x + 12, y + 38);
    ink(MUTED); font("normal", 8.5); doc.text(sub, x + 12, y + 52);
  });
  y += 84;

  const bar = (title: string) => {
    room(60);
    fill(TINT); doc.rect(L, y, W, 20, "F");
    ink(NAVY); font("bold", 9.5); doc.text(title, L + 8, y + 13.5); y += 20;
  };

  // Three years, a month.
  bar("Three-year history · a month");
  const hc = [L + 8, R - 300, R - 200, R - 100, R - 8];
  const hHead = () => {
    ink(MUTED); font("bold", 8);
    ["", `${d.reconYear ?? "Last"} actual`, `${d.year - 1} estimate`, `${d.year} estimate`, "Change"].forEach((t, i) =>
      doc.text(t.toUpperCase(), hc[i], y + 14, i === 0 ? undefined : { align: "right" }));
    y += 20; stroke(LINE); doc.setLineWidth(0.6); doc.line(L, y, R, y);
  };
  hHead();
  d.history.forEach((h, i) => {
    room(20);
    if (h.bold) { stroke(INK); doc.setLineWidth(1.2); doc.line(L, y, R, y); }
    else if (i % 2 === 1) { fill(ZEBRA); doc.rect(L, y, W, 20, "F"); }
    ink(INK); font(h.bold ? "bold" : "normal", 10);
    doc.text(h.label, hc[0], y + 14);
    doc.text(h.recon != null ? usd(h.recon) : "–", hc[1], y + 14, { align: "right" });
    doc.text(h.now != null ? usd(h.now) : "–", hc[2], y + 14, { align: "right" });
    font("bold", 10); doc.text(usd(h.next), hc[3], y + 14, { align: "right" });
    doc.text(h.now != null ? signed(h.next - h.now) : "–", hc[4], y + 14, { align: "right" });
    y += 20;
  });
  y += 16;

  // Why it moved.
  if (d.why.length) {
    bar(`Why the ${d.year} estimate changed`);
    y += 8;
    ink(INK); font("normal", 10);
    for (const w of d.why) {
      const wrapped = doc.splitTextToSize(w, W - 22);
      room(wrapped.length * 13 + 4);
      fill(NAVY); doc.circle(L + 10, y + 3.5, 1.8, "F");
      doc.text(wrapped, L + 20, y + 7);
      y += wrapped.length * 13 + 4;
    }
    y += 12;
  }

  // Expense by expense, with the budget's notes.
  if (d.lines.length) {
    bar(`What makes up the ${d.year} estimate · a month`);
    const lc = [L + 8, R - 250, R - 170, R - 90, R - 8];
    const lHead = () => {
      ink(MUTED); font("bold", 8);
      ["Expense", "Expense change", `${d.reconYear ?? "Last"}`, `${d.year}`, "Change"].forEach((t, i) =>
        doc.text(t.toUpperCase(), lc[i], y + 14, i === 0 ? undefined : { align: "right" }));
      y += 20; stroke(LINE); doc.setLineWidth(0.6); doc.line(L, y, R, y);
    };
    lHead();
    let totPrior = 0, totNext = 0, anyPrior = false;
    d.lines.forEach((l, i) => {
      const labelLines = doc.splitTextToSize(l.label, lc[1] - lc[0] - 70);
      font("italic", 8.5);
      const noteLines = l.note ? doc.splitTextToSize(l.note, lc[1] - lc[0] - 70 + 120) : [];
      const h = 8 + labelLines.length * 12 + noteLines.length * 11 + 4;
      if (y + h > BOTTOM) { footer(); doc.addPage(); letterhead(true); y = 80; lHead(); }
      if (i % 2 === 1) { fill(ZEBRA); doc.rect(L, y, W, h, "F"); }
      ink(INK); font("normal", 10);
      doc.text(labelLines, lc[0], y + 14);
      doc.text(pctS(l.pct), lc[1], y + 14, { align: "right" });
      doc.text(l.prior != null ? usd(l.prior) : "–", lc[2], y + 14, { align: "right" });
      font("bold", 10); doc.text(usd(l.next), lc[3], y + 14, { align: "right" });
      doc.text(l.prior != null ? signed(l.next - l.prior) : "–", lc[4], y + 14, { align: "right" });
      if (noteLines.length) { ink(MUTED); font("italic", 8.5); doc.text(noteLines, lc[0] + 10, y + 14 + labelLines.length * 12); }
      y += h;
      totNext += l.next;
      if (l.prior != null) { totPrior += l.prior; anyPrior = true; }
    });
    room(22);
    stroke(INK); doc.setLineWidth(1.2); doc.line(L, y, R, y);
    ink(INK); font("bold", 10);
    doc.text("Total", lc[0], y + 14);
    doc.text(anyPrior ? usd(totPrior) : "–", lc[2], y + 14, { align: "right" });
    doc.text(usd(totNext), lc[3], y + 14, { align: "right" });
    doc.text(anyPrior ? signed(totNext - totPrior) : "–", lc[4], y + 14, { align: "right" });
    y += 26;
    if (d.notCharged.length) {
      font("normal", 8.5);
      const t = doc.splitTextToSize(`Not charged under your lease: ${d.notCharged.join(", ")}.`, W);
      room(t.length * 11 + 6); ink(MUTED); font("normal", 8.5); doc.text(t, L, y); y += t.length * 11 + 6;
    }
  }

  // Snow — the standing explanation.
  if (d.snow) {
    bar("About Snow Removal");
    font("normal", 10);
    const sl = doc.splitTextToSize(d.snow, W - 16);
    room(sl.length * 12 + 12);
    ink(INK); font("normal", 10);
    doc.text(sl, L + 8, y + 14);
    y += sl.length * 12 + 12;
  }

  // The basis.
  font("normal", 8.5);
  const basis = `${d.reconYear ? `The ${d.reconYear} actual is your share of what each expense cost in the ${d.reconYear} reconciliation. ` : ""}`
    + `The ${d.year} estimate is your share of the property's ${d.year} budgeted recoverable expenses under the terms of your lease, `
    + `billed monthly in whole $5 amounts and reconciled to actual expenses after the year ends; "Expense change" is the property's expense against ${d.reconYear ?? "the last reconciliation"}. `
    + `Line amounts may differ from the monthly estimate by rounding.`;
  const bl = doc.splitTextToSize(basis, W);
  room(bl.length * 10 + 6);
  ink(MUTED); font("normal", 8.5);
  doc.text(bl, L, y + 6);
  footer();
}

/** One PDF for one tenant, or every tenant a page each. */
export async function estimateSupportPdf(list: EstimateSupport[], dateLabel: string): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "pt", format: "letter" });
  list.forEach((d, i) => { if (i) doc.addPage(); drawEstimateSupport(doc, d, dateLabel); });
  void PAGE_H;
  return doc.output("blob");
}
