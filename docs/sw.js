/* ============================================================
   PACKET RUNNER — service worker
   Offline-first app shell. Everything the game needs is local,
   so a fully cached install runs with no network at all.
   ============================================================ */
const VERSION = 'v12';
const CACHE = 'packet-runner-' + VERSION;

/* Everything required to run with the network switched off. */
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './game.js',
  './questions.js',
  './notes-data.js',
  './study-data.js',
  './srs.js',
  './study.js',
  './music.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-192-maskable.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png',
  './icons/favicon.png'
];

/* Precache the shell. addAll() fails as a unit if one file 404s,
   so fall back to caching whatever we can. */
self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      await cache.addAll(ASSETS.map(u => new Request(u, { cache: 'reload' })));
    } catch (err) {
      await Promise.all(ASSETS.map(u => cache.add(u).catch(() => {})));
    }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)));
    await self.clients.claim();
    // tell open tabs which version is now live
    const cs = await self.clients.matchAll({ type: 'window' });
    cs.forEach(c => c.postMessage({ type: 'SW_ACTIVE', version: VERSION }));
  })());
});

/* Resolve any navigation to the one shell document we cached.
   Vercel's cleanUrls serves the site at "/" while the precache stores
   "./index.html", so both must resolve to the same cached response. */
async function shellResponse(cache) {
  return (await cache.match('index.html'))
    || (await cache.match('./index.html'))
    || (await cache.match('./'))
    || (await cache.match('/'))
    || null;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== location.origin) return;
  if (url.pathname.includes('/.well-known/')) return;

  // ---- navigations: app shell, offline-first ----
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const cached = await shellResponse(cache);
      // refresh the shell in the background when the network is available
      const net = fetch(req).then(async (res) => {
        if (res && res.ok) {
          const copy = res.clone();
          cache.put('index.html', copy).catch(() => {});
        }
        return res;
      }).catch(() => null);
      if (cached) {
        net.catch(() => {});
        // A cached Response can carry `redirected: true` from the original fetch.
        // Handing that back for a navigation makes the browser treat the load as a
        // failed redirect, so rebuild it as a plain, non-redirected response.
        try {
          const body = await cached.blob();
          return new Response(body, {
            status: 200,
            statusText: 'OK',
            headers: {
              'Content-Type': 'text/html; charset=utf-8',
              'Cache-Control': 'no-cache'
            }
          });
        } catch (err) {
          return cached;
        }
      }
      const res = await net;
      if (res) return res;
      return new Response(
        '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">' +
        '<body style="background:#05070f;color:#c8daf6;font:16px/1.5 system-ui;padding:2rem;text-align:center">' +
        '<h1 style="color:#22d3ee">OFFLINE</h1><p>Packet Runner has not finished caching yet. ' +
        'Reconnect once, then it will open with no internet.</p></body>',
        { status: 200, headers: { 'Content-Type': 'text/html; charset=utf-8' } }
      );
    })());
    return;
  }

  // ---- assets: cache-first, then network, backfill as we go ----
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req);
    if (hit) {
      fetch(req).then(res => { if (res && res.ok) cache.put(req, res.clone()).catch(() => {}); }).catch(() => {});
      return hit;
    }
    try {
      const res = await fetch(req);
      if (res && res.ok) cache.put(req, res.clone()).catch(() => {});
      return res;
    } catch (err) {
      const loose = await cache.match(req, { ignoreSearch: true });
      if (loose) return loose;
      return new Response('', { status: 504, statusText: 'Offline' });
    }
  })());
});

/* Allow the page to trigger an immediate update. */
self.addEventListener('message', (e) => {
  if (e.data === 'SKIP_WAITING') self.skipWaiting();
  if (e.data === 'VERSION' && e.source) e.source.postMessage({ type: 'SW_VERSION', version: VERSION });
});
