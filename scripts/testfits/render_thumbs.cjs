// Renders every catalog piece's preview to public/site/designer/thumbs/<id>.webp (the planner
// shows these, so a browser without WebGL still gets previews). Serve public/ on :8765, then
// node scripts/testfits/render_thumbs.cjs, then refresh the KQTH id list in app.js.
const { chromium } = require('playwright');
const fs=require('fs');
(async()=>{const b=await chromium.launch({args:['--use-gl=swiftshader','--enable-unsafe-swiftshader']});const p=await b.newPage({viewport:{width:1400,height:900}});
await p.goto('http://localhost:8765/site/designer/index.html?plan=/site/testfits/4080-301/balanced.json&embed=1',{waitUntil:'load'});
await p.waitForFunction(()=>window.__kcp&&window.__kcp.thumbIds,null,{timeout:60000});
const ids=await p.evaluate(()=>window.__kcp.thumbIds());
let n=0,bad=[];
for(const id of ids){const d=await p.evaluate(i=>{try{return window.__kcp.thumb(i)}catch(e){return null}},id);
 if(!d||!d.startsWith('data:image/webp')){bad.push(id);continue}
 fs.writeFileSync('public/site/designer/thumbs/'+id+'.webp',Buffer.from(d.split(',')[1],'base64'));n++;}
console.log(ids.length,'ids',n,'written','bad',bad);await b.close();})();
