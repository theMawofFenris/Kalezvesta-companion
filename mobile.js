/* New tabs on a phone start at the panel heading, not at the old tab's scroll offset. */
(() => {
  'use strict';
  const nav = document.querySelector('nav[aria-label="Main navigation"]');
  if (!nav) return;
  nav.addEventListener('click', (event) => {
    if (!event.target.closest('button[aria-pressed]') || !matchMedia('(max-width: 600px)').matches) return;
    requestAnimationFrame(() => window.scrollTo(0, 0));
  });
})();
