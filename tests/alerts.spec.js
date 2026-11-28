const { test, expect, openApp, settled, nyWed, KEY, SEED_WATCH } = require("./fixtures");

/* Stand-ins for what a phone does with an alert: notifications, the app badge, vibration and the
   screen wake lock, recorded so the tests can see them. */
function phoneStubs(permission) {
  window.__notes = [];
  window.__badge = [];
  window.__buzz = [];
  window.__wake = [];
  window.Notification = class { static requestPermission() { window.Notification.permission = "granted"; return Promise.resolve("granted"); } };
  window.Notification.permission = permission;
  if (window.ServiceWorkerContainer) ServiceWorkerContainer.prototype.getRegistration = async () => ({ showNotification: async (title, o) => { window.__notes.push({ title, body: o.body, sym: o.data.sym }); } });
  navigator.setAppBadge = async (n) => { window.__badge.push(n); };
  navigator.clearAppBadge = async () => { window.__badge.push(0); };
  navigator.vibrate = (p) => { window.__buzz.push(p); return true; };
  Object.defineProperty(navigator, "wakeLock", { configurable: true, value: { request: async (type) => { window.__wake.push(type); const s = new EventTarget(); s.release = async () => { window.__wake.push("release"); }; return s; } } });
}
const trade = (page, s, p, min) => page.evaluate((t) => window.__fakeWS.push([t]), { s, p, t: nyWed(11, min) });
const live = (page) => expect.poll(() => page.evaluate(() => !!(window.__fakeWS.open() && window.__fakeWS.subs.size))).toBe(true);
const savedAlerts = (page, sym) => page.evaluate((s) => (JSON.parse(localStorage.getItem("tangent.watch")).find((w) => w.sym === s) || {}).alerts, sym);
const recorded = (page, what) => page.evaluate((w) => window[w], what);
const rows = (page) => page.locator("#pg-alert-list .al-row");

