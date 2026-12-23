/*
 * sw.js — offline shell only.
 *
 * Caches this app's own files and nothing else. It refuses any request that is
 * not a same-origin GET, so nothing off-origin can enter the cache.
 *
 * The cache name carries the version. Bump it when the app changes; the
 * activate handler deletes every cache that is not the current one, so a stale
 * copy can never hide a new version.
 */

const VERSION = 'salah-v8';

// The three assets the page loads with a ?v= query are listed with the same
// query, so the cache matches what the page actually asks for. The query is
// what makes a deploy visible even to a phone whose old worker is still
// serving the page: an unknown URL cannot be answered from the old cache, so
// it goes to the network.
const ASSETS = [
  './',
  './index.html',
  './styles.css?v=8',
  './app.js?v=8',
  './prayer.js?v=8',
  './manifest.webmanifest?v=8',
  './icons/sajjada-192.png',
  './icons/sajjada-512.png',
  './icons/sajjada-maskable-512.png',
  './icons/sajjada-180.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(VERSION)
      .then((cache) => cache.addAll(ASSETS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  // Pages: network first, so a new version shows up the moment there is one.
  // The cache is the fallback when there is no network at all.
  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).catch(() =>
        caches.match('./index.html').then((hit) => hit || caches.match('./'))
      )
    );
    return;
  }

  // Everything else: cache first, then network, and keep what comes back.
  event.respondWith(
    caches.match(req).then((hit) => {
      if (hit) return hit;
      return fetch(req).then((res) => {
        if (res && res.ok && res.type === 'basic') {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
