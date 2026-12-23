/*
 * app.js — prayer times by location, a month at a time.
 *
 * There is no camera, no counter and no network call in this file. The times
 * are computed on the device from the stored coordinates, so the whole month
 * reads with the network off. The only thing that needs the device is the
 * location fix itself, and it is remembered.
 *
 * Two ways the location refreshes, as asked:
 *   - on its own, once a day, whenever the app is opened or left open;
 *   - on a tap of the refresh control.
 */

import {
  METHODS, DEFAULT_METHOD, prayerHours, prayerInstants, nextPrayer,
  timeText, meridiem, remainingText, Reminder, buildCalendar,
  monthRows, MONTHS_AR, WEEKDAYS_AR,
} from './prayer.js?v=8';

const params = new URLSearchParams(location.search);

function numParam(key, fallback, lo, hi) {
  const v = parseFloat(params.get(key));
  return Number.isFinite(v) && v >= lo && v <= hi ? v : fallback;
}

const METHOD = METHODS[params.get('method')] ? params.get('method') : DEFAULT_METHOD;
const ASR = params.get('asr') === 'hanafi' ? 'hanafi' : 'shafi';
const LEAD_MINUTES = numParam('lead', 10, 0, 120);

const PLACE_KEY = 'salah.place.v2';
const AREA_KEY = 'salah.area.v1';   // learned place names, by area
const DAY_MS = 24 * 60 * 60 * 1000;
const REFRESH_MS = DAY_MS;      // one automatic location refresh a day
const TICK_MS = 15000;          // countdown and reminder granularity

const PRAYER_COLUMNS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];

const el = {
  placeName: document.getElementById('place-name'),
  placeCap: document.getElementById('place-cap'),
  placeBtn: document.getElementById('place-btn'),
  dateG: document.getElementById('date-g'),
  dateH: document.getElementById('date-h'),
  refreshBtn: document.getElementById('refresh-btn'),
  nextName: document.getElementById('next-name'),
  nextTime: document.getElementById('next-time'),
  nextLeft: document.getElementById('next-left'),
  monthTitle: document.getElementById('month-title'),
  prevMonth: document.getElementById('prev-month'),
  nextMonth: document.getElementById('next-month'),
  rows: document.getElementById('rows'),
  makeIcs: document.getElementById('make-ics'),
  notice: document.getElementById('notice'),
  noticeText: document.getElementById('notice-text'),
  sheet: document.getElementById('sheet'),
  sheetPlace: document.getElementById('sheet-place'),
  cities: document.getElementById('cities'),
};

const CITIES = [
  { ar: 'القاهرة', lat: 30.0444, lng: 31.2357 },
  { ar: 'الإسكندرية', lat: 31.2001, lng: 29.9187 },
  { ar: 'الجيزة', lat: 30.0131, lng: 31.2089 },
  { ar: 'المنصورة', lat: 31.0409, lng: 31.3785 },
  { ar: 'طنطا', lat: 30.7865, lng: 31.0004 },
  { ar: 'الزقازيق', lat: 30.5877, lng: 31.5020 },
  { ar: 'دمياط', lat: 31.4165, lng: 31.8133 },
  { ar: 'بورسعيد', lat: 31.2653, lng: 32.3019 },
  { ar: 'الإسماعيلية', lat: 30.5965, lng: 32.2715 },
  { ar: 'السويس', lat: 29.9668, lng: 32.5498 },
  { ar: 'الفيوم', lat: 29.3084, lng: 30.8428 },
  { ar: 'بني سويف', lat: 29.0661, lng: 31.0994 },
  { ar: 'المنيا', lat: 28.1099, lng: 30.7503 },
  { ar: 'أسيوط', lat: 27.1809, lng: 31.1837 },
  { ar: 'سوهاج', lat: 26.5591, lng: 31.6957 },
  { ar: 'قنا', lat: 26.1551, lng: 32.7160 },
  { ar: 'الأقصر', lat: 25.6872, lng: 32.6396 },
  { ar: 'أسوان', lat: 24.0889, lng: 32.8998 },
  { ar: 'الغردقة', lat: 27.2579, lng: 33.8116 },
  { ar: 'شرم الشيخ', lat: 27.9158, lng: 34.3300 },
  { ar: 'مرسى مطروح', lat: 31.3543, lng: 27.2373 },
];

