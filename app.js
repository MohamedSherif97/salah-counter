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
  timeText, meridiem, clockText, remainingText, Reminder, buildCalendar,
  monthRows, MONTHS_AR, WEEKDAYS_AR, qiblaBearing, qiblaDistance, nahyWindows,
  prayerName,
} from './prayer.js?v=85';

const params = new URLSearchParams(location.search);

function numParam(key, fallback, lo, hi) {
  const v = parseFloat(params.get(key));
  return Number.isFinite(v) && v >= lo && v <= hi ? v : fallback;
}

const METHOD = METHODS[params.get('method')] ? params.get('method') : DEFAULT_METHOD;
const ASR = params.get('asr') === 'hanafi' ? 'hanafi' : 'shafi';
// صفر يعني مفيش تنبيه قبل الصلاة. الافتراضي لازم يبقى صفر: تنبيه بيشتغل من
// نفسه وبيتكرر ما ينفعش يكون هو الحال اللي بيفتح عليه التطبيق.
const LEAD_MINUTES = numParam('lead', 0, 0, 120);

const SOUND_KEY = 'salah.sound.v1';   // the sound switch, remembered on the phone
/* التسجيل جنب الصفحة في كل مكان: في الموقع على الجذر، وجوّا الحزمة على
   الجذر، وفي النسخة اللي اتنزّلت من النت جنب الصفحة نفسها. */
const ADHAN_SRC = 'adhan.mp3';
/* أذان الفجر غير أذان باقي الصلوات: فيه «الصلاة خير من النوم». */
const ADHAN_FAJR_SRC = 'adhan-fajr.mp3';
const ADHAN_LATE_MS = 3 * 60000;      // a timer that woke up late still plays
const PREVIEW_MS = 4000;              // how much plays when the switch is turned on

const PLACE_KEY = 'salah.place.v2';
const AREA_KEY = 'salah.area.v2';   // learned place names, by area (v2: district, not just city)
const DAY_MS = 24 * 60 * 60 * 1000;
const REFRESH_MS = DAY_MS;      // one automatic location refresh a day
const TICK_MS = 15000;          // countdown and reminder granularity

const PRAYER_COLUMNS = ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha'];

const el = {
  placeName: document.getElementById('place-name'),
  placeCap: document.getElementById('place-cap'),
  placeBtn: document.getElementById('place-btn'),
  dateG: document.getElementById('date-g'),
  dateH: document.getElementById('date-h'),
  refreshBtn: document.getElementById('refresh-btn'),
  soundBtn: document.getElementById('sound-btn'),
  nextName: document.getElementById('next-name'),
  nextTime: document.getElementById('next-time'),
  nextLeft: document.getElementById('next-left'),
  since: document.getElementById('since'),
  sinceText: document.getElementById('since-text'),
  ramadan: document.getElementById('ramadan'),
  ramadanMain: document.getElementById('ramadan-main'),
  ramadanDate: document.getElementById('ramadan-date'),
  nahyBtn: document.getElementById('nahy-btn'),
  nahyBody: document.getElementById('nahy-body'),
  nahyCap: document.getElementById('nahy-cap'),
  nahyRows: [document.getElementById('nahy-0'), document.getElementById('nahy-1'), document.getElementById('nahy-2')],
  sunnah: document.getElementById('sunnah'),
  sunnahBtn: document.getElementById('sunnah-btn'),
  sunnahBody: document.getElementById('sunnah-body'),
  monthTitle: document.getElementById('month-title'),
  calcNote: document.getElementById('calc-note'),
  prevMonth: document.getElementById('prev-month'),
  nextMonth: document.getElementById('next-month'),
  rows: document.getElementById('rows'),
  makeIcs: document.getElementById('make-ics'),
  fresh: document.getElementById('fresh'),
  qiblaBtn: document.getElementById('qibla-btn'),
  qiblaDeg: document.getElementById('qibla-deg'),
  qibla: document.getElementById('qibla'),
  qiblaBig: document.getElementById('qibla-big'),
  qiblaNote: document.getElementById('qibla-note'),
  qiblaClose: document.getElementById('qibla-close'),
  dialRose: document.getElementById('dial-rose'),
  dialQibla: document.getElementById('dial-qibla'),
  dial: document.querySelector('.dial'),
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
let soundOn = readSound();
let adhan = null;                   // the recording, made on first use
let adhanPlaying = false;
let adhanTimer = 0;
let previewTimer = 0;
let swallowSoundClick = false;      // a tap that stopped the adhan is not a toggle
let unlocked = false;               // the first touch has taught the page it may sound
const adhanDone = new Set();        // prayers already given since this page opened
const adhanTries = new Map();       // how often a prayer was refused, so it cannot nag
let heading = null;                 // degrees from true north, or null when unknown
let headingAccuracy = null;         // degrees, when the platform tells us
let compassListening = false;
const bootMs = Date.now();          // nothing earlier than this plays on opening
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
  armAdhan();
  pushSchedule();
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
  renderFresh();
  paintQiblaRow();
  renderSince();
  renderNahy();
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
 *
 * Zoom 16 is the district level: it names the neighbourhood or the quarter.
 * Some areas in OpenStreetMap only carry a name one step out, at zoom 15, so
 * a second request runs only when the first came back with nothing finer than
 * the city. Two requests at most, then it is remembered.
 */
const AREA_TRIED = new Set();

function areaLabel(address) {
  const area = address.neighbourhood || address.quarter || address.city_district
    || address.borough || address.suburb || address.residential
    || address.hamlet || address.locality || '';
  const city = address.city || address.town || address.village || address.state || '';
  const parts = [];
  if (area && area !== city) parts.push(area);
  if (city) parts.push(city);
  return { label: parts.join('، '), hasArea: !!(area && area !== city) };
}

function refineArea(lat, lng) {
  if (typeof fetch !== 'function' || typeof AbortController !== 'function') return;
  const key = areaKey(lat, lng);
  if (AREA_TRIED.has(key)) return;
  AREA_TRIED.add(key);

  function attempt(zooms) {
    if (!zooms.length) return;
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 6000);
    const url = 'https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=' + zooms[0]
      + '&accept-language=ar'
      + `&lat=${lat.toFixed(4)}&lon=${lng.toFixed(4)}`;

    fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!j) return;
        const found = areaLabel(j.address || {});
        if (!found.hasArea) {
          // Nothing finer than the city: one more look, one step out.
          if (zooms.length > 1) setTimeout(() => attempt(zooms.slice(1)), 1200);
          return;
        }
        rememberArea(lat, lng, found.label);
        // Only repaint if the fix on screen is still this one.
        if (place && place.source === 'gps' && Math.abs(place.lat - lat) < 0.02 && Math.abs(place.lng - lng) < 0.02) {
          place = { ...place, label: found.label };
          try { localStorage.setItem(PLACE_KEY, JSON.stringify(place)); } catch (e) { /* ignore */ }
          paintPlace();
        }
      })
      .catch(() => {})
      .then(() => clearTimeout(timer));
  }

  attempt([16, 15]);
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

/* The line under the date: which position the times were computed from, and
   when. A time on screen with no answer to that is the failure he hit. */
function whenText(ms) {
  if (!ms) return 'مش معروف';
  const diff = Date.now() - ms;
  if (diff < 120000) return 'دلوقتي';
  const d = new Date(ms);
  const hours = d.getHours() + d.getMinutes() / 60;
  const clock = `${timeText(hours)} ${meridiem(hours)}`;
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return clock;
  const yesterday = new Date(today.getTime() - 86400000);
  if (d.toDateString() === yesterday.toDateString()) return `امبارح ${clock}`;
  return `${d.getDate()} ${MONTHS_AR[d.getMonth()]} ${clock}`;
}

