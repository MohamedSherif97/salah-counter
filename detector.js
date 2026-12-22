/*
 * detector.js — posture detection from camera frames.
 *
 * No dependencies, no model download, no network. Pure arithmetic on a
 * downscaled grayscale frame.
 *
 * How it works
 * ------------
 * 1. A background model of the empty room is learned at start (per-pixel
 *    median of the first ~3 s) and then refined slowly, so a person who walks
 *    away from the camera leaves a clean room behind.
 * 2. Every frame is compared with that model. Pixels that differ are the
 *    person. Row by row we count how many person-pixels there are.
 * 3. From that mask we take two numbers: the highest row the person reaches
 *    and the lowest row he reaches. Their distance is his apparent height in
 *    the frame.
 * 4. His standing height is learned continuously (rolling maximum over the
 *    last 30 s). Dividing the current height by that gives a ratio that does
 *    not care about camera distance, phone tilt, lens or field of view:
 *
 *        ratio ~ 1.00  standing upright
 *        ratio ~ 0.65  bowing (ruku')
 *        ratio ~ 0.48  sitting (julus)
 *        ratio ~ 0.15  prostrating (sujud)
 *
 * 5. That ratio only works while the whole body is in the picture. A phone on
 *    the floor sees him from below: standing, the mask touches the top edge and
 *    the bottom edge at once, so the height stops changing and the ratio sits at
 *    1.00 whatever he does. So a second number is measured from the same mask:
 *    the headroom, how far the topmost occupied row has fallen below the
 *    highest he has been seen to reach. Prostrating drops the head; standing
 *    and bowing do not. Headroom is what decides a prostration, and the ratio
 *    confirms it.
 *
 * Nothing is recorded, stored or transmitted: the mask and the model live in
 * memory and die with the page. The three calibration holds are the only thing
 * kept on the device (see deriveBands).
 */

export const POSTURE = Object.freeze({
  QIYAM: 'qiyam',
  RUKU: 'ruku',
  JULUS: 'julus',
  SUJUD: 'sujud',
  UNKNOWN: 'unknown',
});

export const DEFAULT_OPTIONS = Object.freeze({
  // Pixel is "person" when it differs from the background by this much.
  fgThreshold: 20,
  // How fast the background absorbs small changes (light drift, sensor noise).
  bgAlpha: 0.02,
  // A row counts as occupied when this fraction of its width is person.
  minRowFraction: 0.05,
  // Fewer person-pixels than this and the frame holds nothing worth reading.
  minCoverage: 0.004,
  // More than this and the model is useless (lens covered, someone on top of it).
  maxCoverage: 0.72,
  // Frames used for the initial background median (4 s at 15 fps).
  calibFrames: 60,
  // Rolling window for the learned standing height.
  baselineWindowMs: 30000,
  // Ratio bands.
  qiyamRatio: 0.80,
  rukuRatio: 0.58,
  sujudRatio: 0.40,
  // A prostration needs the head to drop by this fraction of the frame height
  // below the highest row he has been seen to reach, and the extent to shorten
  // below sujudRatioDown. Both are overwritten by deriveBands() from the
  // calibration holds, so these are only the starting guesses.
  sujudHeadroom: 0.28,
  sujudRatioDown: 0.50,
  // Below this much headroom separation between bowing and prostrating the
  // camera cannot tell them apart, and the app says so instead of counting.
  minHeadroomSeparation: 0.10,
  // He can never reach higher than his standing reference unless the phone
  // moved; this much overshoot means the framing changed under us.
  shiftedHeadroom: 0.18,
});

export class Detector {
  constructor(width, height, options = {}) {
    this.w = Math.max(16, width | 0);
    this.h = Math.max(12, height | 0);
    this.n = this.w * this.h;
    this.opt = { ...DEFAULT_OPTIONS, ...options };

    this.bg = new Float32Array(this.n);
    this.ready = false;

    this._calib = [];

    this._dq = [];            // [[tMs, height], ...] monotonic decreasing
    this.baseline = 0;

    this._dqTop = [];         // [[tMs, top], ...] monotonic increasing
    this.topBase = 0;
    this.headroom = 0;
    this.bands = null;        // set by setBands() after calibration

    this.lastTop = 0;
    this.lastBot = 0;
    this.lastCoverage = 0;
    this.lastRatio = 0;
    this.lastLowShare = 0;
    this.framesSeen = 0;
  }

