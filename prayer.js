/*
 * prayer.js — prayer times, the next-prayer countdown, reminders and the
 * calendar file. Pure functions: no DOM, no network, no dependencies.
 *
 * The astronomy is the standard solar calculation used by every prayer-time
 * implementation: the sun's declination and the equation of time give solar
 * noon, and the twilight angles give Fajr and Isha. It is accurate to about a
 * minute for the latitudes it is used at here, which is well inside the
 * rounding anyone reads off a screen.
 *
 * The time zone comes from the device, per date, so daylight saving is handled
 * by the phone rather than by a table in this file.
 */

const DEG = Math.PI / 180;
const sin = (d) => Math.sin(d * DEG);
const cos = (d) => Math.cos(d * DEG);
const tan = (d) => Math.tan(d * DEG);
const arcsin = (x) => Math.asin(x) / DEG;
const arccos = (x) => Math.acos(x) / DEG;
const arctan2 = (y, x) => Math.atan2(y, x) / DEG;
const arccot = (x) => Math.atan(1 / x) / DEG;

function fix(a, b) {
  const r = a - b * Math.floor(a / b);
  return r < 0 ? r + b : r;
}
const fixAngle = (a) => fix(a, 360);
const fixHour = (a) => fix(a, 24);

/* ------------------------------------------------------------- methods --- */

export const METHODS = {
  egas:      { ar: 'الهيئة المصرية العامة للمساحة', fajr: 19.5, isha: 17.5 },
  mwl:       { ar: 'رابطة العالم الإسلامي',          fajr: 18,   isha: 17 },
  isna:      { ar: 'أمريكا الشمالية',                 fajr: 15,   isha: 15 },
  uaq:       { ar: 'أم القرى',                        fajr: 18.5, ishaMinutes: 90 },
  karachi:   { ar: 'كراتشي',                          fajr: 18,   isha: 18 },
  dubai:     { ar: 'دبي',                             fajr: 18.2, isha: 18.2 },
  kuwait:    { ar: 'الكويت',                          fajr: 18,   isha: 17.5 },
  qatar:     { ar: 'قطر',                             fajr: 18,   ishaMinutes: 90 },
  turkey:    { ar: 'تركيا',                           fajr: 18,   isha: 17 },
  singapore: { ar: 'سنغافورة',                        fajr: 20,   isha: 18 },
  france:    { ar: 'فرنسا',                           fajr: 12,   isha: 12 },
  russia:    { ar: 'روسيا',                           fajr: 16,   isha: 15 },
  tehran:    { ar: 'طهران',                           fajr: 17.7, isha: 14, maghribAngle: 4.5 },
};

export const DEFAULT_METHOD = 'egas';

/* -------------------------------------------------------------- astronomy */

export function julianDay(y, m, d) {
  if (m <= 2) { y -= 1; m += 12; }
  const A = Math.floor(y / 100);
  const B = 2 - A + Math.floor(A / 4);
  return Math.floor(365.25 * (y + 4716)) + Math.floor(30.6001 * (m + 1)) + d + B - 1524.5;
}

export function sunPosition(jd) {
  const D = jd - 2451545.0;
  const g = fixAngle(357.529 + 0.98560028 * D);
  const q = fixAngle(280.459 + 0.98564736 * D);
  const L = fixAngle(q + 1.915 * sin(g) + 0.020 * sin(2 * g));
  const e = 23.439 - 0.00000036 * D;
  const RA = arctan2(cos(e) * sin(L), cos(L)) / 15;
  return {
    declination: arcsin(sin(e) * sin(L)),
    equation: q / 15 - fixHour(RA),
  };
}

function midDay(jd, t) {
  return fixHour(12 - sunPosition(jd + t).equation);
}

function sunAngleTime(jd, lat, angle, t, beforeNoon) {
  const decl = sunPosition(jd + t).declination;
  const noon = midDay(jd, t);
  const x = (-sin(angle) - sin(decl) * sin(lat)) / (cos(decl) * cos(lat));
  if (!Number.isFinite(x) || x > 1 || x < -1) return NaN;
  const v = arccos(x) / 15;
  return noon + (beforeNoon ? -v : v);
}

function asrTime(jd, lat, shadowFactor, t) {
  const decl = sunPosition(jd + t).declination;
  const angle = -arccot(shadowFactor + tan(Math.abs(lat - decl)));
  return sunAngleTime(jd, lat, angle, t);
}

/* ---------------------------------------------------------------- times --- */

/** Device offset in hours for the given calendar date (handles DST). */
export function tzOffsetHours(date) {
  const probe = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
  return -probe.getTimezoneOffset() / 60;
}

