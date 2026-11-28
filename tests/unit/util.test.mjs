import { test } from "node:test";
import assert from "node:assert/strict";
import { usd, pct, signedUsd, cleanName, initials, compact, dateLabel } from "../../js/util.js";

test("money and percentages", () => {
  assert.equal(usd(1234.5), "$1,234.50");
  assert.equal(usd(0.1), "$0.10");
  assert.equal(usd(NaN), "–");
  assert.equal(usd(undefined), "–");
  assert.equal(pct(1.2345), "+1.23%");
  assert.equal(pct(-1.235), "−1.24%");
  assert.equal(pct(0), "0.00%");
  assert.equal(signedUsd(-8), "−$8.00");
  assert.equal(signedUsd(2), "+$2.00");
});

test("company names are tidied", () => {
  assert.equal(cleanName("BERKSHIRE HATHAWAY INC-CL B"), "Berkshire Hathaway");
  assert.equal(cleanName("ADVANCED MICRO DEVICES"), "Advanced Micro Devices");
  assert.equal(cleanName("TAIWAN SEMICONDUCTOR-SP ADR"), "Taiwan Semiconductor");
  assert.equal(cleanName(""), "");
});

test("initials for the logo placeholder", () => {
  assert.equal(initials("Meta Platforms"), "MP");
  assert.equal(initials("Apple"), "A");
  assert.equal(initials(""), "?");
});

test("big numbers are shown to three figures", () => {
  assert.equal(compact(3.1234e12), "3.12T");
  assert.equal(compact(812.4e9), "812B");
  assert.equal(compact(45.31e6), "45.3M");
  assert.equal(compact(7.5e3), "7.50K");
  assert.equal(compact(999.7e9), "1.00T");
  assert.equal(compact(-2.5e9), "−2.50B");
  assert.equal(compact(950), "950");
  assert.equal(compact(NaN), "–");
});

test("dates read like Jul 3, 2026", () => {
  assert.equal(dateLabel("2026-07-03"), "Jul 3, 2026");
  assert.equal(dateLabel("1980-12-12"), "Dec 12, 1980");
  assert.equal(dateLabel("soon"), "");
  assert.equal(dateLabel(null), "");
});
