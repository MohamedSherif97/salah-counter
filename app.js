/*
 * app.js — camera, loop and screen.
 *
 * Nothing leaves the phone. The camera stream is drawn into a hidden 160px
 * canvas, turned into a grayscale buffer, and thrown away at the end of each
 * frame. No recording, no upload, no storage, no cookies, no analytics.
 */

import { Detector, rgbaToGray, meanLuma, deriveBands, median } from './detector.js';
import { PrayerCounter } from './machine.js';
import {
  METHODS, DEFAULT_METHOD, prayerInstants, nextPrayer, nextPrayerLine,
  remainingText, Reminder, buildCalendar, toArabic,
} from './prayer.js';

const video = document.getElementById('feed');
const canvas = document.getElementById('work');
const gate = document.getElementById('gate');
const banner = document.getElementById('banner');
const bannerText = document.getElementById('banner-text');
const readout = document.getElementById('readout');
const rakahEl = document.getElementById('rakah');
const sujudEl = document.getElementById('sujud');
const resetBtn = document.getElementById('reset');
const prayerLine = document.getElementById('prayer-line');
const notice = document.getElementById('notice');
const noticeText = document.getElementById('notice-text');
const sheet = document.getElementById('sheet');
const diag = document.getElementById('diag');
const diagPosture = document.getElementById('diag-posture');
const diagHead = document.getElementById('diag-head');
const diagCov = document.getElementById('diag-cov');
const sheetPlace = document.getElementById('sheet-place');
const cityBox = document.getElementById('cities');



// URL parameters are the only settings, by design. See the README.
//   ?sujud=0.36   the band that counts as a prostration
//   ?method=egas  calculation method (see METHODS in prayer.js)
//   ?lead=10      minutes before each prayer to remind
const params = new URLSearchParams(location.search);

function numParam(key, fallback, lo, hi) {
  const v = parseFloat(params.get(key));
  return Number.isFinite(v) && v >= lo && v <= hi ? v : fallback;
}

function tuning() {
  return {
    qiyamRatio: numParam('qiyam', 0.80, 0.05, 1.99),
    rukuRatio: numParam('ruku', 0.58, 0.05, 1.99),
    sujudRatio: numParam('sujud', 0.40, 0.05, 1.99),
    sujudHeadroom: numParam('head', 0.28, 0.05, 0.95),
    sujudRatioDown: numParam('down', 0.50, 0.05, 1.99),
  };
}

const FORCE_CALIB = params.get('calib') === '1';
const METHOD = METHODS[params.get('method')] ? params.get('method') : DEFAULT_METHOD;
const LEAD_MINUTES = numParam('lead', 10, 0, 120);

const FRAME_W = 160;
const TICK_MS = 66;          // ~15 fps is plenty and keeps the phone cool
const SILENCE_MS = 6500;     // how long a dead view may last before we say so

// Three short holds, once, so the thresholds come from this phone in this room
// rather than from a guessed geometry. Asked again only if he asks or if the
// readings stop matching what was learned.
const CALIB_KEY = 'salah.calib.v2';
const HOLDS = [
  { key: 'stand', ms: 4200, text: 'الضبط: قف مستقيمًا كما تقف في الصلاة' },
  { key: 'bow', ms: 2600, text: 'الضبط: اركع واحمل قليلًا' },
  { key: 'sujud', ms: 3000, text: 'الضبط: اسجد واحمل قليلًا' },
];

const AR_POSTURE = { qiyam: 'وقوف', ruku: 'ركوع', julus: 'جلوس', sujud: 'سجود' };

const counter = new PrayerCounter();

let detector = null;
let stream = null;
let ctx = null;
let gray = null;
let frameH = 120;
let running = false;
let timer = 0;
let lastGoodAt = 0;
let lastReason = 'warming';
let lastShown = '';
let wakeLock = null;
let noSleepVideo = null;
let cameraError = '';
let builtFor = 0;
let calib = null;            // running calibration, null when done
let needCalib = false;       // calibration asked for, waiting on the background
let calibrationFailed = false;
let calibNoteTimer = 0;
let savedBands = readBands();
let diagFrame = 0;

/* ----------------------------------------------------------- the calibration */

