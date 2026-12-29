// Copy a suite's walls and doors from its shipped open layout into
// lib/testfits/rooms.ts (SUITE_ROOMS), after a wall / door correction:
//   node scripts/testfits/syncRooms.cjs 4060-101 [more units…]
const fs = require("fs");
const file = "lib/testfits/rooms.ts";
let s = fs.readFileSync(file, "utf8");
for (const unit of process.argv.slice(2)) {
  const keys = fs.readdirSync(`public/site/testfits/${unit}`).filter((f) => f.endsWith(".json"));
  const rooms = JSON.parse(fs.readFileSync(`public/site/testfits/${unit}/${keys.includes("open.json") ? "open.json" : keys[0]}`, "utf8")).floors[0].rooms;
  const re = new RegExp(`^  "${unit}": \\[.*\\],$`, "m");
  if (!re.test(s)) { console.error("no one-line entry for", unit); process.exit(1); }
  s = s.replace(re, `  "${unit}": ${JSON.stringify(rooms)},`);
  console.log("synced", unit);
}
fs.writeFileSync(file, s);
