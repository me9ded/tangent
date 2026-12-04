/* The background alert check's rules, apart from iOS: alerts.mjs connects them to Capacitor's Background
   Runner, and tests/unit/runner.test.mjs drives them. The alerts themselves follow js/alerts.js, the
   same rules as on screen. */
import { checkAll, cleanAlert, waiting } from "../../js/alerts.js";
import { nyParts } from "../../js/time.js";
import { usd } from "../../js/util.js";
import { notifId } from "../../js/native.js";
import { US_TICKER } from "../../js/search.js";

/** What the app handed over (JSON): { key, watch: [{ sym, alerts }] }, cleaned, keeping only stocks
    with alerts. null if it isn't that. */
export function parseState(text) {
  let o;
  try { o = JSON.parse(text); } catch (e) { return null; }
  if (!o || typeof o !== "object" || Array.isArray(o)) return null;
  const watch = (Array.isArray(o.watch) ? o.watch : [])
    .filter((w) => w && typeof w.sym === "string" && US_TICKER.test(w.sym))
    .map((w) => ({ sym: w.sym, alerts: (Array.isArray(w.alerts) ? w.alerts : []).map(cleanAlert).filter(Boolean) }))
    .filter((w) => w.alerts.length);
  return { key: typeof o.key === "string" ? o.key.trim() : "", watch };
}

/** Whether US stocks can trade at this moment: weekdays from 4:00 AM to 8:00 PM New York time, pre-market
    to after hours. Holidays slip through, but prices don't move then, so nothing goes off. */
export function tradingTime(ms) {
  const { wd, min } = nyParts(ms);
  return wd !== "Sat" && wd !== "Sun" && min >= 240 && min < 1200;
}

/** One background check at time `now`. Asks getQuote(sym) (a promise of Finnhub's quote, or null) about
    each stock with an alert that can still go off, one at a time until budgetMs runs out, and checks
    those alerts. Returns null when nothing changed, or:
    - state: the same state, with its alerts changed in place (for the next check);
    - changes: [{ sym, alert, fired, at }] for the app, which copies them onto its own alerts;
    - notes: the notifications to show, one per alert that went off. */
export async function check(state, getQuote, now, budgetMs = 20000) {
  if (!state || !state.key || !tradingTime(now)) return null;
  const today = nyParts(now).day, started = Date.now();
  const quotes = new Map();
  for (const w of state.watch) {
    if (!w.alerts.some((a) => waiting(a, today))) continue;
    if (Date.now() - started > budgetMs) break;
    let q = null;
    try { q = await getQuote(w.sym); } catch (e) {}
    if (q && Number.isFinite(q.c) && q.c > 0) quotes.set(w.sym, q);
  }
  const changed = checkAll(state.watch, (sym) => quotes.get(sym), now, today);
  if (!changed.length) return null;
  return {
    state,
    changes: changed.map((c) => ({ sym: c.sym, alert: c.alert, fired: c.fired, at: now })),
    notes: changed.filter((c) => c.fired).map((c) => ({ id: notifId(c.sym), title: c.fired, body: "Now " + usd(quotes.get(c.sym).c) }))
  };
}

/** The changes waiting for the app, with new ones added: the newest 100, as JSON. */
export function addChanges(text, more) {
  let old = [];
  try { old = JSON.parse(text || "[]"); } catch (e) {}
  return JSON.stringify([...(Array.isArray(old) ? old : []), ...more].slice(-100));
}
