# salah-v10

The same app, easier to read and easier to press.

## What changed

- Every button now has a face: a fill, an edge and a shadow, and it sinks when
  pressed. Secondary buttons stay quiet, and one primary action per screen
  keeps the gold.
- The three big rows on the main screen carry an icon, their value and the
  chevron on one line, with no empty gap on the left; «مسجد قريب» now reads
  «دليل المساجد» instead of showing nothing.
- «السابق / التالي» are the same button, same size, same place in adhkar and
  in tasbih, with the counter between them and the next one in gold.
- Text sizes raised where reading matters: the word meanings under an ayah go
  from 11.5px to 13.5px, the sources line to 12px, and every screen was
  checked at 360px as well as 390px so nothing wraps or clips.
- Colours, palette and identity are untouched. The whole change is one CSS
  block appended to `styles.css`; no HTML and no JS change.

## How it was checked

Every screen rendered at 390×844 and 360×800 in headless Chrome, before and
after, with location set to Alexandria: no console errors, no horizontal
clipping, and the quick row, month table, adhkar tabs and tasbih chips all fit
at 360px.

# salah-v9

The adhan, at each prayer time, with one way to stop it.

## What it does

- At the minute of each of the five prayers the app plays a full recording of
  the adhan. It is the one he asked for on 23 December, and it is the whole
  call, not a chime.
- Any touch anywhere stops it: the sound button, the place button, the arrows,
  the calendar button, the table, the background. Any key stops it too, and so
  do the pause and stop controls the phone puts in its media notification and
  on the lock screen.
- A sound button sits beside the refresh control. It is the state as well as
  the switch: a speaker with waves when the adhan will sound, a crossed speaker
  when it will not, and the choice is remembered on the phone.
- Turning the switch on plays the first four seconds as a test, so he can hear
  that this phone will actually play it before a prayer arrives.
- The bar that says «أذان المغرب. اضغط في أي مكان توقفه» sits at the bottom,
  clear of the header, and stays until the adhan is stopped.

## Where the sound can and cannot come from

Two things decide this, and both were checked against Chrome's own rules rather
than assumed.

- **A page may not start a sound until it has been touched once.** Chrome
  allows unmuted playback for the rest of the page's life after any user
  gesture, so the first touch unlocks the recording and every prayer after it
  starts on its own. The unlock is done muted, in a few milliseconds, so the
  first tap makes no noise. If the app is opened and never touched, the first
  adhan cannot start, and the app says so in a bar instead of failing silently.
- **An installed app is exempt.** Chrome's autoplay policy allows sound on a
  site the user added to the home screen. He installs the app, so on his phone
  the unlock is a fallback rather than the only route in.

What no page can do is sound while it is closed. A closed page has no timers,
and a service worker cannot start one: Chrome ran an API for exactly this
(Notification Triggers) and stopped work on it in December 2021, recommending
push instead, and push needs a server to send to. So the honest position is:
the adhan sounds while the app is open, including with the screen off, and not
when it is closed. The calendar file the app already downloads stays the answer
for the closed case, and the README says so plainly.

## The recording

Wikimedia Commons, `File:Azan.ogg`, uploaded by Andrewler on 3 September 2022
as his own work, licensed CC BY-SA 4.0. Three minutes three seconds, 64 kb/s
Vorbis. It is re-encoded here to mono 64 kb/s MP3 for size and for Safari, with
loudness brought to about -16 LUFS so it does not arrive louder than anything
else on the phone, and the file is credited in the app's footer and in the
README. Nothing was paid for, and nothing is fetched from another server at
play time.

## The cache

`salah-v9`. The recording is deliberately **not** in the worker's install list:
it is 1.4 MB and most visits never play it. The page pulls it down quietly a
couple of seconds after it opens and the worker keeps the copy, so the first
open does not wait on it and every open after that has it offline. The fetch
handler now stores only a 200, so a partial answer to a range request can never
stand in for the whole recording.

# salah-v7

Three things he asked for after using v6.

## 1. The header names the place

The header said «موقعك» and nothing else, which tells him nothing. It now
carries the name: the area from a fix, or the city he picked from the list.

