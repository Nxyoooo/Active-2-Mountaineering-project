// Service Worker: App-Dateien offline verfügbar machen (Kartenkacheln werden nicht gecacht)
const CACHE = 'hoehenflug-v2';
const SHELL = [
  './', 'index.html', 'css/style.css', 'icon.svg', 'manifest.webmanifest',
  'vendor/maplibre/maplibre-gl.js', 'vendor/maplibre/maplibre-gl.css',
  'js/app.js', 'js/db.js', 'js/geo.js', 'js/format.js', 'js/sports.js', 'js/parsers.js',
  'js/elevation.js', 'js/demo.js', 'js/map3d.js', 'js/charts.js', 'js/recorder.js', 'js/watch.js',
];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  // Network first, damit Updates sofort ankommen; offline aus dem Cache
  e.respondWith(fetch(e.request).then((res) => {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
