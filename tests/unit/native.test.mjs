import { test } from "node:test";
import assert from "node:assert/strict";
import { isNative, plugin, notifId, buzz, statusBarFor } from "../../js/native.js";

const app = (plugins = {}, native = true) => ({ Capacitor: { isNativePlatform: () => native, Plugins: plugins } });

test("on the web there's no app and no plugins", () => {
  assert.equal(isNative({}), false);
  assert.equal(plugin("Haptics", {}), null);
  // Capacitor's web build says it isn't native; plugins stay off.
  assert.equal(isNative(app({ Haptics: {} }, false)), false);
  assert.equal(plugin("Haptics", app({ Haptics: {} }, false)), null);
});

test("inside the iOS app, plugins come from Capacitor", () => {
  const h = {};
  assert.equal(isNative(app({ Haptics: h })), true);
  assert.equal(plugin("Haptics", app({ Haptics: h })), h);
  assert.equal(plugin("Missing", app({ Haptics: h })), null);
});

test("notification ids are positive 32-bit integers, one per symbol", () => {
  for (const s of ["AAPL", "BRK.B", "MSFT", "A", "GOOGL"]) {
    const id = notifId(s);
    assert.ok(Number.isInteger(id) && id > 0 && id <= 0x7fffffff, s + " → " + id);
    assert.equal(notifId(s), id);
  }
  assert.notEqual(notifId("AAPL"), notifId("MSFT"));
});

test("buzz uses haptics in the app and vibrate on the web", () => {
  const calls = [];
  buzz("alert", app({ Haptics: { notification: (o) => calls.push(["n", o.type]), impact: (o) => calls.push(["i", o.style]) } }));
  buzz("tick", app({ Haptics: { notification: () => {}, impact: (o) => calls.push(["i", o.style]) } }));
  buzz("alert", { navigator: { vibrate: (p) => calls.push(["v", p]) } });
  buzz("tick", { navigator: { vibrate: (p) => calls.push(["v", p]) } });
  buzz("tick", {}); // nothing to buzz with: no error
  assert.deepEqual(calls, [["n", "WARNING"], ["i", "LIGHT"], ["v", [90, 60, 90]], ["v", 8]]);
});

test("the status bar follows a forced theme", () => {
  const styles = [];
  const g = app({ StatusBar: { setStyle: (o) => { styles.push(o.style); return Promise.resolve(); } } });
  statusBarFor("dark", g);
  statusBarFor("light", g);
  statusBarFor("system", g);
  statusBarFor("dark", {}); // web: nothing
  assert.deepEqual(styles, ["DARK", "LIGHT", "DEFAULT"]);
});
