/*
 * Servis çalışanı: uygulama ikinci açılışta anında gelsin, bağlantı yokken de
 * açılsın diye dosyaları saklar. Oyun verisi WebSocket'ten geçer, saklanmaz.
 */
const CACHE = 'tavla-1';
/** Uygulamanın kök klasörü: "/" ya da GitHub Pages'te depo adı. */
const ROOT = new URL('./', location.href).pathname;
const SHELL = ROOT;
const KEEP = 160;

const open = () => caches.open(CACHE);

async function save(key, response) {
  const cache = await open();
  await cache.put(key, response);
  // Eski sürümlerin dosyaları birikmesin.
  const keys = await cache.keys();
  await Promise.all(keys.slice(0, Math.max(0, keys.length - KEEP)).map((old) => cache.delete(old)));
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    open()
      .then((cache) => cache.add(new Request(SHELL, { cache: 'reload' })))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) event.waitUntil(save(SHELL, response.clone()));
          return response;
        })
        .catch(async () => (await caches.match(SHELL)) ?? Response.error()),
    );
    return;
  }

  // Adında içerik özeti olan dosyalar değişmez; diğerleri arkada tazelenir.
  const file = pathname.slice(ROOT.length);
  const fixed = file.startsWith('assets/');
  if (!fixed && !/^(emoji|icons|themes)\/|^hero\.webp$/.test(file)) return;
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached && fixed) return cached;
      const fresh = fetch(request).then((response) => {
        if (response.ok) event.waitUntil(save(request, response.clone()));
        return response;
      });
      if (!cached) return fresh;
      event.waitUntil(fresh.catch(() => {}));
      return cached;
    }),
  );
});
