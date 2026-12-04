const { test, expect, openApp, nyWed, KEY, SEED_WATCH } = require("./fixtures");

/* The iOS app (mobile/) runs this same page in Capacitor. These tests stand in for Capacitor and its
   plugins, recording what the page asks of them, so the app's own paths are covered without Xcode.
   opt: iOS's notification permission ("granted", "denied" or "prompt"), or { display, background,
   takeDelay }: what the background alert check "did" while Tangent was closed, and how long it takes
   to say so. */
function fakeCapacitor(opt) {
  const o = typeof opt === "string" ? { display: opt } : opt;
  let display = o.display;
  window.__cap = { notes: [], haptics: [], styles: [], asked: 0, listeners: {}, bg: [] };
  const c = window.__cap;
  window.Capacitor = {
    isNativePlatform: () => true,
    Plugins: {
      LocalNotifications: {
        checkPermissions: async () => ({ display }),
        requestPermissions: async () => { c.asked++; display = "granted"; return { display }; },
        schedule: async (o) => { c.notes.push(...o.notifications); return { notifications: o.notifications.map((n) => ({ id: n.id })) }; },
        addListener: (name, fn) => { c.listeners[name] = fn; return Promise.resolve({ remove: () => {} }); }
      },
      Haptics: {
        impact: async (o) => { c.haptics.push("impact:" + o.style); },
        notification: async (o) => { c.haptics.push("notification:" + o.type); }
      },
      StatusBar: { setStyle: async (o) => { c.styles.push(o.style); } },
      // Records what the page sends the background check, and answers "take" once with what it did.
      CapacitorBackgroundRunner: {
        dispatchEvent: async (e) => {
          c.bg.push(JSON.parse(JSON.stringify(e)));
          if (e.event !== "take") return {};
          if (o.takeDelay) await new Promise((res) => setTimeout(res, o.takeDelay));
          const changes = JSON.stringify(o.background || []);
          o.background = [];
          return { changes };
        },
        addListener: (name, fn) => { c.listeners[name] = fn; return Promise.resolve({ remove: () => {} }); }
      }
    }
  };
  // Like WKWebView: no web notifications, no app badge, and the page must not fall back to them.
  delete window.Notification;
  navigator.setAppBadge = async () => { throw new Error("no app badge in the iOS app"); };
  navigator.vibrate = () => { throw new Error("haptics should come from Capacitor"); };
  c.swRegistered = 0;
  if (window.ServiceWorkerContainer) ServiceWorkerContainer.prototype.register = async () => { c.swRegistered++; };
}
const cap = (page) => page.evaluate(() => window.__cap);
const trade = (page, s, p, min) => page.evaluate((t) => window.__fakeWS.push([t]), { s, p, t: nyWed(11, min) });

test("inside the iOS app: no service worker, no install offer, status bar follows the theme", async ({ page }) => {
  await page.addInitScript(fakeCapacitor, "prompt");
  await page.addInitScript(() => localStorage.setItem("tangent.theme", '"dark"'));
  await openApp(page);
  await page.waitForLoadState("load");
  await page.locator('.tabs [data-tab="settings"]').click();
  await expect(page.locator("#install")).toBeHidden();
  await page.locator('#theme input[value="light"]').check({ force: true });
  await page.locator('#theme input[value="system"]').check({ force: true });
  const c = await cap(page);
  expect(c.styles).toEqual(["DARK", "LIGHT", "DEFAULT"]);
  expect(c.swRegistered).toBe(0);
});

test("inside the iOS app: alerts ask iOS for notifications, then show one that opens the stock", async ({ page }) => {
  await page.addInitScript(fakeCapacitor, "prompt");
  await openApp(page);
  await page.locator('.tabs [data-tab="alerts"]').click();
  await expect(page.locator("#notif-state")).toHaveText("Alerts can also show as notifications, with a sound.");
  await page.locator("#notif-on").click();
  await expect(page.locator("#notif-state")).toHaveText("Alerts also show as notifications.");
  await expect(page.locator("#notif-on")).toBeHidden();
  expect((await cap(page)).asked).toBe(1);

  await page.locator('.tabs [data-tab="home"]').click();
  await page.locator("#wl .wl-row", { hasText: "AAPL" }).click();
  await page.locator("#alert-add").click();
  await page.locator("#alert-value").fill("201");
  await page.locator("#alert-form").getByRole("button", { name: "Set alert" }).click();
  await page.goBack();
  await expect.poll(() => page.evaluate(() => !!(window.__fakeWS.open() && window.__fakeWS.subs.size))).toBe(true);
  await trade(page, "AAPL", 201.25, 1);
  await expect(page.locator("#toast-msg")).toHaveText("AAPL rose above $201.00");

  const c = await cap(page);
  expect(c.notes).toHaveLength(1);
  expect(c.notes[0]).toMatchObject({ title: "AAPL rose above $201.00", body: "Now $201.25", extra: { sym: "AAPL" } });
  expect(Number.isInteger(c.notes[0].id)).toBe(true);
  expect(c.haptics).toEqual(["notification:WARNING"]);

  // Tapping the notification opens AAPL's page.
  await page.evaluate(() => window.__cap.listeners.localNotificationActionPerformed({ actionId: "tap", notification: { extra: { sym: "AAPL" } } }));
  await expect(page.locator("#pg-title")).toHaveText("AAPL");
});

