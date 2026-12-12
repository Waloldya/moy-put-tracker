'use strict';
const VERSION = '3.2.0';
const CACHE = 'moy-put-workout-v' + VERSION;
const assets = [
  './index.html', './style.css', './stats.css', './data.js', './tracker-core.js', './stats-ui.js',
  './app.js', './manifest.webmanifest', './icons/icon-192.png', './icons/icon-512.png', './icons/icon-180.png'
].map(path => /\.(js|css)$/.test(path) ? path + '?v=' + VERSION : path);

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(assets.map(path => new Request(new URL(path, self.registration.scope), {cache:'reload'})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('moy-put-workout-') && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET' || !request.url.startsWith(self.registration.scope)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    if (request.mode === 'navigate') {
      try { return await fetch(request); }
      catch { return (await cache.match('./index.html')) || Response.error(); }
    }
    return (await cache.match(request)) || fetch(request);
  })());
});
