/* التسبيح — خرزة خرزة.
   عدّاد بخرز على دايرة: هو بيعدّي صباعه على الخرز في اليد، أو العدّاد بيمشي
   لوحده كل الفترة اللي هو ظبطها. النصوص كلها من adhkar.js (حصن المسلم)،
   مفيش نص جديد هنا. */
(function () {
  'use strict';

  var A = window.ADHKAR;
  if (!A || !A.sets) return;

  var STORE = 'salah-tasbih-v1';
  var PREF = 'salah-tasbih-pref-v1';
  var MIN_IV = 1, MAX_IV = 60;

  /* ---------------------------------------------------------------- items */

  function firstLine(t) {
    return String(t || '').split('\n')[0].trim();
  }

  /* النص كامل، مش مقطوع. الذكر اللي بيتقال كذا مرة لازم يتقرا كله قبل ما
     هو يعدّه — القطع بـ«...» بيخلي الذكر ناقص. */
  function label(t) {
    return String(t || '').trim();
  }

  function buildItems() {
    var out = [], byText = {};
    for (var si = 0; si < A.sets.length; si++) {
      var set = A.sets[si];
      for (var i = 0; i < set.items.length; i++) {
        var it = set.items[i];
        // Only what is said over and over: the adhkar the app already repeats.
        if (!(it.n >= 3)) continue;
        if (firstLine(it.t).length > 125) continue;
        var k = String(it.t).replace(/\s+/g, ' ').trim();
        var prev = byText[k];
        if (prev) {
          if (it.n > prev.n) { prev.n = it.n; prev.no = it.no; }
          continue;
        }
        var row = { key: String(it.no), n: it.n, text: it.t, label: label(it.t), set: set.id, a: it.a };
        byText[k] = row;
        out.push(row);
      }
    }
    return out;
  }

  var shipped = buildItems();
  if (!shipped.length) return;
  var items = [];

  /* His own dhikr sit first: his, marked, and never dressed as the book's. */
  function rebuildItems() {
    var own = (data.custom || []).map(function (c) {
      return { key: c.id, n: c.n, text: c.text, label: label(c.text), custom: true };
    });
    items = own.concat(shipped);
  }

  /* ---------------------------------------------------------------- store */

  var data = load();

  function load() {
    try {
      var raw = localStorage.getItem(STORE);
      if (raw) {
        var d = JSON.parse(raw);
        if (d && typeof d === 'object' && d.items) return d;
      }
    } catch (e) { /* ignore */ }
    return { items: {}, day: today(), dayCount: 0 };
  }

  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(data)); } catch (e) { /* ignore */ }
  }

  var DEFAULTS = {
    mode: 'manual', interval: 5,
    haptics: 0, strength: 'med', roundBuzz: 0,
    goalMode: 0, stopAtTarget: 0, nextOnRound: 0,
    fontScale: 1, font: 'default', hideNav: 0,
    remind: 0, remindAt: '20:00'
  };

  function pref() {
    var p = {};
    for (var k in DEFAULTS) p[k] = DEFAULTS[k];
    try {
      var raw = localStorage.getItem(PREF);
      if (raw) {
        var d = JSON.parse(raw);
        for (var k2 in DEFAULTS) if (d && d[k2] !== undefined) p[k2] = d[k2];
      }
    } catch (e) { /* ignore */ }
    if (p.mode !== 'manual') p.mode = 'auto';
    p.interval = Math.max(MIN_IV, Math.min(MAX_IV, Math.round(p.interval) || 5));
    if (['low', 'med', 'high'].indexOf(p.strength) < 0) p.strength = 'med';
    if (['default', 'naskh', 'kufi'].indexOf(p.font) < 0) p.font = 'default';
    p.fontScale = Math.max(0.9, Math.min(1.6, Number(p.fontScale) || 1));
    if (!/^\d{1,2}:\d{2}$/.test(String(p.remindAt))) p.remindAt = '20:00';
    return p;
  }

  function savePref() {
    try { localStorage.setItem(PREF, JSON.stringify(P)); } catch (e) { /* ignore */ }
  }

  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
  }

  function rec(key) {
    var r = data.items[key];
    if (!r) {
      r = { total: 0, cycles: 0, count: 0, last: null, target: null };
      data.items[key] = r;
    }
    if (!(r.target > 0)) r.target = null;
    return r;
  }

  /* His number, not the book's: he sets the target, and the beads fill to it. */
  function targetOf(it, r) {
    return (r && r.target > 0) ? r.target : it.n;
  }

  function rollDay() {
    if (data.day !== today()) { data.day = today(); data.dayCount = 0; }
  }

  /* ---------------------------------------------------------------- dom */

  var el = {};
  var view = 'list';
  var index = 0;
  var timer = null;
  var P = pref();
  var beadsFor = 0;
  var beadEls = [];
  var drag = null;
  var sheetOpenedAt = 0;

  function $(id) { return document.getElementById(id); }

  /* في الأبلكيشن التنبيه بيتظبط في النظام نفسه، فيوصل والتطبيق مقفول.
     في المتصفح مفيش غير الشريط اللي جوه الصفحة، وده اللي بنقوله بصراحة. */
  function appBridge() {
    return (window.AndroidBridge && typeof window.AndroidBridge.setDailyReminder === 'function')
      ? window.AndroidBridge : null;
  }

  function init() {
    el.root = $('tasbih');
    if (!el.root) return;
    el.title = $('tb-title');
    el.list = $('tb-list');
    el.count = $('tb-count');
    el.name = $('tb-name');
    el.total = $('tb-total');
    el.cycles = $('tb-cycles');
    el.dial = $('tb-dial');
    el.num = $('tb-num');
    el.of = $('tb-of');
    el.beads = $('tb-beads');
    el.autoBtn = $('tb-auto-btn');
    el.reset = $('tb-reset');
    el.prev = $('tb-prev');
    el.next = $('tb-next');
    el.pos = $('tb-pos');
    el.sheet = $('tb-sheet');
    el.iv = $('tb-iv');
    el.iv2 = $('tb-iv2');
    el.targetV = $('tb-target-v');
    el.tile = $('tasbih-today');
    el.src = $('tb-src');
    el.del = $('tb-del');
    el.addSheet = $('tb-add-sheet');
    el.newText = $('tb-new-text');
    el.newN = $('tb-new-n');
    el.newSave = $('tb-add-save');
    el.settings = $('tb-settings');

    rebuildItems();
    buildList();
    paintTile();

    $('tasbih-btn').addEventListener('click', openList);
    $('tb-add').addEventListener('click', openAdd);
    $('tb-add-save').addEventListener('click', saveNew);
    $('tb-add-cancel').addEventListener('click', closeAdd);
    $('tb-new-minus').addEventListener('click', function () { setNewN(newN - 1); });
    $('tb-new-plus').addEventListener('click', function () { setNewN(newN + 1); });
    var nchips = el.addSheet.querySelectorAll('.tb-chip-new');
    for (var ni = 0; ni < nchips.length; ni++) {
      nchips[ni].addEventListener('click', function (e) { setNewN(Number(e.currentTarget.getAttribute('data-n'))); });
    }
    el.addSheet.addEventListener('click', function (e) {
      if (e.target !== el.addSheet) return;
      if (Date.now() - addOpenedAt < 450) return;
      closeAdd();
    });
    el.del.addEventListener('click', askDelete);
    $('tb-set-btn').addEventListener('click', openSettings);
    $('tb-remind-at').addEventListener('change', function () {
      var v = String(this.value || '');
      if (!/^\d{1,2}:\d{2}$/.test(v)) return;
      P.remindAt = v;
      savePref();
      // الوقت اتغيّر وهو شغال: يتظبط من جديد على الوقت الجديد، فالمنبّه القديم
      // بيتشال في نفس اللحظة (نفس الـPendingIntent).
      if (P.remind) setReminder(1);
    });
    $('tb-export').addEventListener('click', exportData);
    $('tb-import').addEventListener('click', askImport);
    $('tb-file').addEventListener('change', function () {
      if (this.files && this.files[0]) importFile(this.files[0]);
      this.value = '';
    });
    bindSettings();
    applyLook();
    paintSettings();
    $('tb-close').addEventListener('click', close);
    el.autoBtn.addEventListener('click', onAutoBtn);
    el.reset.addEventListener('click', resetSession);
    el.prev.addEventListener('click', function () { stepPage(-1); });
    el.next.addEventListener('click', function () { stepPage(1); });

    $('tb-tminus').addEventListener('click', function () { setTarget(targetOf(cur(), rec(cur().key)) - 1); });
    $('tb-tplus').addEventListener('click', function () { setTarget(targetOf(cur(), rec(cur().key)) + 1); });
    var chips = el.root.querySelectorAll('.tb-chip');
    for (var ci = 0; ci < chips.length; ci++) {
      chips[ci].addEventListener('click', function (e) {
        setTarget(Number(e.currentTarget.getAttribute('data-n')));
      });
    }

    $('tb-mode-auto').addEventListener('click', function () { setMode('auto'); });
    $('tb-mode-manual').addEventListener('click', function () { setMode('manual'); });
    $('tb-minus').addEventListener('click', function () { stepIv(-1); });
    $('tb-plus').addEventListener('click', function () { stepIv(1); });
    $('tb-start').addEventListener('click', function () { start(); });
    $('tb-cancel').addEventListener('click', function () { hideSheet(); });
    el.sheet.addEventListener('click', function (e) {
      if (e.target !== el.sheet) return;
      if (Date.now() - sheetOpenedAt < 450) return;   // the tap that opened it
      hideSheet();
    });

    var br = appBridge();
    if (br) {
      try {
        var native = br.dailyReminderTime();
        if (native) { P.remind = 1; P.remindAt = native; savePref(); }
        else { P.remind = 0; savePref(); }
      } catch (e) { /* ignore */ }
      var fix = $('tb-remind-fix');
      if (fix) fix.addEventListener('click', function () {
        try { br.openBatterySettings(); } catch (e) { /* ignore */ }
      });
      var perm = $('tb-remind-perm');
      if (perm) perm.addEventListener('click', function () {
        try { br.askDailyReminderNotifications(); } catch (e) { /* ignore */ }
        setTimeout(paintSettings, 800);
      });
    }

    bindBeads();
    setInterval(checkRemind, 20000);
    checkRemind();
  }

  /* ---------------------------------------------------------------- list */

  function buildList() {
    el.list.textContent = '';
    var frag = document.createDocumentFragment();
    items.forEach(function (it, i) {
      var r = data.items[it.key] || { total: 0, cycles: 0, last: null };
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'tb-row';
      b.setAttribute('data-i', String(i));

      var main = document.createElement('span');
      main.className = 'tb-row-main';
      var name = document.createElement('span');
      name.className = 'tb-row-name';
      name.textContent = it.label;
      var meta = document.createElement('span');
      meta.className = 'tb-row-meta';
      meta.textContent = metaText(it, r);
      main.appendChild(name);
      main.appendChild(meta);

      if (it.custom) {
        var mine = document.createElement('span');
        mine.className = 'tb-row-mine';
        mine.textContent = 'ذكرك';
        name.appendChild(mine);
      }

      var side = document.createElement('span');
      side.className = 'tb-row-side';
      side.textContent = '×' + num(it.n);

      b.appendChild(main);
      b.appendChild(side);
      b.addEventListener('click', function () { openCount(i); });
      frag.appendChild(b);
    });
    el.list.appendChild(frag);
  }

  function metaText(it, r) {
    if (P.goalMode) {
      return 'الهدف ' + num(targetOf(it, r)) + ' · الدورات ' + num(r.cycles) + ' · المجموع ' + num(r.total);
    }
    return 'المجموع ' + num(r.total) + (r.last ? ' · آخر مرة ' + when(r.last) : ' · لسه ما بدأتش');
  }

  function refreshList() {
    var rows = el.list.querySelectorAll('.tb-row');
    for (var i = 0; i < rows.length; i++) {
      var it = items[Number(rows[i].getAttribute('data-i'))];
      var r = data.items[it.key] || { total: 0, cycles: 0, last: null };
      rows[i].querySelector('.tb-row-meta').textContent = metaText(it, r);
    }
  }

  function when(ts) {
    var d = new Date(ts);
    var t = new Date();
    if (d.toDateString() === t.toDateString()) return 'النهاردة';
    var y = new Date(t.getTime() - 864e5);
    if (d.toDateString() === y.toDateString()) return 'امبارح';
    var months = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
                  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
    return d.getDate() + ' ' + months[d.getMonth()];
  }

  /* ---------------------------------------------------------------- count */

  function openList() {
    view = 'list';
    stopTimer();
    el.root.hidden = false;
    el.count.hidden = true;
    el.list.hidden = false;
    el.title.textContent = 'التسبيح';
    if (el.src) el.src.textContent = 'حصن المسلم';
    $('tb-add').hidden = false;
    refreshList();
  }

  function openCount(i) {
    index = Math.max(0, Math.min(items.length - 1, i));
    view = 'count';
    el.root.hidden = false;
    el.list.hidden = true;
    el.count.hidden = false;
    el.title.textContent = 'التسبيح';
    if (el.src) el.src.textContent = items[index].custom ? 'ذكرك' : 'حصن المسلم · ' + items[index].key;
    $('tb-add').hidden = true;
    el.del.hidden = !items[index].custom;
    stopTimer();
    paintCount();
  }

  function close() {
    stopTimer();
    el.root.hidden = true;
    hideSheet();
    paintTile();
    refreshList();
  }

  function cur() { return items[index]; }

  function paintCount() {
    var it = cur();
    var r = rec(it.key);
    var t = targetOf(it, r);
    el.name.textContent = it.label;
    el.total.textContent = num(r.total);
    el.cycles.textContent = num(r.cycles);
    el.num.textContent = num(r.count);
    el.of.textContent = 'من ' + num(t);
    if (el.targetV) el.targetV.textContent = num(t);
    el.pos.textContent = num(index + 1) + ' / ' + num(items.length);
    el.prev.disabled = index === 0;
    el.next.disabled = index === items.length - 1;
    buildBeads(t);
    paintBeads(r.count, t);
    paintAuto();
  }

  /* ---------------------------------------------------------------- beads */

  function buildBeads(t) {
    if (beadsFor === t && beadEls.length === t) return;
    beadsFor = t;
    beadEls = [];
    el.beads.textContent = '';
    var R = 100, C = 120;
    var stepA = 360 / t;
    var rad = t <= 40 ? 4.6 : (t <= 70 ? 3.3 : 2.3);
    var ns = 'http://www.w3.org/2000/svg';
    for (var i = 0; i < t; i++) {
      var a = (-90 + i * stepA) * Math.PI / 180;
      var c = document.createElementNS(ns, 'circle');
      c.setAttribute('cx', (C + R * Math.cos(a)).toFixed(2));
      c.setAttribute('cy', (C + R * Math.sin(a)).toFixed(2));
      c.setAttribute('r', String(rad));
      c.setAttribute('class', 'tb-bead');
      el.beads.appendChild(c);
      beadEls.push(c);
    }
  }

  function paintBeads(count, t) {
    for (var i = 0; i < beadEls.length; i++) {
      var on = i < count;
      var b = beadEls[i];
      if (b.classList.contains('on') !== on) b.classList.toggle('on', on);
    }
  }

  /* The string is the surface: a finger passing along it lights one bead at a
     time, and a plain tap is one bead. Counting never goes backwards. */
  function bindBeads() {
    var stepA = function () { return 360 / targetOf(cur(), rec(cur().key)); };

    function angleAt(e) {
      var rect = el.dial.getBoundingClientRect();
      var x = e.clientX - (rect.left + rect.width / 2);
      var y = e.clientY - (rect.top + rect.height / 2);
      return Math.atan2(y, x) * 180 / Math.PI;
    }

    el.dial.addEventListener('pointerdown', function (e) {
      // The beads answer a finger in both modes: the automatic timer is the
      // optional part, not the counting.
      drag = { last: angleAt(e), acc: 0, moved: 0, dir: 0 };
      try { el.dial.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      e.preventDefault();
    });

    el.dial.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var a = angleAt(e);
      var d = a - drag.last;
      while (d > 180) d -= 360;
      while (d < -180) d += 360;
      drag.last = a;
      if (!drag.dir) {
        if (Math.abs(d) > 1.2) drag.dir = d > 0 ? 1 : -1;
        else return;
      }
      if (d * drag.dir <= 0) return;
      drag.moved += Math.abs(d);
      drag.acc += Math.abs(d);
      var step = stepA();
      while (drag.acc >= step) {
        drag.acc -= step;
        step1();
      }
      e.preventDefault();
    });

    function endDrag(e) {
      if (!drag) return;
      var wasTap = drag.moved < 8;
      drag = null;
      if (wasTap) step1();
      if (e && e.pointerId != null) {
        try { el.dial.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }
    }

    el.dial.addEventListener('pointerup', endDrag);
    el.dial.addEventListener('pointercancel', endDrag);
  }

  /* ---------------------------------------------------------------- counting */

  function step1() {
    var it = cur();
    var r = rec(it.key);
    var t = targetOf(it, r);
    rollDay();
    r.count += 1;
    r.total += 1;
    data.dayCount += 1;
    r.last = Date.now();
    var done = r.count >= t;
    if (done) { r.cycles += 1; r.count = 0; }
    save();
    paintCount();
    paintTile();
    buzz();
    if (done) {
      roundBuzz();
      flashRound();
      var wasRunning = !!timer;
      if (wasRunning && P.stopAtTarget) { stopTimer(); paintAuto(); }
      if (P.nextOnRound && index < items.length - 1) {
        setTimeout(function () {
          stepPage(1);
          if (wasRunning && !P.stopAtTarget) syncTimer();
        }, 700);
      }
    }
  }

  var VIB = { low: 6, med: 12, high: 24 };

  function buzz() {
    if (!P.haptics) return;
    try { if (navigator.vibrate) navigator.vibrate(VIB[P.strength] || 12); } catch (e) { /* ignore */ }
  }

  function roundBuzz() {
    if (!P.roundBuzz) return;
    try { if (navigator.vibrate) navigator.vibrate([26, 55, 26]); } catch (e) { /* ignore */ }
  }

  function flashRound() {
    el.dial.classList.remove('cycle');
    void el.dial.offsetWidth;
    el.dial.classList.add('cycle');
    setTimeout(function () { el.dial.classList.remove('cycle'); }, 600);
  }

  var addOpenedAt = 0;
  var newN = 33;
  var delArm = false;
  var delTimer = null;

  function openAdd() {
    addOpenedAt = Date.now();
    el.newText.value = '';
    setNewN(33);
    el.addSheet.hidden = false;
    setTimeout(function () { try { el.newText.focus(); } catch (e) { /* ignore */ } }, 60);
  }

  function closeAdd() { el.addSheet.hidden = true; }

  function setNewN(v) {
    newN = Math.max(1, Math.min(9999, Math.round(v) || 1));
    el.newN.textContent = num(newN);
  }

  function saveNew() {
    var text = String(el.newText.value || '').replace(/\s+/g, ' ').trim();
    if (!text) { closeAdd(); return; }
    data.custom = data.custom || [];
    var id = 'u' + Date.now();
    data.custom.unshift({ id: id, text: text, n: newN });
    save();
    closeAdd();
    rebuildItems();
    buildList();
    openCount(0);
  }

  function askDelete() {
    var it = cur();
    if (!it.custom) return;
    if (delArm) {
      clearTimeout(delTimer);
      delArm = false;
      data.custom = (data.custom || []).filter(function (c) { return c.id !== it.key; });
      delete data.items[it.key];
      save();
      rebuildItems();
      buildList();
      openList();
      return;
    }
    delArm = true;
    el.del.textContent = 'متأكد؟';
    delTimer = setTimeout(function () {
      delArm = false;
      el.del.textContent = 'امسح';
    }, 3000);
  }

  function resetSession() {
    var r = rec(cur().key);
    r.count = 0;
    save();
    paintCount();
  }

  function stepPage(d) {
    var n = index + d;
    if (n < 0 || n >= items.length) return;
    stopTimer();
    openCount(n);
  }

  function setTarget(v) {
    var it = cur();
    var r = rec(it.key);
    var t = Math.max(1, Math.min(9999, Math.round(v) || 1));
    r.target = t;
    if (r.count >= t) { r.cycles += 1; r.count = 0; }
    save();
    paintCount();
  }

  /* ---------------------------------------------------------------- auto */

  function setMode(m) {
    P.mode = m === 'manual' ? 'manual' : 'auto';
    savePref();
    $('tb-mode-auto').classList.toggle('on', P.mode === 'auto');
    $('tb-mode-manual').classList.toggle('on', P.mode === 'manual');
    paintAuto();
  }

  /* الفاصل بنص ثانية تحت الـ10، وبالخمسة فوق كده. زرار واحد في كل اتجاه:
     نص ثانية تحت الـ10، وخمسة من الـ10 لفوق. */
  function roundIv(v) {
    if (v < 10) return Math.round(v * 2) / 2;
    return Math.round(v);
  }

  function fmtIv(v) {
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
  }

  /* «كل ثانية» / «كل ثانيتين» / «كل 5 ثواني» / «كل 15 ثانية» */
  function secWord(v) {
    if (!Number.isInteger(v)) return 'ثانية';
    if (v === 1) return 'ثانية واحدة';
    if (v === 2) return 'ثانيتين';
    if (v >= 3 && v <= 10) return 'ثواني';
    return 'ثانية';
  }

  function setIv(v) {
    P.interval = Math.max(MIN_IV, Math.min(MAX_IV, roundIv(v)));
    savePref();
    el.iv.textContent = fmtIv(P.interval);
    el.iv2.textContent = fmtIv(P.interval);
    var hint = document.getElementById('tb-hint-word');
    if (hint) hint.textContent = secWord(P.interval);
    paintAuto();
  }

  function stepIv(dir) {
    var v = P.interval;
    var step = v < 10 ? 0.5 : 5;
    setIv(v + dir * step);
  }

  function onAutoBtn() {
    if (timer) { stopTimer(); paintAuto(); return; }
    showSheet();
  }

  function showSheet() {
    sheetOpenedAt = Date.now();
    el.iv.textContent = fmtIv(P.interval);
    el.iv2.textContent = fmtIv(P.interval);
    $('tb-mode-auto').classList.toggle('on', P.mode === 'auto');
    $('tb-mode-manual').classList.toggle('on', P.mode === 'manual');
    el.sheet.hidden = false;
  }

  function hideSheet() { el.sheet.hidden = true; }

  function start() {
    hideSheet();
    stoppedByHide = false;
    var pz = $('tb-paused');
    if (pz) pz.hidden = true;
    if (P.mode === 'manual') { stopTimer(); paintAuto(); return; }
    syncTimer();
    paintAuto();
  }

  function syncTimer() {
    stopTimer();
    if (P.mode !== 'auto' || view !== 'count' || el.root.hidden) return;
    timer = setInterval(step1, Math.round(P.interval * 1000));
    paintAuto();
  }

  function stopTimer() {
    if (timer) { clearInterval(timer); timer = null; }
  }

  /*
   * الشاشة قفلت والعدّ التلقائي شغال: بنوقفه. مش بنكمّل في الخلفية ومش
   * بنحسب الفترة اللي غاب فيها — ده ذكر هو مقالوش. ولما يرجع بنقوله إنه وقف.
   */
  var stoppedByHide = false;

  function onVisibility() {
    if (document.hidden) {
      if (timer) { stopTimer(); stoppedByHide = true; }
    } else if (stoppedByHide) {
      var p = $('tb-paused');
      if (p) {
        p.textContent = 'العدّ التلقائي وقف لما الشاشة قفلت. اضغط «ابدأ» تاني لما ترجع.';
        p.hidden = false;
      }
      paintAuto();
    }
  }
  document.addEventListener('visibilitychange', onVisibility);

  function paintAuto() {
    var running = !!timer;
    el.autoBtn.classList.toggle('running', running);
    if (running) el.autoBtn.textContent = 'إيقاف التلقائي';
    else if (P.mode === 'manual') el.autoBtn.textContent = 'يدوي · عدّي بالخرز';
    else el.autoBtn.textContent = 'تلقائي · كل ' + fmtIv(P.interval) + ' ' + secWord(P.interval);
  }

  /* ---------------------------------------------------------------- settings */

  function bindSettings() {
    var sws = el.root.querySelectorAll('.tb-sw');
    for (var i = 0; i < sws.length; i++) {
      sws[i].addEventListener('click', function (e) {
        var k = e.currentTarget.getAttribute('data-k');
        P[k] = P[k] ? 0 : 1;
        savePref();
        paintSettings();
        applyLook();
        refreshList();
        if (k === 'remind') setReminder(P.remind);
      });
    }
    var segs = el.root.querySelectorAll('.tb-seg');
    for (var j = 0; j < segs.length; j++) {
      (function (seg) {
        var k = seg.getAttribute('data-k');
        var btns = seg.querySelectorAll('button');
        for (var b = 0; b < btns.length; b++) {
          btns[b].addEventListener('click', function (e) {
            var v = e.currentTarget.getAttribute('data-v');
            P[k] = (k === 'fontScale') ? Number(v) : v;
            savePref();
            paintSettings();
            applyLook();
            refreshList();
          });
        }
      })(segs[j]);
    }
  }

  function paintSettings() {
    var deps = el.root.querySelectorAll('[data-when]');
    for (var d = 0; d < deps.length; d++) {
      var key = deps[d].getAttribute('data-when');
      deps[d].hidden = !P[key];
    }
    var sws = el.root.querySelectorAll('.tb-sw');
    for (var i = 0; i < sws.length; i++) {
      var k = sws[i].getAttribute('data-k');
      sws[i].classList.toggle('on', !!P[k]);
      sws[i].setAttribute('aria-pressed', P[k] ? 'true' : 'false');
    }
    var segs = el.root.querySelectorAll('.tb-seg');
    for (var j = 0; j < segs.length; j++) {
      var key = segs[j].getAttribute('data-k');
      var btns = segs[j].querySelectorAll('button');
      for (var b = 0; b < btns.length; b++) {
        var v = btns[b].getAttribute('data-v');
        var on = (key === 'fontScale') ? (Number(v) === Number(P[key])) : (v === P[key]);
        btns[b].classList.toggle('on', on);
      }
    }
    var at = $('tb-remind-at');
    if (at && at.value !== P.remindAt) at.value = P.remindAt;

    var note = $('tb-remind-note');
    var fix = $('tb-remind-fix');
    var perm = $('tb-remind-perm');
    var br = appBridge();
    if (note) {
      note.textContent = br
        ? 'التنبيه بيوصلك في الوقت ده كل يوم، والتطبيق مقفول. خلي التطبيق «غير مقيّد» في البطارية عشان النظام ما يبطّلهوش.'
        : 'التنبيه بيشتغل والتطبيق مفتوح. لو التطبيق مقفول، المتصفح مش بيسمح للصفحة تنبّه.';
    }
    if (fix) fix.hidden = !(br && P.remind);
    var permOk = true;
    if (br) { try { permOk = br.dailyReminderNotifications(); } catch (e) { permOk = true; } }
    if (perm) perm.hidden = !(br && P.remind && !permOk);
  }

  function applyLook() {
    el.root.style.setProperty('--tb-fs', (15 * P.fontScale).toFixed(1) + 'px');
    el.root.classList.toggle('tb-font-naskh', P.font === 'naskh');
    el.root.classList.toggle('tb-font-kufi', P.font === 'kufi');
    el.root.classList.toggle('tb-hide-nav', !!P.hideNav);
  }

  function openSettings() {
    if (!el.settings.hidden) { closeSettings(); return; }
    stopTimer();
    el.list.hidden = true;
    el.count.hidden = true;
    $('tb-add').hidden = true;
    el.settings.hidden = false;
    el.title.textContent = 'إعدادات التسبيح';
    if (el.src) el.src.textContent = '';
    paintSettings();
  }

  function closeSettings() {
    el.settings.hidden = true;
    openList();
  }

  function setReminder(on) {
    var br = appBridge();
    if (!br) {
      if (on) askNotify();
      paintSettings();
      return;
    }
    try {
      if (!on) {
        br.clearDailyReminder();
        toast('التنبيه اتقفل');
      } else if (br.setDailyReminder(P.remindAt)) {
        toast('التنبيه اتظبط على ' + P.remindAt);
      } else {
        P.remind = 0;
        savePref();
        toast('مقدرتش أظبط التنبيه. افتح إعداد المنبهات واسمح بالمنبهات الدقيقة.');
      }
    } catch (e) {
      P.remind = 0;
      savePref();
      toast('حصلت مشكلة في ظبط التنبيه');
    }
    paintSettings();
  }

  function askNotify() {
    try {
      if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
    } catch (e) { /* ignore */ }
  }

  function toast(text) {
    var t = $('tb-toast');
    if (!t) return;
    $('tb-toast-text').textContent = text;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.hidden = true; }, 6000);
  }

  var toastTimer = null;

  /* ---------------------------------------------------------------- backup */

  function exportData() {
    var payload = {
      app: 'salah-counter', kind: 'tasbih', v: 1,
      at: new Date().toISOString(),
      items: data.items, custom: data.custom || [], pref: P
    };
    var text = JSON.stringify(payload, null, 1);
    // جوه الأبلكيشن المتصفح مش بيعرف ينزّل ملف، فالتطبيق هو اللي بيحفظه.
    var br = window.AndroidBridge;
    if (br && typeof br.saveBackup === 'function') {
      try { br.saveBackup(text); return; } catch (e) { }
    }
    try {
      var blob = new Blob([text], { type: 'application/json' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = 'tasbih-' + today() + '.json';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 3000);
      toast('اتعمل ملف النسخة');
    } catch (e) { toast('مقدرتش أعمل الملف هنا'); }
  }

  var importArm = false, importTimer = null;

  function askImport() {
    var btn = $('tb-import');
    if (importArm) {
      clearTimeout(importTimer);
      importArm = false;
      btn.textContent = 'استرجع من ملف';
      var br = window.AndroidBridge;
      if (br && typeof br.openBackup === 'function') {
        try { br.openBackup(); return; } catch (e) { }
      }
      $('tb-file').click();
      return;
    }
    importArm = true;
    btn.textContent = 'متأكد؟ ده بيمسح الحالي';
    importTimer = setTimeout(function () { importArm = false; btn.textContent = 'استرجع من ملف'; }, 4000);
  }

  function applyBackup(d) {
    if (!d || d.kind !== 'tasbih' || !d.items) { toast('الملف ده مش نسخة تسبيح'); return; }
    data.items = d.items;
    data.custom = d.custom || [];
    data.day = today();
    data.dayCount = Number(d.dayCount) || 0;
    if (d.pref) {
      for (var k in DEFAULTS) if (d.pref[k] !== undefined) P[k] = d.pref[k];
      savePref();
    }
    save();
    rebuildItems();
    buildList();
    applyLook();
    paintSettings();
    openList();
    toast('اتسترجع');
  }

  function importFile(file) {
    var fr = new FileReader();
    fr.onload = function () {
      try { applyBackup(JSON.parse(String(fr.result))); } catch (e) { toast('الملف مش مقروء'); }
    };
    fr.readAsText(file);
  }

  /* الأبلكيشن بيقرا الملف بنفسه وبيبعت نصه هنا. */
  window.__tbImport = function (text) {
    try { applyBackup(JSON.parse(String(text))); } catch (e) { toast('الملف مش مقروء'); }
  };

  /* ---------------------------------------------------------------- reminder */

  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  function checkRemind() {
    if (!P.remind) return;
    var now = new Date();
    var hm = pad2(now.getHours()) + ':' + pad2(now.getMinutes());
    if (hm !== P.remindAt) return;
    var day = today();
    try { if (localStorage.getItem('tb-reminded') === day) return; } catch (e) { /* ignore */ }
    try { localStorage.setItem('tb-reminded', day); } catch (e) { /* ignore */ }
    notifyNow();
  }

  function notifyNow() {
    var title = 'وقت التسبيح';
    var body = 'افتح التطبيق وعدّي على الخرز.';
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification(title, { body: body, tag: 'salah-tasbih' });
        return;
      }
    } catch (e) { /* mobile Chrome refuses the constructor; fall through */ }
    toast(title + ' — ' + body);
  }

  /* ---------------------------------------------------------------- tile */

  function paintTile() {
    if (!el.tile) return;
    rollDay();
    el.tile.textContent = num(data.dayCount);
  }

  /* ---------------------------------------------------------------- util */

  function num(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
