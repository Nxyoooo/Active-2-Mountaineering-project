// Service Worker: App-Dateien offline verfügbar machen (Kartenkacheln werden nicht gecacht)
const CACHE = 'matterwatch-v7';
const SHELL = [
  './', 'index.html', 'css/style.css', 'manifest.webmanifest',
  'img/icon.svg', 'img/icon-192.png', 'img/matterhorn-960.jpg', 'img/matterhorn-1610.jpg',
  'vendor/maplibre/maplibre-gl.js', 'vendor/maplibre/maplibre-gl.css',
  'vendor/fonts/inter-latin-400-normal.woff2', 'vendor/fonts/inter-latin-500-normal.woff2',
  'vendor/fonts/inter-latin-600-normal.woff2', 'vendor/fonts/inter-latin-700-normal.woff2',
  'vendor/fonts/barlow-semi-condensed-latin-500-normal.woff2', 'vendor/fonts/barlow-semi-condensed-latin-600-normal.woff2',
  'vendor/fonts/barlow-semi-condensed-latin-700-normal.woff2',
  'js/app.js', 'js/db.js', 'js/geo.js', 'js/format.js', 'js/sports.js', 'js/parsers.js', 'js/fit.js', 'js/elevation.js',
  'js/demo.js', 'js/map3d.js', 'js/charts.js', 'js/recorder.js', 'js/icons.js', 'js/brand.js', 'js/ui.js',
  'js/theme.js', 'js/prefs.js', 'js/settings.js', 'js/stats.js', 'js/gear.js', 'js/training.js',
];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  // Große, unveränderliche Dateien (Kartenbibliothek, Schriften, Bilder) direkt aus dem Cache –
  // spart bei jedem Start rund 1,5 MB Download. Neue Versionen kommen über einen neuen Cache-Namen.
  if (/\/(vendor|img)\//.test(url.pathname)) {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    })));
    return;
  }
  // App-Code: Network first, damit Updates sofort ankommen; offline aus dem Cache
  e.respondWith(fetch(e.request).then((res) => {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(e.request, copy));
    return res;
  }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
