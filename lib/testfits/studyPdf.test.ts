import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PDFDocument } from "pdf-lib";
import { buildStudyPdf } from "./pdf";
import { DEFAULT_FITOUT_RATES, estimateFitout } from "./fitoutCost";

const PUB = join(process.cwd(), "public");
const fetchBytes = async (p: string) => { const b = readFileSync(join(PUB, p)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };

describe("the subdivide study PDF", () => {
  it("is the proposed plan, its suites, then the suite today", async () => {
    const img = new Uint8Array(readFileSync(join(PUB, "site/testfits/4060-101/open-2d.jpg")));
    const bytes = await buildStudyPdf({
      label: "Building 6 · Suite 101", studyName: "Subdivide Study", proposed: img, today: img,
      rows: [{ name: "Space 1", sf: 3200, fits: 22, desks: 14, entries: 2, windows: 9 }, { name: "New Room 1", sf: 600, fits: 4, room: true },
             { name: "Space 2", sf: 2443, fits: 17, entries: 0, windows: 4 }],
      suiteSf: 5643, changes: "New: 26 ft of new wall · 1 new door   ·   Removed: none",
    }, fetchBytes);
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(3);
    expect(doc.getTitle()).toContain("Subdivide Study");
  });
  it("adds the fit-out estimate as its own page", async () => {
    const img = new Uint8Array(readFileSync(join(PUB, "site/testfits/4060-101/open-2d.jpg")));
    const est = estimateFitout({ newWallFt: 26, removedWallFt: 0, doorsAdded: 1, doorsRemoved: 0, newWallRuns: [26] },
      [{ usable: 2900, rsf: 3200 }, { usable: 2220, rsf: 2443 }], DEFAULT_FITOUT_RATES, { suiteRsf: 5643, rentPsf: 22 });
    const bytes = await buildStudyPdf({
      label: "Building 6 · Suite 101", studyName: "Subdivide Study", proposed: img, today: img,
      rows: [{ name: "Space 1", sf: 3200 }, { name: "Space 2", sf: 2443 }], suiteSf: 5643,
      fitout: { ...est, contingencyPct: 10, rentPsf: 22 },
    }, fetchBytes);
    expect((await PDFDocument.load(bytes)).getPageCount()).toBe(4);
  });
});
