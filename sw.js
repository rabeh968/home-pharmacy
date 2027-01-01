const CACHE = 'home-pharmacy-v3.7';
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png',
  './apple-touch-icon.png',
  './assets/default-avatar.jpg',
  './css/theme.css',
  './css/app.css',
  './js/storage.js',
  './js/i18n.js',
  './js/meds.js',
  './js/charts.js',
  './js/sync.js',
  './js/scanner.js',
  './js/assistant.js',
  './js/gdrive.js',
  './js/export.js',
  './js/lock.js',
  './js/app.js'
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(ASSETS)));
});

self.addEventListener('message', event => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  // لا نخزّن طلبات Firebase أو Gemini API أو Google Apps Script
  if (/firebaseio\.com|googleapis\.com|script\.google\.com|script\.googleusercontent\.com/i.test(reqUrl.hostname)) return;

  const sameOrigin = reqUrl.origin === self.location.origin;
  const putCache = res => {
    if (res && (res.ok || res.type === 'opaque')) {
      const clone = res.clone();
      caches.open(CACHE).then(cache => cache.put(event.request, clone));
    }
    return res;
  };

  event.respondWith(
    sameOrigin
      ? fetch(event.request).then(putCache).catch(() => caches.match(event.request))
      : caches.match(event.request).then(hit => hit || fetch(event.request).then(putCache))
  );
});
