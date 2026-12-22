/*
 * sw.js — offline shell only.
 *
 * Caches this app's own files and nothing else. It never sees the camera: a
 * MediaStream is not a network request, so there is nothing for a worker to
 * intercept. It also refuses any request that is not a same-origin GET.
 *
 * The cache name carries the version. Bump it when the app changes; the
 * activate handler deletes every cache that is not the current one, so a stale
 * copy can never hide a new version.
 */

const VERSION = 'salah-v3';

const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './app.js',
  './detector.js',
  './machine.js',
  './prayer.js',
  './check.html',
  './manifest.webmanifest',
  './nosleep.mp4',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/apple-touch-icon.png',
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
