/* Note pages: table of contents.
   - Desktop: the TOC sits beside the article and highlights the section being read.
   - Narrow screens: the TOC sits above the article, folded by default; picking a section folds it again. */
(() => {
  'use strict';
  const toc = document.querySelector('[data-toc]');
  if (!toc) return;

  const narrow = matchMedia('(max-width: 1100px)');
  const syncOpen = () => { toc.open = !narrow.matches; };
  syncOpen();
  narrow.addEventListener('change', syncOpen);

  const links = [...toc.querySelectorAll('[data-toc-target]')];
  const targets = links.map(link => document.getElementById(link.dataset.tocTarget)).filter(Boolean);

  toc.addEventListener('click', event => {
    if (event.target.closest('a') && narrow.matches) toc.open = false;
  });

  // Scroll spy: the active section is the last heading that has passed the top quarter of the window.
  let active = null;
  function update() {
    const line = window.innerHeight * 0.25;
    let current = targets[0];
    for (const target of targets) {
      if (target.getBoundingClientRect().top <= line) current = target;
      else break;
    }
    if (current === active) return;
    active = current;
    links.forEach(link => {
      const on = link.dataset.tocTarget === current?.id;
      link.classList.toggle('is-active', on);
      if (on) link.setAttribute('aria-current', 'location');
      else link.removeAttribute('aria-current');
    });
    // Keep the highlighted entry visible inside a long, independently scrolling TOC.
    const activeLink = links.find(link => link.classList.contains('is-active'));
    const list = toc.querySelector('.toc__list');
    if (activeLink && list && list.scrollHeight > list.clientHeight) {
      const { offsetTop, offsetHeight } = activeLink;
      if (offsetTop < list.scrollTop || offsetTop + offsetHeight > list.scrollTop + list.clientHeight) {
        list.scrollTop = offsetTop - list.clientHeight / 3;
      }
    }
  }
  let frame = 0;
  window.addEventListener('scroll', () => {
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; update(); });
  }, { passive: true });
  window.addEventListener('resize', update);
  update();
})();