function renderFresh() {
  if (!el.fresh) return;
  if (!place) {
    el.fresh.hidden = false;
    el.fresh.textContent = 'مفيش موقع لسه. اختار مدينتك من فوق.';
    el.fresh.classList.add('stale');
    return;
  }
  // السطر ده بيقول حاجة الهيدر مش بيقولها بس لما تبقى مهمة: إن الموقع قديم.
  // وهو محدّث، الهيدر فيه المكان والتاريخ، والسطر يبقى تكرار.
  const stale = placeIsStale();
  el.fresh.hidden = !stale;
  if (!stale) return;
  const from = place.source === 'gps' ? 'موقعك' : (place.label || 'المدينة');
  el.fresh.textContent = `المواقيت من ${from} · آخر تحديث ${whenText(place.updatedAt)}`;
  el.fresh.classList.add('stale');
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
  renderFresh();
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

/* ------------------------------------------------ how long since the adhan */

/* «دقيقة واحدة» / «دقيقتين» / «5 دقائق» / «40 دقيقة» */
function arCount(n, one, two, few, many) {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${n} ${few}`;
  return `${n} ${many}`;
}

function elapsedText(ms) {
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return '';
  if (mins < 60) return arCount(mins, 'دقيقة واحدة', 'دقيقتين', 'دقائق', 'دقيقة');
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const hours = arCount(h, 'ساعة', 'ساعتين', 'ساعات', 'ساعة');
  if (!m) return hours;
  return `${hours} و${arCount(m, 'دقيقة واحدة', 'دقيقتين', 'دقائق', 'دقيقة')}`;
}

/* آخر أذان فات، والوقت اللي عدّى عليه. قبل الفجر آخر أذان هو عشاء إمبارح،
   وبعد العشاء آخر أذان هو عشاء النهارده — الحالتين ليهم نفس الجواب. */
function lastAdhan(nowMs) {
  const now = new Date(nowMs);
  const midday = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12);
  const today = prayerInstants({ ...spec(), date: midday(now) });
  let last = null;
  for (const p of today) if (p.at <= nowMs) last = p;
  if (last) return last;
  const y = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
  const yday = prayerInstants({ ...spec(), date: y });
  return yday.length ? yday[yday.length - 1] : null;
}

function renderSince() {
  if (!el.since) return;
  if (!place) { el.since.hidden = true; return; }
  const last = lastAdhan(Date.now());
  if (!last) { el.since.hidden = true; return; }
  const passed = elapsedText(Date.now() - last.at);
  el.sinceText.textContent = '';
  const b = document.createElement('b');
  b.textContent = `أذان ${last.ar}`;
  el.sinceText.appendChild(document.createTextNode(passed ? 'مضى على ' : 'دلوقتي: '));
  el.sinceText.appendChild(b);
  if (passed) el.sinceText.appendChild(document.createTextNode(' ' + passed));
  el.since.hidden = false;
}

/* ------------------------------------------------------------- رمضان */

/* أول يوم رمضان بيتحسب بنفس التقويم اللي التطبيق بيعرض بيه التاريخ الهجري
   (أم القرى)، مش من جدول مكتوب بالإيد، عشان الرقمين ما يختلفوش. */
function hijriParts(d) {
  if (!HIJRI) return null;
  try {
    const out = {};
    for (const p of HIJRI.formatToParts(d)) out[p.type] = p.value;
    return out;
  } catch (e) { return null; }
}

let ramadanCache = null;

function ramadanInfo() {
  if (ramadanCache && ramadanCache.dayKey === new Date().toDateString()) return ramadanCache.value;
  const now = new Date();
  const t = hijriParts(now);
  let value = null;
  if (t && t.month === 'رمضان') {
    value = { state: 'in', day: Number(t.day) };
  } else if (t) {
    for (let i = 1; i <= 400; i++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
      const p = hijriParts(d);
      if (p && p.month === 'رمضان' && Number(p.day) === 1) {
        value = { state: 'before', days: i, start: d, year: p.year };
        break;
      }
    }
  }
  ramadanCache = { dayKey: now.toDateString(), value };
  return value;
}

/* ------------------------------------------------- أوقات النهي عن النافلة */

/* الوقت بصيغة زي بقية الشاشة: ٦:٥٦ ص */
function hm(ms) {
  const d = new Date(ms);
  const h = d.getHours() + d.getMinutes() / 60;
  return `${timeText(h)} ${meridiem(h)}`;
}

function renderNahy() {
  if (!el.nahyBtn || !place) return;
  const windows = nahyWindows({ ...spec(), date: new Date() });
  if (!windows.length) return;
  windows.forEach((w, i) => {
    if (el.nahyRows[i]) el.nahyRows[i].textContent = `من ${hm(w.from)} إلى ${hm(w.to)}`;
  });
  const now = Date.now();
  const inside = windows.some((w) => now >= w.from && now < w.to);
  el.nahyBtn.classList.toggle('on', inside);
  el.nahyCap.textContent = inside ? 'دلوقتي: نهي عن النافلة' : 'أوقات النهي عن النافلة';
}

let nahyOpen = false;
function toggleNahy() {
  nahyOpen = !nahyOpen;
  el.nahyBtn.setAttribute('aria-expanded', nahyOpen ? 'true' : 'false');
  el.nahyBody.hidden = !nahyOpen;
}

/* السنن الرواتب: سطر واحد مطوي، وبيتفتح بالطلب. مفيش عدّاد ومفيش وعد:
   هو بيعرفها، والسطر بس بيفكّره. */
/* يوم الجمعة مفيش رواتب للظهر، والكارت ده بيقول حكم الظهر. بيغيب اليوم
   كله بدل ما يقول حكم مش بتاع اليوم — الكلام الديني الغلط أسوأ من الغياب. */
function renderSunnah() {
  if (!el.sunnah) return;
  const friday = new Date().getDay() === 5;
  el.sunnah.hidden = friday;
  if (friday && sunnahOpen) { sunnahOpen = false; el.sunnahBody.hidden = true; }
}

let sunnahOpen = false;
function toggleSunnah() {
  sunnahOpen = !sunnahOpen;
  el.sunnahBtn.setAttribute('aria-expanded', sunnahOpen ? 'true' : 'false');
  el.sunnahBody.hidden = !sunnahOpen;
}

const RAMADAN_SHOW_DAYS = 90;

function renderRamadan() {
  if (!el.ramadan) return;
  const info = ramadanInfo();
  if (!info || (info.state === 'before' && info.days > RAMADAN_SHOW_DAYS)) {
    el.ramadan.hidden = true;
    return;
  }
  if (info.state === 'in') {
    el.ramadanMain.textContent = 'رمضان كريم';
    el.ramadanDate.textContent = `اليوم ${info.day} من رمضان`;
  } else {
    el.ramadanMain.textContent = info.days === 1
      ? 'رمضان يبدأ بكرة'
      : `فاضل ${arCount(info.days, 'يوم واحد', 'يومين', 'أيام', 'يوم')} على رمضان`;
    const d = info.start;
    el.ramadanDate.textContent =
      `1 رمضان ${info.year} · ${d.getDate()} ${MONTHS_AR[d.getMonth()]} ${d.getFullYear()}`;
  }
  el.ramadan.hidden = false;
}

/* سطر صغير تحت الجدول: على أي طريقة الحساب ومذهب العصر، عشان الرقم اللي على
   الشاشة يبقى معروف مصدره من غير ما حد يفتح الإعدادات. */
function renderCalcNote() {
  if (!el.calcNote) return;
  const m = METHODS[METHOD] || METHODS[DEFAULT_METHOD];
  const asr = ASR === 'hanafi' ? 'العصر على مذهب الحنفي' : 'العصر على مذهب الشافعي';
  el.calcNote.textContent = `المواقيت على طريقة ${m.ar} · ${asr}`;
}

function renderMonth(force) {
  if (!place) return;
  const now = new Date();
  const key = `${view.year}-${view.month}-${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`;
  if (!force && key === renderedKey) return;
  renderedKey = key;

  el.monthTitle.textContent = `${MONTHS_AR[view.month]} ${view.year}`;
  renderCalcNote();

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
      td.className = key === 'sunrise' ? 't sr' : 't';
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
  renderFresh();
  renderSince();
  renderRamadan();
  renderNahy();
  const now = new Date();
  if (now.getDate() !== Number(renderedKey.split('-')[2] || 0)) renderMonth(true);
  if (datesKey !== `${now.getFullYear()}-${now.getMonth()}-${now.getDate()}`) renderDates();

  if (place) {
    const due = reminder.check(Date.now(), upcoming());
    reminder.prune(Date.now());
    if (due) {
      const id = prayerId(due);
      if (!readReminded().has(id)) { rememberReminded(id); announce(due); }
    }
    checkAdhan();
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

/* A prayer is named by the prayer and the day, never by the millisecond it was
   computed at. A new fix moves the time by a second, and a reminder keyed to
   the exact instant then fires a second time for the same prayer. */
const REMINDED_KEY = 'salah.reminded.v1';

function dayKeyOf(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}
function prayerId(p) { return `${p.key}-${dayKeyOf(p.at)}`; }
function readReminded() {
  try {
    const raw = localStorage.getItem(REMINDED_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list : []);
  } catch (e) { return new Set(); }
}
function rememberReminded(id) {
  try {
    localStorage.setItem(REMINDED_KEY, JSON.stringify([...readReminded(), id].slice(-40)));
  } catch (e) { /* ignore */ }
}

function announce(prayer) {
  showNotice(`${prayer.ar} بعد ${remainingText(prayer.at - Date.now())}`);
  // The switch covers every sound, the reminder included. The line on the
  // screen is not a sound, so it stays.
  if (!soundOn) return;
  chime();
  if (navigator.vibrate) { try { navigator.vibrate([180, 120, 180]); } catch (e) { /* ignore */ } }
}

/* الرسالة العادية بتقعد ٤٥ ثانية عشان الأذان. الرسالة الصغيرة (soft) مش
   خبر حلو، فمش بتاخد لون النجاح ومش بتغطي حاجة: بتقعد تحت شوية ثواني وتمشي. */
function showNotice(text, soft) {
  el.notice.classList.remove('adhan');
  el.notice.classList.toggle('soft', !!soft);
  el.noticeText.textContent = text;
  el.notice.hidden = false;
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(() => { el.notice.hidden = true; }, soft ? 4000 : 45000);
}

/* ---------------------------------------------------------------- adhan */

/*
 * The adhan itself.
 *
 * A page can only start a sound in two ways, and both matter here:
 *
 *   1. after the user has touched it once. Chrome then allows unmuted playback
 *      for the rest of the page's life, so the first tap anywhere unlocks the
 *      recording and every prayer after it plays on its own;
 *   2. on an installed app. Chrome's autoplay rules exempt a site the user has
 *      added to the home screen, so the unlock is a fallback rather than the
 *      only way in.
 *
 * What it cannot do is sound while the app is closed. A closed page has no
 * timers, and a service worker cannot start one; the calendar file the app
 * already downloads is the answer for that case.
 *
 * It stops on any touch, on any key, on the media notification's pause or stop,
 * and when the recording ends.
 */

function readSound() {
  try { return localStorage.getItem(SOUND_KEY) !== '0'; } catch (e) { return true; }
}

function writeSound(on) {
  soundOn = on;
  try { localStorage.setItem(SOUND_KEY, on ? '1' : '0'); } catch (e) { /* ignore */ }
  paintSound();
  // The native side has to hear about the switch too, or it keeps the adhan armed.
  pushSchedule();
}

function paintSound() {
  document.body.classList.toggle('sound-off', !soundOn);
  el.soundBtn.setAttribute('aria-pressed', soundOn ? 'true' : 'false');
  el.soundBtn.setAttribute('aria-label', soundOn ? 'الأذان شغال. اضغط لتقفله' : 'الأذان مقفول. اضغط تشغله');
}

/* الفجر هو الصلاة الجاية؟ تسجيله بيتنزّل بدري في الحالة دي بس. */
function nextIsFajr() {
  if (!place) return false;
  const next = nextPrayer(spec(), Date.now());
  return !!next && next.key === 'fajr';
}

/* مين اللي هيضرب: الفجر له تسجيله، وباقي الصلوات ليها التسجيل القديم.
   مفيش اختيار ومفيش زرار: الفجر دايمًا بأذان الفجر. */
function adhanSrcFor(id) {
  return String(id || '').indexOf('fajr') === 0 ? ADHAN_FAJR_SRC : ADHAN_SRC;
}

function adhanEl(id) {
  const src = adhanSrcFor(id);
  if (adhan && adhan.dataset.src !== src) {
    try { adhan.pause(); } catch (e) { /* ignore */ }
    adhan = null;
  }
  if (adhan) return adhan;
  adhan = new Audio(src);
  adhan.dataset.src = src;
  adhan.preload = 'auto';
  adhan.addEventListener('ended', () => stopAdhan());
  return adhan;
}

/* Earn the right to sound later, without making a noise now: a moment of
   muted playback on the first touch is the whole trick. */
function unlockAdhan() {
  if (!soundOn) return;
  const a = adhanEl();
  a.muted = true;
  const settle = () => {
    // Undo the silent unlock, and nothing else. A real playback may have
    // started while this was in flight, and it must not be paused here.
    if (a.muted) {
      try { a.pause(); a.currentTime = 0; } catch (e) { /* ignore */ }
    }
    a.muted = false;
  };
  const p = a.play();
  if (p && p.then) p.then(settle).catch(() => { a.muted = false; });
  else settle();
}

function playAdhan(id, ar) {
  if (adhanDone.has(id)) return;
  adhanDone.add(id);
  clearTimeout(previewTimer);
  // The switch is the whole answer when it is off: the prayer still gets its
  // chime, and nothing else.
  if (!soundOn) { chime(); showNotice(`${ar}: الأذان مقفول`); return; }

  /*
   * جوه التطبيق الصوت من الخدمة بس. لو الصفحة شغّلت كمان، بيبقى فيه صوتين،
   * وإيقاف واحد بيوقف واحد بس — وده اللي بيخلي الزرار يبان مش شغال. الشريط
   * هنا بيعرض ويوقف، والسمع من الخدمة.
   */
  if (window.AndroidBridge) {
    adhanPlaying = true;
    el.noticeText.textContent = `أذان ${ar}. اضغط في أي مكان توقفه`;
    el.notice.classList.add('adhan');
    el.notice.hidden = false;
    clearTimeout(noticeTimer);
    setMediaSession(ar);
    return;
  }

  const a = adhanEl(id);
  try { a.currentTime = 0; } catch (e) { /* ignore */ }
  a.muted = false;
  a.volume = 1;
  const started = () => {
    adhanPlaying = true;
    el.noticeText.textContent = `أذان ${ar}. اضغط في أي مكان توقفه`;
    el.notice.classList.add('adhan');   // the bar sits at the bottom while it sounds
    el.notice.hidden = false;
    clearTimeout(noticeTimer);          // it stays until it is stopped
    setMediaSession(ar);
  };
  const p = a.play();
  if (p && p.then) {
    p.then(started).catch(() => {
      // Refused. Put the prayer back so the next check can try again: the
      // usual cause is a page that has not been touched yet, and the touch
      // that follows should not cost him the prayer. Three tries, then it is
      // spent, so a phone that will not play never nags.
      const tries = (adhanTries.get(id) || 0) + 1;
      adhanTries.set(id, tries);
      if (tries < 3) adhanDone.delete(id);
      chime();
      showNotice(`${ar}: المتصفح منع الصوت. اضغط على الشاشة مرة واحدة، وبعدها هيشتغل.`);
    });
  } else started();
}

function stopAdhan() {
  clearTimeout(previewTimer);
  if (window.AndroidBridge) { try { window.AndroidBridge.stopAdhan(); } catch (e) { /* ignore */ } }
  if (adhan && !adhan.paused) {
    try { adhan.pause(); adhan.currentTime = 0; } catch (e) { /* ignore */ }
  }
  if (!adhanPlaying) return;
  adhanPlaying = false;
  el.notice.classList.remove('adhan');
  el.notice.hidden = true;
  if ('mediaSession' in navigator) {
    try { navigator.mediaSession.playbackState = 'none'; } catch (e) { /* ignore */ }
  }
}

/* A few seconds of the recording when the switch is turned on, so he can hear
   that the phone will actually play it before the first prayer arrives. */
function previewAdhan() {
  // النغمة بس. تشغيل جزء من الأذان هنا بيخلّي «جرّب الصوت» يبان أذان، وده
  // اللي بيخلي الواحد يسمع صوتين ويحسب إن الزرار مش شغال.
  initAudio();
  chime();
  showNotice('الصوت شغال. دي نغمة التنبيه، والأذان نفسه بيجي في وقته', true);
}

function setMediaSession(ar) {
  if (!('mediaSession' in navigator)) return;
  try {
    if (typeof MediaMetadata === 'function') {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: `أذان ${ar}`,
        artist: 'طريق الجنة',
        album: 'طريق الجنة',
        artwork: [{ src: 'icons/sajjada-192.png', sizes: '192x192', type: 'image/png' }],
      });
    }
    navigator.mediaSession.playbackState = 'playing';
  } catch (e) { /* ignore */ }
}

/* Fire the adhan for a prayer whose time has just come. A prayer that came
   before this page opened is skipped: opening the app at three in the
   afternoon must not start the noon adhan. */
function checkAdhan() {
  if (place) {
    const now = Date.now();
    for (const p of upcoming()) {
      if (p.at <= bootMs) continue;
      const id = `${p.key}@${p.at}`;
      if (adhanDone.has(id)) continue;
      if (now >= p.at && now <= p.at + ADHAN_LATE_MS) { playAdhan(id, p.ar); break; }
    }
  }
  armAdhan();
}

/* A timer aimed at the second, so the adhan is not up to fifteen seconds late.
   A hidden page is allowed about one timer a minute, which is why checkAdhan
   also accepts a late fire. */
function armAdhan() {
  clearTimeout(adhanTimer);
  if (!place) return;
  const next = nextPrayer(spec(), Date.now());
  if (!next) return;
  const wait = Math.min(Math.max(0, next.at - Date.now()), 2147483647);
  adhanTimer = setTimeout(checkAdhan, wait + 200);
}

/* ---------------------------------------------------------------- qibla */

/*
 * The bearing to the Kaaba is arithmetic from the position, and it is right
 * whether or not the phone has a compass. The compass is the uncertain half:
 *
 *   - in a browser over https, Chrome on Android fires
 *     `deviceorientationabsolute`, and its alpha turns into a heading;
 *   - iOS Safari exposes `webkitCompassHeading` instead, behind a permission
 *     prompt that must come from a tap;
 *   - neither of those events is available to a page that is not a secure
 *     context, and the Android app loads its page from file://. So inside the
 *     app the heading comes from the native side, which reads the rotation
 *     sensor and pushes the degrees in. Without that bridge there is no
 *     compass in the app, only the bearing.
 *
 * When there is no heading the screen is still useful and says so: the dial
 * stays north-up, the green mark sits at the bearing, and the line under it
 * tells him to point the top of the phone north and turn that many degrees.
 * A dial that silently points wrong is worse than no dial.
 */

function bearing() {
  if (!place) return null;
  return qiblaBearing(place.lat, place.lng);
}

function paintQiblaRow() {
  const b = bearing();
  el.qiblaDeg.textContent = b === null ? '—' : `${latin(String(Math.round(b)))}°`;
}

/* البوصلة اللي وقفت أخطر من اللي مش موجودة: الإبرة بتفضل واقفة على اتجاه
   قديم والرقم بيقول 135 بثقة. لو مفيش قراية جديدة بقالها ٣ ثواني، الشاشة
   بتقول كده وبتطفّي الإبرة، بدل ما تكدب. */
const HEADING_STALE_MS = 3000;

function headingStale() {
  return heading !== null && headingAt > 0 && Date.now() - headingAt > HEADING_STALE_MS;
}

function paintQibla() {
  const b = bearing();
  if (b === null) {
    el.qiblaBig.textContent = 'مفيش موقع لسه';
    el.qiblaNote.textContent = 'اختار مدينتك من فوق، وبعدها القبلة تتحسب.';
    return;
  }

  const shown = Math.round(b);
  el.qiblaBig.textContent = `${latin(String(shown))}° من الشمال`;
  el.dialQibla.setAttribute('transform', `rotate(${b.toFixed(1)} 110 110)`);
  el.dialRose.setAttribute('transform', heading === null ? '' : `rotate(${(-heading).toFixed(1)} 110 110)`);

  const km = qiblaDistance(place.lat, place.lng);
  const far = km > 1000
    ? `${latin(String(Math.round(km / 100) * 100))} كم`
    : `${latin(String(Math.round(km)))} كم`;

  if (heading === null) {
    el.qiblaNote.textContent = `مفيش بوصلة في الجهاز ده. خلي أعلى الموبايل ناحية الشمال، وبعدين لف ${latin(String(shown))}° ناحية اليمين. المسافة للكعبة ${far}.`;
    return;
  }

  if (el.dial) el.dial.classList.toggle('stale', headingStale());

  if (headingStale()) {
    el.qiblaNote.textContent = `البوصلة واقفة مش بتقرا. العلامة الخضرا مش معناها اتجاه دلوقتي. حرّك الموبايل، ولو فضلت واقفة اقفل الشاشة وافتحها تاني. المسافة للكعبة ${far}.`;
    return;
  }

  if (headingAccuracy !== null && (headingAccuracy < 0 || headingAccuracy > 20)) {
    el.qiblaNote.textContent = `الإشارة ضعيفة (${latin(String(Math.round(headingAccuracy)))}°). ابعد عن الحديد والموبايل، وحرّك الجهاز على شكل 8، وبعدين جرّب تاني. المسافة للكعبة ${far}.`;
    return;
  }

  el.qiblaNote.textContent = `لف الموبايل لحد ما العلامة الخضرا تبقى تحت السهم اللي فوق. لو العلامة بتتحرك لوحدها، حرّك الموبايل على شكل 8. المسافة للكعبة ${far}.`;
}

/* The native app pushes the heading here; a browser never calls it. */
let headingAt = 0;                  // when the last reading arrived

/*
 * مصدرين للاتجاه في نفس الصفحة = إبرة بتتنطط. جوه التطبيق الاتجاه بييجي من
 * الأندرويد (عبر المستشعر)، فقراية المتصفح بتتطنّش خالص. وكمان أي قراية
 * بتنط أكتر من ١٢٠ درجة في أقل من ثلث ثانية بتترمي: إيد مش بتلف كده،
 * دي قراية غلط بتخلط الاتجاه.
 */
let lastHeadingMs = 0;

function acceptHeading(deg, accuracy) {
  if (typeof deg !== 'number' || !isFinite(deg)) return false;
  const next = ((deg % 360) + 360) % 360;
  const now = Date.now();
  if (heading !== null && now - lastHeadingMs < 300) {
    let diff = Math.abs(next - heading);
    if (diff > 180) diff = 360 - diff;
    if (diff > 120) return false;      // a jump no hand makes: ignore it
  }
  lastHeadingMs = now;
  headingAt = now;
  heading = next;
  headingAccuracy = typeof accuracy === 'number' ? accuracy : null;
  return true;
}

window.__heading = function (deg, accuracy) {
  if (acceptHeading(deg, accuracy)) paintQibla();
};

function onOrientation(e) {
  if (window.AndroidBridge) return;   // the app has a better sensor than this

  // iOS: an actual compass heading, sometimes with an accuracy in degrees.
  if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0) {
    if (acceptHeading(e.webkitCompassHeading, typeof e.webkitCompassAccuracy === 'number' ? e.webkitCompassAccuracy : null)) paintQibla();
    return;
  }
  // Android: alpha is only absolute when the event says so.
  if (e.absolute && typeof e.alpha === 'number') {
    if (!acceptHeading((360 - e.alpha + 360) % 360, null)) return;
    paintQibla();
  }
}

function startCompass() {
  if (window.AndroidBridge && typeof window.AndroidBridge.startCompass === 'function') {
    try { window.AndroidBridge.startCompass(); } catch (e) { /* ignore */ }
  }
  if (compassListening || typeof window.addEventListener !== 'function') return;
  compassListening = true;
  window.addEventListener('deviceorientationabsolute', onOrientation, true);
  window.addEventListener('deviceorientation', onOrientation, true);
}

function stopCompass() {
  if (window.AndroidBridge && typeof window.AndroidBridge.stopCompass === 'function') {
    try { window.AndroidBridge.stopCompass(); } catch (e) { /* ignore */ }
  }
}

/* iOS asks for sensor permission from a tap, and only from a tap. */
function askCompassPermission() {
  if (typeof DeviceOrientationEvent === 'undefined') return Promise.resolve('missing');
  if (typeof DeviceOrientationEvent.requestPermission !== 'function') return Promise.resolve('granted');
  return DeviceOrientationEvent.requestPermission().catch(() => 'denied');
}

let qiblaTimer = null;

function qiblaTick() {
  paintQibla();
}

function openQibla() {
  paintQibla();
  el.qibla.hidden = false;
  startCompass();
  clearInterval(qiblaTimer);
  qiblaTimer = setInterval(qiblaTick, 1000);
  askCompassPermission().then(() => paintQibla());
}

/* الرجوع من الخلفية بيوقف المستشعر (الأندرويد بيفصله)، فبنطلبه تاني كل مرة
   الشاشة ترجع، مش أول مرة بس. */
document.addEventListener('visibilitychange', () => {
  if (document.hidden) return;
  if (!el.qibla || el.qibla.hidden) return;
  startCompass();
  paintQibla();
});
window.addEventListener('pageshow', () => {
  if (!el.qibla || el.qibla.hidden) return;
  startCompass();
  paintQibla();
});

function closeQibla() {
  el.qibla.hidden = true;
  clearInterval(qiblaTimer);
  stopCompass();
}

/* ------------------------------------------------------------ the app */

/*
 * The Android build wraps this page in a WebView and gives it an object called
 * AndroidBridge. Handing over the next month of prayer times is the whole
 * contract: the native side sets an exact alarm for each one, and that is what
 * makes the adhan sound with the app closed. In a browser there is no bridge
 * and this does nothing at all.
 */
const TEST_ALARM_NAME = 'المنبه التجريبي';
let testAlarmAt = 0;

/* زرار واحد جوه التطبيق: منبه بعد دقيقة، ويقفل التطبيق ويستنى. لو رنّ يبقى
   المنبه حقيقي، ولو مرّ في سكوت يبقى فيه حاجة لازم تتصلح.

   الزرار مش بيسيب المستخدم يخمّن: بيقول الميعاد بالظبط، وبيفضل يعدّ لحد ما
   يجي، وبعدها بيقول إن ده ميعاد المنبه. التطبيق الجديد بيظبط المنبه بنفسه
   وبيرجّع ميعاده؛ والصفحة بتحطه في الجدول اللي بتبعته لو النسخة أقدم. */
let testAlarmTimer = 0;

function testClock(at) {
  const d = new Date(at);
  const h = d.getHours();
  const hh = h % 12 === 0 ? 12 : h % 12;
  return `${latin(String(hh))}:${latin(String(d.getMinutes()).padStart(2, '0'))}`;
}

function testLeft(n) {
  if (n <= 0) return '';
  if (n === 1) return 'فاضل ثانية واحدة';
  if (n === 2) return 'فاضل ثانيتين';
  return `فاضل ${latin(String(n))} ثانية`;
}

function testAlarm() {
  if (!window.AndroidBridge || typeof window.AndroidBridge.setSchedule !== 'function') return;

  let at = Date.now() + 60000;
  let native = false;
  if (typeof window.AndroidBridge.testAlarm === 'function') {
    try {
      const r = JSON.parse(window.AndroidBridge.testAlarm());
      if (r && r.at) { at = Number(r.at); native = true; }
    } catch (e) { /* نسخة أقدم: الصفحة بتحسب الميعاد بنفسها */ }
  }
  testAlarmAt = at;
  // الجدول بيتبعت بس لما نكون عارفين المدينة. لو مفيش، التطبيق الجديد لسه
  // قادر يظبط منبه لوحده؛ لو النسخة أقدم، بنقول للمستخدم بدل ما نوعد بوعد فاضي.
  if (place) pushSchedule();
  else if (!native) {
    showNotice('محتاج مدينة الأول عشان أظبط المنبه — اختار مدينتك من فوق.', false);
    return;
  }
  // التطبيق ممكن يكون طلب إذن الإشعارات دلوقتي، والسطر بيتحدّث على أساسه.
  paintNative();

  clearInterval(testAlarmTimer);
  const tick = () => {
    const left = Math.ceil((at - Date.now()) / 1000);
    if (left > 0) {
      showNotice(`المنبه اتظبط على ${testClock(at)} — هيرنّ حتى لو التطبيق مقفول. ${testLeft(left)}.`, false);
      return;
    }
    clearInterval(testAlarmTimer);
    testAlarmTimer = 0;
    showNotice('دلوقتي ميعاد المنبه — المفروض تسمع الأذان.', false);
    setTimeout(() => { el.notice.hidden = true; }, 8000);
  };
  tick();
  testAlarmTimer = setInterval(tick, 1000);
}

function pushSchedule() {
  if (!window.AndroidBridge || !place) return;
  try {
    const out = [];
    const now = Date.now();
    // Switched off means switched off: an empty list, and the app cancels what
    // it had armed. Otherwise the switch only silences the screen.
    if (soundOn) {
      for (let d = 0; d < 32; d++) {
        const day = new Date(now);
        day.setDate(day.getDate() + d);
        day.setHours(12, 0, 0, 0);
        for (const p of prayerInstants({ ...spec(), date: day })) {
          // The lead goes with each time so the app can put a quiet reminder
          // ahead of the prayer without knowing anything about how times are made.
          // The id names the prayer and the day, so a recomputed time is the
          // same prayer and not a second alarm.
          if (p.at > now) out.push({ at: Math.round(p.at), name: p.ar, lead: LEAD_MINUTES, id: prayerId(p) });
        }
      }
    }
    // منبه تجريبي بيقعد مع الجدول لحد ما يضرب، عشان يتأكد إن المنبه بيرن
    // والتطبيق مقفول. بعد ما يعدّي بيختفي لوحده من الجدول اللي بعده. بيفضل
    // في الجدول حتى لو الأذان مقفول: ده زرار بيطلبه هو بنفسه عشان يتأكد.
    if (testAlarmAt > Date.now()) {
      out.push({ at: Math.round(testAlarmAt), name: TEST_ALARM_NAME, lead: 0, id: `test-${Math.round(testAlarmAt)}` });
    }
    window.AndroidBridge.setSchedule(JSON.stringify(out));
  } catch (e) { /* a broken bridge must never break the screen */ }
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
    name: 'طريق الجنة',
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

if (el.nahyBtn) el.nahyBtn.addEventListener('click', toggleNahy);
if (el.sunnahBtn) el.sunnahBtn.addEventListener('click', toggleSunnah);

el.refreshBtn.addEventListener('click', () => askGeo({ manual: true }));
el.soundBtn.addEventListener('click', () => {
  // A tap that stopped a playing adhan has already done its work.
  if (swallowSoundClick) { swallowSoundClick = false; return; }
  writeSound(!soundOn);
  if (soundOn) previewAdhan();
  else { stopAdhan(); showNotice('الأذان مقفول. مش هيشتغل مع الصلوات.'); }
});
el.placeBtn.addEventListener('click', () => openSheet());
el.makeIcs.addEventListener('click', downloadCalendar);
el.qiblaBtn.addEventListener('click', openQibla);
el.qiblaClose.addEventListener('click', closeQibla);
el.qibla.addEventListener('click', (e) => { if (e.target === el.qibla) closeQibla(); });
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

// Browsers only allow sound that a touch unlocked. Any first touch will do,
// and from then on the adhan needs no tap of its own. Any touch after that
// stops a playing adhan, on the sound button or anywhere else.
document.addEventListener('pointerdown', (e) => {
  if (!unlocked) { unlocked = true; initAudio(); unlockAdhan(); }
  // Inside the Android app the recording may be playing from the native
  // service, where this page cannot see it, so every touch asks it to stop.
  if (window.AndroidBridge) { try { window.AndroidBridge.stopAdhan(); } catch (err) { /* ignore */ } }
  if (!adhanPlaying) return;
  const onSound = el.soundBtn.contains(e.target);
  stopAdhan();
  if (onSound) swallowSoundClick = true;
}, true);

// The same for a keyboard: space, enter or escape stops it.
document.addEventListener('keydown', (e) => {
  if (adhanPlaying && (e.key === ' ' || e.key === 'Enter' || e.key === 'Escape')) stopAdhan();
}, true);

// The phone's own controls, on the lock screen and in the shade.
if ('mediaSession' in navigator) {
  for (const action of ['pause', 'stop']) {
    try { navigator.mediaSession.setActionHandler(action, () => stopAdhan()); } catch (e) { /* ignore */ }
  }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearTimeout(tickTimer);
  } else {
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    pushSchedule();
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

  paintSound();
  armAdhan();
  pushSchedule();

  // Pull the recording down once, quietly, so the first adhan is not waiting
  // on the network. The worker keeps the copy, so it plays offline after this.
  if (soundOn) setTimeout(() => {
    fetch(ADHAN_SRC).catch(() => {});
    // تسجيل الفجر بيتنزّل بدري لو الفجر هو الصلاة الجاية، مش مع كل فتحة.
    if (nextIsFajr()) fetch(ADHAN_FAJR_SRC).catch(() => {});
  }, 2500);

  tick();
  if (placeIsStale()) askGeo({ silent: !!place });
  // A fix saved by an older version carries only the city name; ask again for the district.
  if (place && place.source === 'gps' && !knownArea(place.lat, place.lng)) refineArea(place.lat, place.lng);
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
  qibla: {
    get bearing() { return bearing(); },
    get heading() { return heading; },
    get open() { return !el.qibla.hidden; },
    open: openQibla,
    close: closeQibla,
    push: (deg, acc) => window.__heading(deg, acc),
    note: () => el.qiblaNote.textContent,
    big: () => el.qiblaBig.textContent,
    rose: () => el.dialRose.getAttribute('transform'),
  },
  adhan: {
    get on() { return soundOn; },
    get playing() { return adhanPlaying; },
    get src() { return adhan ? adhan.src : null; },
    get time() { return adhan ? adhan.currentTime : 0; },
    get muted() { return adhan ? adhan.muted : null; },
    get done() { return [...adhanDone]; },
    play: (ar = 'الظهر') => playAdhan(`test@${Date.now()}`, ar),
    stop: stopAdhan,
    set: (on) => writeSound(!!on),
    check: checkAdhan,
  },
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

/* ---------------------------------------------------------------- adhkar */

/*
 * One dhikr at a time. A tap counts it; when its count is reached the next one
 * comes up on its own. Where he stops is where he resumes, on the same day.
 * The text is copied word for word from Hisn al-Muslim (adhkar.js); nothing on
 * this screen is written by the app.
 */

const ADH_KEY = 'salah.adhkar.v1';

const adhEl = {
  btn: document.getElementById('adhkar-btn'),
  meta: document.getElementById('adhkar-meta'),
  sheet: document.getElementById('adhkar'),
  title: document.getElementById('adhkar-title'),
  close: document.getElementById('adhkar-close'),
  tabs: document.getElementById('adhkar-tabs'),
  stage: document.getElementById('adhkar-stage'),
  lead: document.getElementById('adhkar-lead'),
  text: document.getElementById('adhkar-text'),
  ref: document.getElementById('adhkar-ref'),
  fill: document.getElementById('adhkar-fill'),
  count: document.getElementById('adhkar-count'),
  progFill: document.getElementById('adhkar-prog-fill'),
  progN: document.getElementById('adhkar-prog-n'),
  prev: document.getElementById('adhkar-prev'),
  next: document.getElementById('adhkar-next'),
  done: document.getElementById('adhkar-done'),
  auto: document.getElementById('adhkar-auto'),
  autoBtn: document.getElementById('adhkar-auto-btn'),
  listen: document.getElementById('adhkar-listen'),
  listenIco: document.getElementById('adhkar-listen-ico'),
  autoCtl: document.getElementById('adhkar-auto-ctl'),
  ivMinus: document.getElementById('adhkar-iv-minus'),
  ivPlus: document.getElementById('adhkar-iv-plus'),
  ivV: document.getElementById('adhkar-iv-v'),
  autoGo: document.getElementById('adhkar-auto-go'),
  autoNote: document.getElementById('adhkar-auto-note'),
};

const adhData = (window.ADHKAR && Array.isArray(window.ADHKAR.sets)) ? window.ADHKAR : { sets: [] };
let adhStore = readAdhStore();
let adhHandover = 0;            // the beat between the last tap and the next dhikr

function adhToday() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function readAdhStore() {
  try {
    const raw = localStorage.getItem(ADH_KEY);
    const o = raw ? JSON.parse(raw) : null;
    if (o && typeof o === 'object') return o;
  } catch (e) { /* private mode, storage off */ }
  return {};
}

function saveAdhStore() {
  try { localStorage.setItem(ADH_KEY, JSON.stringify(adhStore)); } catch (e) { /* ignore */ }
}

function adhSet(id) {
  return adhData.sets.find((s) => s.id === id) || adhData.sets[0] || null;
}

function adhCurrent() {
  return adhSet(adhStore.last || 'morning');
}

/* A sequence starts over on a new day. Within the day it keeps its place. */
function adhPos(id) {
  const s = adhSet(id);
  if (!s) return { i: 0, c: 0, done: true, total: 0 };
  const st = adhStore[id];
  const fresh = !st || st.d !== adhToday();
  const i = fresh ? 0 : Math.max(0, Math.min(st.i || 0, s.items.length));
  const c = fresh ? 0 : Math.max(0, st.c || 0);
  return { i, c, done: i >= s.items.length, total: s.items.length };
}

function adhWrite(id, i, c) {
  adhStore[id] = { i, c, d: adhToday() };
  adhStore.last = id;
  saveAdhStore();
  paintAdhkarRow();
}

function paintAdhkarRow() {
  if (!adhEl.meta) return;
  const s = adhCurrent();
  if (!s) { adhEl.meta.textContent = '—'; return; }
  const p = adhPos(s.id);
  adhEl.meta.textContent = p.done
    ? 'تم'
    : `${latin(String(p.i))} / ${latin(String(p.total))}`;
}


/* شريط المجموعة: كم ذكر خلّص من كام، فوق عدّاد الذكر الحالي. */
function paintAdhkarProgress(s) {
  if (!adhEl.progFill || !adhEl.progN) return;
  const p = adhPos(s.id);
  const total = p.total || 0;
  const done = Math.min(p.i, total);
  adhEl.progFill.style.width = total ? `${(done / total) * 100}%` : '0%';
  adhEl.progN.textContent = total
    ? (p.done ? `خلصت الـ${latin(String(total))}` : `${latin(String(done))} من ${latin(String(total))}`)
    : '';
  adhEl.progN.classList.toggle('done', !!p.done && total > 0);
}

/* هزة صغيرة لما الذكر يخلص وينتقل للي بعده. بتشتغل على أندرويد والصفحة
   مفتوحة قدامه؛ لو الجهاز أو المتصفح ما بيدعمهاش، بتتخطى بهدوء. */
function adhBuzz(ms) {
  if (!navigator.vibrate) return;
  try { navigator.vibrate(ms); } catch (e) { /* ignore */ }
}

/* ------------------------------------------------------------------ auto --- */

/*
 * العدّ التلقائي: نفس فكرة التسبيح — مؤقّت بيزيد واحد كل فترة، هو اللي يشغّله
 * وهو اللي يوقفه. بيقف لوحده عند الهدف، ولو الشاشة قفلت أو خرج من الأذكار،
 * وبعدها بيقول له إنه وقف. الرقم بيتحفظ مع كل زيادة (adhWrite).
 */
const ADH_AUTO_KEY = 'salah.adhkar.auto.v1';

let adhAuto = readAdhAuto();
let adhAutoTimer = null;

function readAdhAuto() {
  try {
    const o = JSON.parse(localStorage.getItem(ADH_AUTO_KEY) || 'null');
    if (o && typeof o === 'object' && o.iv > 0) return { iv: o.iv };
  } catch (e) { /* ignore */ }
  return { iv: 5 };
}

function saveAdhAuto() {
  try { localStorage.setItem(ADH_AUTO_KEY, JSON.stringify(adhAuto)); } catch (e) { /* ignore */ }
}

/* «كل ثانية» / «كل ثانيتين» / «كل 5 ثواني» — نفس كلام شاشة التسبيح. */
function adhSecWord(v) {
  if (!Number.isInteger(v)) return 'ثانية';
  if (v === 1) return 'ثانية واحدة';
  if (v === 2) return 'ثانيتين';
  if (v >= 3 && v <= 10) return 'ثواني';
  return 'ثانية';
}

/* نص الفترة: نص ثانية تحت العشرة، والدرجة كلها فوق كده — زي التسبيح. */
function adhIvText(v) {
  return v < 10 ? `${latin(v.toFixed(1).replace('.0', ''))} ث` : `${latin(String(v))} ث`;
}

function paintAdhAuto(running) {
  if (!adhEl.autoBtn) return;
  const on = !!running;
  adhEl.autoBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
  adhEl.autoBtn.lastChild.textContent = on
    ? 'إيقاف التلقائي'
    : `تلقائي · كل ${latin(adhIvText(adhAuto.iv).replace(' ث', ''))} ${adhSecWord(adhAuto.iv)}`;
  adhEl.autoCtl.hidden = on ? true : adhEl.autoCtl.hidden;
  if (adhEl.ivV) adhEl.ivV.textContent = adhIvText(adhAuto.iv);
  if (adhEl.autoGo) {
    adhEl.autoGo.textContent = on ? 'إيقاف' : 'ابدأ';
    adhEl.autoGo.dataset.running = on ? '1' : '0';
  }
}

function adhAutoNote(text) {
  if (!adhEl.autoNote) return;
  adhEl.autoNote.textContent = text || '';
  adhEl.autoNote.hidden = !text;
}

function adhAutoStop(note) {
  if (adhAutoTimer) { clearInterval(adhAutoTimer); adhAutoTimer = null; }
  paintAdhAuto(false);
  if (note) adhAutoNote(note);
}

function adhAutoTick() {
  const s = adhCurrent();
  if (!s) { adhAutoStop(); return; }
  const p = adhPos(s.id);
  if (p.done) { adhAutoStop(); return; }
  // adhTap بيتعامل مع الهدف بنفسه: بيكمّل العدّاد، وبعد وقفة صغيرة بينقل
  // للذكر اللي بعده. فالعدّ التلقائي بيمشي في المجموعة كلها ويقف في آخرها.
  adhTap();
}

function adhAutoStart() {
  const s = adhCurrent();
  if (!s) return;
  const p = adhPos(s.id);
  if (p.done) return;
  adhAutoNote('');
  if (adhAutoTimer) { adhAutoStop(); return; }
  adhAutoTimer = setInterval(adhAutoTick, Math.round(adhAuto.iv * 1000));
  paintAdhAuto(true);
  paintAdhkar();
}

function adhAutoStep(d) {
  const v = adhAuto.iv;
  const step = v < 10 ? 0.5 : 5;
  adhAuto.iv = Math.max(1, Math.min(60, v < 10 ? Math.round((v + d * step) * 2) / 2 : Math.round(v + d * step)));
  saveAdhAuto();
  paintAdhAuto(!!adhAutoTimer);
  if (adhAutoTimer) {
    clearInterval(adhAutoTimer);
    adhAutoTimer = setInterval(adhAutoTick, Math.round(adhAuto.iv * 1000));
  }
}

function paintAdhkar() {
  const s = adhCurrent();
  if (!s || !adhEl.sheet) return;

  for (const tab of adhEl.tabs.querySelectorAll('.adhkar-tab')) {
    const on = tab.dataset.set === s.id;
    tab.classList.toggle('on', on);
    tab.setAttribute('aria-selected', on ? 'true' : 'false');
  }
  adhEl.title.textContent = s.title;
  paintAdhkarProgress(s);

  const p = adhPos(s.id);

  if (p.done) {
    adhEl.stage.classList.add('done');
    adhEl.lead.hidden = true;
    adhEl.text.textContent = 'خلصت.';
    adhEl.ref.textContent = '';
    // العدّاد بيسيب مكانه لزرار «تم» الحقيقي: كلمة في نص الشريط مكانها
    // مكنش زرار، والناس بتدوس عليه ومش بيحصل حاجة.
    adhEl.count.hidden = true;
    adhEl.count.textContent = '';
    if (adhEl.auto) { adhEl.auto.hidden = true; adhAutoStop(); }
    adhEl.fill.style.width = '100%';
    adhEl.prev.hidden = true;
    adhEl.done.hidden = false;
    adhEl.next.textContent = 'من الأول';
    adhEl.next.hidden = false;
    return;
  }

  const it = s.items[p.i];
  adhEl.stage.classList.remove('done');
  adhEl.lead.textContent = it.lead || '';
  adhEl.lead.hidden = !it.lead;
  adhEl.text.textContent = it.t;
  adhEl.ref.textContent = `حصن المسلم · ${latin(String(it.no))}`;
  adhEl.count.textContent = `${latin(String(p.c))} / ${latin(String(it.n))}`;
  adhEl.count.classList.toggle('hit', p.c >= it.n);
  // العدّ التلقائي بيبان على كل ذكر، وبيبدأ واقف دايمًا: هو اللي يدوس
  // «تلقائي» لما يحب — زي شاشة التسبيح بالظبط. مفيش اختيار محفوظ.
  if (adhEl.auto) {
    adhEl.auto.hidden = false;
    paintAdhAuto(!!adhAutoTimer);
  }
  // زرار الاستماع بيبان بس للذكر اللي له تسجيل نازل فعلاً.
  if (adhEl.listen) {
    const has = !!(it.a && ADH_AUDIO_READY.has(it.a));
    adhEl.listen.hidden = !has;
    if (!has && adhPlay.playing) adhAudioStop();
    else if (has) paintAdhListen(adhPlay.playing);
  }
  adhEl.fill.style.width = `${Math.min(100, (p.c / it.n) * 100)}%`;
  adhEl.count.hidden = false;
  adhEl.done.hidden = true;
  adhEl.prev.hidden = p.i === 0 && p.c === 0;
  adhEl.next.textContent = 'التالي';
  adhEl.next.hidden = false;
}

function adhTap() {
  const s = adhCurrent();
  if (!s || adhHandover) return;
  // وهو بيسمع، الدوس على النص بيوقّف الصوت — العداد بيمشي من الصوت مش من الدوس.
  if (adhPlay.playing) { adhAudioPause(); return; }
  const p = adhPos(s.id);
  if (p.done) return;
  const it = s.items[p.i];
  const c = Math.min(p.c + 1, it.n);
  adhWrite(s.id, p.i, c);
  paintAdhkar();

  if (c < it.n) return;

  // The count is reached. Let the last tap be seen, then hand over.
  adhAudioStop();
  adhHandover = setTimeout(() => {
    adhHandover = 0;
    const last = p.i + 1 >= s.items.length;
    adhWrite(s.id, p.i + 1, 0);
    paintAdhkar();
    adhEl.stage.scrollTop = 0;
    adhBuzz(last ? 60 : 30);
  }, 420);
}

function adhStep(delta) {
  adhAudioStop();
  const s = adhCurrent();
  if (!s) return;
  const p = adhPos(s.id);
  if (p.done) return;
  const i = Math.max(0, Math.min(p.i + delta, s.items.length - 1));
  adhWrite(s.id, i, 0);
  paintAdhkar();
  adhEl.stage.scrollTop = 0;
}

function adhRestart() {
  adhAudioStop();
  const s = adhCurrent();
  if (!s) return;
  adhWrite(s.id, 0, 0);
  paintAdhkar();
  adhEl.stage.scrollTop = 0;
}

/* ---------------------------------------------------------------- استماع --- */

/*
 * ملف واحد لكل ذكر، فيه الذكر مرة واحدة بس. التطبيق بيفكّه بـWeb Audio
 * (decodeAudioData) وبيلفّه بـAudioBufferSourceNode(loop) — لفة على العيّنة
 * نفسها، فمفيش فجوة مسموعة زي <audio loop>. الصمت اللي في أول الملف وآخره
 * بيتقص من نقطة اللف، فاللفة تبدأ وتخلص على الصوت بالظبط.
 * والعداد بيزيد واحد مع كل لفة، ويفضل يزيد لحد ما يقف — العدد المعروف مجرد
 * علامة بتتلوّن لما يوصلها.
 * الملف بيتخزن في كاش خاص بيه، فاللي سمّع مرة يشتغل عنده أوفلاين.
 */
const ADH_AUDIO_CACHE = 'adhkar-audio-v1';
const ADH_AUDIO_BASE = (location.protocol === 'file:')
  ? 'https://mohamedsherif97.github.io/salah-counter/' : '';
// التسجيلات اللي نزلت فعلاً. اللي مش هنا مبيظهرش له زرار، فمفيش 404.
const ADH_AUDIO_LIST = [
  // بعد الصلاة (١٢)
  'adhkar-prayer-01', 'adhkar-prayer-02', 'adhkar-prayer-03', 'adhkar-prayer-04',
  'adhkar-prayer-05', 'adhkar-prayer-06', 'adhkar-prayer-07', 'adhkar-prayer-08',
  'adhkar-prayer-09', 'adhkar-prayer-10', 'adhkar-prayer-11', 'adhkar-prayer-12',
];
const ADH_AUDIO_READY = new Set(ADH_AUDIO_LIST);

let adhCache = null;
let adhCtx = null;
const adhBufs = {};
let adhPlay = {
  src: null, rec: '', loopLen: 0, startAt: 0, base: 0, offset: 0,
  raf: 0, last: -1, playing: false
};

function adhAudioUrl(rec) { return ADH_AUDIO_BASE + 'audio/adhkar/' + rec + '.mp3'; }

function openAdhAudioCache() {
  if (!adhCache) {
    adhCache = (typeof caches !== 'undefined')
      ? caches.open(ADH_AUDIO_CACHE)
      : Promise.reject(new Error('no-cache'));
  }
  return adhCache;
}

/* البايتات: من الكاش، ولو مش موجودة بتتنزّل وتتحفظ. */
function adhAudioBytes(url) {
  return openAdhAudioCache()
    .then((c) => c.match(url).then((hit) => hit
      || fetch(url, { mode: 'cors' }).then((r) => {
        if (!r.ok) throw new Error('http ' + r.status);
        const copy = r.clone();
        openAdhAudioCache().then((cc) => cc.put(url, copy)).catch(() => {});
        return r;
      })))
    .then((r) => r.arrayBuffer());
}

function adhAudioCtx() {
  if (!adhCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    try { adhCtx = new AC(); } catch (e) { adhCtx = null; }
  }
  if (adhCtx && adhCtx.state === 'suspended') adhCtx.resume().catch(() => {});
  return adhCtx;
}

/* أول وآخر عيّنة فيها صوت — الباقي صمت مش داخل اللفة. */
function adhTrim(buf) {
  const TH = 0.006;
  let first = 0, last = buf.length - 1;
  outer:
  for (let i = 0; i < buf.length; i += 1) {
    for (let c = 0; c < buf.numberOfChannels; c += 1) {
      if (Math.abs(buf.getChannelData(c)[i]) > TH) { first = i; break outer; }
    }
  }
  outer2:
  for (let i = buf.length - 1; i >= first; i -= 1) {
    for (let c = 0; c < buf.numberOfChannels; c += 1) {
      if (Math.abs(buf.getChannelData(c)[i]) > TH) { last = i; break outer2; }
    }
  }
  // هامش صغير جدًا عشان الحرف الأول والأخير ما يتقصّوش
  const pad = Math.round(buf.sampleRate * 0.01);
  const a = Math.max(0, first - pad);
  const b = Math.min(buf.length, last + pad);
  return { start: a / buf.sampleRate, end: b / buf.sampleRate };
}

function paintAdhListen(on) {
  if (!adhEl.listen) return;
  adhEl.listen.classList.toggle('on', !!on);
  if (adhEl.listenIco) adhEl.listenIco.textContent = on ? '⏸' : '▶';
  if (adhEl.autoBtn) adhEl.autoBtn.hidden = !!on;
  if (on && adhEl.autoCtl) adhEl.autoCtl.hidden = true;
}

function adhAudioReset(keepOffset) {
  if (adhPlay.raf) { cancelAnimationFrame(adhPlay.raf); adhPlay.raf = 0; }
  if (adhPlay.src) {
    try { adhPlay.src.onended = null; adhPlay.src.stop(); } catch (e) { /* ignore */ }
    try { adhPlay.src.disconnect(); } catch (e) { /* ignore */ }
  }
  adhPlay.src = null;
  adhPlay.playing = false;
  adhPlay.last = -1;
  if (!keepOffset) { adhPlay.base = 0; adhPlay.offset = 0; adhPlay.rec = ''; }
  paintAdhListen(false);
}

function adhAudioStop() {
  adhAudioReset(false);
}

/* العداد بيمشي مع اللفات: كل ما تعدّي لفة، الرقم يزيد واحد. */
function adhAudioTick() {
  const s = adhCurrent();
  if (!s || !adhPlay.playing || !adhPlay.loopLen) return;
  const p = adhPos(s.id);
  if (p.done) { adhAudioReset(false); return; }
  const it = s.items[p.i];
  const elapsed = adhCtx.currentTime - adhPlay.startAt;
  const loops = Math.floor(elapsed / adhPlay.loopLen);
  const c = adhPlay.base + Math.max(0, loops);
  if (c !== adhPlay.last) {
    adhPlay.last = c;
    adhWrite(s.id, p.i, c);
    adhEl.count.textContent = `${latin(String(c))} / ${latin(String(it.n))}`;
    adhEl.count.classList.toggle('hit', c >= it.n);
    adhEl.fill.style.width = `${Math.min(100, (c / it.n) * 100)}%`;
    paintAdhkarProgress(s);
  }
  adhPlay.raf = requestAnimationFrame(adhAudioTick);
}

function adhAudioStart(rec, offset) {
  const ctx = adhAudioCtx();
  if (!ctx) return;
  const buf = adhBufs[rec];
  if (!buf) return;
  const tr = adhTrim(buf);
  const len = Math.max(0.3, tr.end - tr.start);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  src.loopStart = tr.start;
  src.loopEnd = tr.end;
  src.connect(ctx.destination);
  adhPlay.src = src;
  adhPlay.rec = rec;
  adhPlay.loopLen = len;
  adhPlay.offset = offset || 0;
  adhPlay.startAt = ctx.currentTime - adhPlay.offset;
  adhPlay.playing = true;
  adhPlay.last = -1;
  src.start(0, tr.start + (adhPlay.offset % len));
  paintAdhListen(true);
  if (adhPlay.raf) cancelAnimationFrame(adhPlay.raf);
  adhPlay.raf = requestAnimationFrame(adhAudioTick);
}

function adhAudioPause() {
  if (!adhPlay.playing || !adhCtx) return;
  const elapsed = adhCtx.currentTime - adhPlay.startAt;
  adhPlay.base += Math.floor(elapsed / adhPlay.loopLen);
  adhPlay.offset = elapsed % adhPlay.loopLen;
  adhAudioReset(true);
}

function adhAudioToggle() {
  const s = adhCurrent();
  if (!s) return;
  const p = adhPos(s.id);
  if (p.done) return;
  const it = s.items[p.i];
  if (!it || !it.a) return;

  if (adhPlay.playing) { adhAudioPause(); return; }
  if (adhPlay.rec === it.a && adhPlay.src === null && adhPlay.offset > 0) {
    adhAudioStart(it.a, adhPlay.offset);
    return;
  }

  adhAutoStop();
  const rec = it.a;
  adhPlay.rec = rec;
  adhPlay.base = 0;
  adhPlay.offset = 0;
  const go = () => {
    const cur = adhPos(s.id);
    if (cur.i !== p.i) return;
    adhAudioStart(rec, 0);
  };
  if (adhBufs[rec]) { go(); return; }
  adhAudioBytes(adhAudioUrl(rec)).then((bytes) => {
    const ctx = adhAudioCtx();
    if (!ctx) return;
    return new Promise((res, rej) => {
      // decodeAudioData بكولباك في المتصفحات القديمة
      const pr = ctx.decodeAudioData(bytes, res, rej);
      if (pr && pr.then) pr.then(res).catch(rej);
    });
  }).then((buf) => {
    adhBufs[rec] = buf;
    go();
  }).catch(() => { if (adhEl.listenIco) adhEl.listenIco.textContent = '▶'; });
}

function openAdhkar() {
  if (!adhEl.sheet) return;
  adhEl.sheet.hidden = false;
  adhAutoNote('');
  paintAdhkar();
  adhEl.stage.scrollTop = 0;
}

function closeAdhkar() {
  if (!adhEl.sheet) return;
  adhAudioStop();
  adhAutoStop();
  adhEl.sheet.hidden = true;
}

function initAdhkar() {
  if (!adhEl.btn || !adhEl.sheet || !adhData.sets.length) return;
  adhEl.btn.addEventListener('click', openAdhkar);
  adhEl.close.addEventListener('click', closeAdhkar);
  adhEl.stage.addEventListener('click', adhTap);
  if (adhEl.listen) {
    adhEl.listen.addEventListener('click', (e) => {
      e.stopPropagation();
      adhAudioToggle();
    });
  }
  if (adhEl.autoBtn) {
    adhEl.autoBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (adhAutoTimer) { adhAutoStop('وقفت العدّ.'); return; }
      adhEl.autoCtl.hidden = !adhEl.autoCtl.hidden;
      paintAdhAuto(false);
      if (!adhEl.autoCtl.hidden) adhAutoNote('اختار الفترة، وبعدها «ابدأ».');
    });
    adhEl.autoCtl.addEventListener('click', (e) => e.stopPropagation());
    adhEl.ivMinus.addEventListener('click', (e) => { e.stopPropagation(); adhAutoStep(-0.5); });
    adhEl.ivPlus.addEventListener('click', (e) => { e.stopPropagation(); adhAutoStep(0.5); });
    adhEl.autoGo.addEventListener('click', (e) => {
      e.stopPropagation();
      if (adhAutoTimer) { adhAutoStop('وقفت العدّ.'); return; }
      adhAutoStart();
    });
  }
  adhEl.prev.addEventListener('click', (e) => { e.stopPropagation(); adhStep(-1); });
  if (adhEl.done) adhEl.done.addEventListener('click', (e) => { e.stopPropagation(); closeAdhkar(); });
  adhEl.next.addEventListener('click', (e) => {
    e.stopPropagation();
    const s = adhCurrent();
    if (s && adhPos(s.id).done) adhRestart(); else adhStep(1);
  });
  adhEl.tabs.addEventListener('click', (e) => {
    const tab = e.target.closest('.adhkar-tab');
    if (!tab) return;
    adhStore.last = tab.dataset.set;
    saveAdhStore();
    paintAdhkar();
    paintAdhkarRow();
    adhEl.stage.scrollTop = 0;
  });
  paintAdhkarRow();

  // الشاشة قفلت أو التطبيق راح للخلفية: العدّ بيقف، ومابيكمّلش وهو مش قدامه.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && adhAutoTimer) adhAutoStop('العدّ التلقائي وقف لما الشاشة قفلت. اضغط «ابدأ» تاني لما ترجع.');
  });
}

initAdhkar();

/* ------------------------------------------------------------- prayer log */

/*
 * Five marks a day. It records; it does not judge. No streak to break, no
 * number to raise, no red for a missed prayer, nothing to catch up on. A tap
 * fills the mark, another tap empties it, and a new day starts blank.
 *
 * Every day is kept now, not only today: a month of numbers needs a month of
 * days. The older shape stored today alone, so the one day it holds is carried
 * over the first time this runs.
 */

const LOG_KEY = 'salah.log.v1';    // today only, up to 1.11
const LOG_KEY2 = 'salah.log.v2';   // every day
/* أسماء الصلوات في سجل النهارده. يوم الجمعة الظهر اسمه «الجمعة». */
const LOG_KEYS = ['fajr', 'dhuhr', 'asr', 'maghrib', 'isha'];
function logNames(date) {
  const d = date || new Date();
  return LOG_KEYS.map((k) => prayerName(k, d));
}

let logMarks = null;      // [0|1] x5 for today, or null before it is read
let logDays = {};         // 'y-m-d' -> [0|1] x5
let logEls = null;

function logToday() {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function dayKey(d) {
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

function keyDate(k) {
  const p = String(k).split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2]);
}

function countMarks(m) {
  let n = 0;
  for (let i = 0; i < m.length; i++) if (m[i]) n++;
  return n;
}

function readLogDays() {
  try {
    const raw = localStorage.getItem(LOG_KEY2);
    const o = raw ? JSON.parse(raw) : null;
    if (o && o.days && typeof o.days === 'object') return o.days;
  } catch (e) { /* private mode, storage off */ }
  try {
    const raw = localStorage.getItem(LOG_KEY);
    const o = raw ? JSON.parse(raw) : null;
    if (o && o.d === logToday() && Array.isArray(o.m) && o.m.length === 5) {
      const one = {};
      one[o.d] = o.m.map((v) => (v ? 1 : 0));
      return one;
    }
  } catch (e) { /* ignore */ }
  return {};
}

function readLog() {
  const m = logDays[logToday()];
  return Array.isArray(m) && m.length === 5 ? m.map((v) => (v ? 1 : 0)) : [0, 0, 0, 0, 0];
}

function saveLog() {
  logDays[logToday()] = logMarks;
  try { localStorage.setItem(LOG_KEY2, JSON.stringify({ days: logDays })); } catch (e) { /* ignore */ }
}

/*
 * مواقيت النهارده زي ما الشاشة بتعرضها بالحرف: نفس الدالة اللي بتحسب الجدول،
 * ونفس النص اللي بيتكتب في الخانة. الفجر ما بيتفتحش قبل أذان الفجر اللي هو
 * شايفه، مش قبل رقم محسوب بطريقة تانية.
 */
function todayPrayers() {
  if (!place) return null;
  try {
    const now = new Date();
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
    const o = { ...spec(), date };
    const hours = prayerHours(o);
    return prayerInstants(o).map((p) => ({
      key: p.key, ar: p.ar, at: p.at, text: clockText(hours[p.key]),
    }));
  } catch (e) {
    return null;
  }
}

/* الصلاة اللي لسه مجاتش مقفولة، واللي جات فاضلة مفتوحة لآخر اليوم — اللي
   يصلي الفجر وينزّل يعلّمه بعد الظهر لازم يقدر. */
function closedNow(i) {
  if (logMarks && logMarks[i]) return false;      // متعلّمة خلاص، تتشال في أي وقت
  const list = todayPrayers();
  if (!list || !list[i]) return false;            // مفيش مواقيت، مفيش قفل
  return Date.now() < list[i].at;
}

function closedReason(i) {
  const list = todayPrayers();
  const p = list && list[i];
  return p ? `${p.ar} لسه مجاش. هيفتح ${p.text}` : 'لسه مجاش.';
}

function buildLog() {
  const anchor = document.getElementById('qibla-btn');
  if (!anchor || !anchor.parentNode || document.getElementById('log')) return;

  const wrap = document.createElement('section');
  wrap.id = 'log';
  wrap.setAttribute('aria-label', 'سجل الصلاة');

  const head = document.createElement('div');
  head.id = 'log-head';
  /* الاسم نفسه بيفتح الإحصائيات: حاجة واحدة بتتضاف، ومفيش حاجة بتتشال. */
  const title = document.createElement('button');
  title.type = 'button';
  title.id = 'log-stats';
  title.setAttribute('aria-label', 'سجل اليوم — الإحصائيات');
  const t = document.createElement('span');
  t.textContent = 'سجل اليوم';
  const more = document.createElement('span');
  more.className = 'log-more';
  more.textContent = '›';
  title.appendChild(t);
  title.appendChild(more);
  title.addEventListener('click', openStats);
  head.appendChild(title);
  wrap.appendChild(head);

  const marks = document.createElement('div');
  marks.id = 'log-marks';
  logEls = [];

  logNames().forEach((name, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'log-mark';
    b.setAttribute('aria-pressed', 'false');
    b.setAttribute('aria-label', name);
    const dot = document.createElement('span');
    dot.className = 'log-dot';
    const label = document.createElement('span');
    label.className = 'log-name';
    label.textContent = name;
    b.appendChild(dot);
    b.appendChild(label);
    b.addEventListener('click', () => {
      if (closedNow(i)) { showNotice(closedReason(i), true); return; }
      logMarks[i] = logMarks[i] ? 0 : 1;
      saveLog();
      paintLog();
    });
    marks.appendChild(b);
    logEls.push(b);
  });

  wrap.appendChild(marks);
  anchor.parentNode.insertBefore(wrap, anchor.nextSibling);
}

function paintLog() {
  if (!logEls) return;
  // الاسم بيتحدّث مع كل رسم: لو التطبيق فاضل مفتوح من الخميس للجمعة،
  // «الظهر» بتبقى «الجمعة» من غير ما يقفله ويفتحه.
  const names = logNames();
  for (let i = 0; i < logEls.length; i++) {
    const label = logEls[i].querySelector('.log-name');
    if (label && names[i] && label.textContent !== names[i]) {
      label.textContent = names[i];
      logEls[i].setAttribute('aria-label', names[i]);
    }
    const on = !!logMarks[i];
    const closed = closedNow(i);
    logEls[i].classList.toggle('on', on);
    logEls[i].classList.toggle('closed', closed);
    logEls[i].setAttribute('aria-pressed', on ? 'true' : 'false');
    logEls[i].setAttribute('aria-disabled', closed ? 'true' : 'false');
  }
}

/* ------------------------------------------------------------ statistics */

/* الأرقام اللي هو بيسألها: صليت قد إيه الشهر ده، وأطول تتابع، وأحسن يوم.
   كلها من السجل اللي هو بيملاه بإيده، ومفيش حاجة بتتسجّل لوحدها. */

/* الأرقام في التطبيق لاتينية زي المواقيت والجدول: 5:23 و53 من 60. */
function numText(n) {
  return String(n);
}

/* العدد في العربي بيتغيّر معاه اسمه: واحد، اتنين، من ٣ لـ١٠ جمع، ومن ١١
   لفوق مفرد. «٢ أيام» و«١٢ أيام» غلط، الصح «يومين» و«١٢ يوم». */
function arCountAr(n, one, two, few, many) {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${numText(n)} ${few}`;
  return `${numText(n)} ${many}`;
}

function loggedDays() {
  const out = [];
  for (const k in logDays) {
    const m = logDays[k];
    if (!Array.isArray(m) || m.length !== 5) continue;
    out.push({ d: keyDate(k), n: countMarks(m) });
  }
  out.sort((a, b) => a.d - b.d);
  return out;
}

function stats() {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const list = loggedDays();

  // الشهر: من أول الشهر أو من أول يوم سجّل فيه، أيهم متأخر.
  let start = new Date(now.getFullYear(), now.getMonth(), 1);
  const first = list.length ? list[0].d : null;
  if (first && first > start) start = first;

  let possible = 0, prayed = 0;
  if (!first || first <= now) {
    const days = Math.round((now - start) / 86400000) + 1;
    possible = days > 0 ? days * 5 : 0;
    for (const it of list) {
      if (it.d >= start && it.d <= now) prayed += it.n;
    }
  }

  // أطول تتابع: أيام متتابعة كاملة الخمسة.
  let streak = 0, run = 0, prev = null;
  for (const it of list) {
    if (it.n < 5) { run = 0; prev = null; continue; }
    run = (prev && Math.round((it.d - prev) / 86400000) === 1) ? run + 1 : 1;
    if (run > streak) streak = run;
    prev = it.d;
  }

  // أحسن يوم: أعلى عدد، ولو فيه كذا يوم بنفس العدد ناخد الأحدث.
  let best = null;
  for (const it of list) {
    if (!best || it.n >= best.n) best = it;
  }

  return { list, first, possible, prayed, streak, best };
}

function buildStats() {
  if (document.getElementById('stats-sheet')) return;
  const wrap = document.createElement('div');
  wrap.id = 'stats-sheet';
  wrap.hidden = true;
  wrap.innerHTML =
    '<div class="tb-sheet-card">' +
      '<p class="sheet-title">إحصائياتك</p>' +
      '<div class="stats-big"><b id="st-month">—</b><span id="st-month-label">فريضة الشهر ده</span></div>' +
      '<div class="stats-bar"><i id="st-bar" style="width:0%"></i></div>' +
      '<div class="stats-rows">' +
        '<p class="nahy-row"><span>أطول تتابع</span><b id="st-streak">—</b></p>' +
        '<p class="nahy-row"><span>أحسن يوم</span><b id="st-best">—</b></p>' +
        '<p class="nahy-row"><span>أيام في السجل</span><b id="st-days">—</b></p>' +
      '</div>' +
      '<p class="stats-note" id="st-note">كل الأرقام دي من سجل اليوم اللي انت بتعلّمه بنفسك.</p>' +
      '<button type="button" class="sheet-close" id="st-close">تمام</button>' +
    '</div>';
  document.body.appendChild(wrap);
  wrap.addEventListener('click', (e) => { if (e.target === wrap) closeStats(); });
  document.getElementById('st-close').addEventListener('click', closeStats);
}

function openStats() {
  buildStats();
  const s = stats();
  const month = document.getElementById('st-month');
  const monthLabel = document.getElementById('st-month-label');
  const bar = document.getElementById('st-bar');
  const streak = document.getElementById('st-streak');
  const best = document.getElementById('st-best');
  const days = document.getElementById('st-days');
  const note = document.getElementById('st-note');

  if (!s.list.length) {
    month.textContent = '—';
    monthLabel.textContent = 'فريضة الشهر ده';
    bar.style.width = '0%';
    streak.textContent = 'لسه';
    best.textContent = '—';
    days.textContent = '0';
    note.textContent = 'لسه مفيش حاجة في السجل. علّم الصلوات تحت الشاشة، وأنا هحسبها هنا.';
  } else {
    month.textContent = `${numText(s.prayed)} من ${numText(s.possible)}`;
    monthLabel.textContent = (s.possible >= 3 && s.possible <= 10 ? 'فرائض' : 'فريضة') + ' الشهر ده';
    bar.style.width = (s.possible ? Math.round((s.prayed / s.possible) * 100) : 0) + '%';
    streak.textContent = s.streak === 0 ? 'لسه' : arCountAr(s.streak, 'يوم واحد', 'يومين', 'أيام', 'يوم');
    if (s.best) {
      const d = s.best.d;
      best.textContent = `${WEEKDAYS_AR[d.getDay()]} ${numText(d.getDate())} ${MONTHS_AR[d.getMonth()]} · ${numText(s.best.n)} من 5`;
    } else {
      best.textContent = '—';
    }
    days.textContent = arCountAr(s.list.length, 'يوم واحد', 'يومين', 'أيام', 'يوم');
    const f = s.first;
    note.textContent = `العدد من السجل اللي انت بتعلّمه، من ${numText(f.getDate())} ${MONTHS_AR[f.getMonth()]} ${numText(f.getFullYear())}.`;
  }

  document.getElementById('stats-sheet').hidden = false;
}

function closeStats() {
  const s = document.getElementById('stats-sheet');
  if (s) s.hidden = true;
}

function initLog() {
  logDays = readLogDays();
  logMarks = readLog();
  buildLog();
  paintLog();
  buildStats();
  // الصلاة بتفتح في دقيقتها من غير ما يقفل التطبيق ويفتحه.
  setInterval(() => { paintLog(); renderSunnah(); }, 15000);
  renderSunnah();
}

initLog();


/* ------------------------------------------------------------ مسجد قريب */

/*
 * قايمة، مش خريطة: الخريطة بتقول فيه مسجد هنا، مش إحنا. الاسم والمسافة،
 * والضغط بيفتح خرايط الموبايل عشان يشوفه بعينه قبل ما يمشي.
 * المصدر OpenStreetMap (متطوعين)، والرخصة بتطلب كتابة المصدر جنب القايمة.
 */

const MOSQUE_KEY = 'salah.mosques.v1';
const MOSQUE_RADIUS = 3000;
const MOSQUE_MAX = 7;

function metres(lat1, lng1, lat2, lng2) {
  const R = 6371000;
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(a)));
}

