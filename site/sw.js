// Offline support: app shell cached on install; data and webcam images network-first with cache fallback.
const V = 'wa-bc-v72-boards';
const SHELL = ['./', 'index.html', 'style.css', 'i18n.js', 'snow-princess.js', 'phone.js', 'app.js', 'map.js', 'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'manifest.webmanifest', 'icon.svg'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(V).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== V).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

async function networkFirst(req, key) {
  const c = await caches.open(V);
  try {
    const res = await fetch(req);
    if (res.ok || res.type === 'opaque') await c.put(key || req, res.clone());
    return res;
  } catch (e) {
    const hit = await c.match(key || req, { ignoreSearch: true });
    if (hit) return hit;
    throw e;
  }
}

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin === location.origin) {
    if (url.pathname.endsWith('/data/latest.json')) return e.respondWith(networkFirst(req, 'data/latest.json'));
    // Live-stream stills: one cache entry per camera, whatever the ?t= refresh value.
    if (url.pathname.includes('/cams/')) return e.respondWith(networkFirst(req, url.origin + url.pathname));
    return e.respondWith(networkFirst(req));
  }
  // Map tiles: cache what was viewed so the map still works offline in the car.
  if (/tile\.opentopomap\.org|arcgisonline\.com/.test(url.host)) return e.respondWith(networkFirst(req));
  // Webcam images: keep the last copy of each camera (query string ignored) for offline viewing.
  // Observation photos: not cached (opaque cross-origin images take a lot of storage quota).
  if (/avalanche-org-media/.test(url.host)) return;
  if (req.destination === 'image') {
    const key = url.origin + url.pathname;
    return e.respondWith(networkFirst(req, key));
  }
});
