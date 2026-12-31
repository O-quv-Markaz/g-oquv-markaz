/*
 * Service worker of the games section (admin / teacher). It does exactly two things and leaves every other request alone:
 *  1. /_next/static/*  (the hashed scripts, styles, fonts of the app): cache first, so the offline games app can start without the internet.
 *  2. the offline games page /{locale}/admin/games/offline: network first, the last good copy when the network is down.
 *     A navigation to any /{locale}/admin/games... page while offline is answered with that offline page.
 * Never cached: API answers, other pages, anything with a redirect (a login page) or an error. No password, token or form data is stored here.
 */
const VERSION = "games-v1";
const STATIC = `ziyora-static-${VERSION}`;
const PAGES = `ziyora-pages-${VERSION}`;
const OFFLINE_PAGE = /^\/(uz|ru|en)\/admin\/games\/offline\/?$/;
const GAMES_PAGE = /^\/(uz|ru|en)\/admin\/games(\/|$)/;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const k of await caches.keys()) if (![STATIC, PAGES].includes(k) && k.startsWith("ziyora-")) await caches.delete(k);
    await self.clients.claim();
  })());
});
self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "clear") event.waitUntil((async () => { for (const k of await caches.keys()) if (k.startsWith("ziyora-")) await caches.delete(k); })());
});

const cacheable = (r) => r && r.ok && !r.redirected && r.type === "basic";
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("timeout")), ms))]);

async function networkFirst(request, key, cacheName, fallbackKey) {
  const cache = await caches.open(cacheName);
  try {
    const hit = await cache.match(key);
    const res = await (hit ? withTimeout(fetch(request), 5000) : fetch(request));
    if (cacheable(res)) await cache.put(key, res.clone());
    return res;
  } catch (err) {
    const copy = (await cache.match(key)) || (fallbackKey ? await cache.match(fallbackKey) : undefined);
    if (copy) return copy;
    throw err;
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC);
      const hit = await cache.match(req);
      if (hit) return hit;
      const res = await fetch(req);
      if (cacheable(res)) await cache.put(req, res.clone());
      return res;
    })());
    return;
  }
  // the app's own RSC / prefetch requests are never touched
  if (url.searchParams.has("_rsc") || req.headers.get("RSC") === "1") return;

  if (OFFLINE_PAGE.test(url.pathname)) {
    const key = url.pathname.replace(/\/$/, "");
    event.respondWith(networkFirst(req, key, PAGES, null));
    return;
  }
  if (req.mode === "navigate" && GAMES_PAGE.test(url.pathname)) {
    const locale = url.pathname.split("/")[1];
    // online: the real page (the network answers); offline: the offline games app
    event.respondWith((async () => {
      try { return await fetch(req); } catch (err) {
        const copy = await (await caches.open(PAGES)).match(`/${locale}/admin/games/offline`);
        if (copy) return copy;
        throw err;
      }
    })());
  }
});
