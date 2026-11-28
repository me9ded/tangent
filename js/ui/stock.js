/* The price page for one stock: a view pushed over the tabs (a dialog for screen readers) at #SYM,
   so a reload comes back to it and the back gesture closes it. Built once per open; after that the
   numbers update in place. Scrubbing the chart moves the headline to that moment. */
import { $, el, usd, pct, asObj, compact, dateLabel, shareNum } from "../util.js";
import { S, quotes, yearCache, stats, watchOf, names, nameOf, getKey, holdingOf, heldList } from "../state.js";
import { summarize } from "../portfolio.js";
import { fh, profile, cachedProfile } from "../finnhub.js";
import { recordQuote } from "../history.js";
import { nyClock, minLabel } from "../time.js";
import { mergeQuote, quoteWhen, dayShort, sessionDay, latestDay } from "../quote.js";
import { logoInto, paintLogos } from "../logos.js";
import { dayChart, closeFor } from "../chart.js";
import { series } from "../history.js";
import { liveSync, isLive } from "../live.js";
import { rangeBar, paintRange, chgInto, bothAbs, dirOf } from "./bits.js";
import { openLayer, isOpen, back } from "./layers.js";
import { addStock, removeStock } from "./watch.js";
import { openPositionSheet } from "./position.js";
import { alertsSection, paintAlerts, checkAlerts } from "./alerts.js";

/* The stats grid. The first six come with every quote; the rest come from Finnhub's basic financials
   and company profile, and are hidden when Finnhub doesn't have them (ETFs, new listings). */
const CELLS = [
  ["o", "Open"], ["pc", "Previous close"], ["h", "Day high"], ["l", "Day low"], ["yh", "52-week high"], ["yl", "52-week low"],
  ["cap", "Market cap"], ["pe", "P/E ratio"], ["eps", "EPS"], ["div", "Dividend yield"], ["beta", "Beta"],
  ["vol", "Avg. volume"], ["ret", "52-week return"], ["shares", "Shares out"]
];
const ALWAYS = new Set(["o", "pc", "h", "l", "yh", "yl"]);
const NOTES = { pe: "Trailing 12 months", eps: "Trailing 12 months", vol: "Last 10 days", div: "Yearly, at today's price" };
const firstNum = (...vs) => vs.find((v) => Number.isFinite(v));
const signedMoney = (v) => (v < 0 ? "−" + usd(-v) : usd(v));
function statValues(sym) {
  const q = quotes.get(sym) || {}, y = yearCache.get(sym) || {}, m = stats.get(sym) || {}, p = asObj(cachedProfile(sym));
  const cap = firstNum(m.marketCapitalization, p.marketCapitalization);
  const pe = firstNum(m.peTTM, m.peBasicExclExtraTTM, m.peExclExtraTTM);
  const eps = firstNum(m.epsTTM, m.epsBasicExclExtraItemsTTM, m.epsExclExtraItemsTTM);
  const div = firstNum(m.dividendYieldIndicatedAnnual, m.currentDividendYieldTTM);
  const vol = m["10DayAverageTradingVolume"], ret = m["52WeekPriceReturnDaily"], shares = p.shareOutstanding;
  return {
    o: usd(q.o), pc: usd(q.pc), h: usd(q.h), l: usd(q.l), yh: usd(y.hi), yl: usd(y.lo),
    // Finnhub gives market cap, volume and shares in millions.
    cap: cap > 0 ? "$" + compact(cap * 1e6) : null,
    // A P/E below zero (losing money) isn't meaningful, so it's left out like most apps do.
    pe: pe > 0 ? pe.toFixed(2) : null,
    eps: Number.isFinite(eps) ? signedMoney(eps) : null,
    div: div > 0 ? div.toFixed(2) + "%" : null,
    beta: Number.isFinite(m.beta) ? m.beta.toFixed(2) : null,
    vol: vol > 0 ? compact(vol * 1e6) : null,
    ret: Number.isFinite(ret) ? pct(ret) : null,
    shares: shares > 0 ? compact(shares * 1e6) : null
  };
}
/* The 52-week high and low cells say when they happened (or "Today" when today set a new one). */
function yearDates(sym) {
  const q = quotes.get(sym) || {}, y = yearCache.get(sym) || {};
  return {
    yh: q.c > y.hi ? "Today" : dateLabel(y.hiDate),
    yl: q.c < y.lo ? "Today" : dateLabel(y.loDate)
  };
}
const EXCHANGES = [[/NASDAQ/i, "Nasdaq"], [/NYSE ARCA/i, "NYSE Arca"], [/NYSE AMERICAN|NYSE MKT|AMERICAN STOCK/i, "NYSE American"], [/NEW YORK STOCK EXCHANGE|^NYSE/i, "NYSE"], [/CBOE|BATS/i, "Cboe"]];
const exchangeName = (x) => { if (typeof x !== "string" || !x) return ""; const m = EXCHANGES.find(([re]) => re.test(x)); return m ? m[1] : x.split(" - ")[0]; };
function webUrl(s) {
  try { const u = new URL(String(s)); return u.protocol === "https:" || u.protocol === "http:" ? u : null; } catch (e) { return null; }
}
/** About the company, from its Finnhub profile: built once the profile arrives. */
function paintAbout(sym) {
  const box = $("pg-about");
  if (!box || S.pageSym !== sym) return;
  const p = asObj(cachedProfile(sym));
  const rows = [];
  if (typeof p.finnhubIndustry === "string" && p.finnhubIndustry) rows.push(["Industry", p.finnhubIndustry]);
  const ex = exchangeName(p.exchange);
  if (ex) rows.push(["Exchange", ex]);
  if (dateLabel(p.ipo)) rows.push(["Listed since", dateLabel(p.ipo)]);
  const web = webUrl(p.weburl);
  if (web) {
    const a = el("a", null, web.hostname.replace(/^www\./, ""));
    a.href = web.href;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    rows.push(["Website", a]);
  }
  const grid = box.querySelector(".grid");
  grid.textContent = "";
  for (const [label, v] of rows) {
    const c = el("div", "cell");
    const b = el("b");
    b.append(v);
    c.append(el("span", null, label), b);
    grid.append(c);
  }
  box.hidden = !rows.length;
}