- A city picked from the sheet shows its name. Nothing else changes.
- A fix from the device shows the nearest city of the built-in list at once,
  with no network needed, so the header is never a coordinate or a blank.
- Then, once per area, a free reverse lookup (OpenStreetMap Nominatim, no key,
  no account) tries to name the neighbourhood. If it answers, the header
  becomes «الحي، المدينة» and the name is remembered by area in localStorage.
  It is never awaited, it gives up after six seconds, and with no network it
  simply never happens; the city name already on screen stays.

## 2. The current month starts at today

The table shows only what is left of the current month, today first. A month
that has already gone still shows in full, because it is a record, and a
coming month shows in full.

## 3. The date, in both calendars

Under the place name: «23 ديسمبر 2026 · 14 رجب 1448 هـ». Latin digits in both,
as always. The Hijri date comes from `Intl.DateTimeFormat` with the
`islamic-umalqura` calendar, so there is no library and nothing to download.

One caveat, checked against Dar al-Ifta's own announcements rather than
assumed: Umm al-Qura is the Saudi calculated calendar, and Egypt decides by
sighting, so the two can differ by a day at the start of a month. They agree
for the month on screen now (1 Rajab 1448 = Thursday 10 December 2026, the date
Dar al-Ifta announced) and they agreed on Eid al-Fitr 1447 (Friday 20 March
2026). They differed at the start of Ramadan 1447: Umm al-Qura put 1 Ramadan on
18 February 2026, Egypt on 19 February. So the Hijri line is right most of the
time and can be a day ahead at the start of some months. Nothing is computed
from a paid service, and the line disappears rather than showing a wrong date
if the device has no Hijri support at all.

## The cache

`sw.js` cache `salah-v7`; the page asks for `?v=7` on every asset, and the
worker's list matches it. The unit suite fails if those two ever disagree.

# salah-v6

The page arrived on his phone with no styling at all: black background, a
header and buttons floating in white boxes. Nothing was broken in the deploy.
The old service worker was answering for the new page.

## The cause

v4's worker cached `styles.css`, `app.js` and `prayer.js` under their plain
names and served them cache-first. The new page asks for the same three names,
so the first load after a deploy got **new HTML with the old stylesheet**: the
v5 markup, v4's CSS. That is the unstyled page he saw. A reload fixed it only
because the new worker had taken over by then and refreshed its cache. A phone
that already has v4 installed must get the styled page on the **first** load,
not the second.

Reproduced before changing anything: install v4, swap in v5 files, load once.
The first load showed v5's title and `16px` where v5 sets `40px`, and the
layout block instead of flex. Exactly what he described.

## The fix

- Every asset the page loads now carries a version in its URL:
  `styles.css?v=5`, `app.js?v=5`, `manifest.webmanifest?v=5`, and the module
  import `./prayer.js?v=5`. The old worker has never seen those URLs, so it
  cannot answer them from its cache; they go to the network. The first load
  after a deploy is correct even on a phone still running v4.
- `sw.js` lists those same URLs, so the offline cache matches what the page
  asks for.
- The cache name is now `salah-v6`, so the new worker installs, claims the page
  and deletes `salah-v4` on activation.
- If a page was assembled by an older worker, the app reloads once when the new
  worker takes control, so it runs on the new cache rather than a mixture. A
  first visit has no previous worker and does not reload.
- The unit suite now fails if any asset the page loads lacks a version, or if
  the worker's cache list disagrees with the page. That is what makes this
  class of bug catchable next time instead of visible only on a phone.

# salah-v5

The counter is gone. It did not work on his phone after several tries, and he
decided to keep the app only for what worked: prayer times, the whole month,
offline.

## What changed

**Removed from the served app**

- The camera: `getUserMedia`, the frame loop, the wake lock, the video and
  canvas elements, the start gate, and every camera failure message.
- The counter: the two big numbers, the reset control, the posture readout.
- The detector and the counting machine. They are not deleted: the whole v4
  tree, counter included, is preserved on the `counter-app` branch, which is
  where they can be recovered from. Nothing in the served page refers to them.
