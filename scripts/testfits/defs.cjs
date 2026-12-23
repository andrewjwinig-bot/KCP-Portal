// Regenerate defs.json — each catalog piece's footprint as the planner knows it —
// for every piece any shipped layout uses, plus the workstations `fill` lays.
// Serve public/ on :8765 first: node scripts/testfits/defs.cjs
const { chromium } = require('playwright'); const fs = require('fs'); const path = require('path');
const ROOT = path.resolve(__dirname, '../..');
(async () => {
  const types = new Set(['cube-8x8', 'cube-8x8-pair', 'cube-6x6', 'cube-6x6-pair', 'cube-single', 'ws-sitstand-140-dual', 'pod-4']);
  for (const u of fs.readdirSync(`${ROOT}/public/site/testfits`)) for (const k of ['open', 'balanced', 'roomy']) {
    const f = `${ROOT}/public/site/testfits/${u}/${k}.json`;
    if (fs.existsSync(f)) for (const its of Object.values(JSON.parse(fs.readFileSync(f)).scenarios[0].items)) for (const it of its) types.add(it.type);
  }
  for (const t of Object.keys(JSON.parse(fs.readFileSync(`${__dirname}/defs.json`)))) types.add(t);
  const b = await chromium.launch(); const p = await b.newPage();
  await p.goto('http://localhost:8765/site/designer/index.html?plan=/site/testfits/4080-208/open.json');
  await p.waitForFunction(() => window.__kcp && __kcp.def, null, { timeout: 30000 }); await p.waitForTimeout(1500);
  const defs = await p.evaluate((t) => Object.fromEntries(t.map((x) => [x, __kcp.def(x)]).filter(([, d]) => d)), [...types]);
  fs.writeFileSync(`${__dirname}/defs.json`, JSON.stringify(defs, null, 1)); console.log(Object.keys(defs).length, 'pieces');
  await b.close();
})();
