/* ==================================================================
   portrait.js: draws the portrait out of code characters on a <canvas>.
   Data comes from portrait-data.js (a tiny colour grid), so there is no photo file on the site.
   - denser glyphs = darker pixels (light theme) / brighter pixels (dark theme)
   - decodes in on load, glitches around the cursor, respects reduced-motion
=================================================================== */
(function () {
  'use strict';
  if (typeof PORTRAIT === 'undefined') return;
  const cv = document.getElementById('portrait');
  if (!cv) return;
  const ctx = cv.getContext('2d');
  const root = document.documentElement;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const GW = PORTRAIT.w, GH = PORTRAIT.h, N = GW * GH;
  const bin = atob(PORTRAIT.rgb);
  const px = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) px[i] = bin.charCodeAt(i);

  const RAMP = ' .,:;-/<>=+(){}10#%&@';        // sparse -> dense
  const SCRAMBLE = '01{}[]<>/\\;=+*#$&@%()';
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

  // per-cell data
  const cell = [];
  for (let i = 0; i < N; i++) {
    const r = px[i * 3], g = px[i * 3 + 1], b = px[i * 3 + 2];
    const x = i % GW, y = (i / GW) | 0;
    cell.push({
      r, g, b, lum: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255,
      pick: rnd(), delay: (y / GH) * 900 + rnd() * 450, glitch: 0, idx: 0, ch: ' ', fill: '#000', x, y
    });
  }

  let dark = false, accent = '#c8102e';
  function readTheme() {
    dark = root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
    accent = getComputedStyle(root).getPropertyValue('--accent').trim() || accent;
  }
  // choose glyph + colour for the current theme
  function build() {
    readTheme();
    for (const c of cell) {
      let v = dark ? c.lum : 1 - c.lum;
      v = Math.min(1, Math.max(0, (v - 0.08) / 0.84));          // stretch a little
      let idx = Math.round(Math.pow(v, 0.9) * (RAMP.length - 1));
      idx += c.pick < 0.25 ? -1 : c.pick > 0.75 ? 1 : 0;         // static jitter so it reads as code
      c.idx = Math.max(0, Math.min(RAMP.length - 1, idx));
      c.ch = RAMP[c.idx];
      const k = dark ? 1.12 : 0.82, add = dark ? 22 : 0;
      const cl = n => Math.max(0, Math.min(255, Math.round(n * k + add)));
      c.fill = 'rgb(' + cl(c.r) + ',' + cl(c.g) + ',' + cl(c.b) + ')';
    }
    dirty = true;
  }

  let step = 1;
  window.setPortraitStep = s => { step = s; dirty = true; kick(); };
  let W = 0, H = 0, cs = 0, dpr = 1;
  function resize() {
    dpr = Math.min(2, devicePixelRatio || 1);
    W = cv.clientWidth; cs = W / GW; H = Math.round(cs * GH);
    cv.style.height = H + 'px';
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dirty = true;
  }

  let dirty = true, t0 = performance.now(), active = true, pointer = null, last = 0;
  const REVEAL = 380;

  function draw(now) {
    const t = now - t0;
    ctx.clearRect(0, 0, W, H);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = '600 ' + (cs * 1.5 * step).toFixed(1) + 'px "JetBrains Mono", ui-monospace, Consolas, monospace';
    let busy = false;
    const pr = 6;                                                   // cursor radius in cells
    for (let i = 0; i < N; i++) {
      const c = cell[i];
      if (c.x % step || c.y % step) continue;
      if (pointer) {
        const dx = c.x - pointer.x, dy = c.y - pointer.y;
        if (dx * dx + dy * dy < pr * pr) c.glitch = 1;
      }
      if (c.glitch > 0) { c.glitch = Math.max(0, c.glitch - 0.045); busy = true; }
      let ch = c.ch, fill = c.fill;
      if (!reduceMotion && t < c.delay + REVEAL) {                  // decode-in
        busy = true;
        if (t < c.delay) continue;                                  // not yet visible
        ch = SCRAMBLE[(Math.random() * SCRAMBLE.length) | 0]; fill = accent;
      } else if (c.glitch > 0.15) {                                 // cursor glitch
        ch = SCRAMBLE[(Math.random() * SCRAMBLE.length) | 0];
        fill = c.glitch > 0.55 && Math.random() < 0.4 ? accent : c.fill;
      }
      if (ch === ' ') continue;
      ctx.fillStyle = fill;
      ctx.fillText(ch, (c.x + step / 2) * cs, (c.y + step / 2) * cs);
    }
    dirty = false;
    return busy;
  }

  function loop(now) {
    if (!active) return;
    if (now - last > 33) {                                          // ~30fps while animating
      last = now;
      const busy = draw(now);
      if (!busy && !dirty) { running = false; return; }
    }
    requestAnimationFrame(loop);
  }
  let running = false;
  function kick() { if (!running && active) { running = true; requestAnimationFrame(loop); } }

  cv.addEventListener('pointermove', e => {
    const r = cv.getBoundingClientRect();
    pointer = { x: (e.clientX - r.left) / cs, y: (e.clientY - r.top) / cs };
    kick();
  });
  cv.addEventListener('pointerleave', () => { pointer = null; kick(); });
  addEventListener('resize', () => { resize(); kick(); });
  new MutationObserver(() => { build(); kick(); }).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { build(); kick(); });
  new IntersectionObserver(es => { active = es[0].isIntersecting; if (active) { dirty = true; kick(); } }).observe(cv);

  // draw once the monospace font is ready so the glyph shapes are right
  (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(() => {
    build(); resize(); t0 = performance.now(); kick();
  });
})();
