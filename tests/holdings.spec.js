const { test, expect, settled, pushMinutes, KEY, SEED_WATCH, TUE_CLOSE } = require("./fixtures");

/* The seeded watchlist, with shares (and costs) on some of it: { AAPL: [10, 150], MSFT: [2] }. */
const holding = (pos) => SEED_WATCH.map((w) => (pos[w.sym] ? { ...w, shares: pos[w.sym][0], ...(pos[w.sym][1] ? { cost: pos[w.sym][1] } : {}) } : w));
const savedWatch = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("tangent.watch")));
const cell = (page, k) => page.locator('#pos-grid [data-k="' + k + '"]');
async function openHome(page) {
  await page.goto("./");
  await expect(page.locator("#hero-val")).not.toBeEmpty();
}

test("adding shares on a stock page moves it from Watchlist to Holdings, valued live", async ({ page }) => {
  await openHome(page);
  await expect(page.locator("#holdings")).toBeHidden();
  await page.locator("#wl .wl-row", { hasText: "NVDA" }).click();
  await page.locator("#pos-add").click();
  await expect(page.locator("#pos-sheet")).toBeVisible();
  await expect(page.locator("#pos-title")).toHaveText("Add your NVDA shares");
  await expect(page.locator("#pos-shares")).toBeFocused();
  await page.locator("#pos-shares").fill("10");
  // What the shares are worth shows while typing, so a misread number is caught before saving.
  await expect(page.locator("#pos-hint")).toHaveText("10 shares are worth $1,200.00 now.");
  await page.locator("#pos-cost").fill("100");
  await page.locator("#pos-form").getByRole("button", { name: "Save" }).click();
  await expect(page.locator("#pos-sheet")).toBeHidden();
  await expect(page.locator("#toast-msg")).toHaveText("10 shares of NVDA saved");

  await expect(cell(page, "value").locator("b")).toHaveText("$1,200.00");
  await expect(cell(page, "shares").locator("b")).toHaveText("10");
  await expect(cell(page, "cost").locator("b")).toHaveText("$100.00");
  await expect(cell(page, "day").locator("b")).toHaveText("▲ Up $60.00 (5.26%)");
  await expect(cell(page, "total").locator("b")).toHaveText("▲ Up $200.00 (20.00%)");
  // One holding is all of them.
  await expect(cell(page, "weight")).toBeHidden();
  // A held stock stays followed: no Watch button to drop it by accident.
  await expect(page.locator("#pg-watch")).toBeHidden();

  await page.goBack();
  await expect(page.locator("#hero-lab")).toHaveText("Your holdings");
  await expect(page.locator("#hero-val")).toHaveText("$1,200.00");
  await expect(page.locator("#hero-sub")).toHaveText("▲ Up $60.00 (5.26%) today");
  await expect(page.locator("#hero-total")).toHaveText("▲ Up $200.00 (20.00%) all time");
  await expect(page.locator("#vs .vs-i")).toHaveText(["You +5.26%", "S&P 500 +0.42%", "Nasdaq-100 −0.23%"]);
  await expect(page.locator("#mv .mv-row")).toHaveCount(0);
  await expect(page.locator("#hold li")).toHaveCount(1);
  await expect(page.locator("#hold .hold-n")).toHaveText("10 shares");
  await expect(page.locator('#hold .px[data-px="NVDA"]')).toHaveText("$1,200.00");
  await expect(page.locator("#hold-count")).toHaveText("1 stock");
  await expect(page.locator("#wl li")).toHaveCount(3);
  await expect(page.locator('#wl li[data-sym="NVDA"]')).toHaveCount(0);
  expect((await savedWatch(page)).find((w) => w.sym === "NVDA")).toEqual({ sym: "NVDA", name: "Nvidia", shares: 10, cost: 100 });

  // A live trade (newer than the 10:59 quote) moves the row and the total.
  await pushMinutes(page, "NVDA", 1, 0, 121, 11);
  await expect(page.locator('#hold .px[data-px="NVDA"]')).toHaveText("$1,210.00");
  await expect(page.locator("#hero-val")).toHaveText("$1,210.00");
  await page.reload();
  await expect(page.locator("#hero-val")).toHaveText("$1,210.00");
});