test("inside the iOS app: notifications turned off in iPhone Settings", async ({ page }) => {
  await page.addInitScript(fakeCapacitor, "denied");
  await openApp(page);
  await page.locator('.tabs [data-tab="alerts"]').click();
  await expect(page.locator("#notif-state")).toHaveText("Notifications are off for Tangent. Turn them on in iPhone Settings, Notifications, Tangent.");
  await expect(page.locator("#notif-on")).toBeHidden();
});

/* ---------- alerts while Tangent is closed: the background check (mobile/runner/) ---------- */
const RUNNER = "io.github.me9ded.tangent.alerts";
const AAPL_ALERT = { id: "a1", kind: "above", value: 201, on: true, armed: true };
const WENT_OFF = [{ sym: "AAPL", alert: { ...AAPL_ALERT, on: false, armed: false, firedAt: nyWed(10, 30) }, fired: "AAPL rose above $201.00", at: nyWed(10, 30) }];
/** Tangent going to the background (true) or coming back (false), as the app sees it. */
const hidden = (page, h) => page.evaluate((h) => {
  Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (h ? "hidden" : "visible") });
  document.dispatchEvent(new Event("visibilitychange"));
}, h);

test.describe("the background check", () => {
  test.use({ seed: { fhkey: KEY, watch: SEED_WATCH.map((w) => (w.sym === "AAPL" ? { ...w, alerts: [AAPL_ALERT] } : w)) } });

  test("inside the iOS app: an alert that went off in the background shows in the log, and doesn't go off again", async ({ page }) => {
    await page.addInitScript(fakeCapacitor, { display: "granted", background: WENT_OFF });
    await openApp(page);
    const tab = page.locator('.tabs [data-tab="alerts"]');
    await expect(tab.locator(".tab-dot")).toBeVisible();
    // The price is past the line, but the alert already went off while Tangent was closed.
    await expect.poll(() => page.evaluate(() => !!(window.__fakeWS.open() && window.__fakeWS.subs.size))).toBe(true);
    await trade(page, "AAPL", 201.25, 1);
    await expect(page.locator('#wl .px[data-px="AAPL"]')).toHaveText("$201.25");
    await tab.click();
    await expect(page.locator("#alert-log .al-log-row")).toHaveCount(1);
    await expect(page.locator("#alert-log .al-log-row")).toContainText("AAPL rose above $201.00");
    await expect(page.locator(".al-list .al-row")).toContainText("Went off 10:30 AM ET");
    const c = await cap(page);
    expect(c.bg[0]).toEqual({ label: RUNNER, event: "take", details: {} });
    expect(c.notes).toEqual([]);
    expect(c.haptics).toEqual([]);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("tangent.watch")).find((w) => w.sym === "AAPL").alerts);
    expect(saved).toEqual([WENT_OFF[0].alert]);
  });

  test("inside the iOS app: Tangent hands its alerts to the background check on the way out, and asks on the way back", async ({ page }) => {
    await page.addInitScript(fakeCapacitor, "granted");
    await openApp(page);
    await hidden(page, true);
    await expect.poll(async () => (await cap(page)).bg.map((e) => e.event)).toEqual(["take", "save"]);
    const save = (await cap(page)).bg[1];
    expect(save.label).toBe(RUNNER);
    // Only the stocks with alerts, and the key to ask Finnhub with.
    expect(JSON.parse(save.details.state)).toEqual({ key: KEY, watch: [{ sym: "AAPL", alerts: [AAPL_ALERT] }] });
    await hidden(page, false);
    await expect.poll(async () => (await cap(page)).bg.map((e) => e.event)).toEqual(["take", "save", "take"]);
  });

  test("inside the iOS app: leaving again before the check has answered still hands over what it did", async ({ page }) => {
    await page.addInitScript(fakeCapacitor, { display: "granted", background: WENT_OFF, takeDelay: 2500 });
    await openApp(page);
    await hidden(page, true);
    await expect.poll(async () => (await cap(page)).bg.map((e) => e.event), { timeout: 6000 }).toEqual(["take", "save"]);
    // Not the alert as it was before Tangent heard: that would set it off again in the background.
    expect(JSON.parse((await cap(page)).bg[1].details.state).watch[0].alerts).toEqual([WENT_OFF[0].alert]);
  });

  test("inside the iOS app: tapping a notification from the background check opens the stock", async ({ page }) => {
    await page.addInitScript(fakeCapacitor, "granted");
    await openApp(page);
    const id = await page.evaluate(() => import("./js/native.js").then((m) => m.notifId("MSFT")));
    // An id that isn't one of your stocks does nothing.
    await page.evaluate(() => window.__cap.listeners.backgroundRunnerNotificationReceived({ actionTypeId: "", notificationId: -1 }));
    await page.evaluate((id) => window.__cap.listeners.backgroundRunnerNotificationReceived({ actionTypeId: "", notificationId: id }), id);
    await expect(page.locator("#pg-title")).toHaveText("MSFT");
  });
});

test("on the web there's no background check to talk to", async ({ page }) => {
  await openApp(page);
  await hidden(page, true);
  await hidden(page, false);
  await expect(page.locator('#wl .px[data-px="AAPL"]')).toHaveText("$200.00");
});
