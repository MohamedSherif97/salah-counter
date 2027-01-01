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
    next: document.getElementById('sr-next')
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

  function openEp(id) {
    var ep = byId(id);
    if (!ep) return;
    openId = id;
    el.listView.hidden = true;
    el.read.hidden = false;
    el.scroll.scrollTop = 0;

    el.epN.textContent = 'حلقة ' + ep.id + ' من ' + data.episodes.length + ' · ' + mins(ep) + ' دقايق';
    el.epT.textContent = ep.title;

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