function readBands() {
  try {
    const raw = localStorage.getItem(CALIB_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (Number.isFinite(p.sujudHeadroom) && Number.isFinite(p.sujudRatioDown)) return p;
  } catch (e) { /* private mode, storage off */ }
  return null;
}

function writeBands(profile) {
  savedBands = profile;
  try { localStorage.setItem(CALIB_KEY, JSON.stringify(profile)); } catch (e) { /* ignore */ }
}

/** Start the three holds. Called on first run, or when the framing changed. */
function startCalibration(why) {
  calib = { step: 0, startedAt: performance.now(), samples: { stand: [], bow: [], sujud: [] } };
  if (why === 'shifted') showBanner('تغيّر وضع الهاتف. سنعيد الضبط', true);
}

function finishCalibration() {
  const holds = {};
  for (const h of HOLDS) {
    const s = calib.samples[h.key];
    holds[h.key] = {
      headroom: median(s.map((x) => x.headroom)),
      ratio: median(s.map((x) => x.ratio)),
      coverage: median(s.map((x) => x.coverage)),
      frames: s.length,
    };
  }
  const bands = deriveBands(holds);
  calib = null;
  if (!bands.ok) {
    // Do not pretend. A guessed threshold is how the counter went wrong before.
    detector.clearBands();
    const why = bands.note === 'coverage' || bands.note === 'no-reading'
      ? 'لم أرَك جيدًا أثناء الضبط. تأكد أنك داخل الصورة ثم أعد المحاولة'
      : 'لم أستطع التمييز بين الركوع والسجود من هذا الوضع. عدّل ميل الهاتف قليلًا';
    showBanner(why + ' (اضغط لإعادة الضبط)', true);
    calibrationFailed = true;
    return;
  }
  detector.setBands(bands);
  writeBands({ ...bands, holds, at: Date.now() });
  calibrationFailed = false;
  showBanner('تم الضبط', true);
  clearTimeout(calibNoteTimer);
  calibNoteTimer = setTimeout(() => {
    calibNoteTimer = 0;
    if (!calibrationFailed) hideBanner();
  }, 2200);
}

function stepCalibration(reading, now) {
  const h = HOLDS[calib.step];
  if (!h) { finishCalibration(); return; }
  const elapsed = now - calib.startedAt;
  // Keep the last two thirds of each hold; the first frames are him moving in.
  if (reading.ok && elapsed > h.ms * 0.45) {
    calib.samples[h.key].push({ headroom: reading.headroom, ratio: reading.ratio, coverage: reading.coverage });
  }
  if (elapsed >= h.ms) {
    calib.step += 1;
    calib.startedAt = now;
    if (calib.step >= HOLDS.length) finishCalibration();
    else showBanner(HOLDS[calib.step].text, true);
    return;
  }
  showBanner(h.text, true);
}

/* ---------------------------------------------------------------- the readout */

function renderDiag(reading) {
  if (!reading || reading.calibrating || calib) { if (!diag.hidden) diag.hidden = true; return; }
  if (diag.hidden) diag.hidden = false;
  const posture = reading.ok ? (AR_POSTURE[reading.posture] || '—') : '—';
  if (diagPosture.textContent !== posture) diagPosture.textContent = posture;
  const head = reading.ok && Number.isFinite(reading.headroom) ? reading.headroom.toFixed(2) : '—';
  if (diagHead.textContent !== head) diagHead.textContent = head;
  const cov = Math.round((reading.coverage || 0) * 100) + '%';
  if (diagCov.textContent !== cov) diagCov.textContent = cov;
}

/* ------------------------------------------------------------------ camera */

function cameraMessage(err) {
  const name = err && err.name ? err.name : '';
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    return 'المتصفح لا يسمح بالكاميرا. افتح الصفحة عبر HTTPS.';
  }
  switch (name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'لم يُسمح باستخدام الكاميرا. اسمح بالوصول من إعدادات المتصفح ثم أعد المحاولة.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'لا توجد كاميرا على هذا الجهاز.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'الكاميرا مستخدمة في تطبيق آخر. أغلق التطبيقات الأخرى ثم أعد المحاولة.';
    case 'OverconstrainedError':
      return 'تعذّر تشغيل الكاميرا بهذه الإعدادات.';
    default:
      return 'تعذّر تشغيل الكاميرا. اضغط لإعادة المحاولة.';
  }
}

async function openStream() {
  const base = {
    audio: false,
    video: {
      facingMode: { ideal: 'user' },
      width: { ideal: 480 },
      height: { ideal: 360 },
      frameRate: { ideal: 15, max: 24 },
    },
  };
  try {
    return await navigator.mediaDevices.getUserMedia(base);
  } catch (err) {
    if (err && err.name === 'OverconstrainedError') {
      return navigator.mediaDevices.getUserMedia({ audio: false, video: true });
    }
    throw err;
  }
}