test("shares in a stock that isn't on the list add it to the list", async ({ page }) => {
  await openHome(page);
  await page.evaluate(() => window.__tangent.openPage("AMD", { name: "Advanced Micro Devices" }));
  await expect(page.locator("#pg-watch")).toHaveText("Watch");
  await page.locator("#pos-add").click();
  await page.locator("#pos-shares").fill("3");
  await page.locator("#pos-shares").press("Enter");
  await expect(page.locator("#pos-sheet")).toBeHidden();
  await expect(cell(page, "value").locator("b")).toHaveText("$150.00");
  expect((await savedWatch(page)).at(-1)).toEqual({ sym: "AMD", name: "Advanced Micro Devices", shares: 3 });
  await page.goBack();
  await expect(page.locator('#hold li[data-sym="AMD"]')).toBeVisible();
});

test.describe("with holdings", () => {
  test.use({ seed: { fhkey: KEY, watch: holding({ AAPL: [10, 150], MSFT: [2], TSLA: [4, 300] }) } });

  test("they add up, and today's change counts only stocks that traded today", async ({ page, finnhub }) => {
    finnhub.quoteTFor.TSLA = TUE_CLOSE;
    await openHome(page);
    // 10 × $200 + 4 × $250 + 2 × $400.
    await expect(page.locator("#hero-val")).toHaveText("$3,800.00");
    // AAPL +$20, MSFT −$16; TSLA hasn't traded today. Against $3,796 at the previous close.
    await expect(page.locator("#hero-sub")).toHaveText("▲ Up $4.00 (0.11%) today");
    // Paid $1,500 + $1,200 for what's now worth $2,000 + $1,000; MSFT has no cost.
    await expect(page.locator("#hero-total")).toHaveText("▲ Up $300.00 (11.11%) all time, on 2 of 3 stocks");
    await expect(page.locator("#vs .vs-i").first()).toHaveText("You +0.11%");
    // Biggest first.
    expect(await page.locator("#hold li").evaluateAll((ls) => ls.map((l) => l.dataset.sym))).toEqual(["AAPL", "TSLA", "MSFT"]);
    await expect(page.locator('#hold .chg[data-sym="TSLA"] .tag')).toHaveText("Tue");
    await expect(page.locator("#wl li")).toHaveCount(1);
    await expect(page.locator("#sort")).toBeHidden();

    // In dollars, a holding's change is what your shares made.
    await page.locator('#hold .chg[data-sym="AAPL"]').click();
    await expect(page.locator('#hold .chg[data-sym="AAPL"]')).toHaveText("▲ Up $20.00");
    await expect(page.locator('#hold .chg[data-sym="MSFT"]')).toHaveText("▼ Down $16.00");
    await expect(page.locator('#hold .chg[data-sym="AAPL"]')).toHaveAttribute("aria-label", "Apple up 1.01%, $20.00 on your 10 shares today. Tap to switch percent or dollars.");
    await expect(page.locator('#wl .chg[data-sym="NVDA"]')).toHaveText("▲ Up $6.00");

    // Each stock's page shows its share of the whole.
    await page.locator("#hold .wl-row", { hasText: "MSFT" }).click();
    await expect(cell(page, "weight").locator("b")).toHaveText("21.1%");
    await expect(cell(page, "cost")).toBeHidden();
    await expect(cell(page, "total")).toBeHidden();
    await page.goBack();
    await page.locator("#hold .wl-row", { hasText: "TSLA" }).click();
    await expect(cell(page, "day").locator(":scope > span")).toHaveText("Return on Tue");
    await expect(cell(page, "day").locator("b")).toHaveText("▼ Down $4.00 (0.40%)");
    await expect(cell(page, "total").locator("b")).toHaveText("▼ Down $200.00 (16.67%)");
  });

  test("editing a position: mistakes are explained, and a decimal comma works", async ({ page }) => {
    await openHome(page);
    await page.locator("#hold .wl-row", { hasText: "AAPL" }).click();
    await page.locator("#pg-pos").getByRole("button", { name: "Edit your AAPL position" }).click();
    await expect(page.locator("#pos-title")).toHaveText("Your AAPL shares");
    await expect(page.locator("#pos-shares")).toHaveValue("10");
    await expect(page.locator("#pos-cost")).toHaveValue("150");

    await page.locator("#pos-shares").fill("ten");
    await page.locator("#pos-form").getByRole("button", { name: "Save" }).click();
    await expect(page.locator("#pos-err")).toHaveText("Enter how many shares you own, like 10 or 2.5.");
    await expect(page.locator("#pos-shares")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#pos-shares")).toBeFocused();
    await expect(page.locator("#pos-hint")).toHaveText("Stays on this phone. The value follows live prices.");

    await page.locator("#pos-shares").fill("12,5");
    await expect(page.locator("#pos-err")).toBeHidden();
    await expect(page.locator("#pos-hint")).toHaveText("12.5 shares are worth $2,500.00 now.");
    await page.locator("#pos-cost").fill("-3");
    await page.locator("#pos-form").getByRole("button", { name: "Save" }).click();
    await expect(page.locator("#pos-err")).toHaveText("Enter what you paid per share, like 182.50, or leave it empty.");
    await page.locator("#pos-cost").fill("$160.00");
    await page.locator("#pos-form").getByRole("button", { name: "Save" }).click();
    await expect(page.locator("#pos-sheet")).toBeHidden();
    await expect(cell(page, "shares").locator("b")).toHaveText("12.5");
    await expect(cell(page, "value").locator("b")).toHaveText("$2,500.00");
    await expect(cell(page, "total").locator("b")).toHaveText("▲ Up $500.00 (25.00%)");
    // Focus goes back to the Edit button.
    await expect(page.locator("#pg-pos .pos-head .link")).toBeFocused();
    expect((await savedWatch(page)).find((w) => w.sym === "AAPL")).toEqual({ sym: "AAPL", name: "Apple", shares: 12.5, cost: 160 });
  });

  test("removing a position keeps the stock on the watchlist, and Undo brings it back", async ({ page }) => {
    await openHome(page);
    await page.locator("#hold .wl-row", { hasText: "AAPL" }).click();
    await page.locator("#pg-pos .pos-head .link").click();
    await page.locator("#pos-remove").click();
    await expect(page.locator("#pos-sheet")).toBeHidden();
    await expect(page.locator("#toast-msg")).toHaveText("AAPL removed from your holdings");
    await expect(page.locator("#pos-add")).toBeVisible();
    await expect(page.locator("#pg-watch")).toHaveText("Watching");
    expect((await savedWatch(page)).find((w) => w.sym === "AAPL")).toEqual({ sym: "AAPL", name: "Apple" });
    await page.goBack();
    await expect(page.locator('#wl li[data-sym="AAPL"]')).toBeVisible();
    await expect(page.locator("#hold li")).toHaveCount(2);
    await page.locator("#toast-act").click();
    await expect(page.locator('#hold li[data-sym="AAPL"]')).toBeVisible();
    await expect(page.locator('#wl li[data-sym="AAPL"]')).toHaveCount(0);
    expect((await savedWatch(page)).find((w) => w.sym === "AAPL")).toEqual({ sym: "AAPL", name: "Apple", shares: 10, cost: 150 });
  });
});

test.describe("held stocks on Home", () => {
  test.use({ seed: { fhkey: KEY, watch: holding({ MSFT: [1] }), wlSort: "mine" } });

  test("can't be swiped away, and keep their place when the watchlist is reordered", async ({ page }) => {
    await openHome(page);
    await expect(page.locator("#hold li .wl-del")).toHaveCount(0);
    await expect(page.locator("#hold li .wl-grip")).toHaveCount(0);
    const grip = page.locator('#wl li[data-sym="TSLA"] .wl-grip');
    await grip.focus();
    await page.keyboard.press("ArrowUp");
    await expect(page.locator("#toast-msg")).toHaveText("TSLA moved to 2 of 3");
    expect(await page.locator("#wl li").evaluateAll((ls) => ls.map((l) => l.dataset.sym))).toEqual(["AAPL", "TSLA", "NVDA"]);
    expect((await savedWatch(page)).map((w) => w.sym)).toEqual(["AAPL", "MSFT", "TSLA", "NVDA"]);
  });
});

test.describe("the holdings chart", () => {
  test.use({ seed: { fhkey: KEY, watch: holding({ AAPL: [10], MSFT: [1] }) } });
  // Quotes are Tuesday's close, so the trades pushed here start Wednesday from nothing.
  test.beforeEach(({ finnhub }) => { finnhub.quoteT = TUE_CLOSE; });

  test("follows today's trades, and scrubbing it moves the headline", async ({ page }) => {
    await openHome(page);
    await expect(page.locator("#hero-sub")).toHaveText("▲ Up $12.00 (0.50%) on Tue");
    await pushMinutes(page, "AAPL", 12);
    // AAPL 199 → 201.75 against Tuesday's $200 close; MSFT hasn't traded today and counts at $400.
    await expect(page.locator("#hero-val")).toHaveText("$2,417.50");
    await expect(page.locator("#hero-sub")).toHaveText("▲ Up $17.50 (0.73%) today");
    const chart = page.locator("#pf-chart");
    await expect(chart).toHaveAttribute("aria-label", "Value of your holdings. Today: 12 minutes recorded, from $2,390.00 at 10:00 AM to $2,417.50 at 10:11 AM New York time, previous close $2,400.00");
    await expect(chart).toHaveClass(/up/);
    await expect(chart.locator("path.ln")).toHaveAttribute("d", /^M[\d.]+ [\d.]+(L[\d.]+ [\d.]+){11}$/);
    // On Home the chart has no "recorded on this phone" line unless there's a gap to explain.
    await expect(page.locator("#pf-chart-note")).toBeHidden();

    await settled(page);
    const box = await chart.boundingBox();
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await expect(page.locator("#hero-val")).toHaveText("$2,390.00");
    await expect(page.locator("#hero-sub")).toHaveText("▼ Down $10.00 (0.42%) at 10:00 AM ET");
    await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2);
    await expect(page.locator("#hero-sub")).toHaveText("▲ Up $17.50 (0.73%) at 10:11 AM ET");
    await page.mouse.move(box.x + box.width / 2, box.y - 60);
    await expect(page.locator("#hero-sub")).toHaveText("▲ Up $17.50 (0.73%) today");
  });
});

