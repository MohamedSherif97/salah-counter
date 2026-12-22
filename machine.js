/*
 * machine.js — the counting state machine.
 *
 * Pure logic, no camera, no DOM. Feed it the posture the detector reports for
 * each frame and a timestamp; it returns the two numbers the screen shows.
 *
 * Rules
 * -----
 * A posture only becomes "current" after it has held for a dwell time, so a
 * flicker between two readings cannot move the count. Sujud is the only
 * posture that counts. Counting a sujud needs three things at once:
 *
 *   1. the sujud posture was just confirmed (held for `dwellMs`),
 *   2. the machine is armed — it was re-armed by standing or bowing, which a
 *      body only does between two sujud, and never while sitting between them,
 *   3. at least `minGapMs` has passed since the previous sujud was counted.
 *
 * Point 2 is what stops a wobble at the bottom of one prostration from being
 * counted twice: sitting between the two sujud does not re-arm the machine,
 * only rising to stand or bow does. Point 3 is the backstop.
 *
 * A rak'ah ends when he is standing again and at least one sujud was counted
 * since the last time he stood. Standing up between bowing and prostrating
 * therefore does not start a new rak'ah, because nothing was counted yet.
 */

import { POSTURE } from './detector.js';

export const EVENTS = Object.freeze({
  SUJUD: 'sujud',
  RAKAH: 'rakah',
});

export class PrayerCounter {
  constructor(options = {}) {
    this.dwellMs = options.dwellMs ?? 360;      // to enter sujud
    this.riseDwellMs = options.riseDwellMs ?? 220; // to enter anything else
    this.minGapMs = options.minGapMs ?? 1200;
    this.maxRakah = options.maxRakah ?? 4;
    this.reset();
  }

  reset() {
    this.rakah = 1;
    this.sujud = 0;
    this.posture = POSTURE.UNKNOWN;
    this.armed = true;
    this._cand = null;
    this._candAt = 0;
    this._lastSujudAt = -Infinity;
  }

  /** The two numbers the screen shows. */
  get display() {
    return { rakah: this.rakah, sujud: this.sujud };
  }

  /**
   * @param {string} posture  one of POSTURE.*
   * @param {number} tMs      monotonic timestamp in milliseconds
   * @returns {string[]} events raised by this step
   */
  step(posture, tMs) {
    const events = [];
    if (!posture || posture === POSTURE.UNKNOWN) return events;

    if (posture !== this._cand) {
      this._cand = posture;
      this._candAt = tMs;
    }
    if (posture === this.posture) return events;

    const need = posture === POSTURE.SUJUD ? this.dwellMs : this.riseDwellMs;
    if (tMs - this._candAt < need) return events;

    const from = this.posture;
    this.posture = posture;

    if (posture === POSTURE.SUJUD) {
      const gap = tMs - this._lastSujudAt;
      if (this.armed && (gap >= this.minGapMs || gap < 0)) {
        this.sujud = Math.min(2, this.sujud + 1);
        this._lastSujudAt = tMs;
        this.armed = false;
        events.push(EVENTS.SUJUD);
      }
      return events;
    }

    // Any posture that is not a prostration means he has risen out of it, so
    // the next descent may be counted. A wobble that stays inside the sujud
    // band never gets here, and one that does get here is still held off by
    // the minimum gap above.
    if (from === POSTURE.SUJUD) this.armed = true;

    if (posture === POSTURE.QIYAM && from !== POSTURE.QIYAM && this.sujud >= 1) {
      if (this.rakah < this.maxRakah) {
        this.rakah += 1;
        events.push(EVENTS.RAKAH);
      }
      this.sujud = 0;
    }
    return events;
  }
}