test.describe("with notifications allowed", () => {
  test.beforeEach(async ({ page }) => { await page.addInitScript(phoneStubs, "granted"); });

  test("an alert set on a stock page goes off when the price crosses it", async ({ page }) => {
    await openApp(page);
    await page.locator("#wl .wl-row", { hasText: "AAPL" }).click();
    await expect(page.locator("#pg-alert-none")).toBeVisible();
    await page.locator("#alert-add").click();
    await expect(page.locator("#alert-title")).toHaveText("Alert for AAPL");
    await expect(page.locator("#alert-value")).toBeFocused();
    // A starting point 5% above today's price.
    await expect(page.locator("#alert-value")).toHaveValue("210.00");
    await expect(page.locator("#alert-hint")).toHaveText("AAPL is $200.00 now.");
    await page.locator("#alert-value").fill("201");
    await page.locator("#alert-form").getByRole("button", { name: "Set alert" }).click();
    await expect(page.locator("#alert-sheet")).toBeHidden();
    await expect(page.locator("#toast-msg")).toHaveText("AAPL alert set: rises above $201.00");
    await expect(rows(page)).toHaveText(["Rises above $201.00On"]);
    await expect(page.locator("#pg-alert-none")).toBeHidden();

    await page.goBack();
    await live(page);
    await trade(page, "AAPL", 200.5, 0);
    await expect(page.locator('#wl .px[data-px="AAPL"]')).toHaveText("$200.50");
    await trade(page, "AAPL", 201.25, 1);
    await expect(page.locator("#toast-msg")).toHaveText("AAPL rose above $201.00");
    expect(await recorded(page, "__notes")).toEqual([{ title: "AAPL rose above $201.00", body: "Now $201.25", sym: "AAPL" }]);
    expect(await recorded(page, "__buzz")).toHaveLength(1);
    // Cleared once on start (nothing new), then the count.
    expect(await recorded(page, "__badge")).toEqual([0, 1]);
    const tab = page.locator('.tabs [data-tab="alerts"]');
    await expect(tab.locator(".tab-dot")).toBeVisible();
    await expect(tab).toHaveAttribute("aria-label", "Alerts, 1 new");
    // Going off once: further gains don't repeat it.
    await trade(page, "AAPL", 203, 2);
    await expect(page.locator('#wl .px[data-px="AAPL"]')).toHaveText("$203.00");
    expect(await recorded(page, "__notes")).toHaveLength(1);

    // View opens the stock, where the alert says when it went off.
    await page.locator("#toast-act").click();
    await expect(page.locator("#pg-title")).toHaveText("AAPL");
    await expect(rows(page).locator("small")).toHaveText(/^Went off 11:0\d AM ET$/);
    await expect(rows(page).getByRole("button", { name: "Turn on again: AAPL rises above $201.00" })).toBeVisible();
    const [saved] = await savedAlerts(page, "AAPL");
    expect(saved).toMatchObject({ kind: "above", value: 201, on: false, armed: false });

    // Looking at the Alerts tab clears the badge.
    await page.goBack();
    await tab.click();
    await expect(tab.locator(".tab-dot")).toBeHidden();
    await expect(tab).not.toHaveAttribute("aria-label");
    expect(await recorded(page, "__badge")).toEqual([0, 1, 0]);
    await expect(page.locator("#alert-log .al-log-row span")).toHaveText(["AAPL rose above $201.00"]);
    await page.reload();
    await expect(page.locator('.tabs [data-tab="alerts"] .tab-dot')).toBeHidden();
  });

  test("a typed price carries between above and below, but doesn't become a percent", async ({ page }) => {
    await openApp(page);
    await page.locator("#wl .wl-row", { hasText: "AAPL" }).click();
    await page.locator("#alert-add").click();
    await page.locator("#alert-value").fill("205");
    await page.locator("#alert-kind label", { hasText: "Falls below" }).click();
    await expect(page.locator("#alert-value")).toHaveValue("205");
    await expect(page.locator("#alert-hint")).toHaveText("AAPL is $200.00 now. That's already below $205.00, so the alert waits for it to rise above first.");
    await page.locator("#alert-kind label", { hasText: "Moves" }).click();
    await expect(page.locator("#alert-value")).toHaveValue("5");
    await page.locator("#alert-value").fill("150");
    await page.locator("#alert-value").press("Enter");
    await expect(page.locator("#alert-err")).toHaveText("Enter a percent between 0 and 100, like 5.");
    await expect(page.locator("#alert-value")).toHaveAttribute("aria-invalid", "true");
    await page.locator("#alert-kind label", { hasText: "Rises above" }).click();
    await expect(page.locator("#alert-err")).toBeHidden();
    await expect(page.locator("#alert-value")).toHaveValue("210.00");
  });

  test("an alert set on the wrong side of the price waits for a real crossing", async ({ page }) => {
    await openApp(page);
    await page.locator("#wl .wl-row", { hasText: "AAPL" }).click();
    await page.locator("#alert-add").click();
    await page.locator("#alert-value").fill("190");
    await expect(page.locator("#alert-hint")).toHaveText("AAPL is $200.00 now. That's already above $190.00, so the alert waits for a dip below it first.");
    await page.locator("#alert-value").press("Enter");
    await expect(rows(page).locator("small")).toHaveText("Already above, waits for a dip");
    await live(page);
    await trade(page, "AAPL", 195, 0);
    await expect(page.locator("#pg-px")).toHaveText("$195.00");
    await trade(page, "AAPL", 189, 1);
    await expect(rows(page).locator("small")).toHaveText("On");
    expect(await recorded(page, "__notes")).toHaveLength(0);
    await trade(page, "AAPL", 191, 2);
    await expect(page.locator("#toast-msg")).toHaveText("AAPL rose above $190.00");
  });

  test("a daily move alert goes off once a day, and waits a day if the move already happened", async ({ page }) => {
    await openApp(page);
    // NVDA is already up 5.26% today.
    await page.locator("#wl .wl-row", { hasText: "NVDA" }).click();
    await page.locator("#alert-add").click();
    await page.locator('#alert-kind label', { hasText: "Moves" }).click();
    await expect(page.locator("#alert-value-lab")).toHaveText("Move in a day, up or down (%)");
    await expect(page.locator("#alert-value")).toHaveValue("5");
    await expect(page.locator("#alert-hint")).toHaveText("NVDA is up 5.26% today. It's already moved that much, so this starts with the next session.");
    await page.locator("#alert-form").getByRole("button", { name: "Set alert" }).click();
    await expect(rows(page)).toHaveText(["Moves 5% in a day" + "Starts with the next session"]);
    await page.goBack();

    // TSLA, down 0.40% so far: an alert for a 1.5% move either way.
    await page.locator("#wl .wl-row", { hasText: "TSLA" }).click();
    await page.locator("#alert-add").click();
    await page.locator('#alert-kind label', { hasText: "Moves" }).click();
    await page.locator("#alert-value").fill("1,5");
    await page.locator("#alert-value").press("Enter");
    await expect(rows(page).locator("small")).toHaveText("On, every trading day");
    await live(page);
    await trade(page, "TSLA", 247, 0);
    await expect(page.locator("#toast-msg")).toHaveText("TSLA is down 1.59% today");
    await expect(rows(page).locator("small")).toHaveText(/^Went off today, 11:0\d AM ET$/);
    await trade(page, "TSLA", 240, 1);
    await expect(page.locator("#pg-px")).toHaveText("$240.00");
    expect((await recorded(page, "__notes")).map((n) => n.title)).toEqual(["TSLA is down 1.59% today"]);
  });

  test("keeping the screen on is remembered", async ({ page }) => {
    await openApp(page);
    await page.locator('.tabs [data-tab="alerts"]').click();
    await expect(page.locator("#notif-state")).toHaveText("Alerts also show as notifications.");
    await expect(page.locator("#notif-on")).toBeHidden();
    const awake = page.getByRole("checkbox", { name: /Keep the screen on/ });
    await expect(awake).not.toBeChecked();
    await awake.check();
    expect(await recorded(page, "__wake")).toEqual(["screen"]);
    await page.reload();
    await expect(page.locator("#awake")).toBeChecked();
    await expect.poll(() => recorded(page, "__wake")).toEqual(["screen"]);
    await page.locator('.tabs [data-tab="alerts"]').click();
    await page.locator("#awake").uncheck();
    expect(await recorded(page, "__wake")).toEqual(["screen", "release"]);
  });
});

