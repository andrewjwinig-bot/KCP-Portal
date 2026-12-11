import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { capacity, capacityText, imagePath, planPath, rsfPerDesk, TEST_FITS, testFitFor, testFitForListing, viewerUrl } from "./index";
import { buildTestFitPdf } from "./pdf";
import { PDFDocument } from "pdf-lib";

const pub = (p: string) => join(process.cwd(), "public", p);

describe("test-fits", () => {
  for (const tf of Object.values(TEST_FITS)) {
    describe(tf.unit, () => {
      it("has 2–3 layouts, each with its plan file and both images", () => {
        expect(tf.layouts.length).toBeGreaterThanOrEqual(2);
        expect(tf.layouts.length).toBeLessThanOrEqual(3);
        for (const l of tf.layouts) {
          expect(existsSync(pub(planPath(tf.unit, l.key))), planPath(tf.unit, l.key)).toBe(true);
          expect(existsSync(pub(imagePath(tf.unit, l.key, "2d")))).toBe(true);
          expect(existsSync(pub(imagePath(tf.unit, l.key, "3d")))).toBe(true);
        }
      });

      it("each plan is ONE layout of this suite with no seating data (vacancies only)", () => {
        for (const l of tf.layouts) {
          const plan = JSON.parse(readFileSync(pub(planPath(tf.unit, l.key)), "utf8"));
          expect(plan.meta.unit).toBe(tf.unit);
          expect(plan.meta.layout).toBe(l.key);
          expect(plan.scenarios).toHaveLength(1);
          expect(plan.people).toEqual([]);
          expect(plan.teams).toEqual([]);
          expect(plan.scenarios[0].assign).toEqual({});
          const items = Object.values(plan.scenarios[0].items).flat() as { tag?: string }[];
          expect(items.length).toBeGreaterThan(10);
          expect(items.some((i) => i.tag)).toBe(false);
          expect(plan.floors[0].rooms.some((r: { shell?: boolean }) => r.shell)).toBe(true);
        }
      });

      it("desk counts are distinct and ordered most to fewest", () => {
        const d = tf.layouts.map((l) => l.desks);
        expect(new Set(d).size).toBe(d.length);
        expect([...d].sort((a, b) => b - a)).toEqual(d);
      });
    });
  }

  it("4080-208: fits 18–30, 145 / 174 / 241 RSF per person", () => {
    const tf = testFitFor("4080-208")!;
    expect(capacity(tf)).toEqual({ min: 18, max: 30 });
    expect(capacityText(tf)).toBe("Fits 18–30 people");
    expect(tf.layouts.map((l) => rsfPerDesk(tf, l))).toEqual([145, 174, 241]);
  });

  it("finds a suite by unit ref or by its website listing, and nothing else", () => {
    expect(testFitFor("4080-208")?.unit).toBe("4080-208");
    expect(testFitForListing("interplex-4080-208")?.unit).toBe("4080-208");
    expect(testFitFor("4080-201")).toBeNull();
    expect(testFitForListing("brookwood-4080-208")).toBeNull();
  });

  it("the viewer link passes the planner page's own guard", () => {
    const html = readFileSync(pub("site/designer/index.html"), "utf8");
    const guard = /^\/site\/testfits\/[a-z0-9-]+\/[a-z0-9-]+\.json$/;
    expect(html).toContain(String.raw`/^\/site\/testfits\/[a-z0-9-]+\/[a-z0-9-]+\.json$/`);
    const url = new URL(viewerUrl("4080-208", "open", { view: true }), "https://x");
    expect(url.pathname).toBe("/site/designer/index.html");
    expect(guard.test(url.searchParams.get("plan")!)).toBe(true);
    expect(url.searchParams.get("view")).toBe("1");
  });

  it("the layouts PDF has one page per layout", async () => {
    const tf = testFitFor("4080-208")!;
    const bytes = await buildTestFitPdf(tf, async (p) => {
      const b = readFileSync(pub(p.replace(/^\//, "")));
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(tf.layouts.length);
  });
});