function mosqueAreaKey() {
  const d = new Date();
  const lat = Math.round(place.lat * 100) / 100;
  const lng = Math.round(place.lng * 100) / 100;
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}|${lat}|${lng}`;
}

function readMosqueCache() {
  try {
    const o = JSON.parse(localStorage.getItem(MOSQUE_KEY) || 'null');
    if (o && o.key && Array.isArray(o.list)) return o;
  } catch (e) { /* ignore */ }
  return null;
}

function saveMosqueCache(list) {
  try {
    localStorage.setItem(MOSQUE_KEY, JSON.stringify({ key: mosqueAreaKey(), list, at: Date.now(), failAt: 0 }));
  } catch (e) { /* ignore */ }
}

function mosqueDistText(m) {
  if (m < 1000) return `${Math.round(m / 10) * 10} م`;
  return `${(m / 1000).toFixed(1)} كم`;
}

function mapsUrl(lat, lng) {
  return `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
}

function buildMosques() {
  if (document.getElementById('mosque-sheet')) return;
  const sheet = document.createElement('div');
  sheet.id = 'mosque-sheet';
  sheet.hidden = true;
  sheet.innerHTML =
    '<div class="tb-sheet-card">' +
      '<p class="sheet-title">مسجد قريب</p>' +
      '<p class="mq-note" id="mq-note">الأسماء من خريطة OpenStreetMap، افتحها على الخريطة قبل ما تمشي.</p>' +
      '<div class="mq-list" id="mq-list"></div>' +
      '<p class="mq-attr">© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a></p>' +
      '<button type="button" class="sheet-btn" id="mq-maps">افتح الخرايط</button>' +
      '<button type="button" class="sheet-close" id="mq-close">إغلاق</button>' +
    '</div>';
  document.body.appendChild(sheet);
  sheet.addEventListener('click', (e) => { if (e.target === sheet) closeMosques(); });
  document.getElementById('mq-close').addEventListener('click', closeMosques);
  document.getElementById('mq-maps').addEventListener('click', () => {
    if (!place) return;
    const url = mapsUrl(place.lat, place.lng);
    try { window.open(url, '_blank'); } catch (e) { location.href = url; }
  });
}