- `check.html` is removed from the served tree; it lives on `counter-app`.
- `nosleep.mp4`, which only existed to keep the screen on for the camera.

**The app now**

- Opens straight to the month. No start screen, no tap to begin.
- Header: the place name, a refresh control, the next prayer and the countdown
  to it.
- The month table: day, Fajr, Dhuhr, Asr, Maghrib, Isha. Today is highlighted,
  past days are dimmed, Fridays are marked, and two arrows move between months.
- Location refreshes on its own once a day and on a tap, both.
- Reminders kept unchanged, and they no longer depend on anything camera-side.

**Numbers are Latin everywhere**, per the standing rule. `clockText` and
`remainingText` emit Latin digits and the month table prints Latin day numbers.
Arabic-Indic digits survive only inside the counter on the counter-app branch, which is not served.

**Typography**

- Latin digits, tabular figures so the columns line up.
- The next prayer is 40px; table times 16px with a raised ص/م marker; the today
  row is bold with a cream bar on the reading edge.
- No web font: the Arabic face is the phone's own, so there is nothing to
  download and the page renders identically offline.

**Offline**

- `sw.js` cache bumped to `salah-v5` with the reduced file list.
- Times are computed on the device from the stored coordinates, so the month
  reads with no network at all. Verified by loading the page, killing the
  server, and reloading with the network emulated off.

**Also fixed**

- A crash when the month arrows were used before a location was known.
- The next-prayer clock truncated seconds instead of rounding, so a prayer at
  14:44:35 read as 2:44.

---

# salah-v4

The counter did not count on the owner's phone: standing and prostrating both
filled the frame, so the apparent height of the person barely changed and the
ratio sat at 1.00 for the whole prayer.

## What changed

`detector.js`
- New second signal: **headroom**, how far the topmost occupied row of the
  person has fallen below the highest row he has been seen to reach (a sliding
  minimum, same window trick as the standing height). A prostration drops the
  head; standing and bowing do not.
- A prostration now needs headroom >= `sujudHeadroom` **and** ratio <
  `sujudRatioDown`. The ratio alone still works when the whole body is in view,
  so that case is unchanged.
- `deriveBands(holds)` turns three calibration holds into those two thresholds
  plus the coverage envelope they were learned in.
- `setBands()` / `clearBands()` / `resetBaselines()`.
- New failure reason `shifted`: the reading is outside everything learned
  (head higher than the standing reference, or coverage far outside the
  calibrated envelope). The app says so instead of counting nothing.
- Every reading now carries `headroom`.

`app.js`
- Three guided holds on first run (stand, bow, prostrate), then the thresholds
  are derived from what this camera actually reported and stored under
  `salah.calib.v2`. Asked once. `?calib=1` repeats it; tapping the banner
  repeats it after a framing change.
- If a hold yields nothing, or bowing and prostrating cannot be told apart, the
  app says so plainly and keeps the default thresholds rather than pretending.
- Live readout at the bottom: posture · headroom · coverage.
- New URL params `?head=` and `?down=` alongside the existing ones.

`index.html`, `styles.css` — the readout element and its styling.
`check.html` — shows headroom too.
`sw.js` — cache version `salah-v4`.
`README.md` — the calibration steps and the readout.

`machine.js` is untouched: the armed flag, the dwell times and the minimum gap
between sujud are exactly as they were, so double counts are still impossible.

## Tested

Synthetic harness driving the real `detector.js` and `machine.js`:

| geometry | before | after |
|---|---|---|
| steep floor view, device crop, phone on the mat | 0 sujud, display 1/0 | 2 sujud, display 2/0 |
| floor, steep up-angle, no crop | 0 sujud | 2 sujud |
| whole body in view | 2 sujud | 2 sujud (no regression) |

Calibration end to end in a stubbed browser (real `app.js`): holds produce
`headroom 0.266 / ratioDown 0.553`, profile stored, one rak'ah counted 2 sujud
and advanced to rakah 2.

## Not done

Not deployed. Nothing in the live site or the repository was touched.

