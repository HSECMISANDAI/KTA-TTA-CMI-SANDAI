const CACHE_NAME = 'cita-mobile-v43';

// File inti aplikasi (app shell) — wajib ada supaya halaman bisa dibuka tanpa internet
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(APP_SHELL))
      .catch((err) => console.warn('SW install cache error:', err))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Strategi: stale-while-revalidate
// - Kalau ada di cache, tampilkan langsung (cepat, jalan walau offline)
// - Sambil diam-diam ambil versi terbaru dari network untuk update cache
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  // Hanya file aplikasi sendiri yang disimpan di cache. Permintaan ke Firebase/Google/CDN
  // (data, login, token) tidak boleh disimpan atau dijawab dari cache.
  if (new URL(req.url).origin !== self.location.origin) return;

  event.respondWith(
    caches.match(req).then((cached) => {
      const networkFetch = fetch(req)
        .then((networkRes) => {
          if (networkRes && networkRes.status === 200) {
            const resClone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(req, resClone));
          }
          return networkRes;
        })
        .catch(() => cached); // Offline & tidak ada di cache -> biarkan gagal secara wajar

      return cached || networkFetch;
    })
  );
});