function closeMosques() {
  const s = document.getElementById('mosque-sheet');
  if (s) s.hidden = true;
}

function paintMosques(list, note) {
  const box = document.getElementById('mq-list');
  const noteEl = document.getElementById('mq-note');
  if (!box) return;
  box.replaceChildren();
  if (note) noteEl.textContent = note;
  for (const m of list) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'mq-row';
    const name = document.createElement('span');
    name.className = 'mq-name';
    name.textContent = m.name;
    const dist = document.createElement('span');
    dist.className = 'mq-dist';
    dist.textContent = mosqueDistText(m.m);
    b.append(name, dist);
    b.addEventListener('click', () => {
      const url = mapsUrl(m.lat, m.lng);
      try { window.open(url, '_blank'); } catch (e) { location.href = url; }
    });
    box.appendChild(b);
  }
}

/*
 * Overpass خدمة متطوعين: مش بنقرع عليها كل فتحة. الطلب بيروح لميرور واحد،
 * ولو رفض بيجرّب اللي بعده، والنتيجة بتقعد أسبوع لنفس المنطقة، ولو فشل كله
 * بنستنى نص ساعة قبل ما نحاول تاني.
 */
const MOSQUE_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
const MOSQUE_KEEP_MS = 7 * 24 * 3600000;
const MOSQUE_EMPTY_MS = 6 * 3600000;
const MOSQUE_BACKOFF_MS = 30 * 60000;

