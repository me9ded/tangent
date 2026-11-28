import { test } from "node:test";
import assert from "node:assert/strict";
import { usd, pct, signedUsd, cleanName, initials, compact, dateLabel, parseAmount, shareNum, sharesLabel } from "../../js/util.js";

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

test("typed amounts read the way the person meant them", () => {
  for (const [text, want] of [
    ["10", 10], ["2.5", 2.5], [" 2.5 ", 2.5], ["$182.50", 182.5], ["1,234.50", 1234.5], ["1,234", 1234], ["1,234,567", 1234567],
    // A comma with one or two decimals after it can only be a decimal comma.
    ["12,5", 12.5], ["0.125", 0.125], [".5", 0.5], ["5.", 5]
  ]) assert.equal(parseAmount(text, "."), want, text);
  for (const text of ["", "abc", "-5", "1e3", "1.2.3", "1,23,4", "1,234.5,6", "2..5", "$", "."]) assert.ok(Number.isNaN(parseAmount(text, ".")), text);
});

test("on a phone with a decimal comma, a comma is the decimal point", () => {
  for (const [text, want] of [
    ["2,5", 2.5], ["1,234", 1.234], ["1.234,5", 1234.5], ["1 234,5", 1234.5], ["1\u202f234,5", 1234.5], ["1.234", 1234],
    // A habit-typed decimal point still works when it can't be grouping.
    ["2.5", 2.5], ["0.125", 0.125]
  ]) assert.equal(parseAmount(text, ","), want, text);
});

test("share counts show up to six decimals", () => {
  assert.equal(shareNum(10), "10");
  assert.equal(shareNum(2.5), "2.5");
  assert.equal(shareNum(1234.125), "1,234.125");
  assert.equal(shareNum(0.1234567), "0.123457");
  assert.equal(sharesLabel(1), "1 share");
  assert.equal(sharesLabel(0.5), "0.5 shares");
});
