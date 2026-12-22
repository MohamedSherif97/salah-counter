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
 * The ratio is what the state machine consumes. Nothing is recorded, stored
 * or transmitted: the mask and the model live in memory and die with the page.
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
    this.baseline = 0;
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
    const posture = this._classify(ratio);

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
      lowShare,
      baseline: this.baseline,
      calibrating: false,
      progress: 1,
    };
  }

  _classify(ratio) {
    const o = this.opt;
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