let place = readPlace();
let view = { year: 0, month: 0 };   // the month on screen
let audioCtx = null;
let tickTimer = 0;
let noticeTimer = 0;
let geoBusy = false;
let renderedKey = '';               // which day the table was drawn for
let datesKey = '';                  // which day the two dates were drawn for

const reminder = new Reminder(LEAD_MINUTES);

/* ------------------------------------------------------------- the place */

function readPlace() {
  try {
    const raw = localStorage.getItem(PLACE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (typeof p.lat === 'number' && typeof p.lng === 'number') return p;
  } catch (e) { /* private mode, storage off */ }
  return null;
}

function writePlace(next) {
  place = next;
  try { localStorage.setItem(PLACE_KEY, JSON.stringify(next)); } catch (e) { /* ignore */ }
  paintPlace();
  renderAll(true);
}

/* The header carries the name of the place, not the word "your location".
   A city he picked shows its name. A fix from the device shows the area when
   one is known, otherwise the nearest city in the built-in list, so there is
   never a coordinate or an empty word on screen. */
function paintPlace() {
  if (!place) {
    el.placeCap.hidden = true;
    el.placeName.textContent = 'اختر مدينتك';
    return;
  }
  el.placeCap.hidden = place.source !== 'gps';
  el.placeName.textContent = place.label || nearestCity(place.lat, place.lng).ar;
}

/* ---------------------------------------------------- naming a position */

/** The closest city of the built-in list. Works with no network at all. */
function nearestCity(lat, lng) {
  let best = CITIES[0];
  let bestD = Infinity;
  const k = Math.cos((lat * Math.PI) / 180);
  for (const c of CITIES) {
    const dy = (c.lat - lat) * 111.32;
    const dx = (c.lng - lng) * 111.32 * k;
    const d = dy * dy + dx * dx;
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}

function areaKey(lat, lng) {
  return `${lat.toFixed(2)},${lng.toFixed(2)}`;
}

function readAreas() {
  try { return JSON.parse(localStorage.getItem(AREA_KEY) || '{}') || {}; } catch (e) { return {}; }
}

function knownArea(lat, lng) {
  return readAreas()[areaKey(lat, lng)] || '';
}

function rememberArea(lat, lng, name) {
  const all = readAreas();
  all[areaKey(lat, lng)] = name;
  const keys = Object.keys(all);
  while (keys.length > 24) delete all[keys.shift()];
  try { localStorage.setItem(AREA_KEY, JSON.stringify(all)); } catch (e) { /* ignore */ }
}

/**
 * A free reverse lookup, once per area, remembered afterwards.
 *
 * It is never awaited and never blocks anything: the nearest city is already
 * on screen before this starts, and if there is no network, the request fails
 * and nothing changes. No key, no account, no paid service.
 */
function refineArea(lat, lng) {
  if (typeof fetch !== 'function' || typeof AbortController !== 'function') return;
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 6000);
  const url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=14&accept-language=ar'
    + `&lat=${lat.toFixed(4)}&lon=${lng.toFixed(4)}`;

  fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      if (!j) return;
      const a = j.address || {};
      const area = a.suburb || a.neighbourhood || a.quarter || a.city_district
        || a.town || a.village || a.city || '';
      const city = a.city || a.town || a.village || a.state || '';
      const parts = [area, city].filter((s, i, all) => s && all.indexOf(s) === i);
      const name = parts.join('، ') || j.name || '';
      if (!name) return;
      rememberArea(lat, lng, name);
      // Only repaint if the fix on screen is still this one.
      if (place && place.source === 'gps' && Math.abs(place.lat - lat) < 0.02 && Math.abs(place.lng - lng) < 0.02) {
        place = { ...place, label: name };
        try { localStorage.setItem(PLACE_KEY, JSON.stringify(place)); } catch (e) { /* ignore */ }
        paintPlace();
      }
    })
    .catch(() => {})
    .then(() => clearTimeout(timer));
}

