/* The top of Home. With holdings: what they're worth, today's change, total return and today's chart
   (scrub it to see any minute). Without: "Your list", the average move of the watchlist, and the
   movers chart. Either way, a line next to the market. The movers are updated in place (keyed by
   symbol), so a live update never rebuilds a button someone is about to tap or has focused. */
import { $, el, usd, pct } from "../util.js";
import { S, quotes, getKey, heldList } from "../state.js";
import { dpOf, BENCHMARKS } from "../market.js";
import { nyClock, minLabel } from "../time.js";
import { onDay, sessionDay, latestDay, dayShort } from "../quote.js";
import { hist } from "../history.js";
import { summarize, valueSeries } from "../portfolio.js";
import { dayChart } from "../chart.js";
import { chgInto, pctAbs, bothAbs, dirOf } from "./bits.js";
import { openPage } from "./stock.js";

const MOVERS_MIN = 4;
const mvRows = new Map();
let gap = null;

/** Your holdings through their latest session: the value minute by minute, measured against what
    they were worth at the previous close. A stock that hasn't traded that day counts at its last
    price throughout. */
function holdingsSeries() {
  const held = heldList();
  const day = latestDay(held.map((w) => quotes.get(w.sym)));
  if (!day) return null;
  const d = hist[day];
  const parts = [];
  let fixed = 0, base = 0, known = true;
  for (const w of held) {
    const q = quotes.get(w.sym);
    if (!q) continue;
    if (sessionDay(q) !== day) { fixed += w.shares * q.c; base += w.shares * q.c; continue; }
    const pts = d && d.pts[w.sym];
    // Traded that day but nothing recorded yet: its whole move counts from the start.
    if (pts && pts.length) parts.push({ shares: w.shares, pts });
    else fixed += w.shares * q.c;
    const pc = (d && d.pc[w.sym]) || q.pc;
    if (pc > 0) base += w.shares * pc;
    else known = false;
  }
  return { day, pts: valueSeries(parts, fixed), pc: known ? base : null };
}
let chart = null;

export function renderHero() {
  const held = getKey() ? heldList() : [];
  $("hero").classList.toggle("holding", held.length > 0);
  $("hero-total").hidden = true;
  $("hero-chart").hidden = !held.length;
  if (held.length) { renderHoldings(held); return; }
  const box = $("hero");
  const rows = S.watch.map((w) => ({ sym: w.sym, name: w.name, dp: dpOf(w.sym), c: (quotes.get(w.sym) || {}).c })).filter((r) => r.dp != null);
  if (!getKey() || rows.length < 2) { box.hidden = true; return; }
  box.hidden = false;
  rows.sort((a, b) => b.dp - a.dp);
  const avg = rows.reduce((s, r) => s + r.dp, 0) / rows.length;
  const up = rows.filter((r) => r.dp > 0).length;
  $("hero-lab").textContent = "Your list " + onDay(S.listDay, nyClock().day);
  // Rounded first, so a flat "0.00%" gets no arrow and no color.
  const v = Math.round(avg * 100) / 100;
  const val = $("hero-val");
  chgInto(val, v, pctAbs(v));
  val.className = "hero-val " + dirOf(v);
  $("hero-sub").textContent = "Average move of " + rows.length + " stocks · " + (up ? up + " up" : "none up");
  paintVs("Your list", v, S.listDay);
  paintMovers(rows.length >= MOVERS_MIN ? rows : []);
}

