/**
 * Keep every laptop and phone on the newest version, without anyone clearing caches or hard-refreshing.
 *
 * The installed app keeps a copy of itself so it opens offline. Normally the service worker swaps in new
 * versions, but on old Chrome or a device that sleeps a lot it can get stuck on an old copy. So the app also
 * asks the server which version is live (/version.json, never cached). If it is running an older one it
 * updates and reloads. If a reload does not help, it removes the stored app copy and loads fresh.
 * Saved sales live in a separate database (IndexedDB) and are never touched.
 *
 * The POS never reloads in the middle of a sale: it waits until the cart is empty and payment is closed.
 */
import { registerSW } from "virtual:pwa-register";

let busy = false;
let pending = "";
let reg: ServiceWorkerRegistration | undefined;
const FORCED = "toyes-update-forced";

const apply = async (v: string) => {
  if (busy) { pending = v; return; }
  pending = "";
  // Never loop: at most two tries per new version in this window.
  const tries = Number(sessionStorage.getItem(`${FORCED}:${v}`) ?? 0);
  if (tries >= 2) return;
  sessionStorage.setItem(`${FORCED}:${v}`, String(tries + 1));
  // Already reloaded once for this version and still old: drop the stored app copy (not the sales).
  if (sessionStorage.getItem(FORCED) === "1") {
    try {
      for (const r of (await navigator.serviceWorker?.getRegistrations()) ?? []) await r.unregister();
      if ("caches" in window) for (const k of await caches.keys()) await caches.delete(k);
    } catch { /* ignore */ }
  }
  sessionStorage.setItem(FORCED, "1");
  location.reload();
};

/** The POS marks itself busy while a sale is being rung up; a waiting update runs once it is free. */
export const setAppBusy = (b: boolean) => {
  busy = b;
  if (!b && pending) void apply(pending);
};

/** Look for a newer version now (on open, when the app comes back on screen, and on "Sync now"). */
export const checkForUpdate = async () => {
  if (!navigator.onLine) return;
  try {
    const r = await fetch(`/version.json?t=${Date.now()}`, { cache: "no-store" });
    if (!r.ok) return;
    const { v } = (await r.json()) as { v?: string };
    if (!v || v === __BUILD_ID__) { sessionStorage.removeItem(FORCED); return; }
    await reg?.update().catch(() => undefined);
    await apply(v);
  } catch { /* offline or blocked: try again later */ }
};

export const startAutoUpdate = () => {
  registerSW({ immediate: true, onRegisteredSW(_url, r) { reg = r; } });
  if (import.meta.env.DEV) return;
  void checkForUpdate();
  // A till stays open on screen all day, so also look every 30 minutes (one ~30-byte request).
  setInterval(() => void checkForUpdate(), 30 * 60_000);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void checkForUpdate(); });
};
