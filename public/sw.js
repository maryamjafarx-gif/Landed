// Landed service worker: makes the app installable and lets the app screen open
// without a connection. It caches only the app's own code and icons — never
// client data or anything from /api — and always tries the network first, so
// updates show up straight away.
const CACHE = 'landed-shell-v3';
const SHELL = ['/', '/index.html', '/style.css', '/app.js', '/quality.js', '/shared/rules.js', '/shared/countries.js', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/sign')) return; // never cache client data or signing pages
  const isPage = e.request.mode === 'navigate';
  if (!isPage && !SHELL.includes(url.pathname)) return;
  e.respondWith(
    fetch(e.request).then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(isPage ? '/index.html' : e.request, copy)); }
      return res;
    }).catch(() => caches.match(isPage ? '/index.html' : e.request)),
  );
});
