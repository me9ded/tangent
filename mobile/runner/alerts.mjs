/* The iOS app's background alert check. iOS runs it now and then while Tangent is in the background,
   through Capacitor's Background Runner (configured in capacitor.config.json). It isn't the page: it
   has no DOM, no localStorage and no modules, and starts from scratch every time, so what it keeps is
   in CapacitorKV. It answers three events:
   - "save", from the app going to the background: the Finnhub key and the alerts, as JSON.
   - "check", from iOS: checks the alerts and shows a notification for each one that goes off.
   - "take", from the app coming back: what changed since, as JSON, which it then forgets.
   scripts/build-web.js bundles it, with what it imports from js/, into www/alerts-runner.js. The app's
   side is in js/ui/alerts.js. */
import { parseState, check, addChanges } from "./check.mjs";

const STATE = "tangent.bg.state", CHANGES = "tangent.bg.changes";
const FH = "https://finnhub.io/api/v1/quote";

function kvGet(k) {
  try { const v = CapacitorKV.get(k); return v && typeof v.value === "string" ? v.value : null; } catch (e) { return null; }
}
function kvSet(k, v) { try { CapacitorKV.set(k, v); } catch (e) {} }

/** Finnhub's quote for a stock, or null. Gives up after 8 seconds: iOS allows about 30 in all. */
async function quote(key, sym) {
  const late = new Promise((res) => setTimeout(() => res(null), 8000));
  try {
    const r = await Promise.race([fetch(FH + "?symbol=" + encodeURIComponent(sym) + "&token=" + encodeURIComponent(key)), late]);
    return r && r.ok ? await r.json() : null;
  } catch (e) { return null; }
}

addEventListener("save", (resolve, reject, args) => {
  const st = parseState(args && args.state);
  if (st) kvSet(STATE, JSON.stringify(st));
  resolve();
});

addEventListener("take", (resolve) => {
  const changes = kvGet(CHANGES) || "[]";
  try { CapacitorKV.remove(CHANGES); } catch (e) {}
  resolve({ changes });
});

// Always resolves: iOS doesn't schedule the next check after one that fails.
addEventListener("check", async (resolve) => {
  try {
    const state = parseState(kvGet(STATE));
    const r = await check(state, (sym) => quote(state.key, sym), Date.now());
    if (r) {
      kvSet(STATE, JSON.stringify(r.state));
      kvSet(CHANGES, addChanges(kvGet(CHANGES), r.changes));
      // A moment from now: a notification scheduled for this instant can arrive "in the past".
      const at = new Date(Date.now() + 1000);
      if (r.notes.length) {
        try { CapacitorNotifications.schedule(r.notes.map((n) => ({ ...n, scheduleAt: at }))); } catch (e) { console.warn("tangent: no notification: " + e); }
      }
    }
  } catch (e) { console.error("tangent: background check failed: " + e); }
  resolve();
});
