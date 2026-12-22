import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { capacity, capacityText, codeMaxPeople, imagePath, planPath, staticImagePath, rsfPerDesk, TEST_FITS, testFitFor, testFitForListing, viewerUrl, withSaved, isLayoutOf, isCustomKey, cleanLayoutName, customLayouts } from "./index";
import { buildTestFitPdf } from "./pdf";
import { SUITE_COLUMNS, withSuiteColumns } from "./columns";
import { PDFDocument } from "pdf-lib";

const pub = (p: string) => join(process.cwd(), "public", p);

/** The planner draws a suite's outer (shell) walls ~0.22 m thick and an
 *  inside wall ~0.11 m, centred on the room outline. A piece whose footprint
 *  comes nearer a wall's centre line than half that thickness is drawn in the
 *  wall (owner, 12/11/26: "you made these desk chairs inside the walls"). */
type Foot = { w: number; d: number; mount?: string };
const FOOT = JSON.parse(readFileSync(join(__dirname, "footprints.json"), "utf8")) as Record<string, Foot>;
type Pt = [number, number];
function corners(i: { x: number; z: number; r?: number }, f: Foot): Pt[] {
  const a = (-(i.r ?? 0) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
  return ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as Pt[]).map(([u, v]) => {
    const x = (u * f.w) / 2, z = (v * f.d) / 2;
    return [i.x + x * c - z * s, i.z + x * s + z * c];
  });
}
const cross = (o: Pt, a: Pt, b: Pt) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
function ptSeg(p: Pt, a: Pt, b: Pt) {
  const dx = b[0] - a[0], dz = b[1] - a[1], L = dx * dx + dz * dz;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dz);
}
function segSeg(a: Pt, b: Pt, c: Pt, d: Pt) {
  const d1 = cross(a, b, c), d2 = cross(a, b, d), d3 = cross(c, d, a), d4 = cross(c, d, b);
  if (d1 * d2 < 0 && d3 * d4 < 0) return 0;
  return Math.min(ptSeg(a, c, d), ptSeg(b, c, d), ptSeg(c, a, b), ptSeg(d, a, b));
}
function inside(p: Pt, poly: Pt[]) {
  return poly.every((q, k) => cross(q, poly[(k + 1) % poly.length], p) >= 0) || poly.every((q, k) => cross(q, poly[(k + 1) % poly.length], p) <= 0);
}
/** Point in any polygon (ray casting) — a suite outline is not convex. */
function inPoly([x, z]: Pt, poly: Pt[]) {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i], [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
/** Two convex polygons overlap by more than `tol` (separating axis test). */
function overlap(a: Pt[], b: Pt[], tol = 0.01) {
  for (const poly of [a, b]) {
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k], q = poly[(k + 1) % poly.length];
      const nx = -(q[1] - p[1]), nz = q[0] - p[0], L = Math.hypot(nx, nz);
      const proj = (pts: Pt[]) => pts.map(([x, z]) => (x * nx + z * nz) / L);
      const A = proj(a), B = proj(b);
      if (Math.min(Math.max(...A), Math.max(...B)) - Math.max(Math.min(...A), Math.min(...B)) < tol) return false;
    }
  }
  return true;
}
/** Furniture inside a door's swing (0.9 m wide × 0.9 m deep, either side). */
function furnitureAtDoors(rooms: { name: string; shell?: boolean; pts: Pt[]; openings?: { type: string; edge: number; t: number }[] }[], items: { type: string; x: number; z: number; r?: number }[]) {
  const bad: string[] = [];
  const shell = rooms.find((r) => r.shell)!.pts;
  for (const rm of rooms) for (const o of rm.openings ?? []) {
    if (!/door/.test(o.type)) continue;
    const a = rm.pts[o.edge], b = rm.pts[(o.edge + 1) % rm.pts.length];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uz = (b[1] - a[1]) / L;
    const cx = a[0] + ux * o.t, cz = a[1] + uz * o.t, w = 0.45, d = 0.9;
    for (const s of [1, -1]) {
      const nx = -uz * s, nz = ux * s;
      const zone: Pt[] = [[cx - ux * w, cz - uz * w], [cx + ux * w, cz + uz * w], [cx + ux * w + nx * d, cz + uz * w + nz * d], [cx - ux * w + nx * d, cz - uz * w + nz * d]];
      if (!inPoly([cx + nx * 0.3, cz + nz * 0.3], shell)) continue; // the corridor outside the suite
      for (const i of items) {
        const f = FOOT[i.type];
        if (!f || f.mount || /rug|column/.test(i.type)) continue;
        if (overlap(corners(i, f), zone)) bad.push(`${i.type} at ${i.x.toFixed(2)},${i.z.toFixed(2)} blocks the ${rm.name} door`);
      }
    }
  }
  return bad;
}
function furnitureInWalls(rooms: { name: string; shell?: boolean; pts: Pt[] }[], items: { type: string; x: number; z: number; r?: number }[]) {
  const bad: string[] = [];
  for (const i of items) {
    const f = FOOT[i.type];
    if (!f) { bad.push(`${i.type}: no footprint`); continue; }
    if (f.mount || /rug|column/.test(i.type)) continue;
    const box = corners(i, f);
    for (const rm of rooms) {
      const half = rm.shell ? 0.11 : 0.056;
      rm.pts.forEach((a, k) => {
        const b = rm.pts[(k + 1) % rm.pts.length];
        const near = inside(a, box) ? 0 : Math.min(...box.map((p, j) => segSeg(p, box[(j + 1) % 4], a, b)));
        if (near < half - 0.005) bad.push(`${i.type} at ${i.x.toFixed(2)},${i.z.toFixed(2)} in the ${rm.name} wall`);
      });
    }
  }
  return bad;
}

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
          expect(items.length).toBeGreaterThanOrEqual(8);
          expect(items.some((i) => i.tag)).toBe(false);
          expect(plan.floors[0].rooms.some((r: { shell?: boolean }) => r.shell)).toBe(true);
        }
      });

      it("no piece of furniture sits inside a wall", () => {
        for (const l of tf.layouts) {
          const plan = JSON.parse(readFileSync(pub(planPath(tf.unit, l.key)), "utf8"));
          const fl = plan.floors[0];
          expect(furnitureInWalls(fl.rooms, plan.scenarios[0].items[fl.id]), l.key).toEqual([]);
        }
      });

      it("no piece blocks a door — a 3-ft-wide, 3-ft-deep clear swing on both sides", () => {
        for (const l of tf.layouts) {
          const plan = JSON.parse(readFileSync(pub(planPath(tf.unit, l.key)), "utf8"));
          const fl = plan.floors[0];
          expect(furnitureAtDoors(fl.rooms, plan.scenarios[0].items[fl.id]), l.key).toEqual([]);
        }
      });

      it("carries the suite's structural columns, and nothing stands on one", () => {
        const cols = SUITE_COLUMNS[tf.unit] ?? [];
        for (const l of tf.layouts) {
          const plan = JSON.parse(readFileSync(pub(planPath(tf.unit, l.key)), "utf8"));
          const items = plan.scenarios[0].items[plan.floors[0].id] as { type: string; x: number; z: number; r?: number }[];
          const here = items.filter((i) => /^fix-column/.test(i.type)).map((i) => `${i.type}@${(+i.x).toFixed(3)},${(+i.z).toFixed(3)}`).sort();
          expect(here, l.key).toEqual(cols.map((c) => `${c.type}@${c.x.toFixed(3)},${c.z.toFixed(3)}`).sort());
          const colBoxes = items.filter((i) => /^fix-column/.test(i.type)).map((c) => corners(c, FOOT[c.type]));
          const on = items.filter((i) => { const f = FOOT[i.type]; return f && !f.mount && !/rug|column/.test(i.type) && colBoxes.some((b) => overlap(corners(i, f), b, 0.03)); });
          expect(on.map((i) => `${i.type} at ${i.x},${i.z}`), l.key).toEqual([]);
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
    expect(capacityText(tf)).toBe("Fits 17–29 Employees");
    expect(codeMaxPeople(tf)).toBe(29);
    expect(tf.layouts.map((l) => rsfPerDesk(tf, l))).toEqual([150, 181, 255]);
  });

  it("finds a suite by unit ref or by its website listing, and nothing else", () => {
    expect(testFitFor("4080-208")?.unit).toBe("4080-208");
    expect(testFitForListing("interplex-4080-208")?.unit).toBe("4080-208");
    expect(testFitFor("4080-201")).toBeNull();
    expect(testFitForListing("brookwood-4080-208")).toBeNull();
  });

  it("a suite with a floor plate carries its image and lined-up corners, and only staff get it", () => {
    const withCtx = Object.values(TEST_FITS).filter((f) => f.context);
    expect(withCtx.map((f) => f.unit)).toContain("4080-300");
    for (const f of withCtx) {
      const m = JSON.parse(readFileSync(pub(`site/testfits/${f.unit}/context.json`), "utf8"));
      expect(m.src).toMatch(/^[a-z0-9-]+\.(webp|png|jpg)$/);
      expect(existsSync(pub(`site/testfits/${f.unit}/${m.src}`))).toBe(true);
      for (const k of ["p0", "px", "py"]) expect(m[k]).toHaveLength(2);
      expect(m.w).toBeGreaterThan(0); expect(m.h).toBeGreaterThan(0);
      expect(viewerUrl(f.unit, f.layouts[0].key)).toContain("ctx=1");
      expect(viewerUrl(f.unit, f.layouts[0].key, { view: true })).not.toContain("ctx=1");
      // Opens on the 2D plan; only the website's Explore in 3D asks for 3D.
      expect(viewerUrl(f.unit, f.layouts[0].key)).toContain("v=2d");
      expect(viewerUrl(f.unit, f.layouts[0].key, { view: true, plan2d: false })).not.toContain("v=2d");
    }
    const js = readFileSync(pub("site/designer/app.js"), "utf8");
    expect(js).toContain("/*KQctx*/if(window.__KQctxOn){");
    expect(js).toContain("context:on=>KQsetCtx(on),hasContext:()=>!!window.__KCP_CONTEXT,");
    // the sheet grows to hold the plate, and the plate is clipped to the sheet
    expect(js).toContain("cb=KQpaper(c,m),u=n(cb.x0-m,cb.z0-m)");
    expect(js).toContain("a.save(),a.beginPath(),a.rect(u[0],u[1],h[0]-u[0],h[1]-u[1]),a.clip(),a.globalAlpha=r.dark?.35:.55");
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
    const js = readFileSync(pub("site/designer/app.js"), "utf8");
    expect(js).toContain(",def:t=>{let d=I0.get(t)");
    // Walls, doors and rooms are fixed in the portal — only furniture moves
    // (owner, 12/11/26: "dont let users drag walls … i just accidentally moved
    // a whole office"): no architectural edit, drag or selection.
    // Only Drew / admin (lib/testfits/walls.ts) get them back: the unit page
    // adds &arch=1 for them, never on the website's view.
    expect(js).toContain('function ft(t,e){/*KQlock*/if(window.__KQbefore&&e&&(e.arch||e.items))');
    expect(js).toContain('return}if(window.__KCP_PLAN&&!window.__KCP_ARCH&&e&&e.arch){window.__kcpLockMsg');
    expect(js).toContain("function zl(t,e){/*KQlock*/if(window.__KCP_PLAN&&!window.__KCP_ARCH&&e&&e.arch)");
    // On the real suite Drew's tools only ADD walls and doors; selecting (to
    // move or delete) rooms, walls and doors is a subdivide study's alone.
    // A room may be selected (to furnish it — owner, 12/15/26); a wall edge, door or zone may not, and prospects select no room.
    expect(js).toContain("}}if(window.__KCP_PLAN&&!window.__KCP_STUDY&&(t.opening||t.zone||t.edge!=null||t.room&&(window.__KCP_VIEW||U.ui.readOnly))&&!t.items)return;");
    // Wall: two clicks, snapped to walls and corners (a two-point room draws as
    // one wall). Remove (a study only) takes out a stretch of wall or a door.
    // The study's SPACES are every area its walls close off, joined through doors.
    expect(js).toContain("function KQaddWall(a,b){");
    expect(js).toContain('window.__KCP_STUDY&&v(a,{id:"remove",icon:"remove",label:"Remove"})');
    expect(js).toContain("/*KQgone*/if(t.gone&&t.gone.length)");
    expect(js).toContain("function KQspaces(F){");
    // a study colours what it changes from the suite (owner: "the level of modifications")
    expect(js).toContain("function KQdiff(F){if(!F||!Array.isArray(F.baseRooms))return null;");
    expect(js).toContain("window.__KCP_STUDY&&!window.__KQbefore&&KQdiffDraw(a,this.floor,n,o);");
    expect(js).toContain("changes:()=>{let d=KQdiff(Fe());");
    // the study names its spaces and new rooms, and shows its changes in 3D too
    expect(js).toContain("nameAt:(k,x,z,nm)=>KQnameAt(k,x,z,nm)");
    expect(js).toContain("window.__KCP_STUDY&&!window.__KQbefore&&KQdiff3D(r,a,this.wallEntries,this.H);");
    expect(js).toContain('name:r?r.name:"New Room "+ ++rn');
    // a wall drawn close to square snaps square to the wall it starts from (or 45°), preview included
    expect(js).toContain("/*KQsquare: square to the wall it starts from, else to 45°*/");
    expect(js).toContain("let KC=KQsnapW(s,s.cursor,null,r.wallA)");
    expect(js).toContain(",spaces:()=>{let SP=KQspacesC();");
    expect(html).toContain("#tool-room,#tool-opening,#tool-zone{display:none!important}");
    expect(html).toContain('window.__KCP_ARCH = (q.get("arch") === "1" || window.__KCP_STUDY) && !window.__KCP_VIEW;');
    // A subdivide study draws its new suites as rooms marked \`sub\` (Measure →
    // Draw Suite), and an Area measure shows the balance left in the suite.
    expect(js).toContain("function KQaddSuite(P){");
    expect(js).toContain('"Balance "+KQsf(KQbal(');
    // One figure, the rent roll's SF — never usable sq ft beside an RSF (owner, 12/15/26).
    expect(js).toContain("function KQsf(m){");
    // Fill never seats more than code allows; Furnish keeps doorways and desk walkways clear;
    // anyone may furnish one room; a new room in a study becomes a real room; Today / Study toggle.
    expect(js).toContain("function KQcapFill(L,type){");
    expect(js).toContain("d=KQcapFill(d,l);let g=d.length");
    expect(js).toContain('let w=t.type==="dead"?[]:KQclearDoors(p3(t,KQR));');
    expect(js).toContain("function KQfront(t,n,x,front){");
    expect(js).toContain("let KF=!!(window.__KCP_PLAN&&!window.__KCP_ARCH);");
    expect(js).toContain("Qt({room:window.__KCP_STUDY&&KQpromote(r.point)||r.room.id})");
    expect(js).toContain("!y.nameSet&&Qe[w]&&(y.name=Qe[w].name)");
    expect(js).toContain("window.__kcp={todayItems:it=>{window.__KQtodayItems=it||null;U.rev.arch++,U.rev.ui++,de()},before:on=>KQsetBefore(on),");
    expect(js).toContain("setArch(e,a){a=KQshow(a),this.plan=e,this.floor=a,this.walls=a1(a)");
    expect(js).toContain("/*KQtol: walls drawn a few cm apart are one wall");
    // The one exception to "SF, never RSF": a subdivided suite shows its RSF
    // (usable + 10%) beside its usable SF (owner, 12/16/26: "put back the RSF
    // for the subdivisions about 10%"); the measure and new rooms stay SF.
    expect(js.match(/ RSF`/g)?.length ?? 0).toBe(1);
    expect(js).toContain('sf:`${KQsfN(g.m2).toLocaleString()} RSF`,sub:[KQus(g.m2),');
    expect(js).toContain("function KQsfN(m){return Math.round(m*10.7639*1.1)}");
    // Measure: Distance and Area (owner, 12/2026: "polygon area measure
    // especially helpful when looking at subdividing").
    expect(js).toContain('/*KQarea*/if(o.measureMode==="area"||o.measureMode==="suite")');
    // A piece's plan sprite is centred on its own origin, so an executive
    // chair behind its desk keeps its back (it was cropped off).
    expect(js).toContain("m=/*KQspr*/Math.max(n.w,2*Math.max(-i.box.min.x,i.box.max.x))");
    // A piece can be FLIPPED as well as turned (owner, 12/11/26: "the L shaped
    // desk would be nice to flip"): \`m\` on the item mirrors it — its own
    // mirrored geometry in 3D (winding reversed, website screens read the
    // right way), a mirrored sprite in 2D, the Flip button and the H key.
    expect(js).toContain("function KQmir(g,cls){");
    expect(js).toContain('let K=l.m?l.type+"|m":l.type,c=r.get(K);');
    expect(js).toContain("w.m&&a.scale(-1,1),");
    expect(js).toContain('if(n==="h"&&!s){this.flipSel();return}');
  });

  it("a saved layout's people count replaces the original's", () => {
    const tf = testFitFor("4080-208")!;
    const w = withSaved(tf, { open: { desks: 32 } });
    expect(w.layouts.find((l) => l.key === "open")!.desks).toBe(32);
    expect(w.layouts.find((l) => l.key === "roomy")!.desks).toBe(17);
    expect(capacityText(w)).toBe("Fits 17–32 Employees");
    expect(isLayoutOf("4080-208", "open")).toBe(true);
    expect(isLayoutOf("4080-208", "../x")).toBe(false);
  });

  it("custom layouts: their own keys, a clean name, a tab after the stock three", () => {
    expect(isCustomKey("c-ab12cd34")).toBe(true);
    for (const k of ["open", "balanced", "roomy", "c-AB12CD34", "c-ab12", "c-ab12cd34/..", "x-ab12cd34"]) expect(isCustomKey(k)).toBe(false);
    expect(isLayoutOf("4080-208", "c-ab12cd34")).toBe(false);
    expect(cleanLayoutName("  Acme <b>\n 40 people  ")).toBe("Acme b 40 people");
    expect(cleanLayoutName("x".repeat(60))).toHaveLength(40);
    const tf = testFitFor("4080-208")!;
    const saved = {
      "c-zzzzzzz2": { custom: true, name: "Second", desks: 22, createdAt: "2026-12-12T10:00:00Z", savedAt: "2026-12-12T10:00:00Z" },
      "c-zzzzzzz1": { custom: true, name: "First", desks: 35, createdAt: "2026-12-11T10:00:00Z", savedAt: "2026-12-11T10:00:00Z", copiedFrom: "Max" },
      "c-notcustm": { desks: 9 }, // no custom flag — never shown
    };
    expect(customLayouts(saved).map((l) => l.name)).toEqual(["First", "Second"]);
    const w = withSaved(tf, saved);
    expect(w.layouts.map((l) => l.key)).toEqual([...tf.layouts.map((l) => l.key), "c-zzzzzzz1", "c-zzzzzzz2"]);
    expect(w.layouts.at(-2)!.summary).toBe("Copied from Max");
    expect(viewerUrl("4080-208", "c-zzzzzzz1", { view: true })).toContain("layout=c-zzzzzzz1");
  });

  it("the layouts PDF has one page per layout", async () => {
    const tf = testFitFor("4080-208")!;
    const bytes = await buildTestFitPdf(tf, async (p) => {
      if (p.startsWith("/site/")) { const b = readFileSync(pub(p.slice(1))); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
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

describe("the roll-over rule", () => {
  it("a suite waiting on a clean plan has no test-fit yet, and a built one is not waiting", async () => {
    const { AWAITING_CLEAN_PLAN, TEST_FITS: T } = await import("./index");
    for (const u of Object.keys(AWAITING_CLEAN_PLAN)) expect(T[u], u).toBeUndefined();
  });
  it("splits the vacancies into done, waiting and still to build", async () => {
    const { testFitGaps } = await import("./index");
    const g = testFitGaps(["4080-208", "3640-203", "9999-101"]);
    expect(g).toEqual({ done: ["4080-208"], awaiting: ["3640-203"], missing: ["9999-101"] });
  });
});

describe("planner walls a few cm apart", () => {
  it("are drawn as one wall so a door cuts both sides (4050-117)", () => {
    const js = readFileSync(join(process.cwd(), "public/site/designer/app.js"), "utf8");
    expect(js).toContain("/*KQsnapLine");
    expect(js).toContain("Math.abs(i[0]*G.nx+i[1]*G.nz-G.c)<.06");
  });
});

describe("a study's spaces carry their people", () => {
  it("labels each space with its code limit and desks", () => {
    const js = readFileSync(join(process.cwd(), "public/site/designer/app.js"), "utf8");
    expect(js).toContain("function KQcode(m){return Math.ceil(KQsfN(m)/150)}");
    expect(js).toContain("desks:KQdesksIn(g.polys||[])");
    expect(js).toContain('"fits "+KQcode(g.m2)');
  });
  it("lays the floor plate on the ground in 3D as well as 2D", () => {
    const js = readFileSync(pub("site/designer/app.js"), "utf8");
    expect(js).toContain("function KQctx3D(G){");
    expect(js).toContain("window.__KQctxOn&&KQctx3D(r);let c=14;");
  });

  it("draws the labels beside the plan and names the spaces by suite", () => {
    const js = readFileSync(join(process.cwd(), "public/site/designer/app.js"), "utf8");
    expect(js).toContain("function KQlabels(t,u,SP,o)");
    expect(js).toContain("g.name=nm?nm.name:s?s.name:KQspaceName(++n)");
    expect(js).toContain('"Suite "+s+(n>1?String.fromCharCode(63+n):"")');
  });
});

describe("building columns", () => {
  it("a saved plan is served with the suite's own columns, never its stale copy", () => {
    const unit = Object.keys(SUITE_COLUMNS)[0];
    const plan = { scenarios: [{ items: { f1: [{ id: "a", type: "fix-column-square-40", x: 99, z: 99 }, { id: "b", type: "desk-fixed-140", x: 1, z: 1 }] } }] };
    const out = withSuiteColumns(unit, plan);
    const items = out.scenarios[0].items.f1;
    expect(items.filter((i) => i.type === "desk-fixed-140")).toHaveLength(1);
    expect(items.filter((i) => /^fix-column/.test(i.type))).toHaveLength(SUITE_COLUMNS[unit].length);
    expect(items.some((i) => i.x === 99)).toBe(false);
    expect(withSuiteColumns("9999-999", plan)).toBe(plan);
  });
  it("the planner locks a column for everyone but Drew, and Empty / Furnish leave it alone", () => {
    const js = readFileSync(pub("site/designer/app.js"), "utf8");
    expect(js).toContain("function KQcolLock(it){return!!(window.__KCP_PLAN&&!window.__KCP_ARCH&&it&&/^fix-column/.test(it.type))}");
    expect(js).toContain('let w=new Set(b().filter(y=>!/^fix-column/.test(y.type)).map(y=>y.id))');
    expect(js).toContain('function KQclearDoors(L){let y=ga().filter(c=>/^fix-column/.test(c.type)');
  });
});

describe("stale saved pictures (owner, 12/16/26: 'doesnt show the full suite')", () => {
  it("reads a layout saved before the picture pipeline last changed as stale, and a re-shoot as current", async () => {
    const { picturesStale, pictureStamp, PICTURES_CURRENT_FROM } = await import("./index");
    expect(picturesStale({ savedAt: "2026-12-11T18:35:49.372Z" })).toBe(true);
    // 12/16/26 the furniture changed (low-wall cubicles): a picture from before it is stale.
    expect(picturesStale({ savedAt: "2026-12-15T21:16:37.748Z" })).toBe(true);
    // 12/22/26: windows came off two demising walls.
    expect(picturesStale({ savedAt: "2026-12-17T16:30:00Z" })).toBe(true);
    expect(picturesStale({ savedAt: "2026-12-22T18:30:00Z" })).toBe(false);
    const healed = { savedAt: "2026-12-11T18:35:49.372Z", picturesAt: "2026-12-22T18:30:00Z" };
    expect(picturesStale(healed)).toBe(false);
    expect(pictureStamp(healed)).toBe("2026-12-22T18:30:00Z");
    expect(picturesStale({ savedAt: "2026-12-01T00:00:00Z", study: true })).toBe(false);
    expect(picturesStale(undefined)).toBe(false);
    expect(PICTURES_CURRENT_FROM >= "2026-12-16T19:00:00Z").toBe(true);
  });

  it("the unit page re-shoots them in a hidden planner; the space page always draws the live planner", () => {
    const card = readFileSync("app/units/[unitRef]/SpaceCard.tsx", "utf8");
    expect(card).toContain("picturesStale(saved[l.key])");
    expect(card).toContain("retake: true");
    const page = readFileSync("app/site/space/[slug]/SpaceLayouts.tsx", "utf8");
    expect(page).toContain("viewerUrl(tf.unit, l.key, { view: true, plan2d: true })");
    expect(page).not.toContain("picturesStale");
    const route = readFileSync("app/api/suites/[unitRef]/testfit/route.ts", "utf8");
    expect(route).toContain("retakePictures(unit, layout, imgs)");
  });
});

describe("walk-through (owner, 12/16/26: 'drop a pin and see the 3d from a humans perspective')", () => {
  it("the planner stands a person where the pin drops, walls up, overlay off, and 2D ends it", () => {
    const app = readFileSync("public/site/designer/app.js", "utf8");
    expect(app).toContain("/*KQwalk*/function KQwalkS3()");
    expect(app).toContain("this.camera.position.set(W.x,1.6,W.z)");
    expect(app).toContain('_updateWalls(e){let a=window.__KQwalk?"up":this.opts.wallMode,');
    expect(app).toContain("this.ctl.regions=window.__KQwalk&&this.is3d?[]:Iw(r,");
    expect(app).toContain('r.view!==this._view&&(r.view==="2d"&&KQwalkEnd(),');
    expect(app).toContain("/*KQwalkDown*/if(e.button===0&&window.__KQpick)");
    // Stops at the walls (owner: "stop at the walls when walking through"): a
    // doorway lets you through, a window or half wall does not.
    expect(app).toContain('function KQwalkFree(x,z)');
    expect(app).toContain('!(o.sill>0)&&Math.abs(s-o.pos)<(o.w||.9)/2-.06');
    expect(app).toContain("d>.3&&KQwalkTo(P[0]-dx/d*.4,P[1]-dz/d*.4)");
    const html = readFileSync("public/site/designer/index.html", "utf8");
    expect(html).toContain('id="kq-walk-btn"');
  });
});

describe("the tall window is one pane, floor to the door head", () => {
  const app = readFileSync(join(process.cwd(), "public/site/designer/app.js"), "utf8");
  it("sits on the floor and tops out with the door frames", () => {
    expect(app).toContain('bigwindow:{name:"Tall window",w:2.2,h:2.1,sill:.02}');
    expect(app).toContain('door:{name:"Door",w:.92,h:2.1,sill:0}');
  });
  it("draws no mullion or transom across it", () => {
    expect(app).toContain('let z=y.type==="bigwindow"||y.type==="sidelight"?1:Math.round(y.w/1.15)');
    expect(app).toContain('y.type!=="bigwindow"&&y.type!=="sidelight"&&y.sill<.3&&y.h>1.8');
  });
  it("a sidelight is an 18-inch pane that snaps beside a door and is never a way in", () => {
    expect(app).toContain('sidelight:{name:"Sidelight",w:.46,h:2.1,sill:.02}');
    expect(app).toContain('/*KQsidelight*/if(o.openingType==="sidelight")');
    expect(app).toContain('door=op.some(o=>o.type!=="window"&&o.type!=="bigwindow"&&o.type!=="sidelight")');
  });
});


describe("low-wall cubicles and screened desks (owner, 12/16/26: \"lower and modernize\")", () => {
  const app = readFileSync(join(process.cwd(), "public/site/designer/app.js"), "utf8");
  it("cubicle panels are 42 in, the 65 in panel only on the tall option", () => {
    expect(app).toContain('/*KQlow*/function KQg(t,len,ax,c,tall){let H=tall?1.65:1.07');
    expect(app).toContain('function KQp(t,len,ax,c){let H=1.07,');
    expect(app).toContain('id:"cube-8x8-tall"');
    expect(app).toMatch(/id:"cube-8x8",[^}]*h:1\.07,/);
  });
  it("task chairs are mesh-seat, tall mesh-back (Aeron-style); conference tables crisp white rectangles", () => {
    expect(app).toContain('/*KQaeron*/');
    expect(app).not.toContain('t.cushion(.51,.1,.49,{at:[0,o-.088,.012],mat:n,puff:5})');
    expect(app).toContain('build:t=>{gp(t,2.4,1.1,{crisp:!0,top:"laminate:white"})');
    expect(app).toContain('build:t=>{gp(t,1.8,1,{crisp:!0,top:"laminate:white"})');
  });
  it("the executive desk carries a leather executive chair, guests a barrel-back armchair, and a new room is labelled inside itself", () => {
    // owner, 12/17/26: "the executive desks … need the executive chairs and
    // need to upgrade the upholstered dining chairs as well".
    expect(app).toContain('/*KQexecmod*/');
    expect(app).toContain('ry:180},l=>KQalum(l))}');
    expect(app).toContain('id:"seat-exec-leather",name:"Executive chair, leather"');
    expect(app).toContain('/*KQalum*/');
    expect(app).toContain('/*KQsaar*/');
    expect(app).toContain('/*KQroomIn*/');
    expect(app).not.toContain('Q[2]&&L.push({P:Q,col:"#ea580c"');
  });
  it("every workstation carries a fabric screen and a white top", () => {
    expect(app).toContain('top:e.top||"laminate:white"}),/*KQscreen*/e.screen!==!1&&');
  });
  it("no stock layout uses the tall cubicle", () => {
    const fs = require("node:fs");
    const dir = join(process.cwd(), "public/site/testfits");
    for (const u of fs.readdirSync(dir)) {
      if (!fs.statSync(join(dir, u)).isDirectory()) continue;
      for (const f of fs.readdirSync(join(dir, u))) if (f.endsWith(".json")) expect(fs.readFileSync(join(dir, u, f), "utf8")).not.toContain("cube-8x8-tall");
    }
  });
});