/**
 * @param {object} o
 * @param {Date}   o.date         any moment on the day wanted
 * @param {number} o.lat
 * @param {number} o.lng
 * @param {string} [o.method]     key of METHODS
 * @param {number} [o.tzHours]    defaults to the device's offset for that date
 * @param {string} [o.asr]        'shafi' (shadow 1) or 'hanafi' (shadow 2)
 * @param {number} [o.elevation]  metres above sea level
 * @returns {{fajr:number,sunrise:number,dhuhr:number,asr:number,maghrib:number,isha:number}}
 *          hours after local midnight; NaN where the sun never reaches the angle
 */
export function prayerHours(o) {
  const method = METHODS[o.method] || METHODS[DEFAULT_METHOD];
  const lat = o.lat;
  const lng = o.lng;
  const tz = o.tzHours ?? tzOffsetHours(o.date);
  const shadow = o.asr === 'hanafi' ? 2 : 1;
  const elevation = o.elevation || 0;
  const horizon = 0.833 + 0.0347 * Math.sqrt(Math.max(0, elevation));

  const y = o.date.getFullYear();
  const mo = o.date.getMonth() + 1;
  const d = o.date.getDate();
  const jd = julianDay(y, mo, d) - lng / (15 * 24);

  let t = { fajr: 5 / 24, sunrise: 6 / 24, dhuhr: 12 / 24, asr: 13 / 24, sunset: 18 / 24, isha: 18 / 24 };
  let raw;

  for (let i = 0; i < 3; i++) {
    const dhuhr = midDay(jd, t.dhuhr);
    const sunrise = sunAngleTime(jd, lat, horizon, t.sunrise, true);
    const sunset = sunAngleTime(jd, lat, horizon, t.sunset, false);
    const fajr = sunAngleTime(jd, lat, method.fajr, t.fajr, true);
    const isha = method.ishaMinutes
      ? sunset + method.ishaMinutes / 60
      : sunAngleTime(jd, lat, method.isha, t.isha, false);
    const asr = asrTime(jd, lat, shadow, t.asr);
    const maghrib = method.maghribAngle
      ? sunAngleTime(jd, lat, method.maghribAngle, t.sunset, false)
      : sunset;

    raw = { fajr, sunrise, dhuhr, asr, maghrib, isha, sunset };
    t = {
      fajr: fajr / 24, sunrise: sunrise / 24, dhuhr: dhuhr / 24,
      asr: asr / 24, sunset: sunset / 24, isha: isha / 24,
    };
  }

  const shift = tz - lng / 15;
  const out = {};
  for (const k of ['fajr', 'sunrise', 'dhuhr', 'asr', 'maghrib', 'isha', 'sunset']) {
    out[k] = Number.isFinite(raw[k]) ? fixHour(raw[k] + shift) : NaN;
  }
  return out;
}

/**
 * كل لحظة بيحسبها المحرك ليوم واحد، كتوقيت فعلي.
 */
export function dayInstants(o) {
  const hours = prayerHours(o);
  const tz = o.tzHours ?? tzOffsetHours(o.date);
  const base = Date.UTC(o.date.getFullYear(), o.date.getMonth(), o.date.getDate()) - tz * 3600000;
  const out = {};
  for (const k of Object.keys(hours)) {
    out[k] = Number.isFinite(hours[k]) ? base + hours[k] * 3600000 : NaN;
  }
  return out;
}

/**
 * أوقات النهي عن صلاة النافلة.
 * حدودها كلها من نفس المحرك: الفجر والشروق والظهر والعصر والغروب.
 * طول وقت الزوال تقدير متعارف عليه (١٠ دقايق قبل الظهر)، والرقم معروض في الشاشة.
 */
export const ZENITH_MINUTES = 10;

export function nahyWindows(o) {
  const t = dayInstants(o);
  const list = [
    { key: 'fajr', ar: 'بعد الفجر', until: 'الشروق', from: t.fajr, to: t.sunrise },
    { key: 'zenith', ar: 'قبل الظهر', until: 'الزوال', from: t.dhuhr - ZENITH_MINUTES * 60000, to: t.dhuhr },
    { key: 'asr', ar: 'بعد العصر', until: 'الغروب', from: t.asr, to: t.sunset },
  ];
  return list.filter((w) => Number.isFinite(w.from) && Number.isFinite(w.to) && w.to > w.from);
}

/**
 * اسم الصلاة في يوم معيّن: يوم الجمعة صلاة الظهر اسمها «الجمعة».
 * باقي الأيام زي ما هي.
 */
export function prayerName(key, date) {
  if (key === 'dhuhr' && date && date.getDay() === 5) return 'الجمعة';
  for (const p of PRAYERS) if (p.key === key) return p.ar;
  return '';
}

/** The five prayers, in order, with Arabic names. */
export const PRAYERS = [
  { key: 'fajr', ar: 'الفجر' },
  { key: 'dhuhr', ar: 'الظهر' },
  { key: 'asr', ar: 'العصر' },
  { key: 'maghrib', ar: 'المغرب' },
  { key: 'isha', ar: 'العشاء' },
];

