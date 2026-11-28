/* Small helpers shared by every module. Nothing here touches the page or storage until called. */

export const store = {
  get(k, d) { try { const v = localStorage.getItem("tangent." + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem("tangent." + k, JSON.stringify(v)); } catch (e) {} }
};
export const asArr = (v) => (Array.isArray(v) ? v : []);
export const asObj = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});

export const $ = (id) => document.getElementById(id);
export const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const esc = (s) => (globalThis.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, "\\$&"));
export const reduced = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export const usd = (v) => (Number.isFinite(v) ? "$" + v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "–");
export const pct = (v) => (Number.isFinite(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(2) + "%" : "–");
export const signedUsd = (v) => (Number.isFinite(v) ? (v > 0 ? "+" : v < 0 ? "−" : "") + usd(Math.abs(v)) : "–");
export const clock = (ms) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
/** Big numbers to three figures: 3.12T, 45.3M, 812B (for market caps, volumes and share counts). */
export function compact(v) {
  if (!Number.isFinite(v)) return "–";
  const units = [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]];
  const a = Math.abs(v), sign = v < 0 ? "−" : "";
  for (let i = 0; i < units.length; i++) {
    const x = a / units[i][0];
    if (x < 1) continue;
    const digits = x >= 100 ? 0 : x >= 10 ? 1 : 2;
    // 999.6B rounds to 1000B; say 1.00T instead.
    if (Number(x.toFixed(digits)) >= 1000 && i > 0) return sign + (a / units[i - 1][0]).toFixed(2) + units[i - 1][1];
    return sign + x.toFixed(digits) + units[i][1];
  }
  return sign + Math.round(a);
}
/** A share count: up to six decimals, no trailing zeros ("10", "2.5", "1,234.125"). */
export const shareNum = (v) => v.toLocaleString("en-US", { maximumFractionDigits: 6 });
export const sharesLabel = (v) => shareNum(v) + (v === 1 ? " share" : " shares");
/** The decimal separator people type on this phone: "," in much of Europe and in French Canada. */
export const decimalSep = () => ((1.5).toLocaleString().includes(",") ? "," : ".");
/** A number someone typed: "2.5", "1,234.50", "$182.50", "2,5" or "1 234,5" where the phone uses a
    decimal comma. A lone separator followed by exactly three digits ("1,234") is read as grouping
    when it isn't this phone's decimal separator; otherwise a single separator is the decimal point.
    NaN when it isn't a plain positive number. */
export function parseAmount(text, dec = ".") {
  const t = String(text == null ? "" : text).trim().replace(/^\$/, "").replace(/[\s\u00a0\u202f'_]/g, "");
  if (!/^[\d.,]*\d[\d.,]*$/.test(t)) return NaN;
  // Where the decimal point is: the last separator when both kinds appear; a lone one unless it
  // looks like grouping. -1 for a whole number.
  const dot = t.lastIndexOf("."), comma = t.lastIndexOf(",");
  let at = -1;
  if (dot >= 0 && comma >= 0) at = Math.max(dot, comma);
  else if (dot >= 0 || comma >= 0) {
    const i = Math.max(dot, comma), sep = t[i];
    if (t.indexOf(sep) === i && !(sep !== dec && /^[1-9]\d{0,2}[.,]\d{3}$/.test(t))) at = i;
  }
  const whole = at >= 0 ? t.slice(0, at) : t, frac = at >= 0 ? t.slice(at + 1) : "";
  if (/[.,]/.test(frac)) return NaN;
  // Grouping splits the whole part into threes, with one kind of separator.
  if (/[.,]/.test(whole) && !/^\d{1,3}(\.\d{3})+$|^\d{1,3}(,\d{3})+$/.test(whole)) return NaN;
  const n = whole.replace(/[.,]/g, "") + (at >= 0 ? "." + frac : "");
  return /^(\d+\.?\d*|\.\d+)$/.test(n) ? Number(n) : NaN;
}
/** "2026-07-03" → "Jul 3, 2026"; anything else → "". */
export const dateLabel = (d) => (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "");

export function cleanName(s) {
  s = String(s || "").replace(/\b(inc|corp|corporation|ltd|limited|plc|co|holdings?|group|class [a-c]|cl [a-c]|sa|nv|ag|adr|sp|spons?|sponsored|ord|shs|common stock)\b\.?/gi, "").replace(/[-,/]+\s*$/, "").replace(/\s+/g, " ").trim();
  return s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) || s;
}
export const initials = (name) => String(name || "?").replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase() || "?";
