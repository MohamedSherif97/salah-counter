/*
 * counter.js — الدوسة واللفّة على قرص العدّ، مرة واحدة لكل الأقسام.
 *
 * التسبيح والأذكار بيعتمدوا على نفس التفاعل: دوسة = واحد، ولفّة الصباع حوالين
 * القرص = واحد كل ما يقطع مسافة «خرزة». الكود هنا مش عارف حاجة عن التسبيح ولا
 * عن الأذكار: بياخد قرص، وبيقول للمستدعي «الرقم زاد» — والباقي عليه هو.
 *
 *   SalahCounter.bind(dialEl, {
 *     stepAngle: function () { return 360 / target; },  // درجات الخرزة الواحدة
 *     onStep:    function () { ... },                   // زوّد واحد واحفظ
 *     vibrateMs: 12,                                    // اختياري: هزة خفيفة
 *   });
 *
 * بيرجع {destroy} لو احتاج يفكّ الربط.
 */
(function () {
  'use strict';

  var TAP_SLOP = 8;      // أقل من كده حركة = دوسة، أكتر = لفّة
  var DIR_LOCK = 1.2;    // درجات قبل ما نثبّت اتجاه اللفّة

  function buzz(ms) {
    if (!ms) return;
    try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* ignore */ }
  }

  function bind(dial, opts) {
    if (!dial) return { destroy: function () {} };
    var o = opts || {};
    var drag = null;

    function angleAt(e) {
      var rect = dial.getBoundingClientRect();
      var x = e.clientX - (rect.left + rect.width / 2);
      var y = e.clientY - (rect.top + rect.height / 2);
      return Math.atan2(y, x) * 180 / Math.PI;
    }

    function step() {
      if (typeof o.onStep === 'function') o.onStep();
      buzz(o.vibrateMs);
    }

    function onDown(e) {
      // The beads answer a finger in both modes: the automatic timer is the
      // optional part, not the counting.
      drag = { last: angleAt(e), acc: 0, moved: 0, dir: 0 };
      try { dial.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      e.preventDefault();
    }

    function onMove(e) {
      if (!drag) return;
      var a = angleAt(e);
      var d = a - drag.last;
      while (d > 180) d -= 360;
      while (d < -180) d += 360;
      drag.last = a;
      if (!drag.dir) {
        if (Math.abs(d) > DIR_LOCK) drag.dir = d > 0 ? 1 : -1;
        else return;
      }
      if (d * drag.dir <= 0) return;
      drag.moved += Math.abs(d);
      drag.acc += Math.abs(d);
      var span = (typeof o.stepAngle === 'function') ? o.stepAngle() : 0;
      if (!(span > 0)) return;
      while (drag.acc >= span) {
        drag.acc -= span;
        step();
      }
      e.preventDefault();
    }

    function onUp(e) {
      if (!drag) return;
      var wasTap = drag.moved < TAP_SLOP;
      drag = null;
      if (wasTap) step();
      if (e && e.pointerId != null) {
        try { dial.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }
    }

    dial.addEventListener('pointerdown', onDown);
    dial.addEventListener('pointermove', onMove);
    dial.addEventListener('pointerup', onUp);
    dial.addEventListener('pointercancel', onUp);

    return {
      destroy: function () {
        dial.removeEventListener('pointerdown', onDown);
        dial.removeEventListener('pointermove', onMove);
        dial.removeEventListener('pointerup', onUp);
        dial.removeEventListener('pointercancel', onUp);
      }
    };
  }

  window.SalahCounter = { bind: bind };
})();