/**
 * Prayer times as absolute instants for one day.
 * @returns {{key:string, ar:string, at:number}[]} epoch milliseconds, in order
 */
export function prayerInstants(o) {
  const hours = prayerHours(o);
  const tz = o.tzHours ?? tzOffsetHours(o.date);
  const y = o.date.getFullYear();
  const mo = o.date.getMonth();
  const d = o.date.getDate();
  const localMidnightUtc = Date.UTC(y, mo, d) - tz * 3600000;

  return PRAYERS.map((p) => ({
    key: p.key,
    ar: prayerName(p.key, o.date),
    at: localMidnightUtc + hours[p.key] * 3600000,
  })).filter((p) => Number.isFinite(p.at));
}

/** Next prayer strictly after `nowMs`, looking into tomorrow if needed. */
export function nextPrayer(location, nowMs) {
  const now = new Date(nowMs);
  const today = prayerInstants({
    date: now, lat: location.lat, lng: location.lng,
    method: location.method, asr: location.asr, elevation: location.elevation,
  });
  const hit = today.find((p) => p.at > nowMs);
  if (hit) return hit;

  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12);
  const next = prayerInstants({
    date: tomorrow, lat: location.lat, lng: location.lng,
    method: location.method, asr: location.asr, elevation: location.elevation,
  });
  return next[0] || null;
}

/* ---------------------------------------------------------------- qibla --- */

/** The Kaaba, in decimal degrees. */
export const KAABA = { lat: 21.4225, lng: 39.8262 };

/**
 * The initial great-circle bearing from a position to the Kaaba, in degrees
 * from true north, clockwise. Pure arithmetic: no network, no sensor.
 *
 * @returns {number} 0 to 360
 */
export function qiblaBearing(lat, lng) {
  const toRad = Math.PI / 180;
  const p1 = lat * toRad;
  const p2 = KAABA.lat * toRad;
  const dl = (KAABA.lng - lng) * toRad;
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return (Math.atan2(y, x) / toRad + 360) % 360;
}

/** How far the Kaaba is, in kilometres. */
export function qiblaDistance(lat, lng) {
  const toRad = Math.PI / 180;
  const R = 6371;
  const dLat = (KAABA.lat - lat) * toRad;
  const dLng = (KAABA.lng - lng) * toRad;
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2)
    + Math.cos(lat * toRad) * Math.cos(KAABA.lat * toRad) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
}

/* ----------------------------------------------------------- formatting --- */

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];

export function toArabic(n) {
  return String(n).split('').map((c) => ARABIC_DIGITS[+c] ?? c).join('');
}

// Every number a reader sees is Latin. Arabic-Indic digits are kept only for
// the parked counter, which is not served.
function unit(n, one, two, few, many) {
  if (n === 1) return one;
  if (n === 2) return two;
  if (n >= 3 && n <= 10) return `${n} ${few}`;
  return `${n} ${many}`;
}
const HOUR = ['ساعة', 'ساعتين', 'ساعات', 'ساعة'];
const MINUTE = ['دقيقة', 'دقيقتين', 'دقائق', 'دقيقة'];

/**
 * "2:07" — the clock face only, no half of the day.
 *
 * الدقايق بتتقرب الأول، وبعدها الساعة تتقسم. التقريب على الدقايق لوحدها
 * (Math.round للكسر وبعدين % 60) كان بيخلي 11:59:58 تطلع «11:00» والساعة
 * ما تزيدش، فيبقى الوقت ساعة كاملة قبل معاده.
 */
export function timeText(hours) {
  if (!Number.isFinite(hours)) return '—';
  const total = Math.round(hours * 60);
  const day = ((total % 1440) + 1440) % 1440;
  let h = Math.floor(day / 60) % 12;
  if (h === 0) h = 12;
  return `${h}:${String(day % 60).padStart(2, '0')}`;
}

/** Which half of the day: "ص" or "م". Rounded the same way as the clock. */
export function meridiem(hours) {
  if (!Number.isFinite(hours)) return '';
  const total = Math.round(hours * 60);
  const day = ((total % 1440) + 1440) % 1440;
  return day < 720 ? 'ص' : 'م';
}

/** "3:45 م" */
export function clockText(hours) {
  if (!Number.isFinite(hours)) return '—';
  return `${timeText(hours)} ${meridiem(hours)}`;
}

/** "بعد 23 دقيقة" / "بعد ساعتين و10 دقائق" */
export function remainingText(ms) {
  const total = Math.round(Math.max(0, ms) / 60000);
  if (total < 1) return 'الآن';
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return `بعد ${unit(m, ...MINUTE)}`;
  if (m === 0) return `بعد ${unit(h, ...HOUR)}`;
  return `بعد ${unit(h, ...HOUR)} و${unit(m, ...MINUTE)}`;
}