function spec() {
  return {
    lat: place.lat,
    lng: place.lng,
    method: METHOD,
    asr: ASR,
    elevation: place.elevation || 0,
  };
}

function placeIsStale() {
  if (!place || !place.updatedAt) return true;
  return Date.now() - place.updatedAt > REFRESH_MS;
}

/* --------------------------------------------------------------- drawing */

function renderAll(force) {
  if (!place) {
    paintPlace();
    el.nextName.textContent = '—';
    el.nextTime.textContent = '—';
    el.nextLeft.textContent = 'لم يُحدَّد الموقع بعد';
    el.rows.textContent = '';
    el.monthTitle.textContent = '—';
    return;
  }
  renderNext();
  renderMonth(force);
}

/* -------------------------------------------------------------- the date */

const HIJRI = (() => {
  try {
    return new Intl.DateTimeFormat('ar-EG-u-nu-latn-ca-islamic-umalqura', {
      day: 'numeric', month: 'long', year: 'numeric',
    });
  } catch (e) { return null; }
})();

// Latin digits, whatever the device's numbering system is.
function latin(s) {
  return String(s).replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

function renderDates() {
  const now = new Date();
  datesKey = `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  el.dateG.textContent = latin(`${now.getDate()} ${MONTHS_AR[now.getMonth()]} ${now.getFullYear()}`);
  let h = '';
  if (HIJRI) { try { h = HIJRI.format(now); } catch (e) { h = ''; } }
  el.dateH.textContent = h ? latin(h) : '';
  document.getElementById('date-sep').hidden = !h;
  el.dateH.hidden = !h;
}

function renderNext() {
  if (!place) {
    el.nextName.textContent = '—';
    el.nextTime.textContent = '—';
    el.nextLeft.textContent = 'لم يُحدَّد الموقع بعد';
    return;
  }
  const p = nextPrayer(spec(), Date.now());
  if (!p) {
    el.nextName.textContent = '—';
    el.nextTime.textContent = '—';
    el.nextLeft.textContent = '';
    return;
  }
  // Round to the nearest minute before splitting into hours and minutes, or a
  // prayer at 14:44:35 would read as 2:44.
  const at = new Date(Math.round(p.at / 60000) * 60000);
  const hours = at.getHours() + at.getMinutes() / 60;
  el.nextName.textContent = p.ar;
  el.nextTime.textContent = `${timeText(hours)} ${meridiem(hours)}`;
  el.nextLeft.textContent = remainingText(p.at - Date.now());
}

function renderMonth(force) {
  if (!place) return;
  const now = new Date();
  const key = `${view.year}-${view.month}-${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  if (!force && key === renderedKey) return;
  renderedKey = key;

  el.monthTitle.textContent = `${MONTHS_AR[view.month]} ${view.year}`;

  const rows = monthRows(view.year, view.month, spec());
  const todayY = now.getFullYear();
  const todayM = now.getMonth();
  const todayD = now.getDate();

  const frag = document.createDocumentFragment();
  const thisMonth = view.year === todayY && view.month === todayM;
  for (const row of rows) {
    // The current month shows what is left of it, today included. A month that
    // has already gone shows in full, because that is a record.
    if (thisMonth && row.day < todayD) continue;
    const tr = document.createElement('tr');
    const isToday = thisMonth && row.day === todayD;
    const isPast =
      view.year < todayY ||
      (view.year === todayY && view.month < todayM) ||
      (view.year === todayY && view.month === todayM && row.day < todayD);

    if (isToday) tr.className = 'today';
    else if (isPast) tr.className = 'past';
    else if (row.weekday === 5) tr.className = 'friday';

    const dayCell = document.createElement('td');
    dayCell.className = 'd';
    dayCell.textContent = String(row.day);
    tr.appendChild(dayCell);

    for (const key of PRAYER_COLUMNS) {
      const td = document.createElement('td');
      td.className = 't';
      const h = row.hours[key];
      const t = document.createElement('span');
      t.className = 'tm';
      t.textContent = timeText(h);
      const m = document.createElement('span');
      m.className = 'md';
      m.textContent = meridiem(h);
      td.append(t, m);
      tr.appendChild(td);
    }
    frag.appendChild(tr);
  }
  el.rows.replaceChildren(frag);
}

/* ------------------------------------------------------------------ clock */

function tick() {
  renderNext();
  const now = new Date();
  if (now.getDate() !== Number(renderedKey.split('-')[2] || 0)) renderMonth(true);
  if (datesKey !== `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`) renderDates();

  if (place) {
    const due = reminder.check(Date.now(), upcoming());
    reminder.prune(Date.now());
    if (due) announce(due);
    if (placeIsStale() && !geoBusy) askGeo({ silent: true });
  }
  tickTimer = setTimeout(tick, TICK_MS);
}

function upcoming() {
  const now = new Date();
  const out = [];
  for (let i = 0; i < 2; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, 12);
    out.push(...prayerInstants({ ...spec(), date: d }));
  }
  return out;
}

/* -------------------------------------------------------------- the alert */

function initAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) { try { audioCtx = new AC(); } catch (e) { audioCtx = null; } }
  }
  if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
}