/* ---------- your position, when you hold the stock ---------- */
const POS_CELLS = [["value", "Value"], ["shares", "Shares"], ["cost", "Average cost"], ["weight", "% of holdings"], ["day", "Today's return"], ["total", "Total return"]];
function positionSection(sym) {
  const sec = el("section", "sec pos");
  sec.id = "pg-pos";
  const head = el("div", "pos-head");
  const edit = el("button", "link", "Edit");
  edit.type = "button";
  edit.id = "pos-edit";
  edit.setAttribute("aria-label", "Edit your " + sym + " position");
  edit.addEventListener("click", () => openPositionSheet(sym, edit));
  const add = el("button", "link", "Add shares");
  add.type = "button";
  add.id = "pos-add";
  add.setAttribute("aria-label", "Add the " + sym + " shares you own");
  add.addEventListener("click", () => openPositionSheet(sym, add));
  head.append(el("h3", "lab", "Your position"), edit, add);
  const grid = el("div", "grid");
  grid.id = "pos-grid";
  for (const [k, label] of POS_CELLS) {
    const c = el("div", "cell");
    c.dataset.k = k;
    c.append(el("span", null, label), el("b", null, "–"));
    grid.append(c);
  }
  const none = el("p", "muted", "Add the shares you own to see what they're worth and how they're doing.");
  none.id = "pos-none";
  sec.append(head, grid, none);
  return sec;
}
function paintPosition() {
  const sym = S.pageSym, sec = $("pg-pos");
  if (!sym || !sec) return;
  const w = holdingOf(sym);
  $("pos-edit").hidden = !w;
  $("pos-grid").hidden = !w;
  $("pos-add").hidden = !!w;
  $("pos-none").hidden = !!w;
  if (!w) return;
  const q = quotes.get(sym), held = heldList();
  const r = summarize(held, (s) => quotes.get(s), latestDay(held.map((x) => quotes.get(x.sym)))).rows.find((x) => x.sym === sym);
  const cell = (k, text, dir) => {
    const c = sec.querySelector('[data-k="' + k + '"]'), b = c.querySelector("b");
    c.hidden = text == null;
    b.className = dir || "";
    if (typeof text === "string") b.textContent = text;
    return b;
  };
  cell("value", r.value == null ? "–" : usd(r.value));
  cell("shares", shareNum(w.shares));
  cell("cost", w.cost ? usd(w.cost) : null);
  cell("weight", held.length > 1 && r.weight != null ? (r.weight * 100).toFixed(1) + "%" : null);
  // This stock's own latest session, which may be an earlier day than today.
  const today = nyClock().day, day = sessionDay(q);
  const dayCell = sec.querySelector('[data-k="day"]');
  dayCell.querySelector("span").textContent = !day || day === today ? "Today's return" : "Return on " + dayShort(day, today);
  const dg = q && Number.isFinite(q.d) ? w.shares * q.d : null;
  if (dg == null) cell("day", "–");
  else { const v = Math.round(dg * 100) / 100; chgInto(cell("day", true, dirOf(v)), v, bothAbs(dg, q.dp)); }
  if (r.gain == null) cell("total", null);
  else { const v = Math.round(r.gain * 100) / 100; chgInto(cell("total", true, dirOf(v)), v, bothAbs(r.gain, r.gainPct)); }
}