/* ------------------------------------------------------------------- sleep */

async function acquireWakeLock() {
  if (!('wakeLock' in navigator)) {
    startNoSleepVideo();
    return;
  }
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => { wakeLock = null; });
  } catch (e) {
    startNoSleepVideo();
  }
}

// Old iOS has no Wake Lock API. A looping muted video keeps the screen on.
function startNoSleepVideo() {
  if (noSleepVideo) { noSleepVideo.play().catch(() => {}); return; }
  const v = document.createElement('video');
  v.src = 'nosleep.mp4';
  v.loop = true;
  v.muted = true;
  v.playsInline = true;
  v.setAttribute('playsinline', '');
  v.setAttribute('aria-hidden', 'true');
  v.style.cssText =
    'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:0.01;pointer-events:none';
  document.body.appendChild(v);
  v.play().catch(() => {});
  noSleepVideo = v;
}

/* ------------------------------------------------------------------ screen */

function setNumber(el, value) {
  const zero = value === 0;
  el.textContent = zero ? '' : toArabic(value);
  el.classList.toggle('zero', zero);
}

function render(force) {
  const key = counter.rakah + '/' + counter.sujud;
  if (!force && key === lastShown) return;
  lastShown = key;
  setNumber(rakahEl, counter.rakah);
  setNumber(sujudEl, counter.sujud);
}

function showBanner(text, dim) {
  if (bannerText.textContent !== text) bannerText.textContent = text;
  if (banner.hidden) banner.hidden = false;
  readout.classList.toggle('dimmed', dim !== false);
}

function hideBanner() {
  if (!banner.hidden) banner.hidden = true;
  readout.classList.remove('dimmed');
}

function reasonText(reason) {
  if (reason === 'blocked') return 'الكاميرا محجوبة أو قريبة جدًا. عدّل وضع الهاتف.';
  if (reason === 'dark') return 'الإضاءة ضعيفة جدًا. قرّب الهاتف أو أضئ المكان.';
  if (reason === 'shifted') return 'تغيّر وضع الهاتف عن الذي ضُبط عليه. اضغط لإعادة الضبط.';
  return 'لا أرى أحدًا أمام الكاميرا. تأكد أنك داخل مجالها.';
}

/* -------------------------------------------------------------------- loop */

function schedule() {
  timer = setTimeout(tick, TICK_MS);
}

function tick() {
  if (!running) return;
  const now = performance.now();

  if (video.readyState >= 2 && video.videoWidth) {
    if (!builtFor) {
      // The camera had no dimensions when we started; size the frame now,
      // before any calibration frame has been read.
      buildCanvas();
      detector = new Detector(FRAME_W, frameH, tuning());
      if (savedBands && !FORCE_CALIB) detector.setBands(savedBands);
      else needCalib = true;
    }
    ctx.drawImage(video, 0, 0, FRAME_W, frameH);
    const rgba = ctx.getImageData(0, 0, FRAME_W, frameH).data;
    rgbaToGray(rgba, gray);

    const brightness = meanLuma(gray);
    let reading;
    if (brightness < 12) {
      reading = { ok: false, reason: 'dark', calibrating: false };
    } else {
      reading = detector.push(gray, now);
    }

    if (reading.calibrating) {
      showBanner('جارٍ التهيئة… ابتعد خطوة عن الكاميرا', false);
      renderDiag(reading);
    } else if (needCalib) {
      needCalib = false;
      startCalibration();
      stepCalibration(reading, now);
      renderDiag(reading);
    } else if (calib) {
      lastGoodAt = now;
      stepCalibration(reading, now);
      renderDiag(reading);
    } else if (reading.ok) {
      lastGoodAt = now;
      lastReason = null;
      counter.step(reading.posture, now);
      if (!calibNoteTimer && !calibrationFailed) hideBanner();
      render(false);
      renderDiag(reading);
    } else {
      lastReason = reading.reason || 'empty';
      renderDiag(reading);
      if (lastReason === 'shifted' && savedBands) startCalibration('shifted');
    }

    if (!reading.calibrating && !calib && !calibNoteTimer && !calibrationFailed
        && now - lastGoodAt > SILENCE_MS) {
      showBanner(reasonText(lastReason));
    }
  }

  schedule();
}