  /** Forget everything. Used by the reset control and by the camera retry path. */
  reset() {
    this.ready = false;
    this._calib.length = 0;
    this._dq.length = 0;
    this._dqTop.length = 0;
    this.baseline = 0;
    this.topBase = 0;
    this.headroom = 0;
    this.lastTop = this.lastBot = 0;
    this.lastCoverage = this.lastRatio = this.lastLowShare = 0;
    this.framesSeen = 0;
  }

  get calibrating() {
    return !this.ready;
  }

  get calibrationProgress() {
    return Math.min(1, this._calib.length / this.opt.calibFrames);
  }

  /**
   * @param {Uint8Array} gray  luminance, length w*h
   * @param {number} tMs       monotonic timestamp in milliseconds
   * @returns {{ok:boolean, reason:string|null, posture:string, ratio:number,
   *            coverage:number, top:number, bot:number, baseline:number,
   *            calibrating:boolean, progress:number}}
   */
  push(gray, tMs) {
    if (!this.ready) return this._calibrate(gray, tMs);

    const { w, h, n, opt, bg } = this;

    // --- 1. person mask -------------------------------------------------
    const thr = opt.fgThreshold;
    let fgTotal = 0;
    for (let i = 0; i < n; i++) {
      const d = gray[i] - bg[i];
      if (d > thr || d < -thr) fgTotal++;
    }
    const coverage = fgTotal / n;
    const contaminated = coverage > opt.maxCoverage;

    // --- 2. background upkeep -------------------------------------------
    // Only pixels that look like the empty room are allowed to drift, so a
    // person standing still can never be absorbed into his own background.
    if (!contaminated) {
      const alpha = opt.bgAlpha;
      for (let i = 0; i < n; i++) {
        const d = gray[i] - bg[i];
        if (d <= thr && d >= -thr) bg[i] += (gray[i] - bg[i]) * alpha;
      }
    }

    if (coverage < opt.minCoverage) {
      return this._reading(false, 'empty', POSTURE.UNKNOWN, coverage, tMs);
    }
    if (contaminated) {
      return this._reading(false, 'blocked', POSTURE.UNKNOWN, coverage, tMs);
    }

    // --- 3. row profile --------------------------------------------------
    const rows = new Uint16Array(h);
    for (let y = 0; y < h; y++) {
      let c = 0;
      const base = y * w;
      for (let x = 0; x < w; x++) {
        const d = gray[base + x] - bg[base + x];
        if (d > thr || d < -thr) c++;
      }
      rows[y] = c;
    }

    const minRowPix = Math.max(3, Math.round(opt.minRowFraction * w));
    const on = new Uint8Array(h);
    for (let y = 0; y < h; y++) on[y] = rows[y] >= minRowPix ? 1 : 0;

    // Require two adjacent occupied rows, so one noisy line cannot define the
    // top of the person.
    let top = -1;
    for (let y = 0; y < h - 1; y++) {
      if (on[y] && on[y + 1]) { top = y; break; }
    }
    let bot = -1;
    for (let y = h - 1; y > 0; y--) {
      if (on[y] && on[y - 1]) { bot = y; break; }
    }

    if (top < 0 || bot < 0 || bot - top < Math.max(3, h * 0.05)) {
      return this._reading(false, 'empty', POSTURE.UNKNOWN, coverage, tMs);
    }

    // --- 4. where the body's weight sits ---------------------------------
    // Fraction of the body that lies in the lowest 30% of his own extent.
    // A standing or bowing body spreads its weight over its whole height; a
    // prostrate body piles almost all of it on the floor.
    let massTotal = 0;
    let massLow = 0;
    const lowFrom = bot - Math.max(2, Math.round((bot - top) * 0.3));
    for (let y = top; y <= bot; y++) {
      massTotal += rows[y];
      if (y >= lowFrom) massLow += rows[y];
    }
    const lowShare = massTotal > 0 ? massLow / massTotal : 0;
    this.lastLowShare = lowShare;

    // --- 5. learned standing height --------------------------------------
    const height = bot - top;
    this._updateBaseline(height, tMs);
    if (this.baseline < 4) this.baseline = height;

    const ratio = Math.min(1.6, height / this.baseline);

    // --- 6. headroom -----------------------------------------------------
    // How far the top of him has dropped from the highest he has been seen to
    // reach. Independent of the bottom edge, which is the end that clips first
    // when the phone lies on the floor.
    this._updateTopBase(top, tMs);
    const headroom = (top - this.topBase) / h;
    this.headroom = headroom;

    // Reaching well above his own standing reference, or covering far more or
    // far less of the frame than anything seen during calibration, means the
    // phone or he has moved. Nothing measured now can be trusted.
    const cov = this.bands;
    const outsideCoverage = cov && Number.isFinite(cov.covMin) && Number.isFinite(cov.covMax)
      && (coverage < cov.covMin * 0.35 || coverage > cov.covMax * 1.9);
    if (headroom < -opt.shiftedHeadroom || outsideCoverage) {
      this.lastTop = top;
      this.lastBot = bot;
      this.lastCoverage = coverage;
      return this._reading(false, 'shifted', POSTURE.UNKNOWN, coverage, tMs);
    }

    const posture = this._classify(ratio, headroom);

    this.lastTop = top;
    this.lastBot = bot;
    this.lastCoverage = coverage;
    this.lastRatio = ratio;
    this.lastHeight = height;

    return {
      ok: true,
      reason: null,
      posture,
      ratio,
      coverage,
      top,
      bot,
      height,
      headroom,
      lowShare,
      baseline: this.baseline,
      calibrating: false,
      progress: 1,
    };
  }

