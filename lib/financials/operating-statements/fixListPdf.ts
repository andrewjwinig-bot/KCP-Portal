// THE PRINTED LIST — every known error to fix (and, optionally, what to look
// at), grouped by property, a box to tick and room for notes on each (owner:
// "so like i can print out a list for randy to fix every identified error").
// Same masthead as the Cash Position PDF. Built from `flagItems`, so it is the
// same list the page shows.

import "server-only";
import { jsPDF } from "jspdf";
import { useHanken } from "@/lib/pdf/fonts/hankenGrotesk";
import { byProperty, KIND_LABEL, TIER_HELP, TIER_LABEL, type FlagItem, type FlagTier } from "./flagTier";

type RGB = [number, number, number];
const NAVY: RGB = [11, 74, 125], INK: RGB = [16, 24, 40], MUTED: RGB = [102, 112, 133];
const HAIR: RGB = [234, 236, 240], BAND: RGB = [244, 246, 249], BAD: RGB = [180, 35, 24], WARN: RGB = [181, 71, 8], GOOD: RGB = [6, 118, 71];

const money = (n: number) => `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;

export type FixMarks = Record<string, { by: string; at: string }>;

export function buildFixListPdf(opts: {
  year: number; generatedAt: string; items: FlagItem[]; tiers: FlagTier[]; marks?: FixMarks;
}): Buffer {
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "letter" });
  useHanken(doc);
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const m = 36, W = pageW - m * 2;
  const color = (c: RGB) => doc.setTextColor(c[0], c[1], c[2]);
  let y = m;

  const spaced = (t: string, x: number, yy: number, cs: number, right = false) => {
    doc.setCharSpace(0);
    const w = doc.getTextWidth(t) + cs * (t.length - 1);
    doc.setCharSpace(cs);
    doc.text(t, right ? x - w : x, yy);
    doc.setCharSpace(0);
  };
  const masthead = () => {
    doc.setFont("Hanken", "bold"); doc.setFontSize(9.5); color(NAVY);
    spaced("KORMAN", m, m + 8, 1.6);
    const kw = doc.getTextWidth("KORMAN") + 1.6 * 5;
    doc.setFont("Hanken", "normal"); color(MUTED);
    doc.setDrawColor(...MUTED); doc.setLineWidth(0.6); doc.line(m + kw + 7, m + 0.5, m + kw + 7, m + 9.5);
    spaced("COMMERCIAL PROPERTIES", m + kw + 14, m + 8, 1.2);
    doc.setFont("Hanken", "bold"); doc.setFontSize(8); spaced("OPERATING STATEMENTS", pageW - m, m + 8, 1.2, true);
  };
  const newPage = () => { doc.addPage(); masthead(); y = m + 28; };
  const need = (h: number) => { if (y + h > pageH - m - 14) newPage(); };

  masthead();
  y = m + 30;
  const fixes = opts.items.filter((i) => i.tier === "fix");
  const looks = opts.items.filter((i) => i.tier === "look");
  doc.setFont("HankenXB", "normal"); doc.setFontSize(20); color(INK);
  doc.text(opts.tiers.length === 1 && opts.tiers[0] === "fix" ? "Errors to Fix" : "Errors to Fix & Items to Look At", m, y);
  y += 16;
  doc.setFont("Hanken", "normal"); doc.setFontSize(9); color(MUTED);
  doc.text([
    `${opts.year} · as of ${new Date(opts.generatedAt).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone: "America/New_York" })}`,
    `${fixes.length} to fix${opts.tiers.includes("look") ? ` · ${looks.length} to look at` : ""}`,
  ].join("   ·   "), m, y);
  y += 22;

  for (const tier of opts.tiers) {
    const list = tier === "fix" ? fixes : looks;
    need(40);
    doc.setFont("HankenXB", "normal"); doc.setFontSize(13); color(tier === "fix" ? BAD : WARN);
    doc.text(`${TIER_LABEL[tier]} · ${list.length}`, m, y);
    y += 13;
    doc.setFont("Hanken", "normal"); doc.setFontSize(8.5); color(MUTED);
    doc.text(TIER_HELP[tier], m, y);
    y += 14;
    if (!list.length) {
      doc.setFontSize(10); color(GOOD); doc.text("Nothing here.", m, y); y += 20;
      continue;
    }
    for (const g of byProperty(list)) {
      need(60);
      doc.setFillColor(...BAND); doc.rect(m, y - 11, W, 17, "F");
      doc.setFont("Hanken", "bold"); doc.setFontSize(10); color(INK);
      doc.text(`${g.propertyCode} · ${g.propertyName}`, m + 6, y);
      doc.setFont("Hanken", "normal"); color(MUTED);
      doc.text(`${g.items.length} item${g.items.length === 1 ? "" : "s"}`, pageW - m - 6, y, { align: "right" });
      y += 16;
      for (const it of g.items) {
        const textX = m + 22, textW = W - 22 - 80;
        doc.setFont("Hanken", "normal"); doc.setFontSize(8.8);
        const why = doc.splitTextToSize(it.why, textW) as string[];
        const todo = doc.splitTextToSize(`To do: ${it.todo}`, textW) as string[];
        const extraNote = it.note && it.kind !== "verdict" ? (doc.splitTextToSize(`Auto-explain: ${it.note}`, textW) as string[]) : [];
        const mark = opts.marks?.[it.id];
        const h = 14 + (why.length + todo.length + extraNote.length) * 10.5 + (mark ? 10.5 : 0) + 16;
        need(h);
        // The box to tick.
        doc.setDrawColor(...MUTED); doc.setLineWidth(0.7); doc.rect(m + 4, y - 8, 9, 9);
        if (mark) { color(GOOD); doc.setFont("Hanken", "bold"); doc.text("x", m + 6.2, y - 1); }
        doc.setFont("Hanken", "bold"); doc.setFontSize(10); color(INK);
        doc.text(`${it.line}${it.monthLabel ? ` · ${it.monthLabel}` : ""}`, textX, y);
        doc.setFont("Hanken", "bold"); doc.setFontSize(8); color(it.tier === "fix" ? BAD : WARN);
        doc.text(KIND_LABEL[it.kind].toUpperCase(), pageW - m - 80, y);
        if (it.amount) { doc.setFontSize(10); color(INK); doc.text(money(it.amount), pageW - m, y, { align: "right" }); }
        y += 12;
        doc.setFont("Hanken", "normal"); doc.setFontSize(8.8); color(INK);
        doc.text(why, textX, y); y += why.length * 10.5;
        color(NAVY); doc.text(todo, textX, y); y += todo.length * 10.5;
        if (extraNote.length) { color(MUTED); doc.text(extraNote, textX, y); y += extraNote.length * 10.5; }
        if (mark) { color(GOOD); doc.text(`Marked fixed by ${mark.by}, ${new Date(mark.at).toLocaleDateString("en-US", { timeZone: "America/New_York" })} — drops off once the GL is re-imported.`, textX, y); y += 10.5; }
        // A line for notes.
        doc.setDrawColor(...HAIR); doc.setLineWidth(0.6);
        color(MUTED); doc.setFontSize(7.5); doc.text("Notes", textX, y + 4);
        doc.line(textX + 26, y + 5, pageW - m, y + 5);
        y += 16;
      }
      y += 4;
    }
    y += 8;
  }

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("Hanken", "normal"); doc.setFontSize(7.5); color(MUTED);
    doc.text("To Fix = evidence something is wrong (not posted, billed off the rent roll, GL doesn't tie, a coding error). To Look At = moved against its own history. Off budget alone is not flagged.", m, pageH - m + 8, { maxWidth: W - 60 });
    doc.text(`${i} / ${pages}`, pageW - m, pageH - m + 8, { align: "right" });
  }
  return Buffer.from(doc.output("arraybuffer"));
}
