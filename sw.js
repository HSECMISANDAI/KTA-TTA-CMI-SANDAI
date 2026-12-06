const CACHE_NAME = 'cita-mobile-v49';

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
      // cache:'reload' supaya yang disimpan benar-benar versi terbaru dari server, bukan cache browser
      .then((cache) => cache.addAll(APP_SHELL.map((u) => new Request(u, { cache: 'reload' }))))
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

// Strategi: halaman = network-first; file lain (ikon, manifest) = stale-while-revalidate
// - Kalau ada di cache, tampilkan langsung (cepat, jalan walau offline)
// - Sambil diam-diam ambil versi terbaru dari network untuk update cache
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  // Hanya file aplikasi sendiri yang disimpan di cache. Permintaan ke Firebase/Google/CDN
  // (data, login, token) tidak boleh disimpan atau dijawab dari cache.
  if (new URL(req.url).origin !== self.location.origin) return;

  // Halaman aplikasi (index.html): ambil dari server dulu supaya pembaruan langsung tampil saat online.
  // Kalau offline / server gagal, pakai salinan di cache.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req, { cache: 'no-cache' })
        .then((networkRes) => {
          if (networkRes && networkRes.status === 200) {
            const resClone = networkRes.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', resClone));
          }
          return networkRes;
        })
        .catch(() => caches.match('./index.html').then((c) => c || caches.match('./')))
    );
    return;
  }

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
