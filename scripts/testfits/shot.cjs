// node scripts/testfits/shot.cjs 4080-301 probe [out.png]
const { chromium } = require('playwright');
(async () => {
  const [unit, key, out] = process.argv.slice(2);
  const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 1300, height: 880 } });
  await p.goto(`http://localhost:8765/site/designer/index.html?plan=/site/testfits/${unit}/${key}.json&view=1&v=2d&t=${Date.now()}`);
  await p.waitForFunction(() => window.__kcp, null, { timeout: 30000 }); await p.waitForTimeout(2500);
  await p.evaluate(() => { __kcp.clear(); __kcp.view('2d'); }); await p.waitForTimeout(900);
  console.log('desks', await p.evaluate(() => __kcp.desks()));
  await p.screenshot({ path: out || `${unit}-${key}.png` });
  await b.close();
})();