## أذان الفجر

الفجر بقى له أذانه: تسجيل فيه «الصلاة خير من النوم»، وباقي الصلوات على
أذانها زي ما هي.

- التسجيل: أذان فجر من مسجد مالمو (السويد)، تصوير قناة المسجد نفسها على
  يوتيوب، برخصة CC BY 3.0. اتقص منه الكلام اللي قبل الأذان والدعاء اللي بعده،
  واتحوّل mono 64 kb/s بنفس جهارة التسجيل القديم (-17 LUFS).
- زرار إعدادات جديد في الهيدر بيفتح شيت «الأذان»، فيه اختيار واحد: «أذان
  الفجر — الصلاة خير من النوم». شغال من الأول لأنه هو اللي طلبه، ولو قفله
  الفجر يرجع زي باقي الصلوات. الاختيار محفوظ على التلفون.
- في المتصفح الصفحة هي اللي بتشغّل التسجيل الصح حسب الصلاة. جوّا التطبيق
  الصوت من الخدمة، فالتطبيق بيقرأ نفس الاختيار من الإعدادات.
- تسجيل الفجر ما بينزلش مع كل فتحة: بينزل لو الفجر هو الصلاة الجاية، أو لما
  يختار إنه عايزه.

### Tested

- الصفحة اتفتحت في كروم على مقاس موبايل، والشيت اتفتح واتقفل، والاختيار
  بيتحول ويتحفظ، والصوت المختار اتأكد إنه `adhan-fajr.mp3` للفجر و
  `adhan.mp3` لباقي الصلوات.
- التسجيل نفسه اتأكد إن «الصلاة خير من النوم» موجودة فيه (وقت 3:00 تقريبًا).
- تطبيق الأندرويد لسه محتاج بناء APK جديد (الملف جوّا الحزمة + الخدمة).

## قسم القرآن

زر «اقرأ القرآن» في الشاشة الرئيسية يفتح السورة بالرسم العثماني متصلة زي صفحة
المصحف. دوس على أي آية يفتح كارت الآية، والزرار اللي جنب الرقم بيشغّل تلاوتها.

- الكارت فيه: الآية، المفردات المشروحة، وتابين — التفسير وسبب النزول.
- دوس على أي كلمة مشروحة في الآية يطلع معناها تحت، ومعاها الكتاب والصفحة.
- تاب «الإعجاز» مش بيظهر غير لما يكون فيه مادة موثقة للآية. مفيش مادة لحد
  الآن، فالكارت بيطلع بتابين.
- الآية اللي تفسيرها لسه بيتقابل على نسخة المطبوع بتقول كده صريح: «التفسير
  لسه مش جاهز للآية دي» ومعاها سطر يوضح إن المقابلة شغالة، مش صفحة فاضية.
- تحت السورة: المصادر كاملة، وسطر بيقول التفسير اتقابل على المطبوع في كام آية
  من كام.
- الصوت: الحصري مرتل ٦٤k، بيتكاش على الجهاز، وما بينزلش مع التطبيق.

### اللي متحقَّق فعلاً

- نص القرآن كله (الفاتحة + البقرة ٢٨٦ آية): مطابق لنص مجمع الملك فهد، صفر فرق.
- التفسير: اتقابل كلمة بكلمة على «التفسير الميسر» المطبوع، الطبعة الثانية
  (مجمع الملك فهد، ١٤٣٠هـ) في ٧٠ آية: الفاتحة، والبقرة ١–٦١، و٢:١٨٧، و٢:٢٢٦.
- سبب النزول: الواحدي، ٨١ آية عندها سبب مروي. الترقيم الورقي لسه مش متحقق،
  ومكتوب كده صريح في المصدر تحت الآية.
- معاني الكلمات: السراج للخضيري، ١٣٤ آية فيها كلمة مشروحة.

### لسه

- مقابلة تفسير باقي البقرة (٢١٦ آية) على المطبوع، صفحتين في المرة بالعين.
- مفيش مادة إعجاز موثقة لحد الآن.
- الترقيم الورقي لأسباب النزول.
