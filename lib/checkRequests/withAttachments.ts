// A check request's PDF WITH its backup appended — what AvidXchange, Marie and
// the page's PDF all get, so the request and its invoice travel as ONE PDF
// (Avid takes one PDF per email). PDFs are copied in page by page; a JPEG /
// PNG is drawn on its own page; anything that cannot be read gets a page
// saying so, so a missing attachment is never silent.

import "server-only";
import { get } from "@vercel/blob";
import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { buildCheckRequestPdf } from "./pdf";
import type { CheckRequest } from "./types";

const LETTER: [number, number] = [612, 792];

async function bytesOf(url: string): Promise<Uint8Array | null> {
  try {
    const res = await get(url, { access: "private" });
    if (!res?.stream) return null;
    return new Uint8Array(await new Response(res.stream).arrayBuffer());
  } catch { return null; }
}

export async function checkRequestPdf(r: CheckRequest): Promise<Uint8Array> {
  const base = buildCheckRequestPdf(r);
  const files = r.attachments ?? [];
  if (!files.length) return base;
  const out = await PDFDocument.load(base);
  const font = await out.embedFont(StandardFonts.Helvetica);
  const note = (text: string) => {
    const page = out.addPage(LETTER);
    page.drawText(text.slice(0, 110), { x: 36, y: LETTER[1] - 48, size: 11, font, color: rgb(0.7, 0.14, 0.09) });
  };
  for (const f of files) {
    const bytes = await bytesOf(f.url);
    const type = (f.contentType || "").toLowerCase();
    try {
      if (!bytes) { note(`Attachment could not be read: ${f.name}`); continue; }
      if (type.includes("pdf") || f.name.toLowerCase().endsWith(".pdf")) {
        const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
        for (const p of await out.copyPages(src, src.getPageIndices())) out.addPage(p);
        continue;
      }
      if (type.includes("jpeg") || type.includes("jpg") || type.includes("png")) {
        const img = type.includes("png") ? await out.embedPng(bytes) : await out.embedJpg(bytes);
        const page = out.addPage(LETTER);
        const max = { w: LETTER[0] - 72, h: LETTER[1] - 96 };
        const k = Math.min(max.w / img.width, max.h / img.height, 1);
        const w = img.width * k, h = img.height * k;
        page.drawText(`Attachment · ${f.name}`.slice(0, 90), { x: 36, y: LETTER[1] - 36, size: 10, font, color: rgb(0.28, 0.33, 0.4) });
        page.drawImage(img, { x: (LETTER[0] - w) / 2, y: LETTER[1] - 60 - h, width: w, height: h });
        continue;
      }
      note(`Attachment not drawn (${type || "unknown type"}): ${f.name} — open it in the portal.`);
    } catch {
      note(`Attachment could not be read: ${f.name}`);
    }
  }
  return out.save();
}
