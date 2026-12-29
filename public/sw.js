/* Commissire service worker — app-shell caching for installability + offline.
 * Bump CACHE_VERSION to force clients onto a fresh cache after a deploy.
 *
 * SECURITY: account data is NEVER cached here. The API (/api/*) and Socket.IO
 * (/socket.io/*) are same-origin in production; caching them served one account's
 * /me, race list and snapshots to the next account on the same device (v2 bug,
 * fixed in v3). Only static, non-personal files are cached. */
const CACHE_VERSION = 'commissire-v10';
// Branding files keep their names between releases: fetched past the HTTP cache when a new worker installs.
const BRANDING = [
  '/favicon.ico',
  '/favicon.ico?v=2',
  '/favicon-32.png?v=2',
  '/apple-touch-icon.png?v=2',
  '/brand/icon.png',
  '/brand/logo-transparent.png',
  '/brand/logo-white.png',
  '/pwa-192.png?v=2',
  '/pwa-512.png?v=2',
];
const APP_SHELL = [
  '/',
  '/index.html',
  '/manifest.json',
  // Small copies of the gallery covers, so race cards show their pictures offline.
  '/images/thumb/1.webp',
  '/images/thumb/2.webp',
  '/images/thumb/3.webp',
  // Offline OCR (Scan Start List) — vendored by `npm run ocr-assets`.
  // The two SIMD cores cover all current browsers; the plain-lstm fallback
  // for legacy devices is served same-origin and cached on first use.
  '/ocr/worker.min.js',
  '/ocr/core/tesseract-core-relaxedsimd-lstm.wasm.js',
  '/ocr/core/tesseract-core-simd-lstm.wasm.js',
  '/ocr/lang/heb.traineddata',
  '/ocr/lang/eng.traineddata',
];

/** Never cached, never answered from a cache: account data and live traffic. */
const isPrivate = (url) => /\/(api|socket\.io)\//.test(url.pathname);

// Without these the app cannot start: a failed download fails the install, and the running version stays.
async function cacheShell(cache) {
  const res = await fetch(new Request('/index.html', { cache: 'reload' }));
  if (!res.ok) throw new Error('index.html ' + res.status);
  const html = await res.clone().text();
  await cache.put('/index.html', res.clone());
  await cache.put('/', res);
  // The start-up code and styles this index.html names, so the new version also opens offline.
  await cache.addAll([...new Set(html.match(/\/assets\/[\w.-]+\.(?:js|css)/g) || [])]);
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_VERSION);
      try {
        await cacheShell(cache);
      } catch (error) {
        await caches.delete(CACHE_VERSION);
        throw error;
      }
      // Everything else is nice to have: one 404 must not fail the install.
      await Promise.allSettled([
        ...APP_SHELL.filter((url) => url !== '/' && url !== '/index.html').map((url) => cache.add(url)),
        ...BRANDING.map(async (url) => cache.add(new Request(url, { cache: 'reload' }))),
      ]);
      // A new version waits for "Update now" (or for every tab to close). The one exception is the security
      // fix of v3: a v1 / v2 worker answered /api/* from its cache and must stop controlling pages at once.
      if ((await caches.keys()).some((key) => /^commissire-v[12]$/.test(key))) self.skipWaiting();
    })()
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const current = await caches.open(CACHE_VERSION);
      for (const key of await caches.keys()) {
        if (key === CACHE_VERSION) continue;
        const old = await caches.open(key);
        // Keep the running version's static files (offline), drop every API response.
        for (const req of await old.keys()) {
          if (isPrivate(new URL(req.url))) continue;
          if (await current.match(req)) continue;
          const res = await old.match(req);
          if (res) await current.put(req, res);
        }
        await caches.delete(key);
      }
      // Belt and braces: nothing private in the current cache either.
      for (const req of await current.keys()) {
        if (isPrivate(new URL(req.url))) await current.delete(req);
      }
      await self.clients.claim();
    })()
  );
});

const keepsItsName = (url) => !/\/(assets|simulator-assets)\//.test(url.pathname) && /\.json$/.test(url.pathname);

/** A weak signal must not hold the screen: after this the cached copy is used. */
const FRESH_WAIT_MS = 3000;

function fetchAndCache(request, init) {
  return fetch(request, init).then((response) => {
    const noStore = /no-store|private/i.test(response.headers.get('cache-control') || '');
    if (response.ok && response.type === 'basic' && !noStore) {
      const copy = response.clone();
      caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
    }
    return response;
  });
}

async function freshFirst(request) {
  const current = await caches.open(CACHE_VERSION);
  const cached = (await current.match(request)) || (await caches.match(request));
  const network = fetchAndCache(request, { cache: 'no-cache' });
  if (!cached) return network;
  return Promise.race([
    network.then((response) => (response.ok ? response : cached)).catch(() => cached),
    new Promise((resolve) => setTimeout(() => resolve(cached), FRESH_WAIT_MS)),
  ]);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // don't touch cross-origin
  if (isPrivate(url)) return; // straight to the network, never cached

  // Navigations: network-first so the app stays up to date, fall back to
  // cached shell when offline so the installed app still opens.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).catch(() =>
        caches.match(request).then((r) => r || caches.match('/index.html'))
      )
    );
    return;
  }

  // Translations and data lists keep their names between releases: the network first, the copy when offline.
  if (keepsItsName(url)) {
    event.respondWith(freshFirst(request));
    return;
  }

  // Other static files: cache-first, then network (and cache the result).
  event.respondWith(caches.match(request).then((cached) => cached || fetchAndCache(request)));
});
