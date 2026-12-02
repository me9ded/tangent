/* The iOS app (mobile/) runs this same page inside Capacitor, which puts window.Capacitor and its
   plugins on the page before any script runs. On the web there's no Capacitor, so everything here
   is false or does what the browser would do. Each function takes the global object so unit tests
   can pass a stand-in. */

/** True inside the iOS app. */
export function isNative(g = globalThis) {
  const c = g.Capacitor;
  return !!(c && typeof c.isNativePlatform === "function" && c.isNativePlatform());
}

/** A Capacitor plugin by name ("LocalNotifications", "Haptics", "StatusBar"), or null on the web. */
export function plugin(name, g = globalThis) {
  if (!isNative(g)) return null;
  const p = g.Capacitor.Plugins;
  return (p && p[name]) || null;
}

/** iOS notification ids are 32-bit integers: one per symbol, so a new alert for it replaces the old one. */
export function notifId(sym) {
  let h = 7;
  for (const ch of String(sym)) h = (h * 31 + ch.codePointAt(0)) | 0;
  return (h & 0x7fffffff) || 1;
}

/** A short buzz: "tick" when pull-to-refresh is ready, "alert" when an alert goes off. */
export function buzz(kind, g = globalThis) {
  try {
    const h = plugin("Haptics", g);
    if (h) {
      const p = kind === "alert" ? h.notification({ type: "WARNING" }) : h.impact({ style: "LIGHT" });
      if (p && p.catch) p.catch(() => {});
      return;
    }
    const nav = g.navigator;
    if (nav && nav.vibrate) nav.vibrate(kind === "alert" ? [90, 60, 90] : 8);
  } catch (e) {}
}

/** In the app, the status bar's text follows a forced Light or Dark theme ("DARK" means light text). */
export function statusBarFor(theme, g = globalThis) {
  const sb = plugin("StatusBar", g);
  if (!sb) return;
  const style = theme === "dark" ? "DARK" : theme === "light" ? "LIGHT" : "DEFAULT";
  try { const p = sb.setStyle({ style }); if (p && p.catch) p.catch(() => {}); } catch (e) {}
}