function mosqueCacheAge() {
  const c = readMosqueCache();
  if (!c || c.key !== mosqueAreaKey() || !c.at) return Infinity;
  return Date.now() - c.at;
}

function mosqueCacheFresh() {
  const c = readMosqueCache();
  if (!c || c.key !== mosqueAreaKey() || !c.at) return false;
  const age = Date.now() - c.at;
  const keep = c.list && c.list.length ? MOSQUE_KEEP_MS : MOSQUE_EMPTY_MS;
  if (age >= keep) return false;
  if (c.failAt && Date.now() - c.failAt < MOSQUE_BACKOFF_MS) return false;
  return true;
}

async function fetchMosques() {
  if (!place) return;
  const c = readMosqueCache();
  if (c && c.failAt && Date.now() - c.failAt < MOSQUE_BACKOFF_MS) {
    paintMosques(c.list || [], c.list && c.list.length
      ? 'الأسماء من خريطة OpenStreetMap، افتحها على الخريطة قبل ما تمشي.'
      : 'الخريطة ماردتش آخر مرة. جرّب تاني بعد شوية، أو افتح الخرايط من الزرار تحت.');
    return;
  }
  const q = `[out:json][timeout:20];nwr["amenity"="place_of_worship"]["religion"="muslim"](around:${MOSQUE_RADIUS},${place.lat},${place.lng});out center tags;`;
  let data = null;
  for (const base of MOSQUE_MIRRORS) {
    try {
      const r = await fetch(base + '?data=' + encodeURIComponent(q), { cache: 'no-store' });
      if (r.ok) { data = await r.json(); if (data && Array.isArray(data.elements)) break; }
    } catch (e) { data = null; }
  }

  if (!data || !Array.isArray(data.elements)) {
    const old = readMosqueCache();
    const list = old && old.key === mosqueAreaKey() && old.list ? old.list : [];
    try {
      localStorage.setItem(MOSQUE_KEY, JSON.stringify({ key: mosqueAreaKey(), list, at: (old && old.at) || 0, failAt: Date.now() }));
    } catch (e) { /* ignore */ }
    paintMosques(list, list.length
      ? 'دي آخر قايمة محفوظة. الخريطة ماردتش دلوقتي، جرّب تاني بعد شوية.'
      : 'الخريطة ماردتش دلوقتي، ومفيش قايمة محفوظة. زرار الخرايط تحت بيوصلك لأقرب مسجد من غيرنا.');
    return;
  }

  const list = [];
  for (const el of data.elements) {
    const t = el.tags || {};
    const name = t['name:ar'] || t.name;
    if (!name) continue;
    const lat = el.lat != null ? el.lat : (el.center && el.center.lat);
    const lng = el.lon != null ? el.lon : (el.center && el.center.lon);
    if (typeof lat !== 'number' || typeof lng !== 'number') continue;
    list.push({ name, lat, lng, m: metres(place.lat, place.lng, lat, lng) });
  }
  list.sort((a, b) => a.m - b.m);
  const top = list.slice(0, MOSQUE_MAX);
  saveMosqueCache(top);
  paintMosques(top, top.length
    ? 'الأسماء من خريطة OpenStreetMap، افتحها على الخريطة قبل ما تمشي.'
    : 'الخريطة مفيهاش أسماء مساجد في 3 كم حوالينك.');
}

