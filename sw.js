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

const VERSION = 'salah-v211';

// The three assets the page loads with a ?v= query are listed with the same
// query, so the cache matches what the page actually asks for. The query is
// what makes a deploy visible even to a phone whose old worker is still
// serving the page: an unknown URL cannot be answered from the old cache, so
// it goes to the network.
const ASSETS = [
  './',
  './index.html',
  './styles.css?v=94',
  './app.js?v=92',
  './prayer.js?v=85',
  './adhkar.js?v=92',
  './manifest.webmanifest?v=84',
  './tasbih.js?v=85',
  './quran-verses.js?v=12',
  './seerah.js?v=89',
  './seerah-data.js?v=189',
  './quran-text.js?v=88',
  './quran.js?v=93',
  './quran-pages.js?v=1',
  './quran/1.json',
  './quran/2.json',
  './quran/3.json',
  './quran/4.json',
  './quran/5.json',
  './icons/sajjada-192.png',
  './icons/sajjada-512.png',
  './icons/sajjada-maskable-512.png',
  './icons/sajjada-180.png',
];

// adhan.mp3 is deliberately not in this list. It is 1.4 MB and most
// visits never play it, so the page pulls it down quietly a couple of seconds
// after it opens and the fetch handler below keeps the copy. The first open
// therefore does not wait on it, and every open after that has it offline.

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
      // بنمسح كواشينا القديمة بس (salah-*). كاش صوت القرآن (quran-audio-*)
      // اللي المستخدم نزّله بإيده ميتشالش مع كل رفعة.
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION && k.indexOf('salah-') === 0).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (url.origin !== self.location.origin) return;

  // صوت السيرة بيتخزن في كاش خاص بيه (seerah-audio-*) لما المستخدم يشغّله أو
  // ينزّله، والكاش ده مش بيتمسح مع تحديث النسخة. فالـsw بيسيبه يعدّي للنت
  // من غير ما يخزنه تاني في كاش النسخة.
  if (url.pathname.indexOf('/audio/') !== -1) return;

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
        // 200 only: a partial answer to a range request must never stand in
        // for the whole recording.
        if (res && res.status === 200 && res.type === 'basic') {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(req, copy)).catch(() => {});
        }
        return res;
      });
    })
  );
});
