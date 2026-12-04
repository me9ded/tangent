/* Alerts on screen: the Alerts tab, a stock page's alerts, the sheet that sets one, and what happens
   when one goes off: a toast with View, a short buzz, a notification if you turned them on, and a
   badge until you look at the Alerts tab. Alerts check prices while Tangent is open, so the Alerts
   tab can also keep the screen on. */
import { $, el, store, asArr, usd, parseAmount, decimalSep } from "../util.js";
import { S, MAX_WATCH, quotes, watchOf, nameOf, saveWatch, getKey } from "../state.js";
import { MAX_ALERTS, MAX_MOVE, newAlert, checkAll, adopt, rearm, describeAlert, holds } from "../alerts.js";
import { MAX_COST } from "../portfolio.js";
import { nyClock } from "../time.js";
import { priceTime, sessionDay } from "../quote.js";
import { logoInto } from "../logos.js";
import { openLayer, back } from "./layers.js";
import { showToast } from "./toast.js";
import { showTab, onTab, currentTab } from "./nav.js";
import { addStock } from "./watch.js";
import { openPage } from "./stock.js";
import { keepStorage } from "./key.js";
import { isNative, plugin, notifId, buzz } from "../native.js";

const LOG_MAX = 20;
const X_ICON = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg>';
/** What went off, newest first: { sym, text, at }. */
let log = [];
/** Alerts that went off since the Alerts tab was last looked at, and the count on the app icon. */
let unseen = 0, badgeShown = null;
/** In the iOS app: asking the background check what it did (see "while Tangent is closed" below). */
let fromBackground = null;

export const alertCount = () => S.watch.reduce((n, w) => n + (w.alerts ? w.alerts.length : 0), 0);
const findAlert = (sym, id) => { const w = watchOf(sym); return w && w.alerts ? w.alerts.find((a) => a.id === id) || null : null; };

export function loadAlerts() {
  log = asArr(store.get("alertLog", [])).filter((e) => e && typeof e.sym === "string" && typeof e.text === "string" && Number.isFinite(e.at)).slice(0, LOG_MAX);
  unseen = Math.max(0, Math.floor(Number(store.get("alertsUnseen", 0)) || 0));
}

/* ---------- checking, on every quote refresh and live trade ---------- */
export function checkAlerts() {
  // Until the iOS app has heard what the background check did, an alert could go off twice.
  if (fromBackground) return;
  const now = Date.now();
  const changes = checkAll(S.watch, (sym) => quotes.get(sym), now, nyClock().day);
  if (!changes.length) return;
  saveWatch();
  const fired = changes.filter((c) => c.fired).map((c) => ({ sym: c.sym, text: c.fired }));
  if (fired.length) wentOff(fired, now);
  paintAlerts();
}
/** Adds what went off to the log, and to the Alerts tab's dot unless you're looking at it. */
function logged(entries) {
  log = [...entries.slice().reverse(), ...log].slice(0, LOG_MAX);
  store.set("alertLog", log);
  if (currentTab() !== "alerts") { unseen += entries.length; store.set("alertsUnseen", unseen); }
  paintBadge();
}
function wentOff(fired, now) {
  logged(fired.map((f) => ({ sym: f.sym, text: f.text, at: now })));
  const one = fired.length === 1 ? fired[0] : null;
  showToast(one ? one.text : fired.length + " alerts went off", 8000, { label: "View", run: () => (one ? openPage(one.sym) : showTab("alerts")) });
  buzz("alert");
  for (const f of fired) notify(f);
}
/** A system notification, when you've allowed them. Tapping it opens the stock (see sw.js, or
    the LocalNotifications listener in main.js inside the iOS app). */