function openMosques() {
  buildMosques();
  if (!place) {
    paintMosques([], 'محتاج تحدد موقعك الأول عشان أدور حوالينك.');
    document.getElementById('mosque-sheet').hidden = false;
    return;
  }
  const cached = readMosqueCache();
  const fresh = mosqueCacheFresh();
  if (fresh) paintMosques(cached.list, cached.list.length
    ? 'الأسماء من خريطة OpenStreetMap، افتحها على الخريطة قبل ما تمشي.'
    : 'الخريطة مفيهاش أسماء مساجد في 3 كم حوالينك.');
  else paintMosques([], 'بدور على المساجد حوالينك…');
  document.getElementById('mosque-sheet').hidden = false;
  if (!fresh) fetchMosques();
}

const mosqueBtn = document.getElementById('mosque-btn');
if (mosqueBtn) mosqueBtn.addEventListener('click', openMosques);

/* في المتصفح مفيش أذان والصفحة مقفولة: مفيش مؤقت في صفحة مقفولة. اللي
   بيصحّي من النوم هو منبه الموبايل، والسطر ده بيقولها في وشه مرة واحدة. */
function paintWebNote() {
  if (window.AndroidBridge) return;
  if (document.getElementById('web-note')) return;
  const card = el.nextLeft && el.nextLeft.closest('section');
  if (!card || !card.parentNode) return;
  const p = document.createElement('p');
  p.id = 'web-note';
  p.textContent = 'الأذان بيرن والصفحة مفتوحة بس. اللي يصحّيك من النوم منبه الموبايل.';
  card.parentNode.insertBefore(p, card.nextSibling);
}