// Two soft chimes, generated. No audio file, nothing fetched.
function chime() {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime + 0.02;
  [[0, 659.25], [0.42, 880]].forEach(([offset, freq]) => {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, t0 + offset);
    gain.gain.exponentialRampToValueAtTime(0.18, t0 + offset + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + 0.5);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(t0 + offset);
    osc.stop(t0 + offset + 0.55);
  });
}

function announce(prayer) {
  chime();
  showNotice(`${prayer.ar} بعد ${remainingText(prayer.at - Date.now())}`);
  if (navigator.vibrate) { try { navigator.vibrate([180, 120, 180]); } catch (e) { /* ignore */ } }
}

function showNotice(text) {
  el.noticeText.textContent = text;
  el.notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { el.notice.hidden = true; }, 45000);
}

/* ------------------------------------------------------------- location */

function askGeo({ silent = false, manual = false } = {}) {
  if (geoBusy) return;
  if (!navigator.geolocation) {
    if (!place) openSheet('هذا المتصفح لا يحدد الموقع. اختر مدينتك.');
    return;
  }
  geoBusy = true;
  if (manual) el.refreshBtn.classList.add('busy');
  if (!silent && !place) el.placeName.textContent = 'جارٍ تحديد الموقع…';

  navigator.geolocation.getCurrentPosition(
    (pos) => {
      geoBusy = false;
      el.refreshBtn.classList.remove('busy');
      const lat = pos.coords.latitude;
      const lng = pos.coords.longitude;
      const named = knownArea(lat, lng) || nearestCity(lat, lng).ar;
      writePlace({ lat, lng, label: named, source: 'gps', updatedAt: Date.now() });
      // Try for the neighbourhood name in the background. The city is already
      // on screen, so a slow or missing network costs nothing.
      if (!knownArea(lat, lng)) refineArea(lat, lng);
    },
    () => {
      geoBusy = false;
      el.refreshBtn.classList.remove('busy');
      if (place) {
        paintPlace();
        if (manual) showNotice('لم نتمكن من تحديث الموقع. المواقيت المعروضة من آخر تحديث.');
      } else {
        paintPlace();
        openSheet('لم نتمكن من تحديد موقعك. اختر مدينتك.');
      }
    },
    { enableHighAccuracy: false, timeout: 12000, maximumAge: 3600000 }
  );
}

/* ---------------------------------------------------------------- sheet */

function buildCities() {
  if (el.cities.childElementCount) return;
  for (const c of CITIES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = c.ar;
    b.addEventListener('click', () => {
      writePlace({ lat: c.lat, lng: c.lng, label: c.ar, source: 'city', updatedAt: Date.now() });
      closeSheet();
    });
    el.cities.appendChild(b);
  }
}

