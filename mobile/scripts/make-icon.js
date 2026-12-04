// Draws the sources `npm run icon` turns into every size Xcode needs:
//   assets/icon.png         1024×1024 app icon: the mark from icons/favicon.svg on the dark background of icons/maskable-512.png
//   assets/splash(-dark).png 2732×2732 launch screen: the mark alone on the app's light or dark background
// Uses the Playwright that the tests already install (cd tests && npm ci).
const path = require("path");
const { chromium } = require(path.join(__dirname, "..", "..", "tests", "node_modules", "@playwright", "test"));

// The mark sits in a 30-unit box (favicon.svg); `span` is how many units wide the whole image is,
// and `cy` the height it's centred on (13.4 is the middle of the mark itself).
const mark = ({ size, span, bg, ring, accent, cy = 13.4 }) => {
  const x = 13 - span / 2, y = cy - span / 2;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${x} ${y} ${span} ${span}">
<rect x="${x}" y="${y}" width="${span}" height="${span}" fill="${bg}"/>
<circle cx="13" cy="15" r="8" fill="none" stroke="${ring}" stroke-width="2.6"/>
<path d="M1 9 L25 4.75" stroke="${accent}" stroke-width="2.6" stroke-linecap="round"/>
<circle cx="11.6" cy="7.1" r="2.6" fill="${accent}"/></svg>`;
};
const OUT = {
  "icon.png": mark({ size: 1024, span: 51.2, cy: 13.1, bg: "#171723", ring: "#f6f6fb", accent: "#b6a7ff" }), // as in icons/maskable-512.png
  // Colors from favicon.svg and the app's backgrounds (styles.css); the mark is about 9% of the width.
  "splash.png": mark({ size: 2732, span: 300, bg: "#fbf9f6", ring: "#24202e", accent: "#7a52e0" }),
  "splash-dark.png": mark({ size: 2732, span: 300, bg: "#101012", ring: "#f3f2f8", accent: "#7a52e0" })
};

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 2732, height: 2732 } });
  for (const [name, svg] of Object.entries(OUT)) {
    await page.setContent(`<body style="margin:0">${svg}</body>`);
    const out = path.join(__dirname, "..", "assets", name);
    await page.locator("svg").screenshot({ path: out });
    console.log("Wrote " + path.relative(process.cwd(), out));
  }
  await browser.close();
})();
