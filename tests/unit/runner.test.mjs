import { test } from "node:test";
import assert from "node:assert/strict";
import { parseState, tradingTime, check, addChanges } from "../../mobile/runner/check.mjs";
import { notifId } from "../../js/native.js";

/* The iOS app's background alert check (mobile/runner/), apart from iOS. */
const ny = (day, h, m) => { const [y, mo, d] = day.split("-").map(Number); return Date.UTC(y, mo - 1, d, h + 5, m); }; // EST dates in Nov
const WED = "2026-11-25";
const quote = (c, dp = 0) => ({ c, dp, d: (c * dp) / 100, pc: c / (1 + dp / 100), t: ny(WED, 11, 0) / 1000 });
const state = () => parseState(JSON.stringify({
  key: " k1 ",
  watch: [
    { sym: "AAPL", alerts: [{ id: "a1", kind: "above", value: 210, on: true, armed: true }] },
    { sym: "MSFT", alerts: [{ id: "m1", kind: "move", value: 2 }] },
    { sym: "TSLA", alerts: [{ id: "t1", kind: "below", value: 200, on: false, armed: false }] }
  ]
}));

test("what the app hands over is cleaned", () => {
  const st = parseState(JSON.stringify({
    key: " k1 ",
    watch: [
      { sym: "AAPL", alerts: [{ id: "a1", kind: "above", value: 210, armed: true }, { id: "x", kind: "sideways", value: 1 }] },
      { sym: "BRK.B", alerts: [{ id: "b1", kind: "move", value: 3 }] },
      { sym: "NVDA", alerts: [] },
      { sym: "<script>", alerts: [{ id: "s1", kind: "move", value: 3 }] },
      { sym: "MSFT" },
      null
    ]
  }));
  assert.deepEqual(st, {
    key: "k1",
    watch: [
      { sym: "AAPL", alerts: [{ id: "a1", kind: "above", value: 210, on: true, armed: true }] },
      { sym: "BRK.B", alerts: [{ id: "b1", kind: "move", value: 3 }] }
    ]
  });
  assert.deepEqual(parseState(JSON.stringify({ watch: "no" })), { key: "", watch: [] });
  for (const bad of [null, undefined, "", "{", "[]", "42", '"text"']) assert.equal(parseState(bad), null);
});

test("it only checks while US stocks can trade", () => {
  assert.equal(tradingTime(ny(WED, 11, 0)), true);
  assert.equal(tradingTime(ny(WED, 4, 0)), true);
  assert.equal(tradingTime(ny(WED, 3, 59)), false);
  assert.equal(tradingTime(ny(WED, 19, 59)), true);
  assert.equal(tradingTime(ny(WED, 20, 0)), false);
  assert.equal(tradingTime(ny("2026-11-28", 11, 0)), false); // Saturday
  assert.equal(tradingTime(ny("2026-11-29", 11, 0)), false); // Sunday
});

test("a check asks only about alerts that can go off, and says what went off", async () => {
  const st = state(), asked = [];
  const quotes = { AAPL: quote(211.5, 0.7), MSFT: quote(390, -2.5), TSLA: quote(150, -9) };
  const r = await check(st, async (sym) => { asked.push(sym); return quotes[sym]; }, ny(WED, 11, 5));
  // TSLA's alert is off, so its price isn't needed.
  assert.deepEqual(asked, ["AAPL", "MSFT"]);
  assert.equal(r.state, st);
  assert.deepEqual(st.watch[0].alerts[0], { id: "a1", kind: "above", value: 210, on: false, armed: false, firedAt: ny(WED, 11, 5) });
  assert.deepEqual(r.changes.map((c) => [c.sym, c.alert.id, c.fired, c.at]), [
    ["AAPL", "a1", "AAPL rose above $210.00", ny(WED, 11, 5)],
    ["MSFT", "m1", "MSFT is down 2.50% today", ny(WED, 11, 5)]
  ]);
  assert.deepEqual(r.notes, [
    { id: notifId("AAPL"), title: "AAPL rose above $210.00", body: "Now $211.50" },
    { id: notifId("MSFT"), title: "MSFT is down 2.50% today", body: "Now $390.00" }
  ]);
  // The next check has nothing left to do: both went off, and the move alert waits for tomorrow.
  asked.length = 0;
  assert.equal(await check(st, async (sym) => { asked.push(sym); return quotes[sym]; }, ny(WED, 11, 20)), null);
  assert.deepEqual(asked, []);
});

test("a check without a key, outside trading hours, or with no news does nothing", async () => {
  let asked = 0;
  const getQuote = async () => { asked++; return quote(200); };
  const noKey = state();
  noKey.key = "";
  assert.equal(await check(noKey, getQuote, ny(WED, 11, 0)), null);
  assert.equal(await check(state(), getQuote, ny("2026-11-28", 11, 0)), null);
  assert.equal(await check(null, getQuote, ny(WED, 11, 0)), null);
  assert.equal(asked, 0);
  assert.equal(await check(state(), getQuote, ny(WED, 11, 0)), null);
  assert.equal(asked, 2);
});

test("a stock whose price doesn't come is skipped; the time limit stops the asking", async () => {
  const st = state();
  const r = await check(st, async (sym) => { if (sym === "AAPL") throw new Error("offline"); return quote(390, -2.5); }, ny(WED, 11, 0));
  assert.deepEqual(r.changes.map((c) => c.sym), ["MSFT"]);
  assert.equal(st.watch[0].alerts[0].on, true);

  const asked = [];
  const slow = async (sym) => { asked.push(sym); await new Promise((res) => setTimeout(res, 40)); return quote(200); };
  await check(state(), slow, ny(WED, 11, 0), 10);
  assert.deepEqual(asked, ["AAPL"]);
});

test("changes wait for the app, the newest 100", () => {
  const one = (i) => ({ sym: "AAPL", alert: { id: "a" + i }, fired: null, at: i });
  assert.deepEqual(JSON.parse(addChanges(null, [one(1)])), [one(1)]);
  assert.deepEqual(JSON.parse(addChanges(JSON.stringify([one(1)]), [one(2)])), [one(1), one(2)]);
  assert.deepEqual(JSON.parse(addChanges("not json", [one(3)])), [one(3)]);
  const many = JSON.parse(addChanges(JSON.stringify(Array.from({ length: 99 }, (_, i) => one(i))), [one(99), one(100)]));
  assert.equal(many.length, 100);
  assert.equal(many[0].at, 1);
  assert.equal(many[99].at, 100);
});