  _classify(ratio, headroom) {
    const o = this.opt;
    // The head has dropped and the body has shortened: a prostration, whether
    // or not the whole body is in the picture.
    if (headroom >= o.sujudHeadroom && ratio < o.sujudRatioDown) return POSTURE.SUJUD;
    if (ratio >= o.qiyamRatio) return POSTURE.QIYAM;
    if (ratio >= o.rukuRatio) return POSTURE.RUKU;
    if (ratio >= o.sujudRatio) return POSTURE.JULUS;
    return POSTURE.SUJUD;
  }

  _updateBaseline(height, tMs) {
    const dq = this._dq;
    while (dq.length && dq[dq.length - 1][1] <= height) dq.pop();
    dq.push([tMs, height]);
    const cutoff = tMs - this.opt.baselineWindowMs;
    while (dq.length && dq[0][0] < cutoff) dq.shift();
    this.baseline = dq.length ? dq[0][1] : height;
  }

  /** Same sliding-window trick as the height baseline, keeping the minimum. */
  _updateTopBase(top, tMs) {
    const dq = this._dqTop;
    while (dq.length && dq[dq.length - 1][1] >= top) dq.pop();
    dq.push([tMs, top]);
    const cutoff = tMs - this.opt.baselineWindowMs;
    while (dq.length && dq[0][0] < cutoff) dq.shift();
    this.topBase = dq.length ? dq[0][1] : top;
  }

  /**
   * Adopt thresholds learned from this phone in this room.
   * @param {{sujudHeadroom:number, sujudRatioDown:number}} bands
   */
  setBands(bands) {
    if (!bands) return false;
    if (Number.isFinite(bands.sujudHeadroom)) this.opt.sujudHeadroom = bands.sujudHeadroom;
    if (Number.isFinite(bands.sujudRatioDown)) this.opt.sujudRatioDown = bands.sujudRatioDown;
    this.bands = {
      sujudHeadroom: this.opt.sujudHeadroom,
      sujudRatioDown: this.opt.sujudRatioDown,
      covMin: Number.isFinite(bands.covMin) ? bands.covMin : null,
      covMax: Number.isFinite(bands.covMax) ? bands.covMax : null,
    };
    return true;
  }

  /** Forget the learned standing reference but keep the background model. */
  resetBaselines() {
    this._dq.length = 0;
    this._dqTop.length = 0;
    this.baseline = 0;
    this.topBase = 0;
    this.headroom = 0;
    this.lastRatio = 0;
  }

  /** Forget the learned thresholds but keep the background model. */
  clearBands() {
    this.bands = null;
    this.opt.sujudHeadroom = DEFAULT_OPTIONS.sujudHeadroom;
    this.opt.sujudRatioDown = DEFAULT_OPTIONS.sujudRatioDown;
  }

  _reading(ok, reason, posture, coverage, tMs) {
    return {
      ok,
      reason,
      posture,
      ratio: this.lastRatio,
      coverage,
      top: this.lastTop,
      bot: this.lastBot,
      height: this.lastBot - this.lastTop,
      headroom: this.headroom,
      lowShare: this.lastLowShare || 0,
      baseline: this.baseline,
      calibrating: false,
      progress: 1,
    };
  }

