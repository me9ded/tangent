// Builds mobile/www, the files the iOS app ships, with the same script that builds the website
// (tests/build-site.js), so the app is exactly the tested site. The version shows in Settings.
//   node scripts/build-web.js
const { execFileSync } = require("child_process");
const path = require("path");

const root = path.join(__dirname, "..", "..");
const www = path.join(__dirname, "..", "www");
let sha = "dev";
try { sha = execFileSync("git", ["rev-parse", "--short=7", "HEAD"], { cwd: root, encoding: "utf8" }).trim(); } catch (e) {}
execFileSync(process.execPath, [path.join(root, "tests", "build-site.js"), www, "tangent-ios-" + sha], { stdio: "inherit" });

// The background alert check (runner/alerts.mjs) runs outside the page, where there are no modules, so
// it ships as one plain script, with what it imports from js/ bundled in.
require("esbuild").buildSync({
  entryPoints: [path.join(__dirname, "..", "runner", "alerts.mjs")],
  outfile: path.join(www, "alerts-runner.js"),
  bundle: true,
  format: "iife",
  target: "safari15",
  charset: "utf8",
  legalComments: "none",
  logLevel: "warning"
});
console.log("Built www/alerts-runner.js");