async function notify(f) {
  const q = quotes.get(f.sym);
  const body = q ? "Now " + usd(q.c) : "";
  const ln = plugin("LocalNotifications");
  if (ln) {
    try { await ln.schedule({ notifications: [{ id: notifId(f.sym), title: f.text, body, extra: { sym: f.sym } }] }); } catch (e) {}
    return;
  }
  try {
    if (typeof Notification === "undefined" || Notification.permission !== "granted" || !navigator.serviceWorker) return;
    const reg = await navigator.serviceWorker.getRegistration();
    if (reg) await reg.showNotification(f.text, { body, tag: "tangent-" + f.sym, icon: "icons/icon-192.png", data: { sym: f.sym } });
  } catch (e) {}
}
function paintBadge() {
  const tab = document.querySelector('.tabs [data-tab="alerts"]');
  if (tab) {
    tab.querySelector(".tab-dot").hidden = !unseen;
    if (unseen) tab.setAttribute("aria-label", "Alerts, " + unseen + " new");
    else tab.removeAttribute("aria-label");
  }
  if (unseen === badgeShown) return;
  badgeShown = unseen;
  // WKWebView has no app badge; inside the iOS app the tab's dot is enough.
  if (isNative()) return;
  try {
    if (unseen && navigator.setAppBadge) navigator.setAppBadge(unseen).catch(() => {});
    else if (!unseen && navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
  } catch (e) {}
}

/* ---------- while Tangent is closed: the iOS app's background check ---------- */
/* iOS runs mobile/runner/alerts.js now and then while the app is in the background (Capacitor's
   Background Runner; see capacitor.config.json). It can't see this page or its storage, so on the way
   out Tangent hands it the key and the alerts, and on the way back takes what it did: alerts that
   armed or went off, with the notifications it showed. On the web none of this runs. */
const RUNNER = "io.github.me9ded.tangent.alerts";
const runner = () => plugin("CapacitorBackgroundRunner");
function toRunner(event, details) {
  // A runner that doesn't answer mustn't hold up the alerts on screen.
  const late = new Promise((res) => setTimeout(() => res(null), 3000));
  try { return Promise.race([Promise.resolve(runner().dispatchEvent({ label: RUNNER, event, details })), late]).catch(() => null); }
  catch (e) { return Promise.resolve(null); }
}
function handToBackground() {
  if (!runner()) return;
  const send = () => toRunner("save", { state: JSON.stringify({
    key: S.keyBroken ? "" : getKey(),
    watch: S.watch.filter((w) => w.alerts && w.alerts.length).map((w) => ({ sym: w.sym, alerts: w.alerts }))
  }) });
  // If it's still telling what it did, wait, so it never gets back an alert that already went off.
  if (fromBackground) fromBackground.then(send);
  else send();
}
function takeFromBackground() {
  if (!runner() || fromBackground) return;
  fromBackground = toRunner("take", {}).then((r) => {
    let changes = [];
    try { changes = asArr(JSON.parse(r && typeof r.changes === "string" ? r.changes : "[]")); } catch (e) {}
    let adopted = 0;
    const fired = [];
    for (const c of changes) {
      if (!c || typeof c.sym !== "string") continue;
      if (adopt(S.watch, c.sym, c.alert)) adopted++;
      if (typeof c.fired === "string" && Number.isFinite(c.at)) fired.push({ sym: c.sym, text: c.fired, at: c.at });
    }
    if (adopted) saveWatch();
    // They showed as notifications already; here they go in the log and the Alerts tab's dot.
    if (fired.length) logged(fired);
    if (adopted || fired.length) paintAlerts();
  }).catch(() => {}).finally(() => {
    fromBackground = null;
    checkAlerts();
  });
}

/* ---------- alert rows: on the Alerts tab and on a stock's page ---------- */
function statusOf(sym, a) {
  const today = nyClock().day;
  const when = (ms) => priceTime(ms, today);
  if (a.kind === "move") return a.firedDay !== today ? "On, every trading day" : a.firedAt ? "Went off today, " + when(a.firedAt) : "Starts with the next session";
  if (!a.on) return a.firedAt ? "Went off " + when(a.firedAt) : "Off";
  if (!a.armed && holds(a, quotes.get(sym))) return a.kind === "above" ? "Already above, waits for a dip" : "Already below, waits for a bounce";
  return "On";
}

function alertRow(sym, a) {
  const li = el("li", "al-row");
  const text = el("div", "al-text");
  text.append(el("b", null, describeAlert(a)), el("small", null, statusOf(sym, a)));
  li.append(text);
  if (a.kind !== "move" && !a.on) {
    const again = el("button", "pill-btn small", "Turn on again");
    again.type = "button";
    again.dataset.focus = "on-" + a.id;
    again.setAttribute("aria-label", "Turn on again: " + sym + " " + describeAlert(a).toLowerCase());
    again.addEventListener("click", () => turnOn(sym, a.id));
    li.append(again);
  }
  const x = el("button", "al-x");
  x.type = "button";
  x.innerHTML = X_ICON;
  x.dataset.focus = "x-" + a.id;
  x.setAttribute("aria-label", "Remove alert: " + sym + " " + describeAlert(a).toLowerCase());
  x.addEventListener("click", () => removeAlert(sym, a.id));
  li.append(x);
  return li;
}
function turnOn(sym, id) {
  const a = findAlert(sym, id);
  if (!a) return;
  rearm(a, quotes.get(sym));
  saveWatch();
  paintAlerts();
}
function removeAlert(sym, id) {
  const w = watchOf(sym);
  if (!w || !w.alerts) return;
  const at = w.alerts.findIndex((a) => a.id === id);
  if (at < 0) return;
  const [gone] = w.alerts.splice(at, 1);
  if (!w.alerts.length) delete w.alerts;
  saveWatch();
  paintAlerts();
  showToast("Alert removed", 5000, {
    label: "Undo",
    run: () => {
      const x = watchOf(sym);
      if (!x || alertCount() >= MAX_ALERTS) return;
      x.alerts = x.alerts || [];
      x.alerts.splice(Math.min(at, x.alerts.length), 0, gone);
      saveWatch();
      paintAlerts();
    }
  });
}

/** Rebuilds a list's rows, keeping focus on the same control if it's still there. */
function fill(box, nodes) {
  const key = document.activeElement && box.contains(document.activeElement) ? document.activeElement.dataset.focus : null;
  box.textContent = "";
  box.append(...nodes);
  if (key) {
    const again = box.querySelector('[data-focus="' + key + '"]');
    (again || box.closest("section").querySelector("h1, h2, h3"))?.focus({ preventScroll: true });
  }
}

/** A stock page's alerts. Built with the page; filled by paintAlerts(). */
export function alertsSection(sym) {
  const sec = el("section", "sec al-sec");
  sec.id = "pg-alerts";
  const head = el("div", "pos-head");
  const add = el("button", "link", "Add alert");
  add.type = "button";
  add.id = "alert-add";
  add.setAttribute("aria-label", "Add an alert for " + sym);
  add.addEventListener("click", () => openAlertSheet(sym, add));
  const h = el("h3", "lab", "Alerts");
  h.tabIndex = -1;
  head.append(h, add);
  const ul = el("ul", "al-list");
  ul.id = "pg-alert-list";
  const none = el("p", "muted", "Get told when " + sym + " crosses a price or moves a lot in a day, while Tangent is open.");
  none.id = "pg-alert-none";
  sec.append(head, ul, none);
  return sec;
}
function paintPageAlerts() {
  const ul = $("pg-alert-list"), sym = S.pageSym;
  if (!ul || !sym) return;
  const w = watchOf(sym);
  fill(ul, (w && w.alerts ? w.alerts : []).map((a) => alertRow(sym, a)));
  ul.hidden = !ul.children.length;
  $("pg-alert-none").hidden = !ul.hidden;
}
function paintTab() {
  const groups = $("alert-groups");
  const withAlerts = S.watch.filter((w) => w.alerts && w.alerts.length);
  fill(groups, withAlerts.map((w) => {
    const sec = el("section", "al-group");
    const open = el("button", "al-stock");
    open.type = "button";
    open.dataset.sym = w.sym;
    open.dataset.focus = "open-" + w.sym;
    const logo = el("span", "logo");
    logoInto(logo, w.sym);
    const id = el("span", "wl-id");
    id.append(el("b", null, w.sym), el("small", null, w.name));
    const q = quotes.get(w.sym);
    const px = el("span", "px", q ? usd(q.c) : "–");
    px.dataset.px = w.sym;
    open.append(logo, id, px);
    open.setAttribute("aria-label", w.name + ", open price page");
    open.addEventListener("click", () => openPage(w.sym, { opener: open }));
    const ul = el("ul", "al-list");
    ul.append(...w.alerts.map((a) => alertRow(w.sym, a)));
    sec.append(open, ul);
    return sec;
  }));
  $("alerts-none").hidden = withAlerts.length > 0;
  const today = nyClock().day;
  $("alert-log").replaceChildren(...log.map((e) => {
    const li = el("li");
    const b = el("button", "al-log-row");
    b.type = "button";
    b.append(el("span", null, e.text), el("small", null, priceTime(e.at, today)));
    b.addEventListener("click", () => openPage(e.sym, { opener: b }));
    li.append(b);
    return li;
  }));
  $("alert-log-sec").hidden = !log.length;
}
/** Repaints everything that shows alerts. The Alerts tab is built when it's showing. */
export function paintAlerts() {
  paintPageAlerts();
  if (currentTab() === "alerts") paintTab();
  paintBadge();
}

/* ---------- the sheet that sets an alert ---------- */
let sheetSym = null, typedByHand = false, sheetKind = "above";
const kindNow = () => (document.querySelector('#alert-kind input:checked') || {}).value || "above";
/** A starting value: 5% away from today's price, or a 5% move. */
function suggestion(kind, q) {
  if (kind === "move") return "5";
  if (!q) return "";
  const v = Math.round(q.c * (kind === "above" ? 1.05 : 0.95) * 100) / 100;
  return v.toFixed(2).replace(".", decimalSep());
}
function hint() {
  const kind = kindNow(), q = quotes.get(sheetSym), v = parseAmount($("alert-value").value, decimalSep());
  const today = nyClock().day;
  let text = "";
  if (kind === "move") {
    const fresh = q && Number.isFinite(q.dp) && sessionDay(q) === today;
    text = fresh ? sheetSym + " is " + (q.dp < 0 ? "down " : "up ") + Math.abs(q.dp).toFixed(2) + "% today." : "Goes off once on any trading day " + sheetSym + " moves that much, up or down.";
    if (fresh && v > 0 && Math.abs(q.dp) >= v) text += " It's already moved that much, so this starts with the next session.";
  } else if (q) {
    text = sheetSym + " is " + usd(q.c) + " now.";
    if (v > 0 && holds({ kind, value: v }, q)) text += kind === "above" ? " That's already above " + usd(v) + ", so the alert waits for a dip below it first." : " That's already below " + usd(v) + ", so the alert waits for it to rise above first.";
  }
  $("alert-hint").textContent = text;
}
function setKind(kind) {
  const q = quotes.get(sheetSym);
  // Above and below share a typed price; a percent is a different number.
  if ((kind === "move") !== (sheetKind === "move")) typedByHand = false;
  sheetKind = kind;
  $("alert-value-lab").textContent = kind === "move" ? "Move in a day, up or down (%)" : "Price (US dollars)";
  $("alert-value").placeholder = kind === "move" ? "5" : "$0.00";
  if (!typedByHand) $("alert-value").value = suggestion(kind, q);
  hint();
}
function sheetError(input, msg) {
  $("alert-value").removeAttribute("aria-invalid");
  $("alert-err").textContent = msg || "";
  $("alert-err").hidden = !msg;
  if (input) { input.setAttribute("aria-invalid", "true"); input.focus(); }
}
export function openAlertSheet(sym, opener) {
  if (alertCount() >= MAX_ALERTS) { showToast("You have " + MAX_ALERTS + " alerts, the most Tangent keeps. Remove one first.", 3200); return; }
  sheetSym = sym;
  typedByHand = false;
  sheetKind = "above";
  $("alert-title").textContent = "Alert for " + sym;
  for (const r of document.querySelectorAll("#alert-kind input")) r.checked = r.value === "above";
  sheetError(null, "");
  setKind("above");
  openLayer($("alert-sheet"), { opener, focus: $("alert-value") });
  $("alert-value").select();
}
function saveAlert(e) {
  e.preventDefault();
  const kind = kindNow(), v = parseAmount($("alert-value").value, decimalSep());
  if (kind === "move" ? !(v > 0 && v <= MAX_MOVE) : !(v > 0 && v <= MAX_COST)) {
    sheetError($("alert-value"), kind === "move" ? "Enter a percent between 0 and 100, like 5." : "Enter a price, like 210.50.");
    return;
  }
  if (alertCount() >= MAX_ALERTS) { sheetError(null, "You have " + MAX_ALERTS + " alerts, the most Tangent keeps. Remove one first."); return; }
  // Alerts check the prices of stocks on your list.
  if (!watchOf(sheetSym)) {
    if (S.watch.length >= MAX_WATCH) { sheetError(null, "Your list is full at " + MAX_WATCH + " stocks. Remove one first."); return; }
    addStock(sheetSym, nameOf(sheetSym), { quiet: true });
  }
  const w = watchOf(sheetSym);
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const { alert } = newAlert(id, kind, kind === "move" ? Math.round(v * 100) / 100 : Math.round(v * 1e4) / 1e4, quotes.get(sheetSym), nyClock().day);
  w.alerts = [...(w.alerts || []), alert];
  saveWatch();
  keepStorage();
  back();
  paintAlerts();
  showToast(sheetSym + " alert set: " + describeAlert(alert).toLowerCase());
}

/* ---------- keeping the screen on, and notifications ---------- */
let lock = null;
const awakeWanted = () => store.get("awake", false) === true;
async function holdAwake() {
  if (!awakeWanted() || document.hidden || lock || !("wakeLock" in navigator)) return;
  try {
    lock = await navigator.wakeLock.request("screen");
    lock.addEventListener("release", () => { lock = null; });
  } catch (e) { lock = null; }
}
function letSleep() { const l = lock; lock = null; if (l) l.release().catch(() => {}); }
/** Inside the iOS app: "granted", "denied" or "prompt", from iOS itself. */
async function nativePermission(ask) {
  const ln = plugin("LocalNotifications");
  if (!ln) return "denied";
  try {
    const r = await (ask ? ln.requestPermissions() : ln.checkPermissions());
    return r.display === "granted" || r.display === "denied" ? r.display : "prompt";
  } catch (e) { return "denied"; }
}
function paintNativeNotif(perm) {
  const state = $("notif-state"), btn = $("notif-on");
  btn.hidden = perm !== "prompt";
  state.textContent = perm === "granted" ? "Alerts also show as notifications."
    : perm === "denied" ? "Notifications are off for Tangent. Turn them on in iPhone Settings, Notifications, Tangent."
    : "Alerts can also show as notifications, with a sound.";
}
function paintNotif() {
  const state = $("notif-state"), btn = $("notif-on");
  if (isNative()) { nativePermission(false).then(paintNativeNotif); return; }
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent || "");
  const standalone = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  btn.hidden = true;
  if (typeof Notification === "undefined" || !navigator.serviceWorker) {
    state.textContent = ios && !standalone ? "On iPhone, alerts can show as notifications once Tangent is on your Home Screen." : "This browser can't show notifications from Tangent.";
  } else if (Notification.permission === "granted") state.textContent = "Alerts also show as notifications.";
  else if (Notification.permission === "denied") state.textContent = "Notifications are blocked for Tangent in your browser's settings.";
  else { state.textContent = "Alerts can also show as notifications, with a sound."; btn.hidden = false; }
}

