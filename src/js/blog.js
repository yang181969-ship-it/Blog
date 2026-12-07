/* Every page: back-to-top button and the daily illustration. */
(() => {
  'use strict';

  // Back to top: appears after scrolling down a little; smooth unless the user asked for less motion.
  const topBtn = document.getElementById('back-to-top');
  if (topBtn) {
    const sync = () => { topBtn.hidden = window.scrollY < 400; };
    window.addEventListener('scroll', sync, { passive: true });
    sync();
    topBtn.addEventListener('click', () => {
      const smooth = !matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: 0, behavior: smooth ? 'smooth' : 'auto' });
      document.getElementById('main-content')?.focus({ preventScroll: true });
    });
  }

  // Illustrations: a different one each day, the same one all day long.
  const PORTRAITS = { q: 12, half: 12 };
  const day = Math.floor((Date.now() - new Date().getTimezoneOffset() * 60000) / 86400000);
  document.querySelectorAll('img[data-portrait]').forEach(img => {
    const set = img.dataset.portrait;
    if (!PORTRAITS[set]) return;
    const n = String((day % PORTRAITS[set]) + 1).padStart(2, '0');
    img.src = `/assets/portrait/${set}/${set}-${n}.webp`;
  });
})();
