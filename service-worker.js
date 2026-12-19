// Offline support for the workshop app.
// When you change index.html, raise this version number so phones get the update.
const VERSION = 'workshop-v13';
const CORE = [
  './',
  './index.html',
  './manifest.json',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon.png'
];
// Outside files worth keeping offline: the on-phone receipt reader (Tesseract) and its language files.
const CDN = ['cdn.jsdelivr.net', 'unpkg.com', 'tessdata.projectnaptha.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

self.addEventListener('install', e => {
  // cache:'reload' skips the browser's HTTP cache so the new version is really fetched
  e.waitUntil(
    caches.open(VERSION)
      .then(c => c.addAll(CORE.map(u => new Request(u, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== 'workshop-cdn').map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const putIfOk = (cacheName, key, res) => {
  if (res && (res.ok || res.type === 'opaque')) {
    const copy = res.clone();
    caches.open(cacheName).then(c => c.put(key, copy));
  }
  return res;
};

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;            // Gemini requests (POST) always go to the internet
  const url = new URL(req.url);

  // The app page: open the saved copy instantly (fast on weak internet), refresh it in the background.
  if (req.mode === 'navigate') {
    e.respondWith(
      caches.match('./index.html').then(hit => {
        const net = fetch(req).then(res => putIfOk(VERSION, './index.html', res)).catch(() => hit);
        if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
        return net;
      })
    );
    return;
  }

  // App files (icons, manifest): saved copy first.
  if (url.origin === location.origin) {
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(res => putIfOk(VERSION, req, res))));
    return;
  }

  // Receipt reader and language files: saved copy first, refreshed in the background.
  if (CDN.includes(url.hostname)) {
    e.respondWith(caches.open('workshop-cdn').then(c => c.match(req).then(hit => {
      const net = fetch(req).then(res => { if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res; }).catch(() => hit);
      return hit || net;
    })));
  }
});