export function initAlerts() {
  paintBadge();
  onTab((name) => {
    if (name !== "alerts") return;
    if (unseen) { unseen = 0; store.set("alertsUnseen", 0); }
    paintAlerts();
    paintNotif();
  });
  $("alert-log-clear").addEventListener("click", () => { log = []; store.set("alertLog", []); paintTab(); $("alerts-h").focus(); });

  const sheet = $("alert-sheet");
  sheet.addEventListener("click", (e) => { if (e.target === sheet || e.target.closest("[data-close]")) back(); });
  $("alert-form").addEventListener("submit", saveAlert);
  for (const r of document.querySelectorAll("#alert-kind input")) r.addEventListener("change", () => { if (r.checked) { sheetError(null, ""); setKind(r.value); } });
  $("alert-value").addEventListener("input", () => { typedByHand = true; if (!$("alert-err").hidden) sheetError(null, ""); hint(); });

  const awake = $("awake");
  if (!("wakeLock" in navigator)) $("awake-row").hidden = true;
  awake.checked = awakeWanted();
  awake.addEventListener("change", () => { store.set("awake", awake.checked); if (awake.checked) holdAwake(); else letSleep(); });
  // The browser lets go of the screen when Tangent is hidden; take it back on return. In the iOS app,
  // the background check looks after the alerts while Tangent is away.
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) { handToBackground(); return; }
    holdAwake();
    takeFromBackground();
  });
  window.addEventListener("pagehide", handToBackground);
  takeFromBackground();
  holdAwake();
  $("notif-on").addEventListener("click", async () => {
    if (isNative()) { paintNativeNotif(await nativePermission(true)); return; }
    try { await Notification.requestPermission(); } catch (e) {}
    paintNotif();
  });
  paintNotif();
}
