/* «اقرأ القرآن» — السورة مكتوبة متصلة زي صفحة المصحف.
   دوس على أي آية يفتح كارت الآية (المفردات، التفسير، سبب النزول، الإعجاز).
   والزرار اللي جنب رقم الآية بيشغّل تلاوتها.
   مفيش حاجة مكتوبة من غير مصدر، واللي مفيش له نقل مكتوب بيتقال صريح.
   البيانات في quran/<رقم السورة>.json — بتتحمّل مرة وتتحفظ على الجهاز. */
(function () {
  'use strict';

  var CACHE_PREFIX = 'quran-data-v24-';
  var POS_PREFIX = 'quran-pos-';
  // علامة «الصوت اتنزّل» بتتخزن في localStorage بمفتاح ثابت، مش في اسم كاش
  // بيتغير مع كل رفعة. الكاش نفسه (quran-audio-*) مش بيتشال مع تحديث الـsw.
  var AUDIO_DONE_PREFIX = 'quran-audio-done-';
  var DL_IDLE_LABEL = 'تنزيل للاستماع بدون انترنت';
  var SURAHS = [{ n: 1, name: 'الفاتحة' }, { n: 2, name: 'البقرة' }, { n: 3, name: 'آل عمران' }, { n: 4, name: 'النساء' }];
  // النص متحقن في الصفحة (quran-text.js)، فالمصحف يتقري من غير نت.
  var TEXT = window.QURAN_TEXT || {};
  // في نسخة الصفحة الواحدة (app.html) الداتا كلها متحقونة، فمفيش نت خالص.
  var EMBED = window.QURAN_DATA || {};
  // الصفحة في التطبيق بتتفتح من file://، فالمسار النسبي مش هيلاقي حاجة.
  var BASE = (location.protocol === 'file:') ? 'https://mohamedsherif97.github.io/salah-counter/' : '';

  var el = {
    btn: document.getElementById('quran-btn'),
    q: document.getElementById('qn-q'),
    results: document.getElementById('qn-results'),
    searchPage: document.getElementById('qn-search-page'),
    searchBtn: document.getElementById('qn-search-btn'),
    searchBack: document.getElementById('qn-search-back'),
    meta: document.getElementById('quran-meta'),
    sheet: document.getElementById('quran'),
    close: document.getElementById('qn-close'),
    title: document.getElementById('qn-title'),
    head: document.getElementById('qn-meta'),
    scroll: document.getElementById('qn-scroll'),
    page: document.getElementById('qn-page'),
    src: document.getElementById('qn-src'),
    surahs: document.getElementById('qn-surahs'),
    playAll: document.getElementById('qn-play-all'),
    playIco: document.getElementById('qn-play-ico'),
    playLbl: document.getElementById('qn-play-lbl'),
    now: document.getElementById('qn-now'),
    dl: document.getElementById('qn-dl'),
    ijazBtn: document.getElementById('qn-ijaz-btn'),
    ijaz: document.getElementById('qn-ijaz'),
    iClose: document.getElementById('qn-i-close'),
    iTitle: document.getElementById('qn-i-title'),
    iBody: document.getElementById('qn-i-body'),
    detail: document.getElementById('qn-detail'),
    dClose: document.getElementById('qn-d-close'),
    dTitle: document.getElementById('qn-d-title'),
    dPlay: document.getElementById('qn-d-play'),
    dIco: document.getElementById('qn-d-ico'),
    dScroll: document.getElementById('qn-d-scroll'),
    dAyah: document.getElementById('qn-d-ayah'),
    dMuf: document.getElementById('qn-d-muf'),
    dTabs: document.getElementById('qn-d-tabs'),
    dPanel: document.getElementById('qn-d-panel'),
    bar: document.getElementById('qn-word'),
    barW: document.getElementById('qn-w'),
    barM: document.getElementById('qn-w-m'),
    barS: document.getElementById('qn-w-s'),
    barClose: document.getElementById('qn-w-close')
  };
  if (!el.btn || !el.sheet) return;

  var state = { surah: 1, data: {}, open: false, activeWord: null, detail: null, results: null };
  var posTimer = null;

  // ---------- الصوت: الحصري مرتل ٦٤k من everyayah، بيتكاش على الجهاز ----------
  var AUDIO_BASE = 'https://everyayah.com/data/Husary_64kbps/';
  var AUDIO_CACHE = 'quran-audio-husary-64-v1';
  var audio = null, audioObj = null, audioCache = null;
  var player = { verse: null, queue: false };

  function pad3(n) { return ('00' + n).slice(-3); }
  function audioUrl(s, a) { return AUDIO_BASE + pad3(s) + pad3(a) + '.mp3'; }
  function openAudioCache() {
    if (!audioCache) {
      audioCache = (typeof caches !== 'undefined')
        ? caches.open(AUDIO_CACHE)
        : Promise.reject(new Error('no-cache'));
    }
    return audioCache;
  }
  function blobUrl(url) {
    return openAudioCache().then(function (c) {
      return c.match(url).then(function (hit) {
        if (hit) return hit.blob();
        return fetch(url, { mode: 'cors' }).then(function (r) {
          if (!r.ok) throw new Error('http ' + r.status);
          c.put(url, r.clone());
          return r.blob();
        });
      });
    }).then(function (b) { return URL.createObjectURL(b); });
  }
  function setNow() {
    if (player.verse) {
      el.now.textContent = 'بتتلا: الآية ' + player.verse;
      el.now.hidden = false;
      el.playIco.textContent = '⏸';
      el.playLbl.textContent = 'وقف';
      el.playAll.classList.add('on');
    } else {
      el.now.hidden = true;
      el.playIco.textContent = '▶';
      el.playLbl.textContent = 'اسمع السورة';
      el.playAll.classList.remove('on');
    }
    if (el.dPlay) {
      el.dIco.textContent = (player.verse && player.verse === state.detail) ? '⏸' : '▶';
    }
  }
  function markPlaying(n) {
    Array.prototype.forEach.call(el.page.querySelectorAll('.qn-ayah'), function (a) {
      var on = n && Number(a.getAttribute('data-n')) === n;
      a.classList.toggle('playing', !!on);
      var b = a.querySelector('.qn-num');
      if (b) { b.classList.toggle('on', !!on); }
    });
  }
  function stopAudio(keepQueue) {
    if (audio) { try { audio.pause(); audio.removeAttribute('src'); audio.load(); } catch (e) {} }
    if (audioObj) { URL.revokeObjectURL(audioObj); audioObj = null; }
    player.verse = null;
    if (!keepQueue) player.queue = false;
    markPlaying(null);
    setNow();
  }
  function onEnded() {
    var d = state.data[state.surah];
    if (!player.queue || !player.verse) { stopAudio(); return; }
    var next = player.verse + 1;
    if (d && next <= d.verses.length) playVerse(next);
    else stopAudio();
  }
  function playVerse(n) {
    var d = state.data[state.surah];
    if (!d || !d.verses[n - 1]) { stopAudio(); return; }
    stopAudio(true);
    player.verse = n;
    setNow();
    markPlaying(n);
    var span = el.page.querySelector('.qn-ayah[data-n="' + n + '"]');
    if (span && span.scrollIntoView) span.scrollIntoView({ block: 'center' });
    blobUrl(audioUrl(state.surah, n)).then(function (obj) {
      if (player.verse !== n) { URL.revokeObjectURL(obj); return; }
      if (audioObj) URL.revokeObjectURL(audioObj);
      audioObj = obj;
      if (!audio) {
        audio = new Audio();
        audio.preload = 'auto';
        audio.style.display = 'none';
        audio.addEventListener('ended', onEnded);
        document.body.appendChild(audio);
      }
      audio.src = obj;
      var p = audio.play();
      if (p && p.catch) p.catch(function () { /* المتصفح منع التشغيل التلقائي */ });
    }).catch(function () {
      stopAudio();
      el.now.hidden = false;
      el.now.textContent = 'الصوت محتاج نت أول مرة';
    });
  }
  function toggleVerse(n) {
    if (player.verse === n) stopAudio();
    else { player.queue = false; playVerse(n); }
  }
  function visibleVerse() {
    var spans = el.page.querySelectorAll('.qn-ayah');
    var top = el.scroll.getBoundingClientRect().top + 8;
    for (var i = 0; i < spans.length; i++) {
      if (spans[i].getBoundingClientRect().bottom > top) return Number(spans[i].getAttribute('data-n'));
    }
    return 1;
  }
  function toggleAll() {
    if (player.verse) { stopAudio(); return; }
    var d = state.data[state.surah];
    if (!d) return;
    player.queue = true;
    playVerse(visibleVerse());
  }
  function audioMarked(n) {
    try { return localStorage.getItem(AUDIO_DONE_PREFIX + n) === '1'; } catch (e) { return false; }
  }
  function markAudio(n) {
    try { localStorage.setItem(AUDIO_DONE_PREFIX + n, '1'); } catch (e) { /* مقفول */ }
  }
  function unmarkAudio(n) {
    try { localStorage.removeItem(AUDIO_DONE_PREFIX + n); } catch (e) { /* مقفول */ }
  }
  /* الزرار بيقرأ الحالة المحفوظة كل مرة الصورة بتترسم: لو الصوت متحمّل
     بيقول «اتنزلت ✓»، ولو العلامة موجودة والكاش اتشال (مساحة اتمسحت أو
     المتصفح نضّف) العلامة بتتشال والزرار بيرجع لصيغته العادية. */
  function refreshDownloadButton() {
    var d = state.data[state.surah];
    if (!d || !el.dl) return;
    el.dl.disabled = false;
    if (!audioMarked(d.surah)) { el.dl.textContent = DL_IDLE_LABEL; return; }
    el.dl.textContent = 'اتنزلت ✓';
    openAudioCache().then(function (c) {
      return c.match(audioUrl(d.surah, 1));
    }).then(function (hit) {
      if (!hit) { unmarkAudio(d.surah); el.dl.textContent = DL_IDLE_LABEL; }
    }).catch(function () { /* مفيش Cache API: نسيب العلامة زي ما هي */ });
  }

  function downloadSurah() {
    var d = state.data[state.surah];
    if (!d || el.dl.disabled) return;
    if (!window.confirm('هنزّل صوت ' + d.name + ' كلها (' + d.verses.length + ' آية). نكمل؟')) return;
    el.dl.disabled = true;
    var n = 0, total = d.verses.length;
    function step() {
      if (n >= total) { markAudio(d.surah); el.dl.textContent = 'اتنزلت ✓'; el.dl.disabled = false; return; }
      n++;
      el.dl.textContent = 'بنزّل ' + n + '/' + total;
      blobUrl(audioUrl(d.surah, n)).then(function (u) { URL.revokeObjectURL(u); step(); })
        .catch(function () { el.dl.textContent = 'وقف التحميل — جرّب تاني'; el.dl.disabled = false; });
    }
    step();
  }

  // ---------- تحميل البيانات ----------
  function readCache(n) {
    try { var raw = localStorage.getItem(CACHE_PREFIX + n); return raw ? JSON.parse(raw) : null; }
    catch (e) { return null; }
  }
  function writeCache(n, d) {
    try { localStorage.setItem(CACHE_PREFIX + n, JSON.stringify(d)); } catch (e) { /* ممتلئ أو مقفول */ }
  }
  function splitWords(t) {
    return String(t || '').split(/\s+/).filter(Boolean).map(function (w) { return { t: w }; });
  }
  function hasExtras(d) {
    return !!(d && d.verses && d.verses.length && d.verses[0].words && d.verses[0].words.length);
  }
  /* الطبقات التقيلة — التفسير والمفردات وأسباب النزول — بتيجي من الشبكة مرة
     وتتحفظ على الجهاز. النص نفسه متحقن في الصفحة، فالمصحف بيفتح من غير نت،
     ولو التحميل فشل بنقول للمستخدم إن التفسير محتاج نت مرة واحدة. */
  function loadExtras(n) {
    if (EMBED[n] && hasExtras(EMBED[n])) { state.data[n] = EMBED[n]; return; }
    var cached = readCache(n);
    if (hasExtras(cached)) {
      state.data[n] = cached;
      if (state.surah === n && el.detail.hidden) render(cached);
      return;
    }
    if (typeof fetch !== 'function') return;
    fetch(BASE + 'quran/' + n + '.json').then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }).then(function (d) {
      if (!hasExtras(d)) return;
      state.data[n] = d;
      writeCache(n, d);
      if (state.surah === n && el.detail.hidden) render(d);
    }).catch(function () { /* من غير نت: المصحف شغال، والكارت بيقول محتاج نت */ });
  }
  function loadSurah(n, done) {
    if (state.data[n]) { done(state.data[n], true); return; }
    if (EMBED[n]) { state.data[n] = EMBED[n]; done(EMBED[n], true); return; }
    var inline = TEXT[n];
    if (inline) {
      state.data[n] = inline;
      done(inline, true);
      loadExtras(n);
      return;
    }
    var cached = readCache(n);
    if (cached) { state.data[n] = cached; done(cached, true); return; }
    if (typeof fetch !== 'function') { done(null, false); return; }
    fetch(BASE + 'quran/' + n + '.json').then(function (r) {
      if (!r.ok) throw new Error('http ' + r.status);
      return r.json();
    }).then(function (d) { state.data[n] = d; writeCache(n, d); done(d, true); })
      .catch(function () { done(null, false); });
  }

  // ---------- الكلمة ----------
  function clearWord() {
    if (state.activeWord) { state.activeWord.classList.remove('on'); state.activeWord = null; }
    if (el.bar) el.bar.hidden = true;
  }
  function showWord(btn, w, data) {
    if (state.activeWord) state.activeWord.classList.remove('on');
    state.activeWord = btn;
    btn.classList.add('on');
    el.barW.textContent = w.t;
    el.barM.textContent = w.m;
    el.barS.textContent = (w.src || data.wordSrc);
    el.bar.hidden = false;
  }
  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // ---------- الكارت ----------
  // ---------- سبب النزول / نزلت في مين ----------
  /* القاعدة: فيه سبب مروي → اعرضه. مفيش سبب بس فيه سياق («نزلت في مين»)
     → اعرض السياق. مفيش لا ده ولا ده → التبويب يتشال خالص. */
  function sababKind(v) {
    if (v.asbab && v.asbab.length) return 'asbab';
    if (v.asbabRef && Number(v.asbabRef) !== Number(v.n)) return 'ref';
    if (v.contextWho) return 'context';
    return null;
  }
  function groupOf(d, n) {
    var gs = (d && d.asbabGroups) || [];
    for (var i = 0; i < gs.length; i++) {
      var g = gs[i];
      if (g && g.ayat && g.ayat.map(Number).indexOf(Number(n)) >= 0) return g;
    }
    return null;
  }
  function sababPanel(v, d) {
    var kind = sababKind(v);
    if (kind === 'asbab') {
      var h = '';
      v.asbab.forEach(function (p) { h += '<p class="qn-tx-p">' + esc(p) + '</p>'; });
      var src = d.asbabSrcBook || d.asbabSrc || '';
      var line = esc(src) + (v.asbabPage ? ' — ص ' + esc(v.asbabPage) : '') +
                 (v.asbabAyahRef ? ' · آية ' + esc(v.asbabAyahRef) : '');
      h += '<p class="qn-src-line">' + line +
           (d.asbabPageNote ? ' (' + esc(d.asbabPageNote) + ')' : '') + '</p>';
      var g = groupOf(d, v.n);
      if (g && g.ayat.length > 1) {
        h += '<p class="qn-note">السبب ده بيخص الآيات ' +
             g.ayat.map(function (x) { return toArabicNum(x); }).join('، ') + '.</p>';
      }
      return h;
    }
    if (kind === 'ref') {
      var first = Number(v.asbabRef);
      var note = v.asbabRefNote || ('سبب النزول مذكور مع الآية ' + toArabicNum(first) + '.');
      var h2 = '<p class="qn-empty">' + esc(note) + '</p>';
      h2 += '<button type="button" class="qn-jump" data-jump="' + first + '">افتح الآية ' + toArabicNum(first) + '</button>';
      return h2;
    }
    if (kind === 'context') {
      var h3 = '<p class="qn-sabab-t">نزلت في مين</p><p class="qn-tx-p">' + esc(v.contextWho) + '</p>';
      var s3 = (v.contextSrc ? esc(v.contextSrc) : '') +
               (v.contextPage ? (v.contextSrc ? ' — ' : '') + 'ص ' + esc(v.contextPage) : '');
      if (s3) h3 += '<p class="qn-src-line">' + s3 + '</p>';
      return h3;
    }
    return '<p class="qn-empty">مفيش سبب نزول ولا سياق مذكور للآية دي.</p>';
  }
  function toArabicNum(n) {
    return String(n).replace(/[0-9]/g, function (d) { return '٠١٢٣٤٥٦٧٨٩'[Number(d)]; });
  }

  function panelFor(verse, data, tab) {
    if (tab === 'tafsir') {
      var ready = verse.tafsirVerify === 'print' || verse.tafsirVerify === 'print-open';
      if (!ready) {
        return '<div class="qn-wip">' +
          '<b>التفسير لسه مش جاهز للآية دي</b>' +
          '<p>بيتقابل دلوقتي كلمة بكلمة على نسخة «التفسير الميسر» المطبوعة. ' +
          'أول ما يخلص، هتلاقيه مكان الرسالة دي. ' +
          'المفردات وسبب النزول تحت شغالين عادي.</p>' +
          '</div>';
      }
      if (!verse.tafsir) return '<p class="qn-empty">مفيش تفسير محمّل للآية دي.</p>';
      return '<div class="qn-tx"><p>' + esc(verse.tafsir) + '</p>' +
             '<p class="qn-src-line">' + esc(verse.tafsirSrc || data.tafsirSrc) + '</p></div>';
    }
    if (tab === 'sabab') return sababPanel(verse, data);
    var out = '';
    if (verse.ijaz && verse.ijaz.length) {
      verse.ijaz.forEach(function (it) {
        out += '<p class="qn-ijaz-k">' + esc(it.kind) + '</p>';
        out += '<p class="qn-tx-p">' + esc(it.text) + '</p>';
        out += '<p class="qn-src-line">' + esc(it.src) + '</p>';
      });
      return out;
    }
    out = '<p class="qn-empty">مفيش مادة موثقة للآية دي.</p>';
    if (data.ijazNote) out += '<p class="qn-note">' + esc(data.ijazNote) + '</p>';
    return out;
  }

  function openDetail(n) {
    var d = state.data[state.surah];
    if (!d) return;
    var v = d.verses[n - 1];
    if (!v) return;
    state.detail = n;
    clearWord();
    el.dTitle.textContent = 'الآية ' + n;
    if (!v.words || !v.words.length) {
      el.dAyah.textContent = v.text;
      el.dMuf.hidden = true;
      el.dTabs.innerHTML = '';
      el.dPanel.innerHTML = '<div class="qn-wip"><b>التفسير والمفردات محتاجين نت أول مرة</b>' +
        '<p>النص بيتقري من غير نت عادي. أول ما الصفحة تفتح على النت مرة واحدة، ' +
        'التفسير والمفردات وأسباب النزول هيتحفظوا على الجهاز ويفضلوا شغالين بعد كده.</p></div>';
      el.detail.hidden = false;
      el.dScroll.scrollTop = 0;
      setNow();
      return;
    }
    el.dAyah.innerHTML = '';
    v.words.forEach(function (w) {
      if (w.m) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'qn-wd';
        b.textContent = w.t;
        b.addEventListener('click', function () { showWord(b, w, d); });
        el.dAyah.appendChild(b);
      } else {
        var s = document.createElement('span');
        s.className = 'qn-wt';
        s.textContent = w.t;
        el.dAyah.appendChild(s);
      }
      el.dAyah.appendChild(document.createTextNode(' '));
    });
    /* المفردات من كلمات الآية نفسها (words[].m) — ده اللي بيحمل الطبعة
       الحالية وأرقام صفحاتها. حقل mufradat القديم فيه صفحات طبعة أقدم، فمش
       بنستخدمه في العرض. */
    var mws = (v.words || []).filter(function (w) { return w.m; });
    if (mws.length) {
      var pages = [];
      mws.forEach(function (w) { if (w.page && pages.indexOf(w.page) < 0) pages.push(w.page); });
      pages.sort(function (a, b) { return a - b; });
      el.dMuf.innerHTML = '<b>المفردات:</b> ' + mws.map(function (w) {
        return esc(w.t) + ': ' + esc(w.m);
      }).join(' · ') + (pages.length
        ? ' <span class="qn-muf-src">— معاني الكلمات: السراج، ص ' + pages.join('، ') + '</span>' : '');
      el.dMuf.hidden = false;
    } else {
      el.dMuf.textContent = 'مفيش كلمات في الآية دي ليها شرح في كتب الغريب اللي عندنا.';
      el.dMuf.hidden = false;
    }
    el.dTabs.innerHTML = '';
    var sk = sababKind(v);
    var tabs = [['tafsir', 'التفسير']];
    if (sk) tabs.push(['sabab', sk === 'context' ? 'نزلت في مين' : 'سبب النزول']);
    if (v.ijaz && v.ijaz.length) tabs.push(['ijaz', 'الإعجاز']);
    tabs.forEach(function (t, idx) {
      var tb = document.createElement('button');
      tb.type = 'button';
      tb.textContent = t[1];
      if (idx === 0) tb.className = 'on';
      tb.addEventListener('click', function () {
        clearWord();
        Array.prototype.forEach.call(el.dTabs.children, function (c) { c.classList.remove('on'); });
        tb.classList.add('on');
        el.dPanel.innerHTML = panelFor(v, d, t[0]);
      });
      el.dTabs.appendChild(tb);
    });
    el.dPanel.innerHTML = panelFor(v, d, 'tafsir');
    el.detail.hidden = false;
    el.dScroll.scrollTop = 0;
    setNow();
  }
  function openIjaz() {
    var d = state.data[state.surah];
    var ij = d && d.surahIjaz;
    if (!ij || !ij.points || !ij.points.length) return;
    var h = '';
    if (ij.intro) h += '<p class="qn-tx-p">' + esc(ij.intro) + '</p>';
    ij.points.forEach(function (p) {
      h += '<p class="qn-ijaz-k">' + esc(p.t) + '</p>';
      h += '<p class="qn-tx-p">' + esc(p.text) + '</p>';
      h += '<p class="qn-src-line">ص ' + esc(p.page) + '</p>';
    });
    h += '<p class="qn-src-line"><b>المصدر:</b> ' + esc(ij.src) + '</p>';
    if (ij.note) h += '<p class="qn-note">' + esc(ij.note) + '</p>';
    el.iTitle.textContent = ij.title || 'إعجاز السورة';
    el.iBody.innerHTML = h;
    el.ijaz.hidden = false;
  }

  function closeDetail() {
    el.detail.hidden = true;
    state.detail = null;
    clearWord();
    setNow();
  }

  // ---------- الرسم ----------
  function render(data) {
    el.title.textContent = 'سورة ' + data.name;
    var unit = (data.ayahCount >= 3 && data.ayahCount <= 10) ? ' آيات' : ' آية';
    el.head.textContent = data.ayahCount + unit + ' · ' + data.revelation;
    el.meta.textContent = data.name;
    el.page.innerHTML = '';
    state.detail = null;
    el.detail.hidden = true;

    Array.prototype.forEach.call(el.surahs.children, function (c) {
      c.classList.toggle('on', Number(c.getAttribute('data-s')) === data.surah);
    });

    refreshDownloadButton();

    var frag = document.createDocumentFragment();
    data.verses.forEach(function (v) {
      var sp = document.createElement('span');
      sp.className = 'qn-ayah';
      sp.setAttribute('data-n', v.n);
      sp.addEventListener('click', function () { openDetail(v.n); });
      (v.words && v.words.length ? v.words : splitWords(v.text)).forEach(function (w) {
        var s = document.createElement('span');
        s.className = 'qn-w';
        s.textContent = w.t;
        sp.appendChild(s);
        sp.appendChild(document.createTextNode(' '));
      });
      var num = document.createElement('button');
      num.type = 'button';
      num.className = 'qn-num';
      num.textContent = v.n;
      num.setAttribute('aria-label', 'اسمع الآية ' + v.n);
      num.addEventListener('click', function (e) { e.stopPropagation(); toggleVerse(v.n); });
      sp.appendChild(num);
      frag.appendChild(sp);
      frag.appendChild(document.createTextNode(' '));
    });
    el.page.appendChild(frag);

    if (el.ijazBtn) {
      var hasIjaz = !!(data.surahIjaz && data.surahIjaz.points && data.surahIjaz.points.length);
      el.ijazBtn.hidden = !hasIjaz;
      if (!hasIjaz && el.ijaz) el.ijaz.hidden = true;
    }

    var vf = data.verify || {};
    var vlines = [];
    if (vf.tanzilVsQuranpedia) vlines.push(esc(vf.tanzilVsQuranpedia));
    if (vf.quranComWords) vlines.push(esc(vf.quranComWords));
    if (vf.coverage) vlines.push(esc(vf.coverage));
    if (vf.printed) vlines.push(esc(vf.printed));
    var nPrint = 0;
    data.verses.forEach(function (x) {
      if (x.tafsirVerify === 'print' || x.tafsirVerify === 'print-open') nPrint++;
    });
    function ayatWord(n) {
      if (n === 1) return 'آية واحدة';
      if (n === 2) return 'آيتين';
      if (n >= 3 && n <= 10) return n + ' آيات';
      return n + ' آية';
    }
    var prog = 'اتقابل على المطبوع في ' + ayatWord(nPrint) + ' من ' + ayatWord(data.verses.length) +
      ' في السورة دي، والباقي بيتقابل دلوقتي.';
    el.src.innerHTML = '<b>المصادر:</b> ' + esc(data.textSrc) + ' · ' + esc(data.wordSrc) +
      ' · ' + esc(data.tafsirSrc) + ' · ' + esc(data.asbabSrc) +
      (vlines.length ? '<br><br><b>التحقق من النص:</b> ' + vlines.join('<br>') : '') +
      '<br><br><b>التفسير:</b> ' + esc(prog);

    // رجّع مكان الوقوف
    var saved = 0;
    try { saved = Number(localStorage.getItem(POS_PREFIX + data.surah)) || 0; } catch (e) { saved = 0; }
    el.scroll.scrollTop = saved;
    setTimeout(function () { el.scroll.scrollTop = saved; }, 60);
  }

  function pick(n) {
    state.surah = n;
    stopAudio();
    clearWord();
    if (state.data[n]) { render(state.data[n]); return; }
    el.page.innerHTML = '<p class="qn-note">جارٍ التحميل…</p>';
    loadSurah(n, function (d, ok) {
      if (ok && d) render(d);
      else el.page.innerHTML = '<p class="qn-note">مش قادر أحمّل بيانات السورة. جرّب تفتح النت مرة واحدة.</p>';
    });
  }

  // ---------- البحث والانتقال ----------
  var HARAKAT = /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g;
  /* تطبيع البحث: نشيل التشكيل والهمزات، وكمان حروف العلّة (ا و ي) من
     الطرفين. الرسم العثماني بيسقط الألف في كلمات زي «مِيثَٰق»، فلو المستخدم
     كتب «ميثاق» مش هيلاقيها من غير الخطوة دي. الحروف دي بتتشال من الاستعلام
     كمان، فالمقارنة عادلة. */
  function normAr(t) {
    return String(t || '')
      .replace(HARAKAT, '')
      .replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/ؤ/g, 'و').replace(/ئ/g, 'ي')
      .replace(/[^\u0600-\u06ff0-9a-z ]+/gi, ' ')
      .replace(/[اوي]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function pageOf(s, n) {
    var t = window.QURAN_PAGE && window.QURAN_PAGE[String(s)];
    return t && t[n - 1] ? t[n - 1] : null;
  }
  var textIndex = null;
  function buildTextIndex() {
    if (textIndex) return textIndex;
    var out = [];
    var T = window.QURAN_TEXT || {};
    Object.keys(T).forEach(function (k) {
      var s2 = T[k];
      if (!s2 || !s2.verses) return;
      s2.verses.forEach(function (v) {
        out.push({ s: Number(k), n: v.n, name: s2.name, raw: v.text, norm: normAr(v.text) });
      });
    });
    textIndex = out;
    return out;
  }
  function snippet(t, q, len) {
    var x = String(t || '');
    var nx = normAr(x), i = nx.indexOf(q);
    if (i < 0) return x.slice(0, len || 120);
    var start = Math.max(0, i - 30);
    return (start > 0 ? '…' : '') + x.slice(start, start + (len || 120));
  }
  function searchAll(raw) {
    var q = normAr(raw);
    if (!q) return [];
    var res = [];
    buildTextIndex().forEach(function (it) {
      if (it.norm.indexOf(q) >= 0) {
        res.push({ s: it.s, n: it.n, name: it.name, raw: it.raw, text: snippet(it.raw, q), page: pageOf(it.s, it.n) });
      }
    });
    res.sort(function (x, y) { return (x.s - y.s) || (x.n - y.n); });
    return res;
  }
  function countLabel(n) {
    if (n === 1) return 'نتيجة واحدة';
    if (n === 2) return 'نتيجتان';
    if (n <= 10) return toArabicNum(n) + ' نتائج';
    return toArabicNum(n) + ' نتيجة';
  }
  var renderSeq = 0;
  function resCard(r, i) {
    return '<button type="button" class="qn-res" data-i="' + i + '">' +
      '<span class="qn-res-page">' + (r.page ? 'الصفحة ' + toArabicNum(r.page) : '') + '</span>' +
      '<span class="qn-res-surah">سُورَةُ ' + esc(r.name) + '</span>' +
      '<span class="qn-res-ayah"><span class="qn-res-num">' + toArabicNum(r.n) + '</span>' +
      esc(r.raw || r.text) + '</span></button>';
  }
  /* كل النتايج بتترسم — مش أول ٣٠٠. بتترسم على دفعات صغيرة (٤٠ كارت في كل
     دفعة) عشان الشاشة ما تتلخّمش وهي بتفتح ألف نتيجة. */
  function renderResults(list, q) {
    if (!el.results) return;
    if (!q || !normAr(q)) { el.results.hidden = true; el.results.innerHTML = ''; return; }
    if (!list.length) {
      el.results.innerHTML = '<p class="qn-empty">مفيش آية فيها «' + esc(q) + '».</p>';
      el.results.hidden = false;
      return;
    }
    var seq = ++renderSeq;
    el.results.innerHTML = '<p class="qn-res-h">' + countLabel(list.length) + '</p>';
    el.results.hidden = false;
    el.results.scrollTop = 0;
    state.results = list;
    var i = 0;
    var CHUNK = 40;
    function more() {
      if (seq !== renderSeq) return;      // بحث جديد بدأ: الدفعة القديمة تتوقف
      var end = Math.min(list.length, i + CHUNK);
      var h = '';
      for (; i < end; i++) h += resCard(list[i], i);
      el.results.insertAdjacentHTML('beforeend', h);
      if (i < list.length) setTimeout(more, 0);
    }
    more();
  }

  function openSearch() {
    if (!el.searchPage) return;
    // كارت الآية بيتقفل: صفحة البحث طبقة كاملة، والكارت مش يفضل معلّق تحتها.
    closeDetail();
    el.searchPage.hidden = false;
    if (el.q) { el.q.value = ''; setTimeout(function () { el.q.focus(); }, 60); }
    if (el.results) { el.results.innerHTML = ''; el.results.hidden = true; }
    state.results = null;
  }
  function closeSearch() {
    if (!el.searchPage) return;
    el.searchPage.hidden = true;
    if (el.q) el.q.value = '';
    if (el.results) { el.results.innerHTML = ''; el.results.hidden = true; }
    state.results = null;
  }
  function jumpTo(s, n) {
    if (!el.results) return;
    closeSearch();
    if (state.surah !== Number(s)) {
      pick(Number(s));
      setTimeout(function () { openDetail(Number(n)); scrollToAyah(Number(n)); }, 700);
    } else {
      openDetail(Number(n));
      scrollToAyah(Number(n));
    }
  }
  function scrollToAyah(n) {
    var sp = el.page.querySelector('.qn-ayah[data-n="' + n + '"]');
    if (sp && sp.scrollIntoView) sp.scrollIntoView({ block: 'center' });
  }
  var searchTimer = null;
  function onSearchInput() {
    clearTimeout(searchTimer);
    var q = el.q.value;
    searchTimer = setTimeout(function () { renderResults(searchAll(q), q); }, 220);
  }
  function paintSurahChips() {
    var T = window.QURAN_TEXT || {};
    var keys = Object.keys(T).map(Number).sort(function (a, b) { return a - b; });
    if (!keys.length || !el.surahs) return;
    el.surahs.innerHTML = keys.map(function (k) {
      return '<button type="button" data-s="' + k + '">' + esc(T[k].name) + '</button>';
    }).join('');
    Array.prototype.forEach.call(el.surahs.children, function (c) {
      c.classList.toggle('on', Number(c.getAttribute('data-s')) === state.surah);
      c.addEventListener('click', function () { pick(Number(c.getAttribute('data-s'))); });
    });
  }
  function open() {
    if (state.open) return;
    state.open = true;
    el.sheet.hidden = false;
    clearWord();
    if (el.searchPage) el.searchPage.hidden = true;
    paintSurahChips();
    pick(state.surah);
  }
  function close() {
    state.open = false;
    el.sheet.hidden = true;
    el.detail.hidden = true;
    state.detail = null;
    clearWord();
    stopAudio();
  }

  // حفظ مكان الوقوف
  el.scroll.addEventListener('scroll', function () {
    if (!state.open) return;
    clearTimeout(posTimer);
    posTimer = setTimeout(function () {
      try { localStorage.setItem(POS_PREFIX + state.surah, String(Math.round(el.scroll.scrollTop))); }
      catch (e) { /* مقفول */ }
    }, 250);
  });

  el.playAll.addEventListener('click', toggleAll);
  if (el.searchBtn) el.searchBtn.addEventListener('click', openSearch);
  if (el.searchBack) el.searchBack.addEventListener('click', closeSearch);
  if (el.q) el.q.addEventListener('input', onSearchInput);
  if (el.results) el.results.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.qn-res') : null;
    if (!b || !state.results) return;
    var r = state.results[Number(b.getAttribute('data-i'))];
    if (r) jumpTo(r.s, r.n);
  });
  if (el.dPanel) el.dPanel.addEventListener('click', function (e) {
    var j = e.target.closest ? e.target.closest('.qn-jump') : null;
    if (j) openDetail(Number(j.getAttribute('data-jump')));
  });
  el.dl.addEventListener('click', downloadSurah);
  if (el.ijazBtn) el.ijazBtn.addEventListener('click', openIjaz);
  if (el.iClose) el.iClose.addEventListener('click', function () { el.ijaz.hidden = true; });
  el.btn.addEventListener('click', open);
  el.close.addEventListener('click', close);
  el.barClose.addEventListener('click', clearWord);
  el.dClose.addEventListener('click', closeDetail);
  el.dPlay.addEventListener('click', function () {
    if (state.detail) toggleVerse(state.detail);
  });
  Array.prototype.forEach.call(el.surahs.children, function (c) {
    c.addEventListener('click', function () { pick(Number(c.getAttribute('data-s'))); });
  });
  /* زرار الرجوع على الأندرويد: التطبيق بيسأل الصفحة الأول. الطبقة اللي
     فوق بتتقفل الأول (الكارت، الإعجاز، نتايج البحث، الانتقال)، وبعدها شاشة
     القرآن نفسها. لو القرآن مش مفتوح بنرجّع false عشان التطبيق يكمل طريقه. */
  window.__quranBack = function () {
    if (!el.sheet || el.sheet.hidden) return false;
    if (el.searchPage && !el.searchPage.hidden) { closeSearch(); return true; }
    if (el.bar && !el.bar.hidden) { clearWord(); return true; }
    if (el.detail && !el.detail.hidden) { closeDetail(); return true; }
    if (el.ijaz && !el.ijaz.hidden) { el.ijaz.hidden = true; return true; }
    if (el.results && !el.results.hidden) { el.results.hidden = true; if (el.q) el.q.value = ''; return true; }
    close();
    return true;
  };

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape' || !state.open) return;
    if (state.detail) closeDetail();
    else close();
  });
})();
