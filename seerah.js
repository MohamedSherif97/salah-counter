/* «اعرف نبيك» — قائمة الحلقات وقراءتها.
   بيحفظ آخر حلقة وصل لها، وكل حلقة خلّصها. */
(function () {
  'use strict';

  var data = window.SEERAH;
  if (!data || !Array.isArray(data.episodes) || !data.episodes.length) return;

  // الوصف بيتكتب من مكان واحد: بيانات السيرة. السطر في HTML بيفضل فاضي.
  var subEl = document.querySelector('.sr-sub');
  if (subEl && data.subtitle) subEl.textContent = data.subtitle;

  var KEY = 'seerah-v1';
  var el = {
    btn: document.getElementById('seerah-btn'),
    meta: document.getElementById('seerah-meta'),
    sheet: document.getElementById('seerah'),
    close: document.getElementById('sr-close'),
    title: document.getElementById('sr-title'),
    count: document.getElementById('sr-count'),
    listView: document.getElementById('sr-list-view'),
    list: document.getElementById('sr-list'),
    resume: document.getElementById('sr-resume'),
    read: document.getElementById('sr-read'),
    scroll: document.getElementById('sr-scroll'),
    back: document.getElementById('sr-back'),
    epN: document.getElementById('sr-ep-n'),
    epT: document.getElementById('sr-ep-t'),
    body: document.getElementById('sr-body'),
    notes: document.getElementById('sr-notes'),
    take: document.getElementById('sr-take'),
    src: document.getElementById('sr-src'),
    next: document.getElementById('sr-next'),
    audio: document.getElementById('sr-audio'),
    play: document.getElementById('sr-play'),
    playIco: document.getElementById('sr-play-ico'),
    playLbl: document.getElementById('sr-play-lbl'),
    bar: document.getElementById('sr-bar'),
    fill: document.getElementById('sr-fill'),
    time: document.getElementById('sr-time'),
    dl: document.getElementById('sr-dl')
  };
  if (!el.btn || !el.sheet) return;

  function readStore() {
    try {
      var s = JSON.parse(localStorage.getItem(KEY) || '{}');
      return { last: Number(s.last) || 0, done: Array.isArray(s.done) ? s.done : [] };
    } catch (e) { return { last: 0, done: [] }; }
  }
  function saveStore(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* ignore */ } }

  var store = readStore();
  var openId = 0;

  /* الدقايق من طول الحلقة نفسها: 120 كلمة في الدقيقة. */
  function mins(ep) {
    var words = ep.body.join(' ').split(/\s+/).length;
    return Math.max(2, Math.round(words / 120));
  }

  function byId(id) {
    for (var i = 0; i < data.episodes.length; i++) if (data.episodes[i].id === id) return data.episodes[i];
    return null;
  }
  function indexOf(id) {
    for (var i = 0; i < data.episodes.length; i++) if (data.episodes[i].id === id) return i;
    return -1;
  }

  function paintMeta() {
    var total = data.episodes.length;
    if (!store.done.length && !store.last) { el.meta.textContent = total + ' حلقات'; return; }
    var done = store.done.length;
    if (done >= total) { el.meta.textContent = 'خلصت الـ' + total + ' حلقات'; return; }
    var next = byId(store.last) ? store.last : (data.episodes[done] || data.episodes[0]).id;
    el.meta.textContent = 'كمّل من حلقة ' + next;
  }

  function paintList() {
    el.list.textContent = '';
    data.episodes.forEach(function (ep, i) {
      var row = document.createElement('button');
      row.type = 'button';
      row.className = 'sr-row';
      if (store.done.indexOf(ep.id) >= 0) row.classList.add('done');
      if (ep.id === store.last) row.classList.add('here');

      var n = document.createElement('span');
      n.className = 'sr-n';
      n.textContent = String(ep.id);

      var mid = document.createElement('span');
      mid.className = 'sr-mid';
      var t = document.createElement('span');
      t.className = 'sr-t';
      t.textContent = ep.title;
      var m = document.createElement('span');
      m.className = 'sr-m';
      m.textContent = mins(ep) + ' دقايق';
      mid.appendChild(t);
      mid.appendChild(m);

      var mark = document.createElement('span');
      mark.className = 'sr-mark';
      mark.textContent = store.done.indexOf(ep.id) >= 0 ? '✓' : '';

      row.appendChild(n);
      row.appendChild(mid);
      row.appendChild(mark);
      row.addEventListener('click', function () { openEp(ep.id); });
      el.list.appendChild(row);
    });

    var here = store.last ? byId(store.last) : null;
    if (here && store.done.length < data.episodes.length) {
      el.resume.hidden = false;
      el.resume.textContent = 'كمّل من حيث وقفت · حلقة ' + here.id + ': ' + here.title;
    } else {
      el.resume.hidden = true;
    }

    el.count.textContent = store.done.length
      ? 'خلصت ' + store.done.length + ' من ' + data.episodes.length
      : data.episodes.length + ' حلقات';
    paintMeta();
  }

  // ---------- صوت الحلقة ----------
  // الحلقات اللي معاها تسجيل. اللي مش هنا بيفضل نص من غير زرار — عشان
  // مفيش زرار بيضرب 404. زوّد الرقم هنا أول ما التسجيل ينزل.
  var AUDIO_EPS = { 1: 1, 2: 1, 4: 1, 6: 1, 7: 1 };
  // كاش الصوت اسمه مش من عيلة salah-*، فمش بيتمسح مع تحديث النسخة:
  // اللي نزّله بيفضل معاه أوفلاين.
  var AUDIO_CACHE = 'seerah-audio-v1';
  var AUDIO_DONE = 'seerah-audio-done-v1';
  var AUDIO_BASE = (location.protocol === 'file:')
    ? 'https://mohamedsherif97.github.io/salah-counter/' : '';
  var audioCache = null, audioEl = null, audioObj = '', audioId = 0;

  function pad3(n) { return ('000' + n).slice(-3); }
  function audioUrl(id) { return AUDIO_BASE + 'audio/seerah/ep' + pad3(id) + '.mp3'; }
  function openCache() {
    if (!audioCache) {
      audioCache = (typeof caches !== 'undefined')
        ? caches.open(AUDIO_CACHE)
        : Promise.reject(new Error('no-cache'));
    }
    return audioCache;
  }
  function cachedAudio(url) {
    return openCache().then(function (c) { return c.match(url); })
      .then(function (hit) { return hit ? hit.blob() : null; });
  }
  // بيجيب الملف من الكاش، ولو مش موجود بينزّله وبيحفظه — فالحلقة اللي
  // اتسمعت مرة بتشتغل بعد كده من غير نت.
  function ensureAudio(url) {
    return cachedAudio(url).then(function (b) {
      if (b) return b;
      return fetch(url, { mode: 'cors' }).then(function (r) {
        if (!r.ok) throw new Error('http ' + r.status);
        var copy = r.clone();
        openCache().then(function (c) { c.put(url, copy); }).catch(function () {});
        return r.blob();
      });
    });
  }
  function marked(id) {
    try {
      var m = JSON.parse(localStorage.getItem(AUDIO_DONE) || '{}');
      return !!m[id];
    } catch (e) { return false; }
  }
  function mark(id) {
    try {
      var m = JSON.parse(localStorage.getItem(AUDIO_DONE) || '{}');
      m[id] = 1;
      localStorage.setItem(AUDIO_DONE, JSON.stringify(m));
    } catch (e) { /* ignore */ }
  }
  function fmt(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var m = Math.floor(sec / 60), r = sec % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }
  function paintPlay() {
    var on = audioEl && !audioEl.paused && !audioEl.ended;
    el.playIco.textContent = on ? '⏸' : '▶';
    el.playLbl.textContent = on ? 'وقف' : 'اسمع الحلقة';
    if (on) el.play.classList.add('on'); else el.play.classList.remove('on');
  }
  function paintProgress() {
    var d = (audioEl && audioEl.duration) || 0;
    var t = (audioEl && audioEl.currentTime) || 0;
    el.fill.style.width = d ? Math.min(100, (t / d) * 100) + '%' : '0%';
    el.time.textContent = fmt(t) + ' / ' + fmt(d);
  }
  function paintDl(id) {
    if (!el.dl) return;
    if (marked(id)) { el.dl.textContent = 'اتنزلت ✓'; el.dl.disabled = true; return; }
    el.dl.disabled = false;
    el.dl.textContent = 'تنزيل للاستماع بدون انترنت';
    cachedAudio(audioUrl(id)).then(function (b) {
      if (b && openId === id) { mark(id); el.dl.textContent = 'اتنزلت ✓'; el.dl.disabled = true; }
    }).catch(function () { /* مفيش Cache API */ });
  }
  function stopAudio() {
    if (audioEl) { try { audioEl.pause(); } catch (e) { /* ignore */ } }
    if (audioObj) { URL.revokeObjectURL(audioObj); audioObj = ''; }
    audioEl = null; audioId = 0;
    el.fill.style.width = '0%';
    el.time.textContent = '0:00';
    paintPlay();
  }
  function togglePlay() {
    // شغال؟ وقّف. واقف؟ كمّل من نفس المكان — مش من الأول.
    if (audioEl && !audioEl.paused) { audioEl.pause(); paintPlay(); return; }
    if (audioEl) {
      if (audioEl.ended) audioEl.currentTime = 0;
      var pr = audioEl.play();
      if (pr && pr.catch) pr.catch(function () {});
      paintPlay();
      return;
    }
    var id = openId, url = audioUrl(id);
    el.playLbl.textContent = 'بنحمّل…';
    ensureAudio(url).then(function (b) {
      if (openId !== id) return;
      if (audioObj) URL.revokeObjectURL(audioObj);
      audioObj = URL.createObjectURL(b);
      audioEl = new Audio(audioObj);
      audioId = id;
      audioEl.addEventListener('timeupdate', paintProgress);
      audioEl.addEventListener('loadedmetadata', paintProgress);
      audioEl.addEventListener('play', paintPlay);
      audioEl.addEventListener('pause', paintPlay);
      audioEl.addEventListener('ended', paintPlay);
      var p = audioEl.play();
      if (p && p.catch) p.catch(function () { el.playLbl.textContent = 'اسمع الحلقة'; });
      paintPlay();
      if (el.dl && !marked(id)) { mark(id); el.dl.textContent = 'اتنزلت ✓'; el.dl.disabled = true; }
    }).catch(function () {
      el.playLbl.textContent = 'محتاج نت';
    });
  }
  function seekAt(ev) {
    if (!audioEl || !audioEl.duration) return;
    var r = el.bar.getBoundingClientRect();
    var x = (ev.clientX - r.left) / r.width;
    // الشريط في صفحة عربية (RTL): البداية على اليمين.
    if (getComputedStyle(el.bar).direction === 'rtl') x = 1 - x;
    audioEl.currentTime = Math.max(0, Math.min(1, x)) * audioEl.duration;
    paintProgress();
  }
  if (el.play) el.play.addEventListener('click', togglePlay);
  if (el.bar) el.bar.addEventListener('click', seekAt);
  if (el.dl) el.dl.addEventListener('click', function () {
    var id = openId;
    el.dl.disabled = true;
    el.dl.textContent = 'بنزّل…';
    ensureAudio(audioUrl(id)).then(function () {
      mark(id);
      if (openId === id) { el.dl.textContent = 'اتنزلت ✓'; el.dl.disabled = true; }
    }).catch(function () {
      if (openId === id) { el.dl.textContent = 'وقف التحميل — جرّب تاني'; el.dl.disabled = false; }
    });
  });

  function openEp(id) {
    var ep = byId(id);
    if (!ep) return;
    openId = id;
    el.listView.hidden = true;
    el.read.hidden = false;
    el.scroll.scrollTop = 0;

    el.epN.textContent = 'حلقة ' + ep.id + ' من ' + data.episodes.length + ' · ' + mins(ep) + ' دقايق';
    el.epT.textContent = ep.title;

    stopAudio();
    if (el.audio) {
      if (AUDIO_EPS[ep.id]) { el.audio.hidden = false; paintDl(ep.id); }
      else el.audio.hidden = true;
    }

    function verseNodes(txt) {
      var frag = document.createDocumentFragment();
      var re = /«[^»]+»/g;
      var VERSES = window.QURAN_VERSE_QUOTES || [];
      function isVerse(s) { return VERSES.indexOf(s) >= 0; }
      var last = 0, m;
      while ((m = re.exec(txt))) {
        if (m.index > last) frag.appendChild(document.createTextNode(txt.slice(last, m.index)));
        if (isVerse(m[0].slice(1, -1))) {
          var sp = document.createElement('span');
          sp.className = 'q';
          sp.textContent = m[0];
          frag.appendChild(sp);
        } else {
          frag.appendChild(document.createTextNode(m[0]));
        }
        last = m.index + m[0].length;
      }
      if (last < txt.length) frag.appendChild(document.createTextNode(txt.slice(last)));
      return frag;
    }
    el.body.textContent = '';
    ep.body.forEach(function (p) {
      var node = document.createElement('p');
      node.appendChild(verseNodes(p));
      el.body.appendChild(node);
    });

    el.notes.textContent = '';
    if (ep.notes && ep.notes.length) {
      var h = document.createElement('p');
      h.className = 'sr-notes-t';
      h.textContent = ep.noteTitle || 'ملاحظات على النص';
      el.notes.appendChild(h);
      ep.notes.forEach(function (t) {
        var node = document.createElement('p');
        node.textContent = t;
        el.notes.appendChild(node);
      });
      el.notes.hidden = false;
    } else {
      el.notes.hidden = true;
    }

    el.take.textContent = '';
    if (ep.take && ep.take.length) {
      ep.take.forEach(function (t) {
        var node = document.createElement('p');
        node.textContent = t;
        el.take.appendChild(node);
      });
      el.take.hidden = false;
    } else {
      el.take.hidden = true;
    }

    el.src.textContent = 'المصدر: ' + data.source + ' — ' + ep.pages + '.';

    var idx = indexOf(id);
    var nxt = data.episodes[idx + 1];
    el.next.textContent = nxt ? ('الحلقة اللي بعدها: ' + nxt.title) : 'خلصت الحلقات المتاحة';

    store.last = id;
    saveStore(store);
    paintList();
  }

  function toList() {
    stopAudio();
    el.read.hidden = true;
    el.listView.hidden = false;
    el.scroll.scrollTop = 0;
    paintList();
  }

  function open() {
    el.sheet.hidden = false;
    toList();
  }
  function close() {
    stopAudio();
    el.sheet.hidden = true;
  }

  el.btn.addEventListener('click', open);
  el.close.addEventListener('click', close);
  el.back.addEventListener('click', toList);
  el.resume.addEventListener('click', function () { if (store.last) openEp(store.last); });
  el.next.addEventListener('click', function () {
    if (openId && store.done.indexOf(openId) < 0) store.done.push(openId);
    saveStore(store);
    var idx = indexOf(openId);
    var nxt = data.episodes[idx + 1];
    if (nxt) openEp(nxt.id);
    else { toList(); }
  });

  /* زرار الرجوع: من القراية للقائمة، ومن القائمة للشاشة الرئيسية. */
  window.__seerahBack = function () {
    if (!el.sheet || el.sheet.hidden) return false;
    if (!el.read.hidden) { toList(); return true; }
    close();
    return true;
  };

  paintList();
})();
