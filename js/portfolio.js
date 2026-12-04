/* Holdings: what the shares you've entered are worth, worked out from the latest prices. Pure (no
   page, no storage), so the unit tests can drive it. A position is { sym, shares, cost }, where cost
   is the average price paid per share in US dollars, or undefined when it wasn't given. */
import { sessionDay } from "./quote.js";

export const MAX_SHARES = 1e9;
export const MAX_COST = 1e7;

/** A stored position, cleaned: shares above zero, and a cost above zero or none. null without shares. */
export function cleanPosition(shares, cost) {
  if (!(typeof shares === "number" && shares > 0 && shares <= MAX_SHARES)) return null;
  return { shares, cost: typeof cost === "number" && cost > 0 && cost <= MAX_COST ? cost : undefined };
}

/** Totals for positions, priced by quoteOf(sym) (a quote { c, d, t } or nothing).
    Today's change counts only stocks whose quote is from `day`: the others haven't traded since, so
    they add nothing to it, though their value is part of what it's measured against.
    Total return counts only positions with a cost (costed says how many). */
export function summarize(held, quoteOf, day) {
  let value = 0, dayGain = 0, fresh = 0, paid = 0, worth = 0, costed = 0, missing = 0;
  const rows = held.map(({ sym, shares, cost }) => {
    const q = quoteOf(sym);
    const row = { sym, shares, cost, value: null, dayGain: null, gain: null, gainPct: null, weight: null };
    if (!(q && q.c > 0)) { missing++; return row; }
    row.value = shares * q.c;
    value += row.value;
    if (day && sessionDay(q) === day && Number.isFinite(q.d)) { row.dayGain = shares * q.d; dayGain += row.dayGain; fresh++; }
    if (cost > 0) {
      row.gain = row.value - shares * cost;
      row.gainPct = (q.c / cost - 1) * 100;
      paid += shares * cost;
      worth += row.value;
      costed++;
    }
    return row;
  });
  for (const r of rows) if (r.value != null && value > 0) r.weight = r.value / value;
  const base = value - dayGain;
  return {
    rows, value, missing, costed,
    dayGain: fresh ? dayGain : null,
    dayPct: fresh && base > 0 ? (dayGain / base) * 100 : null,
    gain: costed ? worth - paid : null,
    gainPct: costed && paid > 0 ? (worth / paid - 1) * 100 : null
  };
}

/** The holdings' value through a day, minute by minute: [[minute, value], ...]. parts are
    { shares, pts: [[minute, price], ...] } with points in minute order. Each stock counts at its
    latest price so far, and before its first one at that first price (normally the 9:30 open).
    `fixed` (stocks with nothing recorded that day) is added throughout. */
export function valueSeries(parts, fixed = 0) {
  const recorded = parts.filter((p) => p.pts && p.pts.length);
  const mins = [...new Set(recorded.flatMap((p) => p.pts.map((x) => x[0])))].sort((a, b) => a - b);
  const at = recorded.map(() => 0);
  return mins.map((m) => {
    let v = fixed;
    recorded.forEach((p, i) => {
      while (at[i] + 1 < p.pts.length && p.pts[at[i] + 1][0] <= m) at[i]++;
      v += p.shares * p.pts[at[i]][1];
    });
    return [m, Math.round(v * 100) / 100];
  });
}