export function paintWatchBtn() {
  const wb = $("pg-watch");
  if (!S.pageSym) return;
  // A stock you hold stays followed; removing it is "Remove from holdings" on its position.
  wb.hidden = !!holdingOf(S.pageSym);
  if (wb.dataset.armed === "1") return;
  const on = !!watchOf(S.pageSym);
  wb.setAttribute("aria-pressed", on ? "true" : "false");
  wb.textContent = on ? "Watching" : "Watch";
}
function paintDd(dd, d, dp) {
  dd.className = "dd";
  if (!Number.isFinite(d) || !Number.isFinite(dp)) { dd.textContent = ""; return; }
  const v = Math.round(d * 100) / 100;
  chgInto(dd, v, bothAbs(d, dp));
  dd.classList.toggle("up", v > 0);
  dd.classList.toggle("down", v < 0);
}
/** Today's chart on the open stock page (a new one for each page). */
let chart = null;
const pageSeries = () => {
  const s = S.pageSym && series(S.pageSym);
  return s ? { day: s.day, pts: s.pts, pc: closeFor(s, quotes.get(S.pageSym)) } : null;
};
export function paintPageNumbers() {
  const sym = S.pageSym;
  if (!sym || !$("pg-px") || !chart) return;
  chart.paint();
  const q = quotes.get(sym);
  const today = nyClock().day;
  const sp = chart.point();
  if (sp) {
    $("pg-px").textContent = usd(sp.price);
    paintDd($("pg-dd"), sp.pc > 0 ? sp.price - sp.pc : NaN, sp.pc > 0 ? ((sp.price - sp.pc) / sp.pc) * 100 : NaN);
    $("pg-when").textContent = (sp.day === today ? "Today" : dayShort(sp.day, today)) + " · " + minLabel(sp.min) + " ET";
  } else {
    $("pg-px").textContent = q ? usd(q.c) : "–";
    paintDd($("pg-dd"), q && q.d, q && q.dp);
    $("pg-when").textContent = q ? quoteWhen(q, today, isLive()) : "";
  }
  const vals = statValues(sym), dates = yearDates(sym);
  for (const [k] of CELLS) {
    const c = document.querySelector('#pg-grid [data-k="' + k + '"]');
    if (!c) continue;
    c.hidden = vals[k] == null;
    c.querySelector("b").textContent = vals[k] == null ? "" : vals[k];
    if (k in dates) c.querySelector("small").textContent = dates[k];
  }
  paintPosition();
}

