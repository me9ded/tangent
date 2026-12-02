// Builds mobile/www, the files the iOS app ships, with the same script that builds the website
// (tests/build-site.js), so the app is exactly the tested site. The version shows in Settings.
//   node scripts/build-web.js
const { execFileSync } = require("child_process");
const path = require("path");

const root = path.join(__dirname, "..", "..");
let sha = "dev";
try { sha = execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { cwd: root, encoding: "utf8" }).trim(); } catch (e) {}
execFileSync(process.execPath, [path.join(root, "tests", "build-site.js"), path.join(__dirname, "..", "www"), "tangent-ios-" + sha], { stdio: "inherit" });
