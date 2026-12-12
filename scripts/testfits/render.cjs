// Render the 2D and 3D pictures for each layout of the given suites, from the
// planner itself (served locally): node scripts/testfits/render.cjs 4080-208 [4060-110 …]
// Needs `(cd public && python3 -m http.server 8765 &)` first. Prints each layout's
// desk count, which must equal its TEST_FITS `desks`.
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
(async () => {
  const units = process.argv.slice(2);
  if (!units.length) { console.error('usage: render.cjs <unit> [unit …]'); process.exit(1); }
  const b = await chromium.launch();
  for (const U of units) for (const key of ['open', 'balanced', 'roomy']) {
    if (!fs.existsSync(`${ROOT}/public/site/testfits/${U}/${key}.json`)) continue;
    const p = await b.newPage({ viewport: { width: 1300, height: 880 } });
    await p.goto(`http://localhost:8765/site/designer/index.html?plan=/site/testfits/${U}/${key}.json&view=1`);
    await p.waitForFunction(() => window.__kcp, null, { timeout: 30000 }); await p.waitForTimeout(3000);
    for (const [v, w] of [['2d', 900], ['3d', 1500]]) {
      const url = await p.evaluate(async ([v, w]) => { __kcp.clear(); __kcp.view(v); await new Promise((r) => setTimeout(r, w));
        const c = __kcp.snap(); const o = document.createElement('canvas'); o.width = c.width; o.height = c.height; const x = o.getContext('2d'); x.fillStyle = 'white'; x.fillRect(0, 0, o.width, o.height); x.drawImage(c, 0, 0); return o.toDataURL('image/jpeg', 0.88); }, [v, w]);
      fs.writeFileSync(`${ROOT}/public/site/testfits/${U}/${key}-${v}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
    }
    console.log(U, key, 'desks', await p.evaluate(() => __kcp.desks()));
    await p.close();
  }
  await b.close();
})();
