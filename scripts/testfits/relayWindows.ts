// Lay a suite's ribbon windows again on its shipped layouts, after a stretch of
// its outline is marked solid (SOLID_WALLS, lib/testfits/windows.ts):
//   npx tsx scripts/testfits/relayWindows.ts 4050-117 [more units…]
// then: node scripts/testfits/syncRooms.cjs <unit>, and render.cjs for its pictures.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { ribbonWindows } from "../../lib/testfits/windows";

for (const unit of process.argv.slice(2)) {
  const dir = `public/site/testfits/${unit}`;
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".json") && x !== "context.json")) {
    writeFileSync(`${dir}/${f}`, JSON.stringify(ribbonWindows(JSON.parse(readFileSync(`${dir}/${f}`, "utf8")), unit)));
    console.log("relaid", unit, f);
  }
}