paintWebNote();


/* ------------------------------------------------------------- زر الرجوع */

/*
 * الأندرويد بيسأل الصفحة الأول: «فيه حاجة مفتوحة أقفلها؟» — لو ردّت بـtrue
 * بيرجع خطوة جوه التطبيق، ولو false بيسيب التطبيق. لازم كل طبقة فوق الشاشة
 * الرئيسية تتقفل هنا، وإلا الزرار بيطّلعه من التطبيق وهو لسه في نص شغله.
 */
window.__back = function () {
  // «اعرف نبيك» بتقفل نفسها: من القراية للقائمة، ومن القائمة للشاشة الرئيسية.
  if (window.__seerahBack && window.__seerahBack()) return true;
  if (window.__quranBack && window.__quranBack()) return true;
  const ids = ['qibla', 'adhkar', 'tasbih', 'tb-settings', 'stats-sheet', 'mosque-sheet',
               'tb-sheet', 'tb-add-sheet', 'place-sheet', 'city-sheet', 'sheet'];
  for (const id of ids) {
    const node = document.getElementById(id);
    if (!node || node.hidden) continue;
    const btn = node.querySelector('.sheet-close, #qibla-close, #adhkar-close, #tb-close, #st-close, #mq-close');
    if (btn) { btn.click(); return true; }
    node.hidden = true;
    return true;
  }
  // أي طبقة تانية مفتوحة (منتقي المدينة مثلاً) بتتقفل من زرار الإغلاق بتاعها.
  const dialogs = document.querySelectorAll('[role="dialog"], .qibla-card, .adhkar-card');
  for (const d of dialogs) {
    const host = d.closest('[id]') || d;
    if (host.hidden || d.hidden) continue;
    const close = d.querySelector('.sheet-close');
    if (close) { close.click(); return true; }
  }
  return false;
};