test("notifications can be turned on from the Alerts tab", async ({ page }) => {
  await page.addInitScript(phoneStubs, "default");
  await openApp(page);
  await page.locator('.tabs [data-tab="alerts"]').click();
  await expect(page.locator("#alerts-none")).toBeVisible();
  await expect(page.locator("#notif-state")).toHaveText("Alerts can also show as notifications, with a sound.");
  await page.locator("#notif-on").click();
  await expect(page.locator("#notif-state")).toHaveText("Alerts also show as notifications.");
  await expect(page.locator("#notif-on")).toBeHidden();
});

test.describe("with alerts set", () => {
  const ago = nyWed(10, 30);
  test.use({
    seed: {
      fhkey: KEY,
      watch: SEED_WATCH.map((w) => w.sym === "AAPL" ? { ...w, alerts: [{ id: "a1", kind: "above", value: 190, on: false, armed: false, firedAt: ago }] }
        : w.sym === "MSFT" ? { ...w, alerts: [{ id: "m1", kind: "move", value: 3 }, { id: "m2", kind: "below", value: 350, on: true, armed: true }] } : w),
      alertLog: [{ sym: "AAPL", text: "AAPL rose above $190.00", at: ago }]
    }
  });

  test("the Alerts tab lists them by stock; one can be turned on again, and removed with Undo", async ({ page }) => {
    await openApp(page);
    await page.locator('.tabs [data-tab="alerts"]').click();
    await expect(page.locator("#alerts-none")).toBeHidden();
    await expect(page.locator(".al-group .al-stock b")).toHaveText(["AAPL", "MSFT"]);
    await expect(page.locator(".al-group").first().locator(".al-row")).toHaveText(["Rises above $190.00Went off 10:30 AM ETTurn on again"]);
    await expect(page.locator(".al-group").nth(1).locator(".al-row small")).toHaveText(["On, every trading day", "On"]);
    await expect(page.locator("#alert-log .al-log-row")).toHaveText(["AAPL rose above $190.0010:30 AM ET"]);
    // Prices on the tab follow live trades.
    await live(page);
    await trade(page, "AAPL", 201.5, 0);
    await expect(page.locator(".al-stock .px").first()).toHaveText("$201.50");

    // AAPL is still above $190, so turned back on it waits for a dip.
    await page.getByRole("button", { name: "Turn on again: AAPL rises above $190.00" }).click();
    await expect(page.locator(".al-group").first().locator(".al-row small")).toHaveText("Already above, waits for a dip");
    expect((await savedAlerts(page, "AAPL"))[0]).toMatchObject({ on: true, armed: false });

    await page.getByRole("button", { name: "Remove alert: MSFT moves 3% in a day" }).click();
    await expect(page.locator("#toast-msg")).toHaveText("Alert removed");
    await expect(page.locator(".al-group").nth(1).locator(".al-row")).toHaveCount(1);
    await page.locator("#toast-act").click();
    await expect(page.locator(".al-group").nth(1).locator(".al-row small")).toHaveText(["On, every trading day", "On"]);
    expect((await savedAlerts(page, "MSFT")).map((a) => a.id)).toEqual(["m1", "m2"]);

    // The stock's own page shows the same alerts; its row there opens it.
    await page.locator(".al-stock", { hasText: "MSFT" }).click();
    await expect(rows(page)).toHaveCount(2);
    await page.goBack();
    await page.locator("#alert-log-clear").click();
    await expect(page.locator("#alert-log-sec")).toBeHidden();
  });

  test("removing a stock takes its alerts with it, and Undo brings them back", async ({ page }) => {
    await openApp(page);
    await page.locator("#wl .wl-row", { hasText: "MSFT" }).click();
    await page.locator("#pg-watch").click();
    await page.locator("#pg-watch").click();
    await expect(page.locator("#toast-msg")).toHaveText("MSFT removed with its 2 alerts");
    await page.locator("#toast-act").click();
    await expect(page.locator("#pg-watch")).toHaveText("Watching");
    expect((await savedAlerts(page, "MSFT")).map((a) => a.id)).toEqual(["m1", "m2"]);
  });
});

