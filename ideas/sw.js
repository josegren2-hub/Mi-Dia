/* Service worker exclusivo de Ideas del libro. */
const SCOPE = self.registration.scope;
const PREFIX = 'ideas-libro:' + new URL(SCOPE).pathname + ':';
const CACHE = 'ideas-libro-v2';
const ASSETS = [
  './index.html',
  './styles.css',
  './theme.js',
  './app.js',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];
const url = (path) => new URL(path, SCOPE).href;
const ASSET_URLS = new Set(ASSETS.map(url));
const INDEX = url('./index.html');

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(ASSETS.map(path => new Request(url(path), { cache: 'reload' })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys
      .filter(key => key.startsWith(PREFIX) && key !== CACHE)
      .map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const target = new URL(request.url);
  const scope = new URL(SCOPE);
  if (target.origin !== scope.origin || !target.pathname.startsWith(scope.pathname)) return;

  target.search = '';
  target.hash = '';
  let key = target.href;

  if (request.mode === 'navigate' && (key === SCOPE || key === INDEX)) {
    key = INDEX;
  } else if (!ASSET_URLS.has(key)) {
    return;
  }

  // Serve the cached, consistent app shell immediately, including offline.
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(key);
    if (cached) return cached;
    const response = await fetch(request);
    if (response.ok && response.type === 'basic') {
      await cache.put(key, response.clone());
    }
    return response;
  })());
});
