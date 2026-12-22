import { lazy, type ComponentType } from "react";

const KEY = "toyes-page-reload";
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Load a page's code, and recover if it can't be fetched. That happens on a weak network, and after an update,
 * when a page that was already open asks for a file the new version no longer has. Try again, then reload once
 * to get the new version. If it still fails, the error goes to the ErrorBoundary, so nobody is left on a blank page.
 */
export const loadPage = async <T,>(get: () => Promise<T>, reload = () => window.location.reload(), pause = 800): Promise<T> => {
  const done = (m: T) => { try { sessionStorage.removeItem(KEY); } catch { /* storage blocked */ } return m; };
  try { return done(await get()); } catch { await wait(pause); }
  try { return done(await get()); } catch (e) {
    let fresh = false;
    try { fresh = navigator.onLine && !sessionStorage.getItem(KEY); if (fresh) sessionStorage.setItem(KEY, "1"); } catch { /* storage blocked: don't risk a reload loop */ }
    if (!fresh) throw e;
    reload();
    return new Promise<T>(() => {}); // the page is reloading
  }
};

export const lazyPage = (get: () => Promise<{ default: ComponentType }>) => lazy(() => loadPage(get));
