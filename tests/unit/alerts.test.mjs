import { test } from "node:test";
import assert from "node:assert/strict";
import { newAlert, checkAlert, rearm, cleanAlert, describeAlert, firedText, holds } from "../../js/alerts.js";

const ny = (day, h, m) => { const [y, mo, d] = day.split("-").map(Number); return Date.UTC(y, mo - 1, d, h + 5, m); }; // EST dates in Nov
const TUE = "2026-11-24", WED = "2026-11-25";
const q = (c, dp = 0, day = WED) => ({ c, dp, d: (c * dp) / 100, t: ny(day, 11, 0) / 1000 });

test("an alert above the price goes off once, when the price crosses it", () => {
  const { alert: a, waits } = newAlert("a1", "above", 210, q(200), WED);
  assert.equal(waits, false);
  assert.equal(a.armed, true);
  assert.equal(checkAlert(a, q(209.99), 1, WED), null);
  assert.equal(checkAlert(a, q(210), 2, WED), "fired");
  assert.equal(a.on, false);
  assert.equal(a.firedAt, 2);
  // Off until turned on again, however far the price goes.
  assert.equal(checkAlert(a, q(200), 3, WED), null);
  assert.equal(checkAlert(a, q(220), 4, WED), null);
});

test("an alert set on the wrong side waits for a real crossing", () => {
  const { alert: a, waits } = newAlert("a1", "above", 190, q(200), WED);
  assert.equal(waits, true);
  assert.equal(checkAlert(a, q(201), 1, WED), null);
  assert.equal(checkAlert(a, q(189), 2, WED), "changed");
  assert.equal(checkAlert(a, q(188), 3, WED), null);
  assert.equal(checkAlert(a, q(191), 4, WED), "fired");
});

test("a below alert, and turning one back on", () => {
  const { alert: a } = newAlert("b1", "below", 190, q(200), WED);
  assert.equal(checkAlert(a, q(189.5), 1, WED), "fired");
  // Still below: turned back on, it waits for the price to come back up first.
  assert.equal(rearm(a, q(185)), true);
  assert.equal(checkAlert(a, q(186), 2, WED), null);
  assert.equal(checkAlert(a, q(195), 3, WED), "changed");
  assert.equal(checkAlert(a, q(190), 4, WED), "fired");
  assert.equal(rearm(a, q(200)), false);
  assert.equal(a.armed, true);
});

test("without a price yet, a new alert arms on the first one on its side", () => {
  const { alert: a, waits } = newAlert("a1", "above", 210, undefined, WED);
  assert.equal(waits, false);
  assert.equal(a.armed, false);
  assert.equal(checkAlert(a, undefined, 1, WED), null);
  assert.equal(checkAlert(a, q(215), 2, WED), null);
  assert.equal(checkAlert(a, q(205), 3, WED), "changed");
  assert.equal(checkAlert(a, q(211), 4, WED), "fired");
});

test("a move alert goes off at most once a day, on today's numbers only", () => {
  const { alert: a, waits } = newAlert("m1", "move", 5, q(200, 1), WED);
  assert.equal(waits, false);
  assert.equal(checkAlert(a, q(210, 4.99), 1, WED), null);
  assert.equal(checkAlert(a, q(189, -5.2), 2, WED), "fired");
  assert.equal(a.firedDay, WED);
  assert.equal(checkAlert(a, q(180, -10), 3, WED), null);
  // Tuesday's big move, seen on Wednesday morning, isn't news.
  const b = newAlert("m2", "move", 5, undefined, WED).alert;
  assert.equal(checkAlert(b, q(220, 8, TUE), 4, WED), null);
  // The next day it can go off again.
  assert.equal(checkAlert(a, q(230, 6, "2026-11-26"), 5, "2026-11-26"), "fired");
});

test("a move alert set after today's move starts with the next session", () => {
  const { alert: a, waits } = newAlert("m1", "move", 5, q(212, 6), WED);
  assert.equal(waits, true);
  assert.equal(a.firedDay, WED);
  assert.equal(checkAlert(a, q(214, 7), 1, WED), null);
  // Yesterday's numbers on a new day (before its first trade) don't count against it.
  assert.equal(newAlert("m2", "move", 5, q(212, 6, TUE), WED).waits, false);
});

test("stored alerts are cleaned", () => {
  assert.deepEqual(cleanAlert({ id: "a", kind: "above", value: 210, armed: true }), { id: "a", kind: "above", value: 210, on: true, armed: true });
  assert.deepEqual(cleanAlert({ id: "a", kind: "below", value: 5, on: false, firedAt: 9 }), { id: "a", kind: "below", value: 5, on: false, armed: false, firedAt: 9 });
  assert.deepEqual(cleanAlert({ id: "m", kind: "move", value: 5, firedDay: WED, on: true }), { id: "m", kind: "move", value: 5, firedDay: WED });
  for (const bad of [null, { id: "a", kind: "sideways", value: 1 }, { id: "a", kind: "above", value: -1 }, { id: "a", kind: "above", value: "210" }, { kind: "above", value: 1 }, { id: "m", kind: "move", value: 101 }]) assert.equal(cleanAlert(bad), null);
});

test("alerts read plainly", () => {
  assert.equal(describeAlert({ kind: "above", value: 210 }), "Rises above $210.00");
  assert.equal(describeAlert({ kind: "below", value: 1234.5 }), "Falls below $1,234.50");
  assert.equal(describeAlert({ kind: "move", value: 2.5 }), "Moves 2.5% in a day");
  assert.equal(firedText("AAPL", { kind: "above", value: 210 }, q(211)), "AAPL rose above $210.00");
  assert.equal(firedText("AAPL", { kind: "below", value: 190 }, q(189)), "AAPL fell below $190.00");
  assert.equal(firedText("AAPL", { kind: "move", value: 5 }, q(189, -5.214)), "AAPL is down 5.21% today");
  assert.equal(firedText("AAPL", { kind: "move", value: 5 }, q(212, 6)), "AAPL is up 6.00% today");
  assert.equal(holds({ kind: "move", value: 5 }, { c: 1, dp: NaN }), false);
});
