// Render the 2D and 3D pictures for each layout of the given suites, from the
// planner itself (served locally): node scripts/testfits/render.cjs [--2d] 4080-208 [4060-110 …]
// Needs `(cd public && python3 -m http.server 8765 &)` first. Prints each layout's
// desk count, which must equal its TEST_FITS `desks`.
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
// The suite's label, RSF, true north and the layout's name, read from TEST_FITS.
function fitInfo(unit, key) {
  const src = fs.readFileSync(`${ROOT}/lib/testfits/index.ts`, 'utf8');
  const at = src.indexOf(`"${unit}": {`);
  if (at < 0) throw new Error(`${unit} is not in TEST_FITS`);
  const block = src.slice(at, src.indexOf('\n  },', at));
  const label = (block.match(/label: "([^"]+)"/) || [])[1] || unit;
  const rsf = Number((block.match(/rsf: (\d+)/) || [])[1]);
  const north = block.match(/north: (-?[\d.]+)/);
  const name = (block.match(new RegExp(`key: "${key}", name: "([^"]+)"`)) || [])[1] || key;
  const [building, suite] = label.split(' · ');
  return { unit, building, suite, rsf, layout: name, north: north ? Number(north[1]) : null };
}

(async () => {
  const args = process.argv.slice(2);
  // --2d re-renders only the plans (e.g. after a title-block change); the 3D pictures stay.
  const only2d = args.includes('--2d');
  const units = args.filter((a) => !a.startsWith('--'));
  if (!units.length) { console.error('usage: render.cjs <unit> [unit …]'); process.exit(1); }
  const b = await chromium.launch();
  for (const U of units) for (const key of ['open', 'balanced', 'roomy']) {
    if (!fs.existsSync(`${ROOT}/public/site/testfits/${U}/${key}.json`)) continue;
    const p = await b.newPage({ viewport: { width: 1300, height: 880 } });
    await p.goto(`http://localhost:8765/site/designer/index.html?plan=/site/testfits/${U}/${key}.json&view=1`);
    await p.waitForFunction(() => window.__kcp, null, { timeout: 30000 }); await p.waitForTimeout(3000);
    const info = fitInfo(U, key);
    for (const [v, w] of only2d ? [['2d', 900]] : [['2d', 900], ['3d', 1500]]) {
      const url = await p.evaluate(async ([v, w, info]) => { __kcp.clear(); __kcp.view(v); await new Promise((r) => setTimeout(r, w));
        // the whole plan on the sheet, wherever the 3D camera last looked
        if (v === '2d' && __kcp.fit) { __kcp.fit(); await new Promise((r) => setTimeout(r, 400)); }
        let c = __kcp.snap();
        // the plan carries its title block (public/site/designer/titleblock.js), as a saved one does
        if (v === '2d') c = await window.__kcpTitleBlock(c, { ...info, people: __kcp.desks() });
        const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const x = o.getContext('2d'); x.fillStyle = 'white'; x.fillRect(0, 0, o.width, o.height); x.drawImage(c, 0, 0); return o.toDataURL('image/jpeg', 0.88); }, [v, w, info]);
      fs.writeFileSync(`${ROOT}/public/site/testfits/${U}/${key}-${v}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
    }
    console.log(U, key, 'desks', await p.evaluate(() => __kcp.desks()));
    await p.close();
  }
  await b.close();
})();