/* ---------------------------------------------------------- app health */

/*
 * Only inside the Android app: whether the phone is allowed to let the adhan
 * ring, which build is running, and whether a prayer went by in silence. In a
 * browser there is no bridge, so nothing here appears at all.
 */

function paintNative() {
  if (!window.AndroidBridge || typeof window.AndroidBridge.health !== 'function') return;
  let h = null;
  try { h = JSON.parse(window.AndroidBridge.health()); } catch (e) { return; }
  if (!h) return;

  const anchor = document.getElementById('fresh');
  if (!anchor || !anchor.parentNode) return;

  const old = document.getElementById('native');
  if (old) old.parentNode.removeChild(old);

  const wrap = document.createElement('div');
  wrap.id = 'native';

  function warn(text, label, action) {
    const box = document.createElement('div');
    box.className = 'native-warn';
    const p = document.createElement('p');
    p.textContent = text;
    box.appendChild(p);
    if (label && action) {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.addEventListener('click', () => { try { window.AndroidBridge[action](); } catch (e) { /* ignore */ } });
      box.appendChild(b);
    }
    wrap.appendChild(box);
  }

  if (h.battery === false) {
    warn('الموبايل بيقيّد التطبيق في البطارية، وساعتها الأذان ممكن ما يرنش. خليه «غير مقيّد» عشان يشتغل.',
      'افتح إعداد البطارية', 'openBatterySettings');
  }
  if (h.exact === false) {
    warn('إذن المنبهات الدقيقة مش متفعّل، والموبايل مش هيسمح للأذان يجي في وقته بالظبط.',
      'افتح إعداد المنبهات', 'openExactAlarmSettings');
  }
  if (h.notifications === false) {
    warn('إشعارات التطبيق مقفولة. المنبه بيرنّ بالصوت، بس من غير إشعار مش هتعرف مين اللي بيرن.',
      'افتح إعداد التطبيق', 'openAppSettings');
  }
  if (h.lastError) {
    warn(`آخر أذان ما رِنّش: ${h.lastError}`, null, null);
  }
  if (h.missed && h.missed.name) {
    const d = new Date(Number(h.missed.at));
    const hh = d.getHours() % 12 === 0 ? 12 : d.getHours() % 12;
    const mm = String(d.getMinutes()).padStart(2, '0');
    warn(`أذان ${h.missed.name} (${latin(String(hh))}:${latin(mm)}) عدّى من غير ما يرن.`, null, null);
  }

  const line = document.createElement('p');
  line.className = 'native-line';
  /* رقم نسخة الصفحات داخلي: التطبيق بيقارنه وبينزّل الجديد لوحده، ومش
     بيتعرض على الشاشة — الرقم ده مش بيفيد المستخدم وبيشوّشه. */
  const src = h.webSource === 'downloaded'
    ? 'الصفحات محدّثة'
    : 'الصفحات من النسخة المدمجة';
  line.textContent = `التطبيق ${h.versionName || ''} · ${src}`;
  wrap.appendChild(line);

  const test = document.createElement('button');
  test.type = 'button';
  test.id = 'test-alarm';
  test.textContent = 'جرّب المنبه';
  test.addEventListener('click', testAlarm);
  wrap.appendChild(test);

  anchor.parentNode.insertBefore(wrap, anchor.nextSibling);
}

paintNative();

/* يقول للتطبيق إن الصفحة فعلاً اشتغلت، مش إن الملف اتفتح وخلاص. التطبيق هو
   اللي بيقرر على الأساس ده: صفحة اتنزّلت وما قالتش إنها عايشة بتترمي،
   ويرجع للنسخة اللي جوه الحزمة. على المتصفح مفيش جسر، فالسطر ده بيعدّي. */
if (window.AndroidBridge && typeof window.AndroidBridge.pageReady === 'function') {
  try { window.AndroidBridge.pageReady(); } catch (e) { /* ignore */ }
}
