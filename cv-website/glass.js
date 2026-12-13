/* ==================================================================
   glass.js: applies liquidGL (liquidGL.js, MIT, (c) NaughtyDuk) to
   elements with class "lg": the floating nav, the dock and the back-to-top button.
   Without it (load failure, reduced transparency) the plain styles stay.
=================================================================== */
(function () {
  'use strict';
  const root = document.documentElement;
  // floating dock + back-to-top: shown once they're useful (phones get the dock as their section menu)
  const dock = document.getElementById('dock'), totop = document.getElementById('totop');
  const ask = document.getElementById('ask');
  const phone = matchMedia('(max-width: 720px)');
  if (phone.matches && totop) totop.classList.remove('lg');          // hidden on phones, so no glass for it
  function show(el, on) { if (!el) return; el.classList.toggle('show', on); el.inert = !on; }
  function place() {
    show(dock, phone.matches ? scrollY > 360 : !!ask && ask.getBoundingClientRect().bottom < 80);
    show(totop, !phone.matches && scrollY > innerHeight * 1.2);
  }
  addEventListener('scroll', place, { passive: true });
  phone.addEventListener('change', place);
  place();

  if (typeof window.liquidGL !== 'function') return;
  if (matchMedia('(prefers-reduced-transparency: reduce)').matches) return;

  const isDark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  let lenses = [], timer = 0;

  function destroy() {
    lenses.forEach(l => { try { l && l.destroy && l.destroy(); } catch (e) { /* already gone */ } });
    lenses = [];
  }
  function build() {
    destroy();
    root.classList.add('glass');
    try {
      lenses = [].concat(window.liquidGL({
        target: '.lg', snapshot: 'body', resolution: 1.5,
        refraction: 0.032, bevelDepth: 0.14, bevelWidth: 0.18, aberration: 0.25,
        frost: 0,                                   // the library's frost looks grainy here, so keep it clear
        tint: isDark() ? 'rgba(16,16,16,0.6)' : 'rgba(255,255,255,0.55)',   // the CSS blur in styles.css keeps labels readable
        shadow: true, specular: !matchMedia('(prefers-reduced-motion: reduce)').matches
      }) || []);
    } catch (e) {
      console.warn('Glass effect unavailable, using the plain header.', e);
      destroy(); root.classList.remove('glass');
    }
  }
  // rebuild (and re-photograph the page) when the theme changes
  const later = ms => { clearTimeout(timer); timer = setTimeout(build, ms); };
  new MutationObserver(() => later(250)).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => later(250));
  const start = () => (document.fonts ? document.fonts.ready : Promise.resolve()).then(() => later(900));
  if (document.readyState === 'complete') start(); else addEventListener('load', start);
})();
