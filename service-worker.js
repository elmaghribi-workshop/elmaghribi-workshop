// Offline support for the workshop app.
// When you change index.html, raise this version number so phones get the update.
const VERSION = 'workshop-v18';
const CDN_CACHE = 'workshop-cdn';
const CORE = ['./index.html', './', './manifest.json'];
const ICONS = ['./icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png', './icons/favicon.png'];
const FONTS = [400, 500, 600, 700].map(w => `https://cdn.jsdelivr.net/npm/@fontsource/readex-pro@5/${w}.css`);
// Outside files worth keeping offline: the font, the on-phone receipt reader (Tesseract) and its language files.
const CDN = ['cdn.jsdelivr.net', 'unpkg.com', 'tessdata.projectnaptha.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

// give up on the internet after `ms` so a weak connection never freezes the app
const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const c = await caches.open(VERSION);
    // the app page itself is required; cache:'reload' skips the browser's own cache so the new version is really fetched
    await c.addAll(CORE.map(u => new Request(u, { cache: 'reload' })));
    // icons and font: best effort — one missing file must not stop the update
    await Promise.all(ICONS.map(u => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
    const f = await caches.open(CDN_CACHE);
    await Promise.all(FONTS.map(u => f.match(u).then(hit => hit || f.add(u)).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== VERSION && k !== CDN_CACHE).map(k => caches.delete(k))))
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

  // The app page: open the saved copy instantly (works offline and on weak internet), refresh it in the background.
  if (req.mode === 'navigate') {
    e.respondWith((async () => {
      const hit = (await caches.match('./index.html', { ignoreSearch: true })) || (await caches.match('./', { ignoreSearch: true }));
      const net = fetch(req).then(res => putIfOk(VERSION, './index.html', res));
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      try { return await timeout(net, 15000); } catch (err) { return new Response('<meta charset="utf-8"><p style="font:18px sans-serif;padding:30px;text-align:center" dir="rtl">لا يوجد اتصال بالإنترنت. افتح التطبيق مرة واحدة والإنترنت متصل ليعمل بعدها بدون إنترنت.</p>', { headers: { 'content-type': 'text/html; charset=utf-8' } }); }
    })());
    return;
  }

  // App files (icons, manifest): saved copy first.
  if (url.origin === location.origin) {
    e.respondWith(caches.match(req, { ignoreSearch: true }).then(hit => hit || timeout(fetch(req), 8000).then(res => putIfOk(VERSION, req, res)).catch(() => new Response('', { status: 504 }))));
    return;
  }

  // Font, receipt reader and language files: saved copy first. If not saved and the internet is weak, stop waiting after a few seconds.
  if (CDN.includes(url.hostname)) {
    e.respondWith(caches.open(CDN_CACHE).then(async c => {
      const hit = await c.match(req);
      const net = fetch(req).then(res => { if (res.ok || res.type === 'opaque') c.put(req, res.clone()); return res; });
      if (hit) { e.waitUntil(net.catch(() => {})); return hit; }
      // big reader files get more time than the small font files
      const big = /tesseract|traineddata|tessdata|\.wasm/i.test(url.href);
      try { return await timeout(net, big ? 120000 : 5000); }
      catch (err) { return new Response('', { status: 504, headers: { 'content-type': /\.css/.test(url.pathname) ? 'text/css' : 'text/plain' } }); }
    }));
  }
});