export const MONTHS_AR = [
  'يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو',
  'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر',
];

/** Indexed by Date#getDay(): 0 is Sunday. */
export const WEEKDAYS_AR = [
  'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت',
];

/**
 * Every day of a month with its five prayer times, in hours after local
 * midnight. Pure and cheap: the whole month is a few dozen sun positions.
 */
export function monthRows(year, monthIndex, spec) {
  const days = new Date(year, monthIndex + 1, 0).getDate();
  const rows = [];
  for (let day = 1; day <= days; day++) {
    const date = new Date(year, monthIndex, day, 12);
    rows.push({
      day,
      weekday: date.getDay(),
      hours: prayerHours({ ...spec, date }),
    });
  }
  return rows;
}

/** One dim line: "العصر ٣:٤٥ م · بعد ٢٣ دقيقة" */
export function nextPrayerLine(location, nowMs) {
  const p = nextPrayer(location, nowMs);
  if (!p) return '';
  const clock = clockText(new Date(p.at).getHours() + new Date(p.at).getMinutes() / 60);
  return `${p.ar} ${clock} · ${remainingText(p.at - nowMs)}`;
}

/* -------------------------------------------------------------- reminder --- */

/**
 * Fires once per prayer, when it is inside the lead window. Pure: feed it a
 * clock and the upcoming prayers; it tells you what to announce.
 */
export class Reminder {
  constructor(leadMinutes = 10) {
    this.leadMs = leadMinutes * 60000;
    this.announced = new Set();
  }

  setLeadMinutes(m) {
    this.leadMs = Math.max(0, m) * 60000;
  }

  /** @returns {{key,ar,at}|null} the prayer to announce now, if any */
  check(nowMs, upcoming) {
    // No lead means no reminder. Without this, a lead of 0 makes the window
    // start at the prayer time itself, and the reminder lands on top of the adhan.
    if (!(this.leadMs > 0)) return null;
    for (const p of upcoming) {
      const id = `${p.key}@${p.at}`;
      if (this.announced.has(id)) continue;
      if (nowMs >= p.at - this.leadMs && nowMs < p.at + 60000) {
        this.announced.add(id);
        return p;
      }
    }
    return null;
  }

  /** Drop entries for prayers already past, so the set cannot grow forever. */
  prune(nowMs) {
    for (const id of this.announced) {
      const at = Number(id.split('@')[1]);
      if (Number.isFinite(at) && at < nowMs - 86400000) this.announced.delete(id);
    }
  }
}

/* -------------------------------------------------------------- calendar --- */

function icsStamp(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}00Z`;
}

function fold(line) {
  // RFC 5545 asks for lines under 75 octets; only summaries are long enough to
  // matter, and they are short here, so this is a safety net rather than a need.
  if (line.length <= 74) return line;
  const out = [];
  let rest = line;
  out.push(rest.slice(0, 74));
  rest = rest.slice(74);
  while (rest.length) {
    out.push(' ' + rest.slice(0, 73));
    rest = rest.slice(73);
  }
  return out.join('\r\n');
}

/**
 * A month of prayer times as an iCalendar file. Times are written in UTC so the
 * file needs no time zone block and lands correctly on any phone.
 *
 * @returns {string} the .ics content
 */
export function buildCalendar(o) {
  const days = o.days ?? 31;
  const lead = o.leadMinutes ?? 10;
  const start = o.startDate ?? new Date();
  const name = o.name ?? 'طريق الجنة';
  const stamp = icsStamp(Date.now());

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Prayer Times//AR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${name}`,
    `X-WR-TIMEZONE:${o.tzid || 'Africa/Cairo'}`,
  ];

  for (let i = 0; i < days; i++) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i, 12);
    const instants = prayerInstants({
      date, lat: o.lat, lng: o.lng,
      method: o.method, asr: o.asr, elevation: o.elevation,
    });
    for (const p of instants) {
      const end = p.at + 15 * 60000;
      lines.push(
        'BEGIN:VEVENT',
        `UID:${p.key}-${icsStamp(p.at)}@prayertimes`,
        `DTSTAMP:${stamp}`,
        `DTSTART:${icsStamp(p.at)}`,
        `DTEND:${icsStamp(end)}`,
        fold(`SUMMARY:${p.ar}`),
        `DESCRIPTION:${name}`,
        'TRANSP:TRANSPARENT',
        'BEGIN:VALARM',
        `TRIGGER:-PT${Math.round(lead)}M`,
        'ACTION:DISPLAY',
        `DESCRIPTION:${p.ar}`,
        'END:VALARM',
        'END:VEVENT'
      );
    }
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}