export function openPage(sym, opts = {}) {
  const page = $("page");
  if (opts.name && !watchOf(sym)) names.set(sym, opts.name);
  const reopen = isOpen(page);
  S.pageSym = sym;
  chart = dayChart({ id: "pg-chart", get: pageSeries, onScrub: paintPageNumbers });

  const head = $("pg-head");
  head.textContent = "";
  const logo = el("span", "logo");
  logoInto(logo, sym);
  const id = el("div", "pg-id");
  const title = el("h2", null, sym);
  title.id = "pg-title";
  title.tabIndex = -1;
  const sub = el("small", null, nameOf(sym));
  id.append(title, sub);
  head.append(logo, id);
  $("pg-watch").dataset.armed = "";
  paintWatchBtn();

  const body = $("pg-body");
  body.textContent = "";
  body.scrollTop = 0;
  const top = el("section", "sec pg-hero");
  const px = el("div", "big-px");
  px.id = "pg-px";
  const line = el("p", "line");
  line.id = "pg-change";
  const dd = el("span", "dd");
  dd.id = "pg-dd";
  const when = el("span", "when");
  when.id = "pg-when";
  line.append(dd, when);
  top.append(px, line);
  const day = el("section", "sec");
  day.append(el("h3", "lab", "Today's range"), rangeBar(sym, "day", true));
  const year = el("section", "sec");
  year.append(el("h3", "lab", "52-week range"), rangeBar(sym, "year", true));
  const nums = el("section", "sec");
  const grid = el("div", "grid");
  grid.id = "pg-grid";
  for (const [k, label] of CELLS) {
    const c = el("div", "cell");
    c.dataset.k = k;
    const name = el("span", null, label);
    // The 52-week high and low say when; P/E, EPS, volume and dividend say over what period.
    if (k === "yh" || k === "yl" || NOTES[k]) name.append(el("small", null, NOTES[k] || ""));
    c.append(name, el("b", null, "–"));
    c.hidden = !ALWAYS.has(k);
    grid.append(c);
  }
  nums.append(el("h3", "lab", "Stats"), grid);
  const about = el("section", "sec");
  about.id = "pg-about";
  about.hidden = true;
  const aboutGrid = el("div", "grid");
  about.append(el("h3", "lab", "About"), aboutGrid);
  body.append(top, chart.section, positionSection(sym), alertsSection(sym), day, year, nums, about, el("p", "about", "Today's range marks the open and the previous close. Times are New York time (ET). Prices and company data come from Finnhub and can lag a little."));
  paintPageNumbers();
  paintAlerts();

  if (reopen) {
    try { history.replaceState(history.state, "", "#" + sym); } catch (e) {}
    title.focus({ preventScroll: true });
  } else {
    openLayer(page, { opener: opts.opener, focus: title, url: "#" + sym, onClose: () => { S.pageSym = null; chart.reset(); liveSync(); } });
  }
  liveSync();

  if (!getKey()) return;
  fh("/quote", { symbol: sym }, { high: true }).then((q) => {
    if (!(q && q.c > 0)) return;
    quotes.set(sym, mergeQuote(quotes.get(sym), q));
    recordQuote(sym, q);
    checkAlerts();
    if (S.pageSym === sym) { paintPageNumbers(); body.querySelectorAll(".rng").forEach(paintRange); }
  }).catch(() => {});
  fh("/stock/metric", { symbol: sym, metric: "all" }, { ttl: 12 * 3600e3, high: true }).then((j) => {
    const m = asObj(j && j.metric);
    stats.set(sym, m);
    const hi = m["52WeekHigh"], lo = m["52WeekLow"];
    if (Number.isFinite(hi) && Number.isFinite(lo) && hi > lo) yearCache.set(sym, { hi, lo, hiDate: m["52WeekHighDate"], loDate: m["52WeekLowDate"] });
    if (S.pageSym === sym) { paintPageNumbers(); body.querySelectorAll('.rng[data-kind="year"]').forEach(paintRange); }
  }).catch(() => {});
  profile(sym, true).then((p) => {
    paintLogos(sym);
    if (p && typeof p.name === "string" && p.name && !watchOf(sym) && !names.has(sym)) {
      names.set(sym, p.name);
      if (S.pageSym === sym) sub.textContent = p.name;
    }
    if (S.pageSym === sym) { paintAbout(sym); paintPageNumbers(); }
  }).catch(() => {});
}

export function initStock() {
  $("pg-back").addEventListener("click", back);
  const wb = $("pg-watch");
  wb.addEventListener("click", () => {
    const sym = S.pageSym;
    if (!sym) return;
    if (watchOf(sym)) {
      // Removing takes a second tap, so a stray tap doesn't drop a stock.
      if (wb.dataset.armed !== "1") {
        wb.dataset.armed = "1";
        wb.textContent = "Tap to remove";
        clearTimeout(wb._t);
        wb._t = setTimeout(() => { wb.dataset.armed = ""; paintWatchBtn(); }, 3500);
        return;
      }
      wb.dataset.armed = "";
      clearTimeout(wb._t);
      removeStock(sym);
    } else addStock(sym, nameOf(sym));
    paintWatchBtn();
  });
}