function openSheet(message) {
  buildCities();
  el.sheetPlace.textContent = message || (place ? place.label || 'موقعك' : 'لم يُحدَّد بعد');
  el.sheet.hidden = false;
}

function closeSheet() {
  el.sheet.hidden = true;
}

/* -------------------------------------------------------- calendar file */

function downloadCalendar() {
  if (!place) { openSheet('اختر مدينتك أولًا.'); return; }
  const ics = buildCalendar({
    ...spec(),
    days: 31,
    leadMinutes: LEAD_MINUTES,
    startDate: new Date(),
    name: 'مواقيت الصلاة',
    tzid: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo',
  });
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'prayer-times.ics';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  showNotice('نزل ملف التقويم. افتحه ليضيف الشهر إلى تقويم هاتفك، وجدده أول كل شهر.');
}

/* ---------------------------------------------------------------- events */

el.refreshBtn.addEventListener('click', () => askGeo({ manual: true }));
el.placeBtn.addEventListener('click', () => openSheet());
el.makeIcs.addEventListener('click', downloadCalendar);
document.getElementById('use-gps').addEventListener('click', () => { closeSheet(); askGeo({ manual: true }); });
document.getElementById('sheet-close').addEventListener('click', closeSheet);
el.sheet.addEventListener('click', (e) => { if (e.target === el.sheet) closeSheet(); });
el.notice.addEventListener('click', () => { el.notice.hidden = true; });

el.prevMonth.addEventListener('click', () => shiftMonth(-1));
el.nextMonth.addEventListener('click', () => shiftMonth(1));

function shiftMonth(delta) {
  if (!place) return;
  const d = new Date(view.year, view.month + delta, 1);
  view = { year: d.getFullYear(), month: d.getMonth() };
  renderMonth(true);
}

// Browsers only allow sound that a tap unlocked. Any first touch will do.
document.addEventListener('pointerdown', initAudio, { once: true, passive: true });
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearTimeout(tickTimer);
  } else {
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    if (placeIsStale() && !geoBusy) askGeo({ silent: true });
    renderMonth(true);
    tick();
  }
});

/* ------------------------------------------------------------------ boot */

function boot() {
  const now = new Date();
  view = { year: now.getFullYear(), month: now.getMonth() };
  renderDates();

  if (place) {
    paintPlace();
    renderAll(true);
  } else {
    renderAll(true);
  }

  tick();
  if (placeIsStale()) askGeo({ silent: !!place });
}

window.__app = {
  get state() {
    return {
      place,
      view,
      next: { name: el.nextName.textContent, time: el.nextTime.textContent, left: el.nextLeft.textContent },
      monthTitle: el.monthTitle.textContent,
      dates: { gregorian: el.dateG.textContent, hijri: el.dateH.textContent },
      placeText: el.placeName.textContent,
      placeCap: el.placeCap.hidden ? null : el.placeCap.textContent,
      rows: el.rows.childElementCount,
      todayRows: el.rows.querySelectorAll('tr.today').length,
      firstRow: el.rows.firstElementChild
        ? Array.from(el.rows.firstElementChild.children).map((c) => c.textContent)
        : null,
      stale: placeIsStale(),
      geoBusy,
      sheetOpen: !el.sheet.hidden,
      notice: el.notice.hidden ? null : el.noticeText.textContent,
    };
  },
  setPlace: writePlace,
  askGeo,
  shiftMonth,
  reminder,
  announce,
  showNotice,
  upcoming: () => (place ? upcoming() : []),
};

boot();

/* ------------------------------------------------------- install as an app */

// Registered late and never awaited: if the browser has no service worker, or
// refuses it, the page carries on exactly as it did before.
if ('serviceWorker' in navigator) {
  // If a worker is already in charge, a new one taking over means this page was
  // assembled by the old worker's cache. Reload once so it runs on the new
  // cache instead of a mixture. On a first visit there is no controller, and
  // nothing reloads.
  const hadController = !!navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController || reloading) return;
    reloading = true;
    location.reload();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
  });
}