/* Not assertions: pictures for a person to look at.
   SHOTS=/some/folder npx playwright test holdings --grep shots
   Playwright's WebKit screenshots inject a style element, so this one test runs without the CSP. */
test.describe("shots", () => {
  test.use({ bypassCSP: true, seed: { fhkey: KEY, watch: holding({ AAPL: [12, 168.4], MSFT: [3, 415], NVDA: [25, 96.1] }) } });

  test("shots", async ({ page }, info) => {
    test.skip(!process.env.SHOTS, "set SHOTS to a folder to save screenshots");
    const { nyWed } = require("./fixtures");
    const shot = (scheme, name) => page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${scheme}-${name}.png`, caret: "initial" });
    for (const scheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: scheme });
      await openHome(page);
      await expect.poll(() => page.evaluate(() => !!(window.__fakeWS.open() && window.__fakeWS.subs.size))).toBe(true);
      for (const [sym, base, slope] of [["AAPL", 197, 0.04], ["MSFT", 409, -0.13], ["NVDA", 114, 0.09], ["TSLA", 252, -0.02]]) {
        const trades = [];
        for (let i = 0; i < 60; i++) trades.push({ s: sym, p: base + slope * i + Math.sin(i / 4) * base * 0.002, t: nyWed(9, 30 + i) });
        for (let i = 0; i < 25; i++) trades.push({ s: sym, p: base + slope * (85 + i) + Math.cos(i / 3) * base * 0.002, t: nyWed(10, 35 + i) });
        await page.evaluate((t) => window.__fakeWS.push(t), trades);
      }
      await page.waitForTimeout(2300);
      await shot(scheme, "holdings-home");
      await page.locator("#v-home").evaluate((v) => v.scrollTo(0, 420));
      await shot(scheme, "holdings-home2");
      await page.locator("#hold .wl-row", { hasText: "NVDA" }).click();
      await expect(page.locator("#page")).toBeVisible();
      await page.waitForTimeout(400);
      await page.locator("#pg-pos").scrollIntoViewIfNeeded();
      await shot(scheme, "holdings-page");
      await page.locator("#pg-pos .pos-head .link").click();
      await page.waitForTimeout(400);
      await shot(scheme, "holdings-sheet");
      await page.goBack();
      await page.goBack();
      await expect(page.locator("#page")).toBeHidden();
    }
  });
});