  _calibrate(gray, tMs) {
    this._calib.push(Uint8Array.from(gray));
    this.framesSeen++;
    if (this._calib.length < this.opt.calibFrames) {
      return {
        ok: false, reason: 'calibrating', posture: POSTURE.UNKNOWN,
        ratio: 0, coverage: 0, top: 0, bot: 0, height: 0, baseline: 0,
        calibrating: true, progress: this._calib.length / this.opt.calibFrames,
      };
    }
    this._buildBackground();
    this.ready = true;
    return {
      ok: false, reason: 'warming', posture: POSTURE.UNKNOWN,
      ratio: 0, coverage: 0, top: 0, bot: 0, height: 0, baseline: 0,
      calibrating: false, progress: 1,
    };
  }

  /** Per-pixel median of the calibration frames, via a 32-bin histogram. */
  _buildBackground() {
    const { n } = this;
    const frames = this._calib;
    const count = frames.length;
    const hist = new Uint16Array(32);
    for (let i = 0; i < n; i++) {
      hist.fill(0);
      for (let f = 0; f < count; f++) hist[frames[f][i] >> 3]++;
      const half = count >> 1;
      let acc = 0;
      let bin = 0;
      for (; bin < 31; bin++) {
        acc += hist[bin];
        if (acc > half) break;
      }
      this.bg[i] = Math.min(255, bin * 8 + 4);
    }
    this._calib.length = 0;
  }
}

/**
 * Turn three short calibration holds into the two thresholds this camera and
 * this room actually need, instead of constants guessed from someone else's
 * geometry.
 *
 * @param {{stand:Hold, bow:Hold, sujud:Hold}} holds  each {headroom, ratio, coverage}
 * @returns {{ok:boolean, note:string, sujudHeadroom?:number,
 *            sujudRatioDown?:number, separation?:number}}
 */
export function deriveBands(holds, options = DEFAULT_OPTIONS) {
  const o = options;
  const stand = holds && holds.stand;
  const bow = holds && holds.bow;
  const sujud = holds && holds.sujud;
  if (!stand || !bow || !sujud) return { ok: false, note: 'incomplete' };
  if (!Number.isFinite(sujud.headroom) || !Number.isFinite(bow.headroom)) {
    return { ok: false, note: 'no-reading' };
  }
  if (sujud.coverage < o.minCoverage || sujud.coverage > o.maxCoverage) {
    return { ok: false, note: 'coverage' };
  }
  const upright = Math.max(stand.headroom, bow.headroom);
  const separation = sujud.headroom - upright;
  if (separation < o.minHeadroomSeparation) {
    // His camera cannot tell a prostration from standing. Guessing a threshold
    // here is what makes the counter silently wrong; say so instead.
    return { ok: false, note: 'no-separation', separation };
  }
  const sujudHeadroom = clamp(upright + separation * 0.45, 0.12, 0.85);
  // Loose enough to accept his prostration, tight enough that sitting upright
  // between two sujud stays out of it (sitting keeps the extent long).
  const ratioGap = bow.ratio - sujud.ratio;
  const sujudRatioDown = ratioGap > 0.05
    ? clamp(sujud.ratio + ratioGap * 0.25, 0.22, 0.80)
    : clamp(sujud.ratio + 0.10, 0.22, 0.80);
  // The envelope of what his camera reported while he was in view. A reading
  // well outside it means the phone or he has moved, and the learned bands no
  // longer describe anything real.
  const covs = [stand.coverage, bow.coverage, sujud.coverage].filter((x) => Number.isFinite(x));
  return {
    ok: true,
    note: 'ok',
    sujudHeadroom: round(sujudHeadroom),
    sujudRatioDown: round(sujudRatioDown),
    separation: round(separation),
    covMin: round(Math.min(...covs)),
    covMax: round(Math.max(...covs)),
  };
}

/** Median of the numbers, ignoring anything that is not one. */
export function median(values) {
  const v = values.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return NaN;
  return v[v.length >> 1];
}

function clamp(x, lo, hi) { return Math.min(hi, Math.max(lo, x)); }
function round(x) { return Math.round(x * 1000) / 1000; }

/** Convert RGBA bytes (from canvas getImageData) to a luminance plane. */
export function rgbaToGray(rgba, out) {
  const n = rgba.length >> 2;
  const g = out || new Uint8Array(n);
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    g[i] = (rgba[j] * 77 + rgba[j + 1] * 150 + rgba[j + 2] * 29) >> 8;
  }
  return g;
}

/** Mean luminance, used to tell "lens covered / lights off" from "empty room". */
export function meanLuma(gray) {
  let s = 0;
  for (let i = 0; i < gray.length; i++) s += gray[i];
  return s / gray.length;
}
