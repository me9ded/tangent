const { test, expect, openApp, nyWed } = require("./fixtures");

/* The iOS app (mobile/) runs this same page in Capacitor. These tests stand in for Capacitor and its
   plugins, recording what the page asks of them, so the app's own paths are covered without Xcode. */
function fakeCapacitor(display) {
  window.__cap = { notes: [], haptics: [], styles: [], asked: 0, listeners: {} };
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
      StatusBar: { setStyle: async (o) => { c.styles.push(o.style); } }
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
