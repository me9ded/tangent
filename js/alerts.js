/* Price alerts: the rules, without the page (the unit tests drive them). An alert lives on its stock's
   watchlist entry, as { id, kind, value, ... }:
   - "above" / "below" a price: goes off once when the price crosses it, then stays off until it's
     turned on again. It arms only after the price has been on the other side, so an alert set on
     the wrong side of the line waits for a real crossing instead of going off at once.
   - "move": goes off at most once a session day, when that day's change reaches ±value percent.
     Only today's numbers count, so opening Tangent never announces an older day's move. */
import { usd } from "./util.js";
import { sessionDay } from "./quote.js";

export const MAX_ALERTS = 50;
export const MAX_MOVE = 100;
const KINDS = ["above", "below", "move"];

/** Whether the alert's condition holds for this quote. */
export const holds = (a, q) => !!(q && q.c > 0) && (a.kind === "above" ? q.c >= a.value : a.kind === "below" ? q.c <= a.value : Number.isFinite(q.dp) && Math.abs(q.dp) >= a.value);

/** A stored alert, cleaned, or null. */
export function cleanAlert(a) {
  if (!a || typeof a.id !== "string" || !KINDS.includes(a.kind) || !(typeof a.value === "number" && a.value > 0 && a.value < 1e7)) return null;
  if (a.kind === "move" && a.value > MAX_MOVE) return null;
  const o = { id: a.id, kind: a.kind, value: a.value };
  if (a.kind === "move") { if (typeof a.firedDay === "string") o.firedDay = a.firedDay; }
  else { o.on = a.on !== false; o.armed = !!a.armed; }
  if (Number.isFinite(a.firedAt)) o.firedAt = a.firedAt;
  return o;
}

/** A new alert. `waits` says its condition already holds, so it won't go off right away: a price
    alert waits for the price to cross back first, a move alert starts with the next session. */
export function newAlert(id, kind, value, q, today) {
  const a = { id, kind, value };
  const waits = holds(a, q) && (kind !== "move" || sessionDay(q) === today);
  if (kind === "move") { if (waits) a.firedDay = today; }
  else { a.on = true; a.armed = !!(q && q.c > 0) && !waits; }
  return { alert: a, waits };
}

/** Turns a price alert that went off back on. Returns true if it waits (the price is still past it). */
export function rearm(a, q) {
  a.on = true;
  a.armed = !!(q && q.c > 0) && !holds(a, q);
  return !a.armed;
}

/** Checks an alert against the latest quote, changing it in place. Returns "fired" when it goes off
    now, "changed" when it only armed (worth saving), or null. */
export function checkAlert(a, q, now, today) {
  if (!(q && q.c > 0)) return null;
  if (a.kind === "move") {
    const day = sessionDay(q);
    if (day !== today || a.firedDay === day || !holds(a, q)) return null;
    a.firedDay = day;
    a.firedAt = now;
    return "fired";
  }
  if (!a.on) return null;
  if (!holds(a, q)) {
    if (a.armed) return null;
    a.armed = true;
    return "changed";
  }
  if (!a.armed) return null;
  a.on = false;
  a.armed = false;
  a.firedAt = now;
  return "fired";
}

/** Checks every alert in a list of { sym, alerts } against the latest quotes (quoteOf(sym) gives one),
    changing them in place. Returns what changed, in list order: [{ sym, alert, fired }], with fired
    as firedText for an alert that went off now, or null for one that only armed. The page runs this
    on every price; the iOS app also runs it in the background (mobile/runner/). */
export function checkAll(list, quoteOf, now, today) {
  const out = [];
  for (const w of list) {
    for (const a of w.alerts || []) {
      const q = quoteOf(w.sym);
      const r = checkAlert(a, q, now, today);
      if (r) out.push({ sym: w.sym, alert: a, fired: r === "fired" ? firedText(w.sym, a, q) : null });
    }
  }
  return out;
}

/** Whether an alert can still do something today: a price alert that's on, or a move alert that
    hasn't gone off this session day. The background check only asks for these stocks' prices. */
export const waiting = (a, today) => (a.kind === "move" ? a.firedDay !== today : a.on !== false);

/** Copies onto an alert in the list what happened to it elsewhere (the background check): whether
    it's on and armed, and when it went off. Only the same alert changes: same stock, id, kind and
    value. Returns that alert, or null. */
export function adopt(list, sym, seen) {
  const s = cleanAlert(seen);
  const w = s ? list.find((x) => x.sym === sym) : null;
  const a = w ? (w.alerts || []).find((x) => x.id === s.id) : null;
  if (!a || a.kind !== s.kind || a.value !== s.value) return null;
  if (s.kind === "move") { if (s.firedDay) a.firedDay = s.firedDay; }
  else { a.on = s.on; a.armed = s.armed; }
  if (s.firedAt) a.firedAt = s.firedAt;
  return a;
}

const pctNum = (v) => String(Math.round(v * 100) / 100);
/** "Rises above $210.00", "Falls below $190.00", "Moves 5% in a day". */
export function describeAlert(a) {
  if (a.kind === "above") return "Rises above " + usd(a.value);
  if (a.kind === "below") return "Falls below " + usd(a.value);
  return "Moves " + pctNum(a.value) + "% in a day";
}
/** What happened, for the toast, the notification and the log: "AAPL rose above $210.00". */
export function firedText(sym, a, q) {
  if (a.kind === "above") return sym + " rose above " + usd(a.value);
  if (a.kind === "below") return sym + " fell below " + usd(a.value);
  return sym + (q && q.dp < 0 ? " is down " : " is up ") + Math.abs(q ? q.dp : 0).toFixed(2) + "% today";
}
