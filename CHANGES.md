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
