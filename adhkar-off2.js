/* الأذكار مسحوبة من الموقع مؤقتاً — النص تحت مراجعة ثالثة.
   الملف ده مالوش أي نص ذكر: بيشيل صف الأذكار وشاشتها من الصفحة خالص. */
window.ADHKAR = { sets: [] };
(function () {
  function drop() {
    var b = document.getElementById('adhkar-btn');
    if (b && b.parentNode) b.parentNode.removeChild(b);
    var s = document.getElementById('adhkar');
    if (s && s.parentNode) s.parentNode.removeChild(s);
  }
  drop();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', drop);
})();
