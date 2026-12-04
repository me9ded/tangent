// Runs the bundled background check (www/alerts-runner.js, from npm run build) the way Capacitor's
// Background Runner does: in a bare context with only the runner's globals (no window, document,
// localStorage or modules), with stand-ins for Finnhub, CapacitorKV and CapacitorNotifications.
// Fails if the bundle needs anything else, or if save, check and take don't work together.
//   node scripts/check-runner.js
const assert = require("assert/strict");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const file = path.join(__dirname, "..", "www", "alerts-runner.js");
if (!fs.existsSync(file)) { console.error("No www/alerts-runner.js: run npm run build first."); process.exit(1); }
const code = fs.readFileSync(file, "utf8");

// Wednesday Nov 25 2026, 11:05 AM in New York (EST), and the Saturday after.
const WED = Date.UTC(2026, 10, 25, 16, 5), SAT = Date.UTC(2026, 10, 28, 16, 5);
const QUOTES = { AAPL: { c: 211.5, d: 1.5, dp: 0.7143, pc: 210 }, MSFT: { c: 396, d: -4, dp: -1, pc: 400 } };

function runner(now) {
  const handlers = {}, kv = new Map(), notes = [], fetched = [];
  const ctx = vm.createContext({
    console,
    setTimeout, clearTimeout, setInterval, clearInterval,
    addEventListener: (name, fn) => { handlers[name] = fn; },
    CapacitorKV: {
      get: (k) => (kv.has(k) ? { value: kv.get(k) } : null),
      set: (k, v) => { assert.equal(typeof v, "string", "CapacitorKV only stores strings"); kv.set(k, v); },
      remove: (k) => { kv.delete(k); }
    },
    CapacitorNotifications: { schedule: (list) => { assert.ok(Array.isArray(list), "schedule takes an array"); notes.push(...list); } },
    fetch: async (url) => {
      fetched.push(url);
      const sym = /[?&]symbol=([^&]+)/.exec(url)[1];
      return { ok: true, status: 200, json: async () => ({ ...QUOTES[decodeURIComponent(sym)], t: Math.floor(WED / 1000) - 60 }) };
    }
  });
  vm.runInContext("Date.now = () => " + now + ";", ctx);
  vm.runInContext(code, ctx, { filename: "alerts-runner.js" });
  const dispatch = (event, args) => new Promise((resolve, reject) => handlers[event](resolve, reject, args));
  return { handlers, kv, notes, fetched, dispatch };
}

(async () => {
  const r = runner(WED);
  assert.deepEqual(Object.keys(r.handlers).sort(), ["check", "save", "take"]);
  assert.equal((await r.dispatch("take", {})).changes, "[]");

  await r.dispatch("save", { state: JSON.stringify({
    key: "k1",
    watch: [
      { sym: "AAPL", alerts: [{ id: "a1", kind: "above", value: 210, on: true, armed: true }] },
      { sym: "MSFT", alerts: [{ id: "m1", kind: "move", value: 2 }] }
    ]
  }) });
  assert.equal(await r.dispatch("check", {}), undefined);
  assert.equal(r.fetched.length, 2);
  assert.match(r.fetched[0], /^https:\/\/finnhub\.io\/api\/v1\/quote\?symbol=AAPL&token=k1$/);
  assert.equal(r.notes.length, 1);
  const note = r.notes[0];
  assert.equal(note.title, "AAPL rose above $210.00");
  assert.equal(note.body, "Now $211.50");
  assert.ok(Number.isInteger(note.id) && note.id > 0);
  assert.equal(Object.prototype.toString.call(note.scheduleAt), "[object Date]");
  assert.ok(note.scheduleAt.getTime() > WED, "scheduled a moment ahead");

  // Again: AAPL's alert is off now; MSFT's move alert is still waiting, so only MSFT is asked about.
  await r.dispatch("check", {});
  assert.equal(r.notes.length, 1);
  assert.equal(r.fetched.length, 3);
  assert.match(r.fetched[2], /symbol=MSFT/);

  const taken = JSON.parse((await r.dispatch("take", {})).changes);
  assert.equal(taken.length, 1);
  assert.equal(taken[0].sym, "AAPL");
  assert.equal(taken[0].fired, "AAPL rose above $210.00");
  assert.deepEqual(taken[0].alert, { id: "a1", kind: "above", value: 210, on: false, armed: false, firedAt: WED });
  assert.equal((await r.dispatch("take", {})).changes, "[]");

  // On a Saturday it doesn't ask Finnhub at all.
  const sat = runner(SAT);
  await sat.dispatch("save", { state: JSON.stringify({ key: "k1", watch: [{ sym: "AAPL", alerts: [{ id: "a1", kind: "above", value: 210, on: true, armed: true }] }] }) });
  await sat.dispatch("check", {});
  assert.equal(sat.fetched.length, 0);

  console.log("www/alerts-runner.js: save, check and take work in a bare runner context.");
})().catch((e) => { console.error(e); process.exit(1); });
