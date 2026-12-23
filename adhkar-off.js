/* الأذكار مسحوبة من الموقع مؤقتاً — النص تحت مراجعة ثانية.
   هذا الملف لا يحتوي أي نص ذكر، ووظيفته الوحيدة إخفاء الصف ومنع فتح الشاشة. */
window.ADHKAR = { sets: [] };
(function () {
  function hide() {
    var b = document.getElementById('adhkar-btn');
    if (b) b.hidden = true;
    var s = document.getElementById('adhkar');
    if (s) s.hidden = true;
  }
  hide();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hide);
})();
