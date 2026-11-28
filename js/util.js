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
/** "2026-07-03" → "Jul 3, 2026"; anything else → "". */
export const dateLabel = (d) => (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(d + "T12:00:00Z").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : "");

export function cleanName(s) {
  s = String(s || "").replace(/\b(inc|corp|corporation|ltd|limited|plc|co|holdings?|group|class [a-c]|cl [a-c]|sa|nv|ag|adr|sp|spons?|sponsored|ord|shs|common stock)\b\.?/gi, "").replace(/[-,/]+\s*$/, "").replace(/\s+/g, " ").trim();
  return s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()) || s;
}
export const initials = (name) => String(name || "?").replace(/[^A-Za-z0-9 ]/g, "").split(/\s+/).filter(Boolean).slice(0, 2).map((x) => x[0]).join("").toUpperCase() || "?";
