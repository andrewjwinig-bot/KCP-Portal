import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { capacity, capacityText, codeMaxPeople, imagePath, planPath, staticImagePath, rsfPerDesk, TEST_FITS, testFitFor, testFitForListing, viewerUrl, withSaved, isLayoutOf } from "./index";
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
          expect(existsSync(pub(staticImagePath(tf.unit, l.key, "2d")))).toBe(true);
          expect(existsSync(pub(staticImagePath(tf.unit, l.key, "3d")))).toBe(true);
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

      it("every layout keeps the same walls — no new offices", () => {
        const walls = (k: string) => {
          const plan = JSON.parse(readFileSync(pub(planPath(tf.unit, k)), "utf8"));
          return JSON.stringify(plan.floors[0].rooms.map((r: { name: string; pts: number[][] }) => [r.name, r.pts]));
        };
        const first = walls(tf.layouts[0].key);
        for (const l of tf.layouts) expect(walls(l.key)).toBe(first);
      });

      it("the densest layout is to code (RSF ÷ 150 or fewer)", () => {
        expect(capacity(tf).max).toBeLessThanOrEqual(codeMaxPeople(tf));
      });

      it("desk counts are distinct and ordered most to fewest", () => {
        const d = tf.layouts.map((l) => l.desks);
        expect(new Set(d).size).toBe(d.length);
        expect([...d].sort((a, b) => b - a)).toEqual(d);
      });
    });
  }

  it("4080-208: fits 17–29, 150 / 181 / 255 RSF per person", () => {
    const tf = testFitFor("4080-208")!;
    expect(capacity(tf)).toEqual({ min: 17, max: 29 });
    expect(capacityText(tf)).toBe("Fits 17–29 people");
    expect(codeMaxPeople(tf)).toBe(29);
    expect(tf.layouts.map((l) => rsfPerDesk(tf, l))).toEqual([150, 181, 255]);
  });

  it("finds a suite by unit ref or by its website listing, and nothing else", () => {
    expect(testFitFor("4080-208")?.unit).toBe("4080-208");
    expect(testFitForListing("interplex-4080-208")?.unit).toBe("4080-208");
    expect(testFitFor("4080-201")).toBeNull();
    expect(testFitForListing("brookwood-4080-208")).toBeNull();
  });

  it("the viewer link passes the planner page's own guard", () => {
    const html = readFileSync(pub("site/designer/index.html"), "utf8");
    expect(html).toContain(String.raw`/^[a-z0-9]+-[a-z0-9]+$/i`);
    expect(html).toContain(String.raw`/^\/site\/testfits\/[a-z0-9-]+\/[a-z0-9-]+\.json$/`);
    const url = new URL(viewerUrl("4080-208", "open", { view: true }), "https://x");
    expect(url.pathname).toBe("/site/designer/index.html");
    expect(/^[a-z0-9]+-[a-z0-9]+$/i.test(url.searchParams.get("unit")!)).toBe(true);
    expect(url.searchParams.get("layout")).toBe("open");
    expect(url.searchParams.get("view")).toBe("1");
    // The planner exposes its hook for the unit page's Save.
    expect(readFileSync(pub("site/designer/app.js"), "utf8")).toContain("window.__kcp={def:");
  });

  it("a saved layout's people count replaces the original's", () => {
    const tf = testFitFor("4080-208")!;
    const w = withSaved(tf, { open: { desks: 32 } });
    expect(w.layouts.find((l) => l.key === "open")!.desks).toBe(32);
    expect(w.layouts.find((l) => l.key === "roomy")!.desks).toBe(17);
    expect(capacityText(w)).toBe("Fits 17–32 people");
    expect(isLayoutOf("4080-208", "open")).toBe(true);
    expect(isLayoutOf("4080-208", "../x")).toBe(false);
  });

  it("the layouts PDF has one page per layout", async () => {
    const tf = testFitFor("4080-208")!;
    const bytes = await buildTestFitPdf(tf, async (p) => {
      const q = new URL(p, "https://x").searchParams;
      const b = readFileSync(pub(staticImagePath(q.get("unit")!, q.get("layout")!, q.get("image") as "2d" | "3d")));
      return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
    });
    const doc = await PDFDocument.load(bytes);
    expect(doc.getPageCount()).toBe(tf.layouts.length);
  });
});

describe("suite walls", () => {
  it("every shipped layout carries its suite's canonical rooms", async () => {
    const { readFileSync } = await import("fs");
    const { SUITE_ROOMS, withSuiteRooms } = await import("./rooms");
    for (const unit of Object.keys(SUITE_ROOMS)) {
      expect(TEST_FITS[unit], unit).toBeTruthy();
      for (const { key: k } of TEST_FITS[unit].layouts) {
        const p = JSON.parse(readFileSync(`public/site/testfits/${unit}/${k}.json`, "utf8"));
        expect(p.floors[0].rooms).toEqual(SUITE_ROOMS[unit]);
        const old = { ...p, floors: [{ ...p.floors[0], rooms: [] }] };
        expect((withSuiteRooms(unit, old).floors as { rooms: unknown[] }[])[0].rooms).toEqual(SUITE_ROOMS[unit]);
      }
    }
  });
});