/* ------------------------------------------------------------------- start */

function buildCanvas() {
  const vw = video.videoWidth || 4;
  const vh = video.videoHeight || 3;
  builtFor = video.videoWidth || 0;
  frameH = Math.max(48, Math.round((FRAME_W * vh) / vw));
  canvas.width = FRAME_W;
  canvas.height = frameH;
  ctx = canvas.getContext('2d', { willReadFrequently: true });
  gray = new Uint8Array(FRAME_W * frameH);
}

async function start() {
  if (running) return;
  // Both need the tap itself: the wake lock on iOS, the audio context on all
  // of them. Called before the first await so they still belong to the gesture.
  acquireWakeLock();
  initAudio();
  gate.classList.add('hidden');
  cameraError = '';
  hideBanner();

  if (document.documentElement.requestFullscreen) {
    document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  }

  try {
    stream = await openStream();
  } catch (err) {
    if (stream) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    cameraError = cameraMessage(err);
    gate.classList.remove('hidden');
    gate.querySelector('.gate-title').textContent = 'تعذّر تشغيل الكاميرا';
    gate.querySelector('.gate-hint').textContent = cameraError;
    return;
  }

  video.srcObject = stream;
  try { await video.play(); } catch (e) { /* autoplay guard; frames still arrive */ }
  buildCanvas();

  detector = new Detector(FRAME_W, frameH, tuning());
  calibrationFailed = false;
  calib = null;
  clearTimeout(calibNoteTimer);
  calibNoteTimer = 0;
  if (savedBands && !FORCE_CALIB) {
    detector.setBands(savedBands);
    needCalib = false;
  } else {
    detector.clearBands();
    needCalib = true;          // starts as soon as the room background is built
  }
  counter.reset();
  render(true);

  running = true;
  document.body.classList.add('running');
  lastGoodAt = performance.now();
  lastReason = 'warming';

  schedule();

  // Prayer times never hold up the counter: the camera and the numbers are
  // already live before any of this runs.
  place = readPlace();
  refreshPrayer();
  clearTimeout(prayerTimer);
  tickPrayer();
  if (!place) askGeo();
}

function reset() {
  counter.reset();
  lastShown = '';
  render(true);
  lastGoodAt = performance.now();
  hideBanner();
}


/* ------------------------------------------------------- prayer and place */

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

const PLACE_KEY = 'salah.place.v1';
let place = null;
let audioCtx = null;
let prayerTimer = 0;
let noticeTimer = 0;
const reminder = new Reminder(LEAD_MINUTES);

function readPlace() {
  try {
    const raw = localStorage.getItem(PLACE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (typeof p.lat === 'number' && typeof p.lng === 'number') return p;
  } catch (e) { /* private mode, storage off */ }
  return null;
}

function writePlace(p) {
  place = p;
  try { localStorage.setItem(PLACE_KEY, JSON.stringify(p)); } catch (e) { /* ignore */ }
  refreshPrayer();
}

function locationSpec() {
  return {
    lat: place.lat, lng: place.lng, method: METHOD,
    asr: params.get('asr') === 'hanafi' ? 'hanafi' : 'shafi',
    elevation: place.elevation || 0,
  };
}

function upcoming(nowMs) {
  const now = new Date(nowMs);
  const out = [];
  for (let i = 0; i < 2; i++) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i, 12);
    out.push(...prayerInstants({ ...locationSpec(), date: d }));
  }
  return out;
}

function refreshPrayer() {
  if (!place) {
    prayerLine.textContent = 'اختر مدينتك لمواقيت الصلاة';
    prayerLine.classList.add('unset');
    return;
  }
  prayerLine.classList.remove('unset');
  prayerLine.textContent = nextPrayerLine(locationSpec(), Date.now()) || '—';
}

function tickPrayer() {
  refreshPrayer();
  if (place) {
    const now = Date.now();
    const due = reminder.check(now, upcoming(now));
    reminder.prune(now);
    if (due) announce(due);
  }
  prayerTimer = setTimeout(tickPrayer, 15000);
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
  clearTimeout(noticeTimer);
  noticeTimer = setTimeout(hideNotice, 45000);
  if (navigator.vibrate) { try { navigator.vibrate([180, 120, 180]); } catch (e) { /* ignore */ } }
}

function showNotice(text) {
  noticeText.textContent = text;
  notice.hidden = false;
  document.body.classList.add('has-notice');
}

function hideNotice() {
  notice.hidden = true;
  document.body.classList.remove('has-notice');
}

