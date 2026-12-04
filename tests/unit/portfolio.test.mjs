import { test } from "node:test";
import assert from "node:assert/strict";
import { summarize, valueSeries, cleanPosition, MAX_SHARES } from "../../js/portfolio.js";

const ny = (day, h, m) => { const [y, mo, d] = day.split("-").map(Number); return Date.UTC(y, mo - 1, d, h + 5, m); }; // EST dates in Nov
const TUE = "2026-11-24", WED = "2026-11-25";
const QUOTES = {
  AAPL: { c: 200, d: 2, t: ny(WED, 10, 59) / 1000 },
  MSFT: { c: 400, d: -8, t: ny(WED, 10, 59) / 1000 },
  // Hasn't traded today: its numbers are Tuesday's.
  TSLA: { c: 250, d: -1, t: ny(TUE, 16, 0) / 1000 }
};
const quoteOf = (s) => QUOTES[s];
const close = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, a + " ≠ " + b);

test("value and today's change add up across positions", () => {
  const t = summarize([{ sym: "AAPL", shares: 10 }, { sym: "MSFT", shares: 2 }], quoteOf, WED);
  assert.equal(t.value, 2800);
  assert.equal(t.dayGain, 4);
  // Measured against yesterday's value: 2800 − 4.
  close(t.dayPct, (4 / 2796) * 100);
  assert.deepEqual(t.rows.map((r) => r.weight), [2000 / 2800, 800 / 2800]);
  assert.equal(t.gain, null);
  assert.equal(t.costed, 0);
});

test("a stock that hasn't traded today adds to the value but not to today's change", () => {
  const t = summarize([{ sym: "AAPL", shares: 10 }, { sym: "TSLA", shares: 4 }], quoteOf, WED);
  assert.equal(t.value, 3000);
  assert.equal(t.dayGain, 20);
  close(t.dayPct, (20 / 2980) * 100);
  assert.equal(t.rows[1].dayGain, null);
  // On Tuesday's terms, TSLA is the one that counts.
  assert.equal(summarize([{ sym: "TSLA", shares: 4 }], quoteOf, TUE).dayGain, -4);
});

test("total return counts only positions with a cost", () => {
  const t = summarize([{ sym: "AAPL", shares: 10, cost: 150 }, { sym: "MSFT", shares: 2 }, { sym: "TSLA", shares: 4, cost: 300 }], quoteOf, WED);
  assert.equal(t.costed, 2);
  // Paid 1500 + 1200, worth 2000 + 1000.
  assert.equal(t.gain, 300);
  close(t.gainPct, (3000 / 2700 - 1) * 100);
  assert.equal(t.rows[0].gain, 500);
  close(t.rows[0].gainPct, (200 / 150 - 1) * 100);
  assert.equal(t.rows[2].gain, -200);
  assert.equal(t.rows[1].gain, null);
});

test("a position without a price is counted as missing, not as zero", () => {
  const t = summarize([{ sym: "AAPL", shares: 1 }, { sym: "NEWCO", shares: 5 }], quoteOf, WED);
  assert.equal(t.missing, 1);
  assert.equal(t.value, 200);
  assert.equal(t.rows[1].value, null);
  assert.equal(t.rows[1].weight, null);
  const none = summarize([{ sym: "NEWCO", shares: 5 }], quoteOf, WED);
  assert.equal(none.value, 0);
  assert.equal(none.dayGain, null);
  assert.equal(none.dayPct, null);
});

test("the value through the day carries each stock's last price forward", () => {
  const pts = valueSeries([
    { shares: 10, pts: [[570, 197], [600, 199], [602, 201]] },
    // Recorded from 10:01 only: before that it counts at its first price.
    { shares: 2, pts: [[601, 400], [603, 402]] }
  ], 50);
  assert.deepEqual(pts, [
    [570, 50 + 1970 + 800], [600, 50 + 1990 + 800], [601, 50 + 1990 + 800], [602, 50 + 2010 + 800], [603, 50 + 2010 + 804]
  ]);
  assert.deepEqual(valueSeries([{ shares: 0.1, pts: [[570, 33.33]] }]), [[570, 3.33]]);
  assert.deepEqual(valueSeries([{ shares: 1, pts: [] }], 10), []);
});

test("stored positions are cleaned", () => {
  assert.deepEqual(cleanPosition(10, 150), { shares: 10, cost: 150 });
  assert.deepEqual(cleanPosition(2.5), { shares: 2.5, cost: undefined });
  assert.deepEqual(cleanPosition(2.5, -3), { shares: 2.5, cost: undefined });
  assert.equal(cleanPosition(0, 150), null);
  assert.equal(cleanPosition("10", 150), null);
  assert.equal(cleanPosition(MAX_SHARES * 2), null);
  assert.equal(cleanPosition(NaN), null);
});
