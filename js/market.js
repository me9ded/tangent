/* Quotes for the watchlist and whether the US market is open. */
import { store } from "./util.js";
import { nyClock } from "./time.js";
import { S, quotes, watchOf, getKey } from "./state.js";
import { fh } from "./finnhub.js";
import { recordQuote, saveHist } from "./history.js";
import { mergeQuote, latestDay } from "./quote.js";

/* The market to compare against: funds that track the S&P 500 and the Nasdaq-100. Their quotes are
   refreshed (and streamed) with the watchlist, without being on it. */
export const BENCHMARKS = [["SPY", "S&P 500"], ["QQQ", "Nasdaq-100"]];
export const isBenchmark = (sym) => BENCHMARKS.some(([s]) => s === sym);

let quoteJob = null;
export function saveQuotes() {
  store.set("lastQuotes", Object.fromEntries([...quotes].filter(([s]) => watchOf(s) || isBenchmark(s))));
  store.set("lastQuotesAt", S.quotesAt);
  saveHist();
}
export function refreshQuotes(force) {
  if (!getKey()) return Promise.resolve(quotes);
  if (!force && quotes.size && Date.now() - S.quotesAt < 55000) return Promise.resolve(quotes);
  if (quoteJob) return quoteJob;
  quoteJob = (async () => {
    // At most 40 stocks + 2 benchmarks + the market status: under Finnhub's 50 a minute.
    const syms = [...new Set([...S.watch.map((w) => w.sym), ...BENCHMARKS.map(([s]) => s)])];
    const res = await Promise.allSettled(syms.map((s) => fh("/quote", { symbol: s }, { high: true }).then((q) => [s, q])));
    let ok = 0, bad = false, lastErr = null;
    for (const r of res) {
      if (r.status === "fulfilled") {
        const [s, q] = r.value;
        if (q && Number.isFinite(q.c) && q.c > 0) { quotes.set(s, mergeQuote(quotes.get(s), q)); recordQuote(s, q); ok++; }
      } else { lastErr = r.reason; if (r.reason && r.reason.code === "badkey") bad = true; }
    }
    S.keyBroken = bad && !ok;
    if (!ok && lastErr) throw lastErr;
    S.quotesAt = Date.now();
    S.offline = false;
    updateListDay();
    saveQuotes();
    return quotes;
  })().finally(() => { quoteJob = null; });
  return quoteJob;
}
export const dpOf = (sym) => { const q = quotes.get(sym); return q && Number.isFinite(q.dp) ? q.dp : null; };
/** Recomputes which session the watchlist's numbers are from. */
export function updateListDay() { S.listDay = latestDay(S.watch.map((w) => quotes.get(w.sym))); return S.listDay; }
/** Time of the newest price on the watchlist (ms), or 0. */
export function latestQuoteMs() {
  let t = 0;
  for (const w of S.watch) { const q = quotes.get(w.sym); if (q && q.t > t) t = q.t; }
  return t * 1000;
}

/* Market hours from the clock, used until (or when) Finnhub's market status isn't available. */
export function clockStatus() {
  const { wd, min } = nyClock();
  if (wd === "Sat" || wd === "Sun") return { open: false, session: null };
  if (min >= 570 && min < 960) return { open: true, session: "regular" };
  if (min >= 240 && min < 570) return { open: false, session: "pre-market" };
  if (min >= 960 && min < 1200) return { open: false, session: "post-market" };
  return { open: false, session: null };
}
export async function marketStatus() {
  try {
    const j = await fh("/stock/market-status", { exchange: "US" }, { ttl: 60000, high: true });
    S.mstatus = j && typeof j.isOpen === "boolean" ? { open: j.isOpen, session: j.session || (j.isOpen ? "regular" : null), holiday: j.holiday || null } : clockStatus();
  } catch (e) { S.mstatus = clockStatus(); }
  return S.mstatus;
}
export const regular = () => !!(S.mstatus.open || S.mstatus.session === "regular");
export const trading = () => S.mstatus.open || S.mstatus.session === "regular" || S.mstatus.session === "pre-market" || S.mstatus.session === "post-market";
export function statusLabel() {
  const m = S.mstatus;
  if (m.open || m.session === "regular") return "Market open";
  if (m.session === "pre-market") return "Pre-market";
  if (m.session === "post-market") return "After hours";
  return m.holiday ? "Closed for " + m.holiday : "Market closed";
}