/* --------------------------------------------------------------- the sheet */

function buildCities() {
  if (cityBox.childElementCount) return;
  for (const c of CITIES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = c.ar;
    b.addEventListener('click', () => {
      writePlace({ lat: c.lat, lng: c.lng, label: c.ar });
      sheetPlace.textContent = c.ar;
      closeSheet();
    });
    cityBox.appendChild(b);
  }
}

function openSheet() {
  buildCities();
  sheetPlace.textContent = place ? place.label || 'موقعك' : 'لم يُحدَّد بعد';
  sheet.hidden = false;
}

function closeSheet() {
  sheet.hidden = true;
}

function askGeo() {
  if (!navigator.geolocation) return;
  sheetPlace.textContent = 'جارٍ تحديد الموقع…';
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const label = place && place.source === 'gps' ? place.label : 'موقعك';
      writePlace({ lat: pos.coords.latitude, lng: pos.coords.longitude, label, source: 'gps' });
      sheetPlace.textContent = label;
      closeSheet();
    },
    () => {
      sheetPlace.textContent = place ? (place.label || 'موقعك') : 'لم نتمكن من تحديد موقعك — اختر مدينة';
    },
    { enableHighAccuracy: false, timeout: 10000, maximumAge: 600000 }
  );
}

/* ---------------------------------------------------------- calendar file */

function downloadCalendar() {
  if (!place) { openSheet(); return; }
  const ics = buildCalendar({
    ...locationSpec(),
    days: 31,
    leadMinutes: LEAD_MINUTES,
    startDate: new Date(),
    name: 'مواقيت الصلاة',
    tzid: (Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Cairo'),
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
  const btn = document.getElementById('make-ics');
  const old = btn.textContent;
  btn.textContent = 'تم التنزيل';
  setTimeout(() => { btn.textContent = old; }, 2500);
}

/* ------------------------------------------------------------------ events */


gate.addEventListener('click', () => {
  start();
});

resetBtn.addEventListener('click', (e) => {
  e.preventDefault();
  e.stopPropagation();
  reset();
});

prayerLine.addEventListener('click', openSheet);
notice.addEventListener('click', hideNotice);
document.getElementById('sheet-close').addEventListener('click', closeSheet);
document.getElementById('use-gps').addEventListener('click', askGeo);
document.getElementById('make-ics').addEventListener('click', downloadCalendar);
sheet.addEventListener('click', (e) => { if (e.target === sheet) closeSheet(); });

banner.addEventListener('click', () => {
  if (cameraError) { gate.classList.remove('hidden'); gate.click(); return; }
  if (calibrationFailed || lastReason === 'shifted') {
    calibrationFailed = false;
    clearTimeout(calibNoteTimer);
    calibNoteTimer = 0;
    if (detector) detector.resetBaselines();
    startCalibration();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearTimeout(timer);
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
  } else if (running) {
    acquireWakeLock();
    schedule();
  }
});

document.addEventListener('gesturestart', (e) => e.preventDefault());
window.addEventListener('contextmenu', (e) => e.preventDefault());

/* --------------------------------------------------------------- test hook */

window.__app = {
  get state() {
    return {
      running,
      rakah: counter.rakah,
      sujud: counter.sujud,
      posture: counter.posture,
      reason: lastReason,
      ratio: detector ? detector.lastRatio : 0,
      headroom: detector ? detector.headroom : 0,
      bands: detector ? detector.bands : null,
      saved: savedBands,
      calibStep: calib ? calib.step : null,
      calibrationFailed,
      lowShare: detector ? detector.lastLowShare : 0,
      coverage: detector ? detector.lastCoverage : 0,
      ready: !!(detector && detector.ready),
      banner: banner.hidden ? null : bannerText.textContent,
      calibrating: !!(detector && !detector.ready),
      shown: { rakah: rakahEl.textContent, sujud: sujudEl.textContent },
    };
  },
  start,
  reset,
  reminder,
  upcoming: () => (place ? upcoming(Date.now()) : []),
  announce,
  showNotice,
  get place() { return place; },
  setPlace: writePlace,
  prayerLine: () => prayerLine.textContent,
};

/* ------------------------------------------------------- install as an app */

// Registered late and never awaited: if the browser has no service worker, or
// refuses it, the page carries on exactly as it did before. Offline support is
// a bonus, not a dependency.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js', { scope: './' }).catch(() => {});
  });
}