/** A change line: "▲ $4.00 (0.11%) today". */
function changeLine(node, d, p, when) {
  node.textContent = "";
  if (!Number.isFinite(d) || !Number.isFinite(p)) return;
  const v = Math.round(d * 100) / 100;
  const dd = el("span", "dd " + dirOf(v));
  chgInto(dd, v, bothAbs(d, p));
  node.append(dd, " " + when);
}
function renderHoldings(held) {
  $("hero").hidden = false;
  const day = latestDay(held.map((w) => quotes.get(w.sym)));
  const t = summarize(held, (s) => quotes.get(s), day);
  const priced = held.length - t.missing;
  if (!chart) {
    chart = dayChart({ id: "pf-chart", get: holdingsSeries, onScrub: renderHero, title: "Value of your holdings", home: true });
    $("hero-chart").append(chart.section);
  }
  chart.paint();
  const sp = chart.point(), today = nyClock().day;
  $("hero-lab").textContent = "Your holdings";
  const val = $("hero-val");
  val.className = "hero-val";
  val.textContent = sp ? usd(sp.price) : priced ? usd(t.value) : "–";
  const sub = $("hero-sub");
  if (sp) changeLine(sub, sp.pc ? sp.price - sp.pc : NaN, sp.pc ? ((sp.price - sp.pc) / sp.pc) * 100 : NaN, (sp.day === today ? "" : dayShort(sp.day, today) + " ") + "at " + minLabel(sp.min) + " ET");
  else changeLine(sub, t.dayGain, t.dayPct, onDay(day, today));
  if (t.missing) sub.append((sub.childNodes.length ? " · " : "") + (t.missing === 1 ? "1 stock has" : t.missing + " stocks have") + " no price yet");
  // Total return, from the costs you entered.
  const total = $("hero-total");
  changeLine(total, t.gain, t.gainPct, "all time" + (t.costed < priced ? ", on " + t.costed + " of " + priced + " stocks" : ""));
  total.hidden = !total.childNodes.length;
  paintVs("You", Number.isFinite(t.dayPct) ? Math.round(t.dayPct * 100) / 100 : null, day);
  paintMovers([]);
}

/** "Your list +0.98% · S&P 500 +0.42% · Nasdaq-100 +0.61%": the same day's move, side by side. A
    benchmark whose numbers are from another day than yours is left out rather than compared. */
export function paintVs(label, mine, day) {
  const box = $("vs");
  if (mine == null) { box.hidden = true; return; }
  const items = [[label, mine]];
  for (const [sym, name] of BENCHMARKS) {
    const q = quotes.get(sym);
    if (q && Number.isFinite(q.dp) && sessionDay(q) === day) items.push([name, Math.round(q.dp * 100) / 100]);
  }
  box.hidden = items.length < 2;
  box.textContent = "";
  for (const [name, v] of items) {
    const i = el("span", "vs-i");
    i.append(el("span", null, name + " "), el("b", dirOf(v), pct(v)));
    box.append(i);
  }
}

function paintMovers(rows) {
  const mv = $("mv");
  // Long lists show the four biggest gainers and the four biggest losers; the full list is right below.
  const shown = rows.length > 8 ? [...rows.slice(0, 4), null, ...rows.slice(-4)] : rows;
  const keep = new Set(shown.filter(Boolean).map((r) => r.sym));
  for (const [s, b] of mvRows) if (!keep.has(s)) { b.remove(); mvRows.delete(s); }
  const max = Math.max(0.5, ...rows.map((r) => Math.abs(r.dp)));
  const want = shown.map((r) => {
    if (!r) return gap || (gap = el("div", "mv-gap"));
    let b = mvRows.get(r.sym);
    if (!b) {
      b = el("button", "mv-row");
      b.type = "button";
      b.dataset.sym = r.sym;
      const bar = el("span", "mv-bar");
      bar.append(el("i"));
      b.append(el("span", "mv-sym", r.sym), bar, el("span", "mv-val"));
      b.addEventListener("click", () => openPage(r.sym, { opener: b }));
      mvRows.set(r.sym, b);
    }
    b.className = "mv-row " + (r.dp > 0 ? "up" : r.dp < 0 ? "down" : "flat");
    b.querySelector(".mv-bar i").style.width = (Math.abs(r.dp) / max) * 50 + "%";
    b.querySelector(".mv-val").textContent = pct(r.dp);
    b.setAttribute("aria-label", r.name + " " + pct(r.dp).replace("−", "minus ") + " at " + usd(r.c));
    return b;
  });
  if (!want.includes(gap) && gap) gap.remove();
  // Reorder only what moved, so focus stays put.
  want.forEach((n, i) => { if (mv.children[i] !== n) mv.insertBefore(n, mv.children[i] || null); });
  while (mv.children.length > want.length) mv.lastChild.remove();
}
