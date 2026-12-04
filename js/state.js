/* App state shared between modules. Modules change fields on S (imported bindings can't be reassigned). */
import { store, asObj, asArr } from "./util.js";
import { cleanPosition } from "./portfolio.js";
import { cleanAlert } from "./alerts.js";

export const MAX_WATCH = 40;
export const DEFAULT_WATCH = [
  ["AAPL", "Apple"], ["MSFT", "Microsoft"], ["GOOGL", "Alphabet"], ["AMZN", "Amazon"], ["META", "Meta Platforms"],
  ["NVDA", "Nvidia"], ["AMD", "AMD"], ["AVGO", "Broadcom"], ["TSM", "TSMC"], ["ASML", "ASML"], ["INTC", "Intel"],
  ["SHOP", "Shopify"], ["CLS", "Celestica"], ["OTEX", "OpenText"],
  ["TSLA", "Tesla"], ["NFLX", "Netflix"], ["PLTR", "Palantir"]
].map(([sym, name]) => ({ sym, name }));

export const S = {
  /** The stocks Tangent follows, in your order: { sym, name }, plus { shares, cost } for the ones you
      hold (cost: average paid per share, optional) and { alerts: [...] } (see alerts.js). Held stocks
      show under Holdings, the rest under Watchlist; all of them are refreshed, streamed and recorded. */
  watch: [],
  sortMode: "moves",
  chgMode: "pct",
  /** The stock whose price page is open, or null. */
  pageSym: null,
  keyBroken: false,
  editingKey: false,
  /** When the watchlist's quotes were last refreshed (ms). */
  quotesAt: 0,
  /** Market status: { open, session, holiday }. */
  mstatus: { open: false, session: null },
  /** No connection: the phone says so, or the last refresh couldn't reach Finnhub. */
  offline: false,
  /** The newest session day among the watchlist's quotes ("YYYY-MM-DD"), so labels can say "today" or "on Tue". */
  listDay: null
};
/** Latest quote per symbol: Finnhub's { c, d, dp, h, l, o, pc, t }, kept current by live trades. */
export const quotes = new Map();
/** 52-week high and low per symbol, from /stock/metric. */
export const yearCache = new Map();
/** Finnhub's basic financials per symbol (the "metric" object from /stock/metric). */
export const stats = new Map();
/** Company names for stocks that aren't on the watchlist (from search), so a stock page can show them. */
export const names = new Map();

export function loadState() {
  const storedWatch = store.get("watch", null);
  S.watch = (Array.isArray(storedWatch) ? storedWatch : DEFAULT_WATCH)
    .filter((w) => w && typeof w.sym === "string" && typeof w.name === "string")
    .map((w) => {
      const o = { sym: w.sym, name: w.name }, p = cleanPosition(w.shares, w.cost);
      if (p) { o.shares = p.shares; if (p.cost) o.cost = p.cost; }
      const alerts = asArr(w.alerts).map(cleanAlert).filter(Boolean);
      if (alerts.length) o.alerts = alerts;
      return o;
    })
    .slice(0, MAX_WATCH);
  const sm = store.get("wlSort", "moves");
  S.sortMode = ["moves", "az", "mine"].includes(sm) ? sm : "moves";
  S.chgMode = store.get("chgMode", "pct") === "usd" ? "usd" : "pct";
  for (const [s, q] of Object.entries(asObj(store.get("lastQuotes", {})))) if (q && Number.isFinite(q.c) && q.c > 0) quotes.set(s, q);
  S.quotesAt = Number(store.get("lastQuotesAt", 0)) || 0;
}
export const saveWatch = () => store.set("watch", S.watch);
export const watchOf = (sym) => S.watch.find((w) => w.sym === sym) || null;
export const isHeld = (w) => !!(w && w.shares > 0);
/** Your position in a stock (its watchlist entry), or null. */
export const holdingOf = (sym) => { const w = watchOf(sym); return isHeld(w) ? w : null; };
export const heldList = () => S.watch.filter(isHeld);
export const nameOf = (sym) => (watchOf(sym) || {}).name || names.get(sym) || sym;
export const getKey = () => { const k = store.get("fhkey", ""); return typeof k === "string" ? k.trim() : ""; };