/* Not assertions: pictures for a person to look at.
   SHOTS=/some/folder npx playwright test alerts --grep shots */
test.describe("shots", () => {
  const ago = nyWed(10, 30);
  test.use({
    bypassCSP: true,
    seed: {
      fhkey: KEY,
      watch: SEED_WATCH.map((w) => w.sym === "AAPL" ? { ...w, alerts: [{ id: "a1", kind: "above", value: 190, on: false, armed: false, firedAt: ago }, { id: "a2", kind: "below", value: 180, on: true, armed: true }] }
        : w.sym === "MSFT" ? { ...w, alerts: [{ id: "m1", kind: "move", value: 3 }] } : w),
      alertLog: [{ sym: "AAPL", text: "AAPL rose above $190.00", at: ago }, { sym: "NVDA", text: "NVDA is up 5.12% today", at: nyWed(10, 4) }],
      alertsUnseen: 1
    }
  });

  test("shots", async ({ page }, info) => {
    test.skip(!process.env.SHOTS, "set SHOTS to a folder to save screenshots");
    await page.addInitScript(phoneStubs, "default");
    const shot = (scheme, name) => page.screenshot({ path: `${process.env.SHOTS}/${info.project.name}-${scheme}-${name}.png`, caret: "initial" });
    for (const scheme of ["light", "dark"]) {
      await page.emulateMedia({ colorScheme: scheme });
      await openApp(page);
      await settled(page);
      await shot(scheme, "alerts-home-dot");
      await page.locator('.tabs [data-tab="alerts"]').click();
      await page.waitForTimeout(200);
      await shot(scheme, "alerts-tab");
      await page.locator("#v-alerts").evaluate((v) => v.scrollTo(0, 9999));
      await shot(scheme, "alerts-tab2");
      await page.locator('.tabs [data-tab="home"]').click();
      await page.locator("#wl .wl-row", { hasText: "TSLA" }).click();
      await page.waitForTimeout(400);
      await page.locator("#pg-alerts").scrollIntoViewIfNeeded();
      await shot(scheme, "alerts-page");
      await page.locator("#alert-add").click();
      await page.locator('#alert-kind label', { hasText: "Falls below" }).click();
      await page.waitForTimeout(400);
      await shot(scheme, "alerts-sheet");
      await page.goBack();
      await page.goBack();
      // Something new again, for the next scheme's first picture.
      await page.evaluate(() => localStorage.setItem("tangent.alertsUnseen", "1"));
    }
  });
});
