# Tangent

Live prices for the stocks you follow: your watchlist, a page for each stock, and search. Three tabs at the bottom: **Home**, **Search** and **Settings**.

**Open it:** https://me9ded.github.io/tangent/

## What's in it

- **Your list** at the top of Home: the average move of your stocks today, how many are up, and a chart of the biggest gainers and losers.
- **Watchlist** shows each stock's price and today's change. Sort it by biggest moves, A–Z, or your own order: in **Mine**, drag a stock by its handle (or focus the handle and use the arrow keys). In **Moves**, rows slide into their new order, but never while your finger is on the list.
- **Swipe a stock left** to remove it, then tap **Undo** if you didn't mean to. **Pull down** on Home to refresh.
- **Live prices**: while the US market is open, trades stream in over Finnhub's WebSocket and the price flashes green or red as it ticks. Outside regular hours, or if the stream drops, prices refresh every minute instead.
- **Honest times**: prices always say when they're from, in New York time. Before Finnhub has today's numbers, Tangent says "Your list on Tue" or "Tue close" instead of calling them today's, and the first trade of a new day is measured against the last close. Offline, it says so and shows when the last prices are from.
- **Tap a change** to switch every change between percent and dollars.
- **Today's chart**: Finnhub's free plan has no intraday history, so Tangent records its own: the last price of each minute while it's open during market hours, for the two most recent trading days, each against its own previous close. Hold a finger on the chart and the big price above it shows that minute. Times Tangent wasn't open are drawn dashed. Once a stock has ten minutes recorded, its watchlist row shows a sparkline.
- **Stock page**: tap a stock for its big live price, today's chart, today's range (with the open and previous close marked), the 52-week range, and the open, previous close, day high/low and 52-week high/low. Your phone's back gesture closes it, and its address (`#AAPL`) opens it again after a reload.
- **Search** finds US-listed stocks and ETFs by name or ticker, share classes like BRK.B included. Tap **+** to add one, or tap the stock to look at its page first. Your last searches stay below the box.
- **Settings**: change or remove your Finnhub key, and choose **System**, **Light** or **Dark**.
- **Accessible**: works with a keyboard and screen readers (focus moves sensibly between tabs and pages, and changes are read as "up" and "down"). Press **/** to search and **R** to refresh.
- **Updates** never swap the app under you: when a new version is ready, a **Reload** button appears.
- It works offline once installed and shows the last prices it saw.

## Prices

Prices come from [Finnhub](https://finnhub.io). Their free plan is enough: create an account, copy your API key, and paste it into Tangent. The key is saved only on your phone and is sent only to Finnhub.

| What | Finnhub endpoint |
| --- | --- |
| Live trades | `wss://ws.finnhub.io` (subscribe per symbol) |
| Price, change, day range | `/quote` |
| 52-week range | `/stock/metric?metric=all` |
| Logos | `/stock/profile2` |
| Search | `/search` |
| Market open or closed | `/stock/market-status?exchange=US` |

The free plan allows 60 calls a minute. Tangent stays under 50 and holds background work (logos) to 34, so anything you tap still goes through right away.

Prices can lag a little. Tangent isn't investment advice.

## Install on your phone

- **iPhone:** open the link in Safari, tap **Share**, then tap **Add to Home Screen**.
- **Android:** open the link in Chrome, tap the **⋮** menu, then tap **Install app**.

## Files

Plain HTML, CSS and JavaScript modules. There's no build step.

- `index.html` and `styles.css` are the page; `js/` holds the app as ES modules. `js/main.js` wires everything up, and the other modules only define things, so the unit tests can import them without a browser.
- `sw.js` is the service worker that keeps it working offline.
- `manifest.webmanifest` and `icons/` make it installable.
- `fonts/` holds [Inter](https://github.com/rsms/inter), under the SIL Open Font License (`fonts/OFL.txt`).
- `index.html` has a Content Security Policy: the page can only load its own files, show Finnhub's logos and talk to Finnhub. The tests fail on any violation.
- `tests/` holds the unit and end-to-end tests. They're not part of the app.
- `mobile/` is the iOS app: the same files inside a native shell (see below). `js/native.js` is the page's only link to it, and on the web it does nothing.

## Deploys

Every push to `main` runs the tests and, if they pass, deploys to GitHub Pages. CI builds the site with `tests/build-site.js`, which copies only the app's files and stamps the service worker's `VERSION` with the commit. The tests run against that exact build, and the same build is what gets deployed. Phones with Tangent open get a **Reload** prompt. A deployed version opens straight from the service worker's cache, so it starts instantly even on a bad connection. In the repo, `VERSION` stays `tangent-dev`, which fetches fresh files first so local editing works; don't change it by hand.

GitHub Pages has to be set to deploy from **GitHub Actions** (Settings → Pages → Source), and the `github-pages` environment has to allow `main` (Settings → Environments). With the old "Deploy from a branch" setting, the deploy job is rejected and the site stays on the last version.

CI also builds the iOS app for the Simulator on a Mac, so a change that breaks the app fails there too. The website doesn't wait for that build. Once a month, Dependabot opens pull requests for new versions of Playwright, Capacitor and the GitHub Actions the workflow uses.

## iOS app

`mobile/` wraps the web app in [Capacitor](https://capacitorjs.com), so the same code runs as a real iPhone app. Inside the app, alerts show as iOS notifications (tapping one opens the stock), buzzes use the Taptic Engine, the status bar follows a Light or Dark choice from Settings, and there's no service worker or "Add to Home Screen". Nothing else differs, so the website's tests cover the app too, and `tests/native.spec.js` stands in for Capacitor to test the app-only parts.

**Alerts while Tangent is closed** (iOS app only): iOS wakes a small background check now and then, using Capacitor's [Background Runner](https://capacitorjs.com/docs/apis/background-runner). It asks Finnhub for the prices of the stocks that have alerts, and shows a notification for each alert that goes off. When you open Tangent again, those alerts show as gone off and are listed under **Went off**, so none of them fires twice. iOS decides when the check runs: 15 minutes apart at best, often longer, more often the more you use Tangent. It doesn't run after you swipe Tangent away in the app switcher, and never in the Simulator. Only weekdays from 4 AM to 8 PM New York time count. When Tangent goes to the background, it hands the check your key and your alerts, which stay on the phone. The check is `mobile/runner/` (its rules are `js/alerts.js`, the same as on screen). `npm run build` bundles it into the app as `alerts-runner.js`, and `npm run check-runner` tests that bundle the way the Background Runner runs it.

You need Xcode (from the App Store). Then:

```sh
sudo xcode-select -s /Applications/Xcode.app   # once, so the command line uses Xcode
sudo xcodebuild -license accept                # once per Xcode version (or open Xcode and accept there)
cd mobile
npm ci
npm run build    # copies the app's files into the iOS project (tests/build-site.js), version stamp included,
                 # and bundles the background alert check
npm run open     # opens Xcode; pick a Simulator or your iPhone and press Run
```

Run `npm run build` again after changing the web app. To run it on your own iPhone, choose your Apple ID under **Signing & Capabilities** in Xcode. With a free Apple ID, the app stops opening after 7 days until you run it from Xcode again. The App Store and TestFlight need a paid Apple Developer account.

`npm run icon` redraws the app icon and launch screen (`mobile/assets/`) from the mark in `icons/favicon.svg`. It uses the Playwright from `tests/`, so run `npm ci` there first.

## Running tests

The tests drive the real app in Android Chrome and iPhone Safari engines against a fake Finnhub, so they need no key and no network. They run on every push and pull request in GitHub Actions, along with the iOS build.

```sh
cd tests
npm ci
npx playwright install chromium webkit
npm run unit             # unit tests for the pure logic (Node only, no browser)
npm test                 # end-to-end tests
npm run check-shell      # sw.js precaches every file and module, and nothing missing
SHOTS=/some/folder npx playwright test theme --grep shots   # save light and dark screenshots
```

Earlier versions (the Wikipedia feed, lessons and stock news) are in the git history.
